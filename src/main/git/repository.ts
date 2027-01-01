import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { HISTORY_PAGE, type GitRepository, type GitChange, type GitCommit, type GitHistory, type GitRemote } from '../../shared/git'
import { fingerprint, gitText, redact, safePath } from './process'

export function parseStatus(raw: string) {
  return readStatus(raw).status
}

function readStatus(raw: string) {
  const changes: GitChange[] = []
  let branch = '', head = '', upstream = '', ahead = 0, behind = 0
  const rows = raw.split('\0')
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row) continue
    if (row.startsWith('# ')) {
      const [, key, value, second] = row.split(' ')
      if (key === 'branch.oid') head = value === '(initial)' ? '' : value
      if (key === 'branch.head') branch = value === '(detached)' ? '' : value
      if (key === 'branch.upstream') upstream = value
      if (key === 'branch.ab') { ahead = Number(value); behind = -Number(second) }
    } else if (row.startsWith('? ')) {
      const path = row.slice(2)
      // Local IDE data can include prompts. Do not offer it for accidental
      // staging. Tracked copies still appear as normal tracked changes.
      if (/(^|\/)\.ycide-(session|ai-chat)\.json$/i.test(path)) {
        // 列表和版本必须忽略同一组未跟踪记录。只在解析到独立的 ? 行时排除，
        // 保留重命名的原路径、索引对象标识和冲突信息，防止误接受过期操作。
        rows[i] = ''
      } else changes.push({ path, index: '', work: '?' })
    } else {
      const count = row[0] === '1' ? 8 : row[0] === '2' ? 9 : row[0] === 'u' ? 10 : 0
      const fields = row.split(' ', count)
      if (!count || fields.length !== count) throw Error('无法解析 Git 仓库状态。')
      const path = row.slice(fields.join(' ').length + 1)
      const [index, work] = fields[1].replace(/\./g, ' ').split('')
      changes.push({
        path, index: index.trim(), work: work.trim(), from: row[0] === '2' ? rows[++i] : undefined,
        conflict: row[0] === 'u', submodule: fields[2].startsWith('S'),
      })
    }
  }
  return { status: { branch, head, upstream, ahead, behind, changes }, versionText: rows.filter(Boolean).join('\0') }
}

export function checkRef(value: string) {
  if (typeof value !== 'string' || !value || value.length > 512 || /^[-./]|[./]$|\/\/|\.\.|@\{|[\s~^:?*[\x00-\x20\x7f\\]|(^|\/)\.|\.lock(\/|$)/i.test(value)
    || value === '@' || value === 'HEAD') throw Error('分支或远程名称无效。')
  return value
}

export function checkId(value?: string): string {
  if (typeof value !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value)) throw Error('提交标识无效。')
  return value
}

export async function remoteInfo(root: string, name: string) {
  checkRef(name)
  const [fetch, push, mirror] = await Promise.all([
    gitText(root, ['remote', 'get-url', '--all', name]),
    gitText(root, ['remote', 'get-url', '--push', '--all', name]),
    gitText(root, ['config', '--bool', '--get', 'remote.' + name + '.mirror'], { allow: [1] }),
  ])
  const remote: GitRemote = { name, fetch: redact(fetch), push: redact(push) }
  if (mirror === 'true' || /[\r\n]/.test(fetch + push) || !fetch || !push) {
    remote.problem = '镜像或多地址远程无法确认唯一目的地，请在终端操作。'
  }
  return { remote, identity: fingerprint(name, fetch, push, mirror) }
}

async function operation(root: string) {
  const names = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_START', 'sequencer']
  const locations = await gitText(root, ['rev-parse', ...names.flatMap(name => ['--git-path', name])])
  const paths = locations.split('\n')
  const flags = await Promise.all(paths.map(p => access(resolve(root, p)).then(() => true, () => false)))
  return names[flags.indexOf(true)] ?? ''
}

export async function repository(root: string, session: string): Promise<GitRepository> {
  const [raw, refs, names, pending] = await Promise.all([
    gitText(root, ['status', '--porcelain=v2', '--branch', '--renames', '--untracked-files=all', '-z']),
    gitText(root, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(symref)', 'refs/heads/', 'refs/remotes/']),
    gitText(root, ['remote']),
    operation(root),
  ])
  const branches: string[] = [], tracking: string[] = []
  for (const entry of refs.split('\n')) {
    const [ref, , sym] = entry.split('\0')
    if (sym) continue
    if (ref.startsWith('refs/heads/')) branches.push(ref.slice(11))
    if (ref.startsWith('refs/remotes/')) tracking.push(ref.slice(13))
  }
  const remotes = []
  for (const name of names.split('\n').filter(Boolean)) {
    try { remotes.push(await remoteInfo(root, name)) }
    catch { remotes.push({ remote: { name, fetch: '', push: '', problem: '远程地址无效。' }, identity: name }) }
  }
  const {status, versionText} = readStatus(raw)
  return {
    kind: 'repo', root, ...status, branches, tracking, operation: pending,
    remotes: remotes.map(r => r.remote),
    version: fingerprint(session, root, versionText, refs, pending, ...remotes.map(r => r.identity)),
  }
}

export async function history(root: string, query: GitHistory) {
  const skip = query.skip ?? 0
  if (!Number.isSafeInteger(skip) || skip < 0) throw Error('历史页码无效。')
  if (!await gitText(root, ['rev-parse', '--verify', '-q', 'HEAD'], { allow: [1] })) return []
  const raw = await gitText(root, [
    'log', '--no-show-signature', '--max-count=' + HISTORY_PAGE, '--skip=' + skip,
    '--format=%H%x00%an%x00%at%x00%s%x00%P', '-z',
    ...(query.path ? ['--follow', '--', safePath(query.path)] : ['--']),
  ])
  const rows = raw.split('\0'), commits: GitCommit[] = []
  for (let i = 0; i + 4 < rows.length; i += 5) {
    const [id, author, time, subject, parents] = rows.slice(i, i + 5)
    commits.push({ id, author, time: Number(time), subject, parent: parents.split(' ')[0] || undefined })
  }
  return commits
}

// Compare merges against their first parent, root commits against an empty tree.
export async function commitFiles(root: string, commit: string) {
  const id = checkId(commit)
  const parent = (await gitText(root, ['rev-list', '--parents', '-1', id, '--'])).split(' ')[1]
  const raw = await gitText(root, ['diff-tree', '--no-commit-id', '--root', '-r', '--name-status', '-M', '-z',
    ...(parent ? [checkId(parent)] : []), id, '--'])
  const rows = raw.split('\0'), files: GitChange[] = []
  for (let i = 0; i < rows.length && rows[i];) {
    const code = rows[i++][0]
    const from = code === 'R' || code === 'C' ? rows[i++] : undefined
    files.push({ path: rows[i++], from, index: code, work: '' })
  }
  return { parent, files }
}
