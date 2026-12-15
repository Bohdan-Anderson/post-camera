import { setStatus } from '../state/store.js'
import { initDetector } from './bridge.js'
import type { InitOptions } from '../types/api.js'

/**
 * Resolve worker script URL. Use options.workerUrl if provided; otherwise default relative to main script (ESM only; CJS must pass workerUrl).
 */
export function getWorkerUrl(options?: InitOptions): string | undefined {
  if (options?.workerUrl) return options.workerUrl
  if (typeof import.meta !== 'undefined' && import.meta.url) {
    return new URL('pose-camera-worker.js', import.meta.url).href
  }
  return undefined
}

export async function loadModel(options?: InitOptions): Promise<void> {
  setStatus({ modelStatus: 'loading', error: null })
  const execution = options?.execution ?? 'main'
  const url = execution === 'worker' ? getWorkerUrl(options) : undefined
  if (execution === 'worker' && !url) {
    const msg =
      'workerUrl is required for worker execution when using CommonJS. Pass init({ workerUrl }) or use ESM; see README.'
    setStatus({ modelStatus: 'error', error: msg })
    throw new Error(msg)
  }
  try {
    const modelType = options?.modelType ?? 'lite'
    await initDetector(url, {
      execution,
      maxPoses: options?.maxPoses ?? 1,
      enableSmoothing: options?.enableSmoothing ?? false,
      modelType,
      // Lightning consumes 192x192, Thunder 256x256; capture a little above
      // that so downscaling in the model still has clean edges to work with.
      captureMaxDimension:
        options?.captureMaxDimension ?? (modelType === 'full' ? 384 : 256),
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load model'
    setStatus({ modelStatus: 'error', error: msg })
    throw err
  }
}
