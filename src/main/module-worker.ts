import { parentPort, workerData } from 'node:worker_threads'
import { inspectModule } from './modules'

try {
  const { path, bytes } = workerData
  parentPort!.postMessage({ info: inspectModule(path, Buffer.from(bytes), true).info })
} catch (error) {
  parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) })
}
