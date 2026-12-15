import type { Pose } from '@tensorflow-models/pose-detection'
import type { Status } from './status.js'

/**
 * Frame dimensions and timing passed with each pose callback.
 *
 * `width`/`height` are the source video dimensions, and keypoint coordinates are
 * scaled back into that space, regardless of the (smaller) capture size actually
 * sent to the model. All timestamps are `performance.now()` on the main thread,
 * so games can compute pose age and extrapolate: `performance.now() - capturedAt`.
 */
export interface FrameOptions {
  width: number
  height: number
  /** When the video frame that produced these poses was captured. */
  capturedAt?: number
  /** When the poses arrived back on the main thread. */
  receivedAt?: number
  /** Main-thread time spent capturing/downscaling/reading back the frame. */
  captureMs?: number
  /** Worker time spent in estimatePoses (duration only; worker clock differs). */
  inferenceMs?: number
  /** Capture start -> poses received. How old this pose is when you get it. */
  poseAgeMs?: number
  /** Size actually sent to the model, after downscaling. */
  captureWidth?: number
  captureHeight?: number
  /** Video frames skipped (worker still busy) since the previous pose. */
  skippedFrames?: number
}

/**
 * One user's pose plus optional index/id.
 */
export interface UserFrame {
  pose: Pose
  index: number
}

/**
 * Options for face snapshots (crop from video using pose keypoints, resized to 128×128).
 */
export interface FaceSnapshotOptions {
  /** Enable periodic face snapshots. Default false. */
  enabled: boolean
  /** Interval between snapshots in milliseconds. Default 2000. */
  intervalMs?: number
}

/**
 * A single face snapshot: 128×128 image for one detected user.
 */
export interface FaceSnapshot {
  /** Index of the user in the current frame (matches UserFrame.index). */
  userIndex: number
  /** 128×128 RGBA image data. */
  imageData: ImageData
  /** Data URL suitable for `<img src="...">` (e.g. image/png). */
  dataURL: string
}

/**
 * MoveNet model variant: lite (faster) or full (more accurate).
 */
export type DetectorModelType = 'lite' | 'full'

/**
 * Where inference runs. 'main' (default) runs MoveNet on the main thread
 * directly against the video element — no frame readback or worker transfer,
 * which measured dramatically fresher in play. 'worker' keeps inference off
 * the main thread at the cost of capture/readback/transfer latency.
 */
export type DetectorExecution = 'main' | 'worker'

/**
 * Options for init() – model and worker.
 */
export interface InitOptions {
  maxPoses?: number
  /** URL to the worker script. If not set, uses default relative to main script. */
  workerUrl?: string
  /** Enable and configure face snapshots from the video feed. */
  faceSnapshots?: FaceSnapshotOptions
  /** Enable landmark smoothing (adds some lag for stability). Default false. */
  enableSmoothing?: boolean
  /** MoveNet model: 'lite' (faster) or 'full' (more accurate). Default 'lite'. */
  modelType?: DetectorModelType
  /**
   * Longest side (px) of the frame sent to the model. Capture is downscaled to
   * fit before readback — MoveNet Lightning consumes 192×192 and Thunder
   * 256×256, so sending native camera resolution only burns main-thread time
   * in drawImage/getImageData and worker time rebuilding pixels the model
   * discards. Keypoints are scaled back to source-video coordinates.
   * Default: 256 for 'lite', 384 for 'full'. Set 0 to capture at native size.
   */
  captureMaxDimension?: number
  /**
   * Where inference runs. Default 'main'. 'worker' requires workerUrl
   * (or ESM, where it defaults relative to the main script).
   */
  execution?: DetectorExecution
}

/**
 * Options for start() – convenience flow.
 */
export interface StartOptions extends InitOptions {
  deviceId?: string
  constraints?: MediaTrackConstraints
  /** Local video file or URL; skips camera enumeration and permission prompt in start(). */
  videoSource?: File | string
}

/**
 * Public API of the pose camera instance.
 */
export interface PoseCameraAPI {
  get status(): Status
  setVideoElement(element: HTMLVideoElement | null): void
  onFrame(cb: (users: UserFrame[], options: FrameOptions) => void): () => void
  /** Subscribe to live face snapshots (when faceSnapshots.enabled). Unsubscribe by calling the returned function. */
  onFaceUpdate(cb: (faces: FaceSnapshot[]) => void): () => void
  /** Enable or disable face snapshots at runtime; optionally set intervalMs. */
  setFaceSnapshotOptions(options: FaceSnapshotOptions): void
  onStatusChange(cb: (status: Status) => void): () => void
  init(options?: InitOptions): Promise<void>
  getAvailableCameras(): Promise<MediaDeviceInfo[]>
  selectCamera(deviceId: string, constraints?: MediaTrackConstraints): Promise<void>
  /** Use a looped video file or URL instead of the camera (same workflow as selectCamera). */
  selectVideoFile(source: File | string): Promise<void>
  startTracking(): void
  stopTracking(): void
  dispose(): void
  start(options?: StartOptions): Promise<void>
  readonly utils: PoseCameraUtils
}

/**
 * Utility functions exposed on the API.
 */
export interface PoseCameraUtils {
  getRelativeToShoulders(
    pose: Pose,
    options: FrameOptions,
  ): RelativeShoulderResult
  getAvailableMedia(): Promise<MediaDeviceInfo[]>
  getMediaPermission(): Promise<Status['mediaPermission']>
  avgBetween(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number }
  distanceBetween(
    a: { x: number; y: number },
    b: { x: number; y: number },
    options: FrameOptions,
  ): number
}

/**
 * One keypoint with x,y relative to shoulder center (normalized by frame size).
 */
export interface RelativeKeypoint {
  x: number
  y: number
  score: number
  name?: string
}

/**
 * Result of getRelativeToShoulders – center (canvas-relative), all keypoints relative to center, body height.
 */
export interface RelativeShoulderResult {
  /** Shoulder center in canvas-relative coords (0–1). */
  center: { x: number; y: number }
  /** Same structure as Pose.keypoints; x,y are relative to center (normalized by frame width/height). */
  keypoints: RelativeKeypoint[]
  /** Distance from shoulder center to hip center as fraction of frame size. */
  bodyHeight: number | null
}

export type { Pose }
export type { Status }
