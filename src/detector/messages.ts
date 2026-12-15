import type { Pose } from '@tensorflow-models/pose-detection'

export type WorkerOutMessage =
  | { type: 'ready' }
  | { type: 'error'; message?: string }
  | { type: 'frame-error'; message?: string }
  | {
      type: 'poses'
      poses: Pose[]
      /** Capture dimensions the keypoints are expressed in. */
      width: number
      height: number
      /** Duration of estimatePoses in the worker (its clock differs from main). */
      inferenceMs: number
    }

export type MainToWorkerMessage =
  | { type: 'init'; maxPoses?: number; enableSmoothing?: boolean; modelType?: 'lite' | 'full' }
  | {
      type: 'frame'
      /** RGBA pixels, transferred. Wrapped in ImageData as-is in the worker. */
      rgba: Uint8ClampedArray<ArrayBuffer>
      width: number
      height: number
    }
