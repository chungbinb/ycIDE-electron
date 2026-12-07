import { statSync } from 'node:fs'
import { extname, isAbsolute, resolve } from 'node:path'

export const YCIDE_FILE_EXTENSIONS = ['.epp', '.eyc', '.ecc', '.efw', '.egv', '.ecs', '.edt', '.ell', '.erc']

export function fileOpenArguments(args: string[], cwd: string): string[] {
  return args
    .filter(arg => !arg.startsWith('-') && YCIDE_FILE_EXTENSIONS.includes(extname(arg).toLowerCase()))
    .map(arg => resolve(cwd, arg))
}

export function collectOpenFiles(values: unknown, allowOtherFileTypes = false): string[] {
  if (!Array.isArray(values)) return []
  const paths = new Map<string, string>()
  for (const value of values) {
    if (typeof value !== 'string' || value.includes('\0') || !isAbsolute(value)) continue
    const path = resolve(value)
    if (!allowOtherFileTypes && !YCIDE_FILE_EXTENSIONS.includes(extname(path).toLowerCase())) continue
    try {
      if (!statSync(path, { throwIfNoEntry: false })?.isFile()) continue
    } catch {
      continue
    }
    const key = process.platform === 'win32' ? path.toLowerCase() : path
    paths.set(key, path)
  }
  return [...paths.values()]
}
