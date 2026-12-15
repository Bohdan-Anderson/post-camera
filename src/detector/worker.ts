/**
 * Worker entry: loads TF + detector, receives frame data, runs estimatePoses, posts poses back.
 * Bundled as a separate IIFE so the main bundle can load it via new Worker(url).
 *
 * Frames arrive already downscaled (see bridge.ts) as a transferred RGBA
 * buffer, which is wrapped in ImageData directly — no per-pixel conversion.
 */
import '@tensorflow/tfjs-backend-webgl'
import * as tf from '@tensorflow/tfjs-core'
import * as poseDetection from '@tensorflow-models/pose-detection'
import type { MainToWorkerMessage } from './messages.js'

let detector: poseDetection.PoseDetector | null = null
let maxPoses = 1
let enableSmoothing = false
let modelTypeOption: 'lite' | 'full' = 'lite'

async function loadModel(): Promise<void> {
  if (detector) return
  await tf.setBackend('webgl')
  const modelType: poseDetection.MoveNetModelConfig['modelType'] =
    modelTypeOption === 'full'
      ? poseDetection.movenet.modelType.SINGLEPOSE_THUNDER
      : poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING
  detector = await poseDetection.createDetector(
    poseDetection.SupportedModels.MoveNet,
    { modelType, enableSmoothing, enableTracking: true },
  )
}

async function handleFrame(
  rgba: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): Promise<void> {
  if (!detector) return
  const startedAt = performance.now()
  const imageData = new ImageData(rgba, width, height)
  const poses = await detector.estimatePoses(imageData, {
    flipHorizontal: false,
    maxPoses,
  })
  self.postMessage({
    type: 'poses',
    poses,
    width,
    height,
    inferenceMs: performance.now() - startedAt,
  })
}

self.onmessage = async (e: MessageEvent<MainToWorkerMessage>) => {
  const msg = e.data
  if (msg.type === 'init') {
    try {
      maxPoses = msg.maxPoses ?? 1
      enableSmoothing = msg.enableSmoothing ?? false
      modelTypeOption = msg.modelType ?? 'lite'
      await loadModel()
      self.postMessage({ type: 'ready' })
    } catch (err) {
      self.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      })
    }
    return
  }
  if (msg.type === 'frame') {
    try {
      await handleFrame(msg.rgba, msg.width, msg.height)
    } catch (err) {
      // Report instead of dying silently: the bridge clears its busy flag on
      // 'frame-error', so one bad frame cannot wedge tracking forever.
      self.postMessage({
        type: 'frame-error',
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }
}
