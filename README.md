# pose-camera

Plug-and-play camera and pose detection for the browser. Inference runs on the **main thread** by default — measured dramatically fresher than the worker pipeline in play (see Capture pipeline below); a Web Worker mode remains available.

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
  // options also carries timing: capturedAt, poseAgeMs, captureMs,
  // inferenceMs, captureWidth/Height, skippedFrames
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

- **Main thread (default)**: Camera, video element, callbacks, and MoveNet inference directly against the video element. TFJS uploads the frame to a WebGL texture — no readback, conversion, or transfer.
- **Web Worker (`execution: 'worker'`)**: TensorFlow and the pose model run in a dedicated worker; frames are captured, downscaled, and transferred. Keeps inference off the main thread at the cost of pose freshness. The **API you use is the same** either way.

### Capture pipeline (unreleased)

A/B measured with a hold-to-capture whack-a-mole diagnostic (2026-12-14):
main-thread inference was, in the player's words, "night and day" versus the
worker pipelines. The worker hop — capture, `getImageData` readback, pixel
conversion, transfer, serialisation — costs more freshness than main-thread
inference costs responsiveness. Hence `execution: 'main'` is the default;
pass `execution: 'worker'` to opt back in.

Frames are downscaled before readback (longest side 256px for `lite`, 384px for
`full`; override with `captureMaxDimension`, or `0` for native size) because
MoveNet consumes 192×192 / 256×256 — native-resolution capture only burned
main-thread time in `drawImage`/`getImageData` and worker time rebuilding
pixels the model discards. The RGBA buffer is transferred as-is and wrapped in
`ImageData` in the worker; there is no per-pixel conversion loop on either
side. Keypoints are scaled back to source-video coordinates, so `onFrame`
consumers see no change.

Capture is driven by `requestVideoFrameCallback` where available (new camera
frames, not display frames), with latest-frame-wins dropping while the worker
is busy — no half-framerate mode. Every `onFrame` options object carries
`capturedAt`, `receivedAt`, `captureMs`, `inferenceMs`, `poseAgeMs`,
`captureWidth/Height`, and `skippedFrames`, so a game can measure tracking
latency and extrapolate poses by their age.

The worker script is loaded from `pose-camera-worker.js` next to the main script. With a **bundler** (Vite, Webpack, etc.), you may need to pass the worker URL so it resolves correctly:

```js
await camera.init({
  workerUrl: new URL('pose-camera/dist/pose-camera-worker.js', import.meta.url).href
})
```

Or configure your bundler to expose the worker (e.g. Vite’s `?worker` or copying `node_modules/pose-camera/dist/pose-camera-worker.js` into your build).

## API

- **status**: `{ cameraReady, tracking, trackedUserCount, modelStatus, mediaPermission, error }`
- **setVideoElement(element)**: Set the `<video>` that shows the camera feed.
- **onFrame(cb)**, **onStatusChange(cb)**: Subscribe; return unsubscribe.
- **onFaceUpdate(cb)**: Subscribe to face snapshots (when `faceSnapshots.enabled`). Callback receives `FaceSnapshot[]` (128×128 face crops); return unsubscribe.
- **setFaceSnapshotOptions(options)**: Enable/disable face snapshots at runtime; options: `{ enabled, intervalMs? }`.
- **init(options?)**: Load model. Options: `maxPoses`, `workerUrl`, `faceSnapshots` (`{ enabled, intervalMs? }`), `enableSmoothing` (default `false`), `modelType` (`'lite'` | `'full'`, default `'lite'`), `captureMaxDimension` (worker mode; default 256 lite / 384 full, `0` = native), `execution` (`'main'` default, or `'worker'`).
- **getAvailableCameras()**: List video input devices.
- **selectCamera(deviceId, constraints?)**: Start stream and attach to video element.
- **selectVideoFile(source)**: Use a looped video file (`File` or URL) instead of the camera; same status and tracking flow as `selectCamera`.
- **startTracking()** / **stopTracking()**: Start or stop the detection loop.
- **dispose()**: Stop tracking, stop camera, reset state.
- **start(options?)**: Init, optionally select camera (or `videoSource` for debug), then start tracking.
- **utils**: `getRelativeToShoulders(pose, options)` (center + all keypoints relative to center + body height), `getAvailableMedia()`, `getMediaPermission()`, `avgBetween`, `distanceBetween`.

## Documentation

- **[Quick start](docs/quick-start.md)** — Get running in a few steps.
- **[Vite setup](docs/vite-setup.md)** — Example Vite project and worker URL options.
- **[API reference](docs/api.md)** — Full method and option details.
- **[Types guide](docs/types.md)** — TypeScript types and usage.

## Types

TypeScript types are exported: `PoseCameraAPI`, `Status`, `FrameOptions`, `UserFrame`, `InitOptions`, `StartOptions`, `FaceSnapshotOptions`, `FaceSnapshot`, `Pose` (from pose-detection), `DetectorModelType`.

## Global

In the browser, `window.PoseCamera` is set to the factory: `window.PoseCamera()` returns a new API instance.
