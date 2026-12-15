/**
 * Main-thread detector.
 *
 * Measured against the worker pipeline in the whack-a-mole diagnostic
 * (2026-12-14), running MoveNet on the main thread was "night and day"
 * faster-feeling: estimatePoses(video) lets TFJS upload the video frame
 * straight to a WebGL texture, with no getImageData readback, no pixel
 * conversion, and no worker transfer/serialisation in between. Inference
 * does block the main thread while it runs, but the pose that comes back is
 * far fresher, which is what players feel.
 *
 * Loaded via dynamic import so worker-mode consumers don't pull TFJS into
 * their main bundle.
 */
import '@tensorflow/tfjs-backend-webgl'
import * as tf from '@tensorflow/tfjs-core'
import * as poseDetection from '@tensorflow-models/pose-detection'

export interface MainDetectorOptions {
  maxPoses: number
  enableSmoothing: boolean
  modelType: 'lite' | 'full'
}

export async function createMainDetector(
  options: MainDetectorOptions,
): Promise<poseDetection.PoseDetector> {
  await tf.setBackend('webgl')
  await tf.ready()
  const modelType: poseDetection.MoveNetModelConfig['modelType'] =
    options.modelType === 'full'
      ? poseDetection.movenet.modelType.SINGLEPOSE_THUNDER
      : poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING
  return poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
    modelType,
    enableSmoothing: options.enableSmoothing,
    enableTracking: true,
  })
}
