import { loadModel } from './load.js'
import { startTracking, stopTracking } from './loop.js'
import {
  addFrameCallback,
  disposeDetector,
  isDetectorReady,
} from './bridge.js'

export async function init(options?: import('../types/api.js').InitOptions): Promise<void> {
  await loadModel(options)
}

export { startTracking, stopTracking }

export function dispose(): void {
  disposeDetector()
}

export function getDetectorReady(): boolean {
  return isDetectorReady()
}

export { addFrameCallback }
