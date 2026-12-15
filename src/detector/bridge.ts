import { getStatus, setStatus } from '../state/store.js'
import { getVideoElement } from '../camera/element.js'
import { processFaces } from '../face/snapshots.js'
import type { FrameOptions, UserFrame } from '../types/api.js'
import type { PoseDetector } from '@tensorflow-models/pose-detection'

type FrameCallback = (users: UserFrame[], options: FrameOptions) => void

const frameCallbacks: FrameCallback[] = []
let rafId: number | null = null
let videoFrameCallbackId: number | null = null

let detector: PoseDetector | null = null
let maxPoses = 1
let busy = false
let tracking = false
let skippedSinceLastPose = 0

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

export interface DetectorInitOptions {
  maxPoses: number
  enableSmoothing: boolean
  modelType: 'lite' | 'full'
}

/**
 * Load MoveNet on the main thread. Inference runs directly against the video
 * element: TFJS uploads the frame to a WebGL texture, with no getImageData
 * readback, pixel conversion, or worker transfer in between. Measured
 * against worker pipelines in a hold-to-capture diagnostic (2026-12-14),
 * this was "night and day" fresher — the worker hop was the sluggishness,
 * not the model. There is deliberately no worker mode.
 */
export async function initDetector(options: DetectorInitOptions): Promise<void> {
  maxPoses = options.maxPoses
  if (!detector) {
    const { createDetector } = await import('./main.js')
    detector = await createDetector(options)
  }
  setStatus({ modelStatus: 'ready', error: null })
}

export function captureFrame(): void {
  if (!detector) return
  if (busy) {
    // Latest-frame-wins: drop this frame rather than queueing stale work.
    // The next capture grabs the newest video frame, so pose age stays
    // bounded by one inference, not two.
    skippedSinceLastPose++
    return
  }
  const video = getVideoElement()
  if (!video || video.readyState < 2 || video.videoWidth === 0) return
  void runInference(video)
}

async function runInference(video: HTMLVideoElement): Promise<void> {
  if (!detector) return
  busy = true
  const capturedAt = performance.now()
  const skippedFrames = skippedSinceLastPose
  skippedSinceLastPose = 0
  try {
    const poses = await detector.estimatePoses(video, {
      flipHorizontal: false,
      maxPoses,
    })
    const receivedAt = performance.now()
    const users: UserFrame[] = poses.map((pose, index) => ({ pose, index }))
    setStatus({ trackedUserCount: users.length, tracking: true })
    const options: FrameOptions = {
      width: video.videoWidth,
      height: video.videoHeight,
      capturedAt,
      receivedAt,
      inferenceMs: receivedAt - capturedAt,
      poseAgeMs: receivedAt - capturedAt,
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
    // inference frees up.
    const onVideoFrame = (): void => {
      if (!tracking) return
      videoFrameCallbackId = video.requestVideoFrameCallback!(onVideoFrame)
      captureFrame()
    }
    videoFrameCallbackId = video.requestVideoFrameCallback(onVideoFrame)
  } else {
    const tick = (): void => {
      if (!tracking) return
      rafId = requestAnimationFrame(tick)
      captureFrame()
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
  skippedSinceLastPose = 0
  setStatus({ tracking: false, trackedUserCount: 0 })
}

export function disposeDetector(): void {
  stopLoop()
  if (detector) {
    detector.dispose()
    detector = null
  }
}

export function isDetectorReady(): boolean {
  return detector != null && getStatus().modelStatus === 'ready'
}
