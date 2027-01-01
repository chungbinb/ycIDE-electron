import { randomUUID } from 'node:crypto'
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { acceptBlocks, resolveRegions, reviewChanges } from '../../shared/changeReview'
import type { GitAction, GitOutcome, GitRepository } from '../../shared/git'
import { diskDocument, encode, findChange, snapshot } from './preview'
import { gitText, runGit, workPath } from './process'
import { checkId } from './repository'

export interface Undo {
  path: string
  head: string
  before: Buffer
  after: Buffer
}

async function replaceFile(root: string, path: string, before: Buffer, after: Buffer) {
  const target = await workPath(root, path)
  const stat = await lstat(target)
  if (!stat.isFile() || stat.nlink !== 1 || !(stat.mode & 0o222)) throw Error('无法替换只读、链接或特殊文件。')
  const temp = join(dirname(target), '.ycide-' + randomUUID() + '.tmp')
  await writeFile(temp, after, { flag: 'wx', mode: stat.mode })
  try {
    if (!(await readFile(await workPath(root, path))).equals(before)) throw Error('磁盘内容已更改，请重新比较。')
    await rename(temp, target)
  } finally {
    await unlink(temp).catch(() => {})
  }
}

type FileAction = Extract<GitAction, { path: string }>
const markers = /^(?:<{7,}|={7,}|>{7,}|\|{7,})(?:\s|$)/m

export async function fileAction(state: GitRepository, action: FileAction,
  undo: Undo | undefined, setUndo: (value?: Undo) => void, guard: (paths: string[]) => Promise<void>): Promise<GitOutcome> {
  const { root, head } = state
  const { kind, path } = action
  const reload = { path }
  if (kind === 'undo') {
    if (!undo || undo.head !== head || undo.path !== path) throw Error('已没有可撤销的还原或冲突写入。')
    await guard([path])
    await replaceFile(root, path, undo.after, undo.before)
    setUndo()
    return { message: '已撤销上次写入。', reload }
  }
  const row = findChange(state.changes, path)
  if (kind === 'stage' || kind === 'resolved') {
    if (kind === 'resolved' ? !row.conflict : !row.work || row.conflict) throw Error('请刷新后按当前状态操作。')
    const target = await workPath(root, path)
    const info = await lstat(target).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (info && !info.isFile()) throw Error('无法暂存非普通文件。')
    if (!info && kind === 'stage' && row.work !== 'D') throw Error('文件已删除，请刷新。')
    await guard([path])
    if (kind === 'resolved' && info && markers.test((await diskDocument(root, path)).text)) {
      throw Error('仍有冲突标记，请先处理全部冲突并保存。')
    }
    await runGit(root, ['add', '-A', '--', path])
    if (undo?.path === path) setUndo()
    return { message: kind === 'stage' ? '已暂存文件。' : '已标记解决并暂存，请检查后提交。' }
  }
  if (kind === 'unstage') {
    if (row.conflict || !row.index) throw Error('当前文件没有可取消的暂存。')
    const paths = row.from && row.index === 'R' ? [path, row.from] : [path]
    for (const name of paths) await workPath(root, name)
    await guard([])
    if (head) await runGit(root, ['restore', '--staged', '--source=' + head, '--', ...paths])
    else await runGit(root, ['update-index', '--force-remove', '--', ...paths])
    return { message: '已取消暂存，磁盘文件保持不变。' }
  }
  if (!('token' in action)) throw Error('无效文件操作。')
  const view = kind === 'resolve' ? 'conflict' : kind === 'unstageParts' ? 'index' : 'work'
  const { a, b, disk, preview } = await snapshot(state, { path, view })
  if (preview.token !== action.token) throw Error('预览后文件已变化，请重新比较。')
  if (kind === 'resolve') {
    if (!disk || !Array.isArray(action.choices)) throw Error('请手动解决此文件的冲突。')
    const text = resolveRegions(disk.text, action.choices)
    if (markers.test(text)) throw Error('结果中仍有冲突标记。')
    if (/\.efw$/i.test(path)) JSON.parse(text)
    const after = encode(disk, text)
    await guard([path])
    await replaceFile(root, path, disk.raw, after)
    setUndo({ path, head, before: disk.raw, after })
    return { message: '已写入工作区。检查后请标记已解决。', reload }
  }
  if (!preview.partial || !Array.isArray(action.selected) || !action.selected.length) throw Error('不支持分块操作。')
  const review = reviewChanges(path, a.text, b.text)
  if (review.collapsed || action.count !== review.blocks.length) throw Error('差异块已变化，请重新打开。')
  const text = acceptBlocks(review, action.selected, kind !== 'stageParts', kind === 'restoreParts')
  if (/\.efw$/i.test(path)) {
    try { JSON.parse(text) } catch { throw Error('选中部分会产生无效的窗口 JSON，请一起选择相关改动。') }
  }
  if (kind === 'restoreParts') {
    const after = encode(b, text)
    await guard([path])
    await replaceFile(root, path, b.raw, after)
    setUndo({ path, head, before: b.raw, after })
    return { message: '已还原所选更改，可在源代码管理中撤销。', reload }
  }
  if (kind !== 'stageParts' && kind !== 'unstageParts') throw Error('无效差异操作。')
  const target = kind === 'stageParts' ? a : b
  const input = encode(target, text)
  // Write only the index. Never use a temporary checkout over the user's edits.
  // Let Git apply the path's EOL policy on the way into the index, even
  // when the old blob contained no newline to use as a reference.
  const clean = kind === 'stageParts' ? ['--path=' + path] : []
  const oid = checkId(await gitText(root, ['hash-object', '-w', ...clean, '--stdin'], { input }))
  await guard(kind === 'stageParts' ? [path] : [])
  if ((await snapshot(state, { path, view })).preview.token !== preview.token) throw Error('内容已变化，请重新比较。')
  await runGit(root, ['update-index', '--cacheinfo', target.mode, oid, path])
  return { message: kind === 'stageParts' ? '已暂存所选差异。' : '已取消暂存所选差异。' }
}
