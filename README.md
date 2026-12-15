# pose-camera

Plug-and-play camera and pose detection for the browser. MoveNet inference runs on the **main thread**, directly against the video element — measured dramatically fresher than a worker pipeline in play (see Why no worker below). No worker file, no copy step, no URL to configure.

## Install

```bash
npm install pose-camera @tensorflow-models/pose-detection @tensorflow/tfjs-core @tensorflow/tfjs-backend-webgl
```

Peer dependencies: `@tensorflow-models/pose-detection`, `@tensorflow/tfjs-core`, `@tensorflow/tfjs-backend-webgl`.

## Usage

```js
import { createPoseCamera } from 'pose-camera'

const camera = createPoseCamera()

// Optional: set which <video> shows the camera
camera.setVideoElement(document.querySelector('video'))

// Callbacks
camera.onFrame((users, options) => {
  console.log(users.length, 'user(s)', options.width, options.height)
  // options also carries timing: capturedAt, poseAgeMs, inferenceMs,
  // skippedFrames
})
camera.onStatusChange((status) => {
  console.log('status', status.cameraReady, status.tracking, status.modelStatus)
})

// Optional: enable face snapshots (128×128 crops every few seconds)
await camera.init({
  faceSnapshots: { enabled: true, intervalMs: 2000 },
})
const cameras = await camera.getAvailableCameras()
if (cameras.length) {
  await camera.selectCamera(cameras[0].deviceId)
  camera.startTracking()
}

// Or one-shot
await camera.start()
```

## How it works

Camera, video element, callbacks, and MoveNet inference all run on the main
thread. `estimatePoses(video)` lets TFJS upload the frame straight to a WebGL
texture — no `getImageData` readback, no pixel conversion, no transfer.
Inference does occupy the main thread while it runs, but the pose that comes
back is far fresher, which is what players feel.

### Why no worker (unreleased)

This library used to run inference in a Web Worker. A/B measured with a
hold-to-capture whack-a-mole diagnostic (2026-12-14), main-thread inference
was, in the player's words, "night and day" versus the worker pipelines. The
worker hop — capture, `getImageData` readback, pixel conversion, transfer,
serialisation — costs more freshness than main-thread inference costs
responsiveness, because MoveNet is small and GPU-backed: the worker was
solving a problem that wasn't an issue. So the worker is gone entirely. If a
future game ever janks from main-thread inference, the right fix is a worker
that owns the camera track via `MediaStreamTrackProcessor`/`VideoFrame`
(frame handles, not pixels), not a return to pixel postMessage.

Capture is driven by `requestVideoFrameCallback` where available (new camera
frames, not display frames), with latest-frame-wins dropping while inference
is busy. Every `onFrame` options object carries `capturedAt`, `receivedAt`,
`inferenceMs`, `poseAgeMs`, and `skippedFrames`, so a game can measure
tracking latency and extrapolate poses by their age.

## API

- **status**: `{ cameraReady, tracking, trackedUserCount, modelStatus, mediaPermission, error }`
- **setVideoElement(element)**: Set the `<video>` that shows the camera feed.
- **onFrame(cb)**, **onStatusChange(cb)**: Subscribe; return unsubscribe.
- **onFaceUpdate(cb)**: Subscribe to face snapshots (when `faceSnapshots.enabled`). Callback receives `FaceSnapshot[]` (128×128 face crops); return unsubscribe.
- **setFaceSnapshotOptions(options)**: Enable/disable face snapshots at runtime; options: `{ enabled, intervalMs? }`.
- **init(options?)**: Load model. Options: `maxPoses`, `faceSnapshots` (`{ enabled, intervalMs? }`), `enableSmoothing` (default `false`), `modelType` (`'lite'` | `'full'`, default `'lite'`).
- **getAvailableCameras()**: List video input devices.
- **selectCamera(deviceId, constraints?)**: Start stream and attach to video element.
- **selectVideoFile(source)**: Use a looped video file (`File` or URL) instead of the camera; same status and tracking flow as `selectCamera`.
- **startTracking()** / **stopTracking()**: Start or stop the detection loop.
- **dispose()**: Stop tracking, stop camera, reset state.
- **start(options?)**: Init, optionally select camera (or `videoSource` for debug), then start tracking.
- **utils**: `getRelativeToShoulders(pose, options)` (center + all keypoints relative to center + body height), `getAvailableMedia()`, `getMediaPermission()`, `avgBetween`, `distanceBetween`.

## Documentation

- **[Quick start](docs/quick-start.md)** — Get running in a few steps.
- **[Vite setup](docs/vite-setup.md)** — Example Vite project.
- **[API reference](docs/api.md)** — Full method and option details.
- **[Types guide](docs/types.md)** — TypeScript types and usage.

## Types

TypeScript types are exported: `PoseCameraAPI`, `Status`, `FrameOptions`, `UserFrame`, `InitOptions`, `StartOptions`, `FaceSnapshotOptions`, `FaceSnapshot`, `Pose` (from pose-detection), `DetectorModelType`.

## Global

In the browser, `window.PoseCamera` is set to the factory: `window.PoseCamera()` returns a new API instance.
