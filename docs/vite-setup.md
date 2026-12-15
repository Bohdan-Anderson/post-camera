# Vite setup

Example of using `pose-camera` in a Vite project. Inference runs on the main
thread, so there is no worker file to copy and no URL to configure — install
the package and its peers, then call the API.

## 1. Install

```bash
npm install pose-camera @tensorflow-models/pose-detection @tensorflow/tfjs-core @tensorflow/tfjs-backend-webgl
```

## 2. Example

**index.html**

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Pose Camera</title>
  </head>
  <body>
    <video id="camera" autoplay playsinline muted width="640" height="480"></video>
    <pre id="status">Initializing…</pre>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

**src/main.ts**

```ts
import { createPoseCamera } from 'pose-camera'

const video = document.getElementById('camera') as HTMLVideoElement
const statusEl = document.getElementById('status')!

const camera = createPoseCamera()
camera.setVideoElement(video)

camera.onStatusChange((status) => {
  statusEl.textContent = JSON.stringify(status, null, 2)
})

camera.onFrame((users, options) => {
  if (users.length > 0) {
    const { pose } = users[0]
    const nose = pose.keypoints.find((k) => k.name === 'nose')
    if (nose) statusEl.textContent = `Nose: ${nose.x.toFixed(0)}, ${nose.y.toFixed(0)}`
  }
})

async function main() {
  await camera.init()
  const cameras = await camera.getAvailableCameras()
  if (cameras.length === 0) {
    statusEl.textContent = 'No cameras found'
    return
  }
  await camera.selectCamera(cameras[0].deviceId)
  camera.startTracking()
}

main().catch((err) => {
  statusEl.textContent = `Error: ${err.message}`
})
```

Run with `npm run dev`.

## 3. Vue / React

Same idea: install deps, then call `createPoseCamera()`, `setVideoElement()`,
`init()`, `selectCamera()`, `startTracking()` (e.g. in `onMounted` /
`useEffect`). Call `dispose()` in `onBeforeUnmount` / cleanup.
