import { lstat, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { GitRepository } from '../../shared/git'
import { fingerprint, gitText, workPath } from './process'

// An unmerged entry can keep the same porcelain status while the user is
// resolving it. Check the actual bytes too. If the result cannot be verified,
// leave aborting to the user in a terminal.
export async function mergeFingerprint(state: GitRepository, target: string) {
  const { root, head, changes, operation } = state
  if (operation !== 'MERGE_HEAD' || changes.length > 256) return
  const rev = (ref: string) => gitText(root, ['rev-parse', '--verify', '-q', ref], { allow: [1] })
  const [merged, original, stash, meta] = await Promise.all([
    rev('MERGE_HEAD'), rev('ORIG_HEAD'), rev('MERGE_AUTOSTASH'),
    gitText(root, ['rev-parse', '--git-path', 'MERGE_HEAD', '--git-path', 'MERGE_MSG']),
  ])
  if (target !== merged || original !== head || stash) return
  const entries = [state.version, merged, original]
  // An external abort followed by the same merge can recreate identical
  // conflicts. Bind this permission to the original in-progress merge.
  for (const name of meta.split('\n')) {
    const info = await lstat(resolve(root, name))
    if (!info.isFile()) return
    entries.push(String(info.ino), String(info.birthtimeMs), String(info.mtimeMs), String(info.size))
  }
  let remaining = 32 * 1024 * 1024
  for (const row of changes) {
    if (row.submodule || row.work === '?' || (!row.conflict && row.work)) return
    for (const path of row.from ? [row.from, row.path] : [row.path]) {
      const file = await workPath(root, path)
      const info = await lstat(file).catch(e => {
        if (e.code === 'ENOENT') return null
        throw e
      })
      if (!info) {
        entries.push(path, 'missing')
        continue
      }
      if (!info.isFile() || info.nlink !== 1 || info.size > remaining) return
      remaining -= info.size
      entries.push(path, fingerprint(String(info.mode), await readFile(file)))
    }
  }
  return fingerprint(...entries)
}
