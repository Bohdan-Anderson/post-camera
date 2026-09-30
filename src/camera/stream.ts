import { getVideoElement } from './element.js'

let stream: MediaStream | null = null
let currentSourceType: 'camera' | 'file' | null = null
/** Blob URL created from a File; revoked on stopStream. */
let fileObjectUrl: string | null = null

export function getStream(): MediaStream | null {
  return stream
}

export function setStream(s: MediaStream | null): void {
  stream = s
}

/**
 * Whether a camera or file video source is active and usable for frame capture.
 */
export function isStreamActive(): boolean {
  if (currentSourceType === 'file') {
    const el = getVideoElement()
    return (
      el != null &&
      !el.paused &&
      !el.ended &&
      el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
    )
  }
  return stream !== null && stream.active
}

function revokeFileObjectUrl(): void {
  if (fileObjectUrl) {
    URL.revokeObjectURL(fileObjectUrl)
    fileObjectUrl = null
  }
}

function clearFileVideoElement(el: HTMLVideoElement): void {
  el.pause()
  el.removeAttribute('src')
  el.load()
}

export function stopStream(): void {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop())
    stream = null
  }
  revokeFileObjectUrl()
  const el = getVideoElement()
  if (el) {
    if (currentSourceType === 'file') {
      clearFileVideoElement(el)
    }
    el.srcObject = null
    if (currentSourceType !== 'file') {
      el.pause()
    }
  }
  currentSourceType = null
}

/**
 * Wait until the video element has loaded enough data to read dimensions.
 */
function waitForVideoLoaded(el: HTMLVideoElement): Promise<void> {
  if (el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const onReady = (): void => {
      cleanup()
      resolve()
    }
    const onError = (): void => {
      cleanup()
      reject(new Error('Failed to load video file'))
    }
    const cleanup = (): void => {
      el.removeEventListener('loadeddata', onReady)
      el.removeEventListener('error', onError)
    }
    el.addEventListener('loadeddata', onReady)
    el.addEventListener('error', onError)
  })
}

export async function startStream(
  deviceId: string,
  constraints?: MediaTrackConstraints,
): Promise<void> {
  stopStream()
  const opts: MediaStreamConstraints = {
    video: constraints
      ? { deviceId: { exact: deviceId }, ...constraints }
      : { deviceId: { exact: deviceId } },
  }
  const s = await navigator.mediaDevices.getUserMedia(opts)
  setStream(s)
  currentSourceType = 'camera'
  const el = getVideoElement()
  if (el) {
    el.srcObject = s
    el.play()
  }
}

/**
 * Play a local video file or URL on the bound video element (looped, muted).
 * Behaves like a camera feed for pose detection.
 */
export async function startVideoFileStream(source: File | string): Promise<void> {
  stopStream()
  const el = getVideoElement()
  if (!el) {
    throw new Error('Call setVideoElement() with a <video> element before selectVideoFile()')
  }

  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  if (typeof source !== 'string') {
    fileObjectUrl = url
  }

  el.srcObject = null
  el.crossOrigin = 'anonymous'
  el.loop = true
  el.muted = true
  el.playsInline = true
  el.src = url

  try {
    await waitForVideoLoaded(el)
    await el.play()
  } catch (err) {
    stopStream()
    throw err
  }

  currentSourceType = 'file'

  const captureStream = (
    el as HTMLVideoElement & { captureStream?: () => MediaStream }
  ).captureStream
  if (typeof captureStream === 'function') {
    setStream(captureStream.call(el))
  }
}
