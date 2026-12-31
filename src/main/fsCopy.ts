import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

type CopyOptions = {
  recursive?: boolean
  filter?: (source: string, destination: string) => boolean
}

export function copyTreeSync(source: string, destination: string, options: CopyOptions = {}) {
  const copyEntry = (from: string, to: string) => {
    if (options.filter && !options.filter(from, to)) return
    const stats = statSync(from)
    if (stats.isDirectory()) {
      mkdirSync(to, { recursive: true })
      for (const entry of readdirSync(from)) copyEntry(join(from, entry), join(to, entry))
      return
    }
    if (stats.isFile()) {
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(from, to)
    }
  }
  copyEntry(source, destination)
}
