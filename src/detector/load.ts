import { setStatus } from '../state/store.js'
import { initDetector } from './bridge.js'
import type { InitOptions } from '../types/api.js'

export async function loadModel(options?: InitOptions): Promise<void> {
  setStatus({ modelStatus: 'loading', error: null })
  try {
    await initDetector({
      maxPoses: options?.maxPoses ?? 1,
      enableSmoothing: options?.enableSmoothing ?? false,
      modelType: options?.modelType ?? 'lite',
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load model'
    setStatus({ modelStatus: 'error', error: msg })
    throw err
  }
}
