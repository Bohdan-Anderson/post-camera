import { getStatus, setStatus } from '../state/store.js'
import { getVideoElement } from '../camera/element.js'
import { processFaces } from '../face/snapshots.js'
import type { DetectorExecution, FrameOptions, UserFrame } from '../types/api.js'
import type { PoseDetector } from '@tensorflow-models/pose-detection'
import type { WorkerOutMessage } from './messages.js'

type FrameCallback = (users: UserFrame[], options: FrameOptions) => void

const frameCallbacks: FrameCallback[] = []
let worker: Worker | null = null
let rafId: number | null = null
let videoFrameCallbackId: number | null = null
let captureCanvas: HTMLCanvasElement | null = null
let captureCtx: CanvasRenderingContext2D | null = null

let busy = false
let execution: DetectorExecution = 'main'
let mainDetector: PoseDetector | null = null
let mainMaxPoses = 1
let tracking = false
let skippedSinceLastPose = 0
/** Longest capture side in px; 0 = native camera size. Set on init. */
let captureMaxDimension = 256

interface PendingFrame {
  capturedAt: number
  captureMs: number
  sourceWidth: number
  sourceHeight: number
  captureWidth: number
  captureHeight: number
  skippedFrames: number
}
let pending: PendingFrame | null = null

export function setFrameCallbacks(cbs: FrameCallback[]): void {
  frameCallbacks.length = 0
  frameCallbacks.push(...cbs)
}

export function addFrameCallback(cb: FrameCallback): () => void {
  frameCallbacks.push(cb)
  return () => {
    const i = frameCallbacks.indexOf(cb)
    if (i !== -1) frameCallbacks.splice(i, 1)
  }
}

/**
 * Payload sent to the worker on init. Defaults are applied by the caller (load.ts).
 */
export interface WorkerInitPayload {
  execution: DetectorExecution
  maxPoses: number
  enableSmoothing: boolean
  modelType: 'lite' | 'full'
  captureMaxDimension: number
}

export async function initDetector(
  workerUrl: string | undefined,
  initPayload: WorkerInitPayload,
): Promise<void> {
  captureMaxDimension = initPayload.captureMaxDimension
  execution = initPayload.execution
  mainMaxPoses = initPayload.maxPoses
  if (execution === 'main') {
    if (!mainDetector) {
      const { createMainDetector } = await import('./main.js')
      mainDetector = await createMainDetector(initPayload)
    }
    setStatus({ modelStatus: 'ready', error: null })
    return
  }
  if (!workerUrl) throw new Error('workerUrl is required for worker execution')
  await createWorker(workerUrl, initPayload)
}

function createWorker(workerUrl: string, initPayload: WorkerInitPayload): Promise<void> {
  return new Promise((resolve, reject) => {
    if (worker) {
      resolve()
      return
    }
    try {
      worker = new Worker(workerUrl)
      worker.onmessage = (e: MessageEvent<WorkerOutMessage>) => {
        const d = e.data
        if (d.type === 'ready') {
          setStatus({ modelStatus: 'ready', error: null })
          resolve()
        } else if (d.type === 'frame-error') {
          busy = false
          pending = null
        } else if (d.type === 'error') {
          busy = false
          pending = null
          setStatus({ modelStatus: 'error', error: d.message ?? 'Worker error' })
          reject(new Error(d.message))
        } else if (d.type === 'poses') {
          busy = false
          const receivedAt = performance.now()
          const frame = pending
          pending = null
          if (!frame) return
          // Keypoints come back in capture coordinates; scale them into source
          // video coordinates so consumers (and face snapshots) see no change.
          const scaleX = frame.sourceWidth / frame.captureWidth
          const scaleY = frame.sourceHeight / frame.captureHeight
          if (scaleX !== 1 || scaleY !== 1) {
            for (const pose of d.poses) {
              for (const kp of pose.keypoints) {
                kp.x *= scaleX
                kp.y *= scaleY
              }
            }
          }
          const users: UserFrame[] = d.poses.map((pose, index) => ({ pose, index }))
          setStatus({ trackedUserCount: users.length, tracking: true })
          const options: FrameOptions = {
            width: frame.sourceWidth,
            height: frame.sourceHeight,
            capturedAt: frame.capturedAt,
            receivedAt,
            captureMs: frame.captureMs,
            inferenceMs: d.inferenceMs,
            poseAgeMs: receivedAt - frame.capturedAt,
            captureWidth: frame.captureWidth,
            captureHeight: frame.captureHeight,
            skippedFrames: frame.skippedFrames,
          }
          frameCallbacks.forEach((cb) => cb(users, options))
          processFaces(users, frame.sourceWidth, frame.sourceHeight)
        }
      }
      worker.onerror = () => {
        busy = false
        pending = null
        setStatus({ modelStatus: 'error', error: 'Worker failed to load' })
        reject(new Error('Worker failed to load'))
      }
      worker.postMessage({
        type: 'init',
        maxPoses: initPayload.maxPoses,
        enableSmoothing: initPayload.enableSmoothing,
        modelType: initPayload.modelType,
      })
    } catch (err) {
      reject(err)
    }
  })
}

export function captureAndPostFrame(): void {
  if (execution === 'worker' && !worker) return
  if (execution === 'main' && !mainDetector) return
  if (busy) {
    // Latest-frame-wins: drop this frame rather than queueing stale work or
    // latching into a half-framerate mode. The next capture grabs the newest
    // video frame, so pose age stays bounded by one inference, not two.
    skippedSinceLastPose++
    return
  }
  const video = getVideoElement()
  if (!video || video.readyState < 2) return
  if (execution === 'main') {
    void captureMainThread(video)
    return
  }
  const sourceWidth = video.videoWidth
  const sourceHeight = video.videoHeight
  if (sourceWidth === 0 || sourceHeight === 0) return

  const capturedAt = performance.now()

  // Downscale before readback. MoveNet Lightning consumes 192x192 (Thunder
  // 256x256); native-resolution capture only adds drawImage/getImageData cost
  // on the main thread and pixel-rebuild cost in the worker, for pixels the
  // model immediately discards.
  let captureWidth = sourceWidth
  let captureHeight = sourceHeight
  if (captureMaxDimension > 0) {
    const scale = Math.min(
      1,
      captureMaxDimension / Math.max(sourceWidth, sourceHeight),
    )
    captureWidth = Math.max(1, Math.round(sourceWidth * scale))
    captureHeight = Math.max(1, Math.round(sourceHeight * scale))
  }

  if (!captureCanvas) {
    captureCanvas = document.createElement('canvas')
    captureCtx = captureCanvas.getContext('2d', { willReadFrequently: true })
  }
  if (!captureCanvas || !captureCtx) return
  // Assigning width/height resets the backing store even when unchanged, so
  // only resize on an actual dimension change.
  if (captureCanvas.width !== captureWidth || captureCanvas.height !== captureHeight) {
    captureCanvas.width = captureWidth
    captureCanvas.height = captureHeight
  }
  captureCtx.drawImage(video, 0, 0, captureWidth, captureHeight)
  const imageData = captureCtx.getImageData(0, 0, captureWidth, captureHeight)

  pending = {
    capturedAt,
    captureMs: performance.now() - capturedAt,
    sourceWidth,
    sourceHeight,
    captureWidth,
    captureHeight,
    skippedFrames: skippedSinceLastPose,
  }
  skippedSinceLastPose = 0
  if (!worker) {
    pending = null
    return
  }
  busy = true
  // Send the RGBA buffer as-is (transferred, not copied). The worker wraps it
  // in ImageData directly — no per-pixel conversion loop on either side.
  worker.postMessage(
    {
      type: 'frame',
      rgba: imageData.data,
      width: captureWidth,
      height: captureHeight,
    },
    [imageData.data.buffer],
  )
}

async function captureMainThread(video: HTMLVideoElement): Promise<void> {
  if (!mainDetector) return
  busy = true
  const capturedAt = performance.now()
  const skippedFrames = skippedSinceLastPose
  skippedSinceLastPose = 0
  try {
    // TFJS uploads the video frame straight to a WebGL texture: no
    // getImageData readback, no conversion, no transfer. Keypoints come
    // back in source-video coordinates.
    const poses = await mainDetector.estimatePoses(video, {
      flipHorizontal: false,
      maxPoses: mainMaxPoses,
    })
    const receivedAt = performance.now()
    const users: UserFrame[] = poses.map((pose, index) => ({ pose, index }))
    setStatus({ trackedUserCount: users.length, tracking: true })
    const options: FrameOptions = {
      width: video.videoWidth,
      height: video.videoHeight,
      capturedAt,
      receivedAt,
      captureMs: 0,
      inferenceMs: receivedAt - capturedAt,
      poseAgeMs: receivedAt - capturedAt,
      captureWidth: video.videoWidth,
      captureHeight: video.videoHeight,
      skippedFrames,
    }
    frameCallbacks.forEach((cb) => cb(users, options))
    processFaces(users, video.videoWidth, video.videoHeight)
  } catch {
    // One bad frame must not wedge tracking; busy clears in finally.
  } finally {
    busy = false
  }
}

type VideoFrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export function startLoop(): void {
  if (tracking) return
  tracking = true
  const video = getVideoElement() as VideoFrameCallbackVideo | null
  if (video?.requestVideoFrameCallback) {
    // Capture on new camera frames, not display frames: no grabbing the same
    // (or a stale) video frame twice, and no waiting for a display tick after
    // the worker frees up.
    const onVideoFrame = (): void => {
      if (!tracking) return
      videoFrameCallbackId = video.requestVideoFrameCallback!(onVideoFrame)
      captureAndPostFrame()
    }
    videoFrameCallbackId = video.requestVideoFrameCallback(onVideoFrame)
  } else {
    const tick = (): void => {
      if (!tracking) return
      rafId = requestAnimationFrame(tick)
      captureAndPostFrame()
    }
    rafId = requestAnimationFrame(tick)
  }
  setStatus({ tracking: true })
}

export function stopLoop(): void {
  tracking = false
  if (rafId != null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  const video = getVideoElement() as VideoFrameCallbackVideo | null
  if (videoFrameCallbackId != null && video?.cancelVideoFrameCallback) {
    video.cancelVideoFrameCallback(videoFrameCallbackId)
  }
  videoFrameCallbackId = null
  busy = false
  pending = null
  skippedSinceLastPose = 0
  setStatus({ tracking: false, trackedUserCount: 0 })
}

export function terminateWorker(): void {
  stopLoop()
  if (worker) {
    worker.terminate()
    worker = null
  }
  if (mainDetector) {
    mainDetector.dispose()
    mainDetector = null
  }
  captureCanvas = null
  captureCtx = null
}

export function isWorkerReady(): boolean {
  return (worker != null || mainDetector != null) && getStatus().modelStatus === 'ready'
}
