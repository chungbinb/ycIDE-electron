import { lstat, readFile } from 'node:fs/promises'
import iconv from 'iconv-lite'
import type { GitChange, GitPreview, GitRepository, GitRevision } from '../../shared/git'
import { checkId, commitFiles } from './repository'
import { fingerprint, gitText, runGit, safePath, workPath } from './process'

const MAX_BYTES = 1024 * 1024
const tooLarge = '文件超过 1 MiB，请在外部查看。'
const unsupported = '仅支持普通文件的文本比较。'

interface Document {
  mode: string
  raw: Buffer
  text: string
  encoding: string
  bom: Buffer
}

function document(mode: string, raw: Buffer): Document {
  if (raw.length > MAX_BYTES) throw Error(tooLarge)
  const sig = raw.subarray(0, 3).toString('hex')
  const n = sig === 'efbbbf' ? 3 : /^(fffe|feff)/.test(sig) ? 2 : 0
  const bom = raw.subarray(0, n)
  const payload = raw.subarray(n)
  const encodings = n === 2 ? [sig.startsWith('ff') ? 'utf16le' : 'utf16be'] : n ? ['utf8'] : ['utf8', 'gb18030']
  for (const encoding of encodings) {
    const text = iconv.decode(payload, encoding, { stripBOM: false })
    if (!/[\0-\x08\x0b\x0e-\x1f]/.test(text) && iconv.encode(text, encoding).equals(payload)) {
      return { mode, raw, text, encoding, bom }
    }
  }
  throw Error('二进制文件或无法无损解码的文本，仅支持整文件暂存。')
}

export function encode(doc: Document, text: string) {
  const raw = iconv.encode(text, doc.encoding)
  if (iconv.decode(raw, doc.encoding, { stripBOM: false }) !== text) throw Error('目标编码无法无损保存选中内容。')
  return Buffer.concat([doc.bom, raw])
}

export async function diskDocument(root: string, path: string) {
  const file = await workPath(root, path)
  const info = await lstat(file)
  if (!info.isFile()) throw Error(unsupported)
  if (info.size > MAX_BYTES) throw Error(tooLarge)
  return document(info.mode & 0o111 ? '100755' : '100644', await readFile(file))
}

async function gitDocument(root: string, path: string, commit?: string, stage = 0) {
  const raw = commit
    ? await gitText(root, ['ls-tree', '-z', checkId(commit), '--', safePath(path)])
    : await gitText(root, ['ls-files', '--stage', '-z', '--', safePath(path)])
  for (const line of raw.split('\0')) {
    const tab = line.indexOf('\t')
    if (tab < 0 || line.slice(tab + 1) !== path) continue
    const [mode, middle, last] = line.slice(0, tab).split(' ')
    if (!commit && Number(last) !== stage) continue
    if (!/^100(644|755)$/.test(mode)) throw Error(unsupported)
    const id = checkId(commit ? last : middle)
    if (Number(await gitText(root, ['cat-file', '-s', id])) > MAX_BYTES) throw Error(tooLarge)
    return document(mode, await runGit(root, ['cat-file', 'blob', id], { limit: MAX_BYTES }))
  }
  return document('', Buffer.alloc(0))
}

export function findChange(changes: GitChange[], path: string) {
  safePath(path)
  const change = changes.find(row => row.path === path)
  if (!change) throw Error('这份文件已不在更改列表中，请刷新。')
  if (change.submodule) throw Error('请进入子模块仓库查看其更改。')
  return change
}

async function canSplit(root: string, path: string, a: Document, b: Document) {
  if (!a.mode || !b.mode || a.encoding !== b.encoding || !a.bom.equals(b.bom)) return false
  const attrs = await gitText(root, ['check-attr', '-z', 'filter', 'working-tree-encoding', 'ident', '--', path])
  return attrs.split('\0').every((v, i) => i % 3 !== 2 || v === 'unspecified' || v === 'unset')
}

export async function snapshot(state: GitRepository, file: GitRevision) {
  const { root } = state
  const path = safePath(file.path)
  let from: string | undefined, a: Document, b: Document, disk: Document | undefined
  if (file.view === 'history') {
    const commit = checkId(file.commit)
    const { files, parent } = await commitFiles(root, commit)
    from = findChange(files, path).from
    a = parent ? await gitDocument(root, from ?? path, parent) : document('', Buffer.alloc(0))
    b = await gitDocument(root, path, commit)
  } else {
    const row = findChange(state.changes, path)
    if (file.view === 'conflict' && row.conflict) {
      a = await gitDocument(root, path, undefined, 2)
      b = await gitDocument(root, path, undefined, 3)
      disk = await diskDocument(root, path)
    } else if (file.view === 'index' && row.index && !row.conflict) {
      from = row.from
      a = state.head ? await gitDocument(root, from ?? path, state.head) : document('', Buffer.alloc(0))
      b = await gitDocument(root, path)
    } else if (file.view === 'work' && row.work && !row.conflict) {
      if (row.work === 'R') from = row.from
      a = await gitDocument(root, from ?? path)
      b = row.work === 'D' ? document('', Buffer.alloc(0)) : await diskDocument(root, path)
    } else throw Error('更改状态已经变化，请重新打开。')
  }
  const token = fingerprint(state.version, path, file.view, a.mode, a.raw, b.mode, b.raw, disk?.raw ?? '')
  const partial = !from && (file.view === 'index' || file.view === 'work') && await canSplit(root, path, a, b)
  const note = a.mode && b.mode && a.mode !== b.mode ? '文件模式 ' + a.mode + ' → ' + b.mode
    : a.mode && b.mode && (a.encoding !== b.encoding || !a.bom.equals(b.bom)) ? '文件编码或 BOM 发生变化。'
    : undefined
  const preview: GitPreview = {
    file, from, token, before: a.text, after: b.text, partial, workText: disk?.text, note,
  }
  return { a, b, disk, preview }
}
