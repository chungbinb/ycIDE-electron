import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { GitAction, GitContext, GitOutcome, GitRepository, GitRequest, GitState } from '../../shared/git'
import { fileAction, type Undo } from './fileActions'
import { mergeFingerprint } from './mergeGuard'
import { snapshot } from './preview'
import { discover, gitText, runGit } from './process'
import { checkId, checkRef, commitFiles, history, repository } from './repository'

interface Host {
  context(): Promise<GitContext>
  confirm(title: string, message: string, detail: string, accept: string): Promise<boolean>
}

const stale = '仓库状态已变化，请刷新后再操作。'
const cleanRequired = '请先处理暂存、未提交和未跟踪的文件。不会自动暂存、覆盖或丢弃更改。'

function samePath(a: string, b: string) {
  return relative(a, b) === ''
}

function ensureClean(state: GitRepository) {
  if (state.operation || state.changes.length) throw Error(cleanRequired)
  if (!state.head) throw Error('请先创建首次提交。')
}

function selectedRemote(state: GitRepository, name: string) {
  const item = state.remotes.find(r => r.name === checkRef(name))
  if (!item || item.problem) throw Error(item?.problem || '该远程已不存在。')
  return item
}

function remoteAddress(address: string) {
  if (typeof address !== 'string' || !address || address.length > 2048 || /[\r\n\0]/.test(address)) {
    throw Error('请填写有效的远程地址。')
  }
  if (isAbsolute(address) || /^git@[a-z\d.-]+:[^\s?#]+$/i.test(address)) return address
  let url: URL
  try { url = new URL(address) }
  catch { throw Error('请输入 HTTPS、SSH 地址或本地仓库的绝对路径。') }
  if (!['https:', 'ssh:', 'file:'].includes(url.protocol) || url.search || url.hash || url.password ||
      (url.username && url.protocol !== 'ssh:')) throw Error('仅支持不含密码、令牌或查询参数的 HTTPS、SSH 和本地地址。')
  return address
}

async function merge(state: GitRepository, ref: string, fastForward: boolean): Promise<GitOutcome> {
  const { root } = state
  try {
    await runGit(root, [
      'merge', '--no-overwrite-ignore', '--no-autostash', '--no-edit',
      ...(fastForward ? ['--ff-only'] : ['--no-commit']), ref,
    ])
  } catch (error) {
    if ((await gitText(root, ['ls-files', '--unmerged', '-z'])).length) {
      return { message: '合并有冲突，请逐项解决后提交。', conflict: true, reload: 'all' }
    }
    if (fastForward && error instanceof Error && /fast.forward/i.test(error.message)) {
      throw Error('分支已分叉。已获取远程更新，工作区未合并，请在分支页检查后合并。')
    }
    throw error
  }
  const next = await gitText(root, ['rev-parse', 'HEAD'])
  return { message: next !== state.head ? '已快进至 ' + next.slice(0, 8)
    : await gitText(root, ['rev-parse', '--verify', '-q', 'MERGE_HEAD'], { allow: [1] })
      ? '已合并并暂存，请检查后提交。' : '已是最新。', reload: 'all' }
}

export class GitService {
  private parent?: { session: string; root: string }
  private undo?: { session: string; root: string; branch: string; entry: Undo }
  private pendingMerge?: { version: string; target: string; signature: string }
  private writing = false

  constructor(private readonly host: Host) {}

  private async current(dir: string, session?: string) {
    const ctx = await this.host.context()
    if (!ctx?.dir || !ctx.session || !samePath(ctx.dir, dir) || (session && session !== ctx.session)) {
      throw Error('工作区已切换，请重新打开源代码管理。')
    }
    return ctx
  }

  async request(dir: string, request: GitRequest) {
    const ctx = await this.current(dir)
    const workspace = await realpath(dir)
    const root = await discover(workspace)
    if (!root) {
      if (request.op === 'status') return { kind: 'empty', root: workspace } satisfies GitState
      if (request.op !== 'init') throw Error('当前目录不在 Git 仓库中。')
      if (!await this.host.confirm('初始化 Git', '在此工作区创建 Git 仓库？', workspace, '初始化')) throw Error('已取消初始化。')
      await this.current(dir, ctx.session)
      if (await discover(workspace)) throw Error(stale)
      await runGit(workspace, ['init'])
      return repository(workspace, ctx.session)
    }
    if (!samePath(root, workspace) && (this.parent?.session !== ctx.session || this.parent.root !== root)) {
      if (request.op === 'status') return { kind: 'parent', root } satisfies GitState
      if (request.op !== 'allowParent' || !await this.host.confirm('打开上级仓库',
        '源代码管理将显示并操作整个仓库，包含项目目录以外的文件。', root, '本次允许')) {
        throw Error('尚未授权操作上级仓库。')
      }
      await this.current(dir, ctx.session)
      this.parent = { session: ctx.session, root }
    }

    if (request.op === 'history') return history(root, request.query)
    if (request.op === 'files') return (await commitFiles(root, request.commit)).files
    const state = await repository(root, ctx.session)
    if (this.undo && (this.undo.session !== ctx.session || this.undo.root !== root ||
        this.undo.branch !== state.branch || this.undo.entry.head !== state.head)) {
      this.undo = undefined
    }
    switch (request.op) {
      case 'status': case 'allowParent':
        state.undoPath = this.undo?.entry.path
        state.canAbortMerge = false
        if (state.operation === 'MERGE_HEAD' && this.pendingMerge?.version === state.version) {
          const { target, signature } = this.pendingMerge
          state.canAbortMerge = await mergeFingerprint(state, target).catch(() => undefined) === signature
        }
        return state
      case 'preview': return (await snapshot(state, request.file)).preview
      case 'act': {
        if (this.writing) throw Error('请等待当前 Git 操作结束。')
        if (state.version !== request.version) throw Error(stale)
        this.writing = true
        try {
          return await this.act(dir, ctx.session, state, request.action)
        } finally {
          this.writing = false
        }
      }
      default: throw Error('不支持的 Git 操作。')
    }
  }

  private async act(dir: string, session: string, state: GitRepository, action: GitAction): Promise<GitOutcome> {
    const { root, branch, head, changes, operation } = state
    // Re-read after a confirmation or a network wait. A stale dialog must not
    // act on another session, another target or a newly modified index.
    const guard = async (paths: string[] | 'all', expected = state) => {
      const fresh = await repository(root, session)
      if (fresh.version !== expected.version) throw Error(stale)
      const current = await this.current(dir, session)
      if (current.busy && paths === 'all') throw Error('请先停止编译或调试。')
      const physical = resolve(await realpath(dir))
      const actualRoot = await discover(physical)
      if (!actualRoot || !samePath(actualRoot, root)) throw Error(stale)
      for (const file of current.dirty) {
        const absolute = resolve(physical, relative(dir, file))
        const rel = relative(root, absolute)
        if (paths === 'all' ? !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
          : paths.some(path => samePath(absolute, resolve(root, path)))) throw Error('存在未保存的编辑，请先保存或撤销。')
      }
    }

    if ('path' in action) {
      return fileAction(state, action, this.undo?.entry, entry => {
        this.undo = entry ? { root, session, branch, entry } : undefined
      }, guard)
    }
    switch (action.kind) {
      case 'commit': {
        if (operation && operation !== 'MERGE_HEAD') throw Error('请在终端完成当前 Git 操作。')
        if (changes.some(c => c.conflict)) throw Error('请先解决并暂存全部冲突。')
        const staged = changes.filter(c => c.index)
        if (!staged.length && !operation) throw Error('请先暂存要提交的更改。')
        if (typeof action.message !== 'string' || !action.message.trim() || action.message.length > 64000 ||
            action.message.includes('\0')) throw Error('请填写有效的提交说明。')
        await guard(staged.flatMap(c => c.from ? [c.path, c.from] : [c.path]))
        await runGit(root, ['commit', '-F', '-'], { input: Buffer.from(action.message.trim() + '\n') })
        this.pendingMerge = undefined
        this.undo = undefined
        return { message: '已提交 ' + (await gitText(root, ['rev-parse', '--short', 'HEAD'])) }
      }
      case 'abortMerge': {
        const pending = this.pendingMerge
        if (!pending || pending.version !== state.version || operation !== 'MERGE_HEAD') {
          throw Error('仅可中止本次由 IDE 发起且尚未继续修改的合并。')
        }
        if (!await this.host.confirm('中止合并', '中止本次合并，恢复到合并前的提交？',
          [root, branch + ' @ ' + head.slice(0, 12), '本次合并产生的更改将被移除。如有后续编辑将停止操作。'].join('\n'),
          '中止合并')) return { message: '已取消，继续保留合并结果。' }
        await guard('all')
        if (await mergeFingerprint(state, pending.target) !== pending.signature) {
          throw Error('合并后文件已变化，已保留现有修改。')
        }
        await runGit(root, ['merge', '--abort'])
        this.pendingMerge = undefined
        this.undo = undefined
        return { message: '已中止本次合并，恢复到 ' + head.slice(0, 8), reload: 'all' }
      }
      case 'deleteBranch': case 'renameBranch': {
        ensureClean(state)
        const name = checkRef(action.branch)
        if (!state.branches.includes(name) || !branch) throw Error('请先选择本地分支。')
        if (action.kind === 'renameBranch') {
          const next = checkRef(action.next)
          await runGit(root, ['check-ref-format', '--branch', next])
          await guard('all')
          await runGit(root, ['branch', '-m', name, next])
          return { message: '分支已改名为 ' + next }
        }
        if (name === branch) throw Error('不能删除当前分支。')
        const ref = 'refs/heads/' + name
        if ((await gitText(root, ['rev-list', '--max-count=1', head + '..' + ref, '--']))) {
          throw Error('此分支还有未合并到当前分支的提交，已阻止删除。')
        }
        if (!await this.host.confirm('删除本地分支', '删除已合并的本地分支 ' + name + '？',
          root + '\n只删除本地分支，远程分支不变。', '删除')) return { message: '已取消删除。' }
        await guard('all')
        await runGit(root, ['branch', '-d', name])
        return { message: '已删除本地分支 ' + name }
      }
      case 'switch': case 'create': case 'merge': {
        ensureClean(state)
        const name = checkRef(action.branch)
        const local = state.branches.includes(name)
        if (action.kind === 'merge') {
          if (!local && !state.tracking.includes(name)) throw Error('未找到要合并的分支。')
          if (!branch) throw Error('请先切换到本地分支。')
          const ref = (local ? 'refs/heads/' : 'refs/remotes/') + name
          const target = checkId(await gitText(root, ['rev-parse', '--verify', ref]))
          await guard('all')
          this.pendingMerge = undefined
          const outcome = await merge(state, ref, false)
          // A successful merge still needs its editor reload if recording the
          // optional abort point fails (large files, links or external edits).
          const next = await repository(root, session).catch(() => undefined)
          if (next && next.head === head && next.branch === branch) {
            const signature = await mergeFingerprint(next, target).catch(() => undefined)
            if (signature) this.pendingMerge = { version: next.version, target, signature }
          }
          return outcome
        }
        if (action.kind === 'switch' && !local) throw Error('未找到本地分支。')
        const from = action.kind === 'create' ? action.from : undefined
        if (action.kind === 'create') {
          if (local) throw Error('分支已存在。')
          if (from && !state.tracking.includes(checkRef(from))) throw Error('请先获取远程分支。')
          await runGit(root, ['check-ref-format', '--branch', name])
        }
        await guard('all')
        await runGit(root, ['switch', '--no-guess', '--no-overwrite-ignore', '--no-recurse-submodules',
          ...(action.kind === 'create' ? ['-c'] : []), name, ...(from ? ['--track', 'refs/remotes/' + from] : [])])
        this.undo = undefined
        return { message: '已切换至 ' + name, reload: 'all' }
      }
      case 'addRemote': {
        const name = checkRef(action.remote), address = remoteAddress(action.address)
        if (state.remotes.some(r => r.name === name)) throw Error('远程名称已存在。')
        if (name.includes('/')) throw Error('远程名称不能含斜杠。')
        await runGit(root, ['check-ref-format', 'refs/remotes/' + name + '/HEAD'])
        await guard([])
        await runGit(root, ['remote', 'add', '--', name, address])
        return { message: '已添加远程 ' + name + '。可点击获取远程更新。' }
      }
      case 'push': {
        const remote = selectedRemote(state, action.remote)
        const target = checkRef(action.branch)
        if (!branch || !head || operation || changes.some(c => c.conflict)) throw Error('请先完成当前操作并切换到已提交的本地分支。')
        await runGit(root, ['check-ref-format', 'refs/heads/' + target])
        const details = [root, '远程地址  ' + remote.push, '本地  ' + branch + ' @ ' + head.slice(0, 12),
          '目标  ' + remote.name + '/' + target, '仅推送已提交的内容，不强制覆盖远程。'].join('\n')
        if (!await this.host.confirm('确认推送', '推送 ' + branch + ' 到 ' + remote.name + '/' + target + '？', details, '推送')) {
          return { message: '已取消推送。' }
        }
        await guard([])
        await runGit(root, ['push', '--porcelain', '--no-follow-tags', '--recurse-submodules=no', remote.name,
          checkId(head) + ':refs/heads/' + target], { network: true })
        return { message: '已推送到 ' + remote.name + '/' + target }
      }
      case 'fetch': case 'pull': {
        const remote = selectedRemote(state, action.remote)
        const pulling = action.kind === 'pull'
        const name = pulling ? checkRef(action.branch) : '*'
        if (pulling) {
          ensureClean(state)
          if (!branch) throw Error('请先切换到本地分支。')
        }
        const target = 'refs/remotes/' + remote.name + '/' + name
        await guard(pulling ? 'all' : [])
        await runGit(root, ['fetch', '--no-recurse-submodules', '--no-tags', '--refmap=', remote.name,
          'refs/heads/' + name + ':' + target], { network: true })
        if (!pulling) return { message: '已获取 ' + remote.name + ' 的分支。' }
        const fresh = await repository(root, session)
        ensureClean(fresh)
        if (fresh.head !== head || fresh.branch !== branch || !fresh.tracking.includes(remote.name + '/' + name)) throw Error(stale)
        await guard('all', fresh)
        return merge(fresh, target, true)
      }
      default: throw Error('不支持的 Git 操作。')
    }
  }
}
