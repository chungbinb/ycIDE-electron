import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path'

// Never search the project for git.exe, even on Windows.
function findGit() {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const root = dir.replace(/^"|"$/g, '')
    if (!isAbsolute(root)) continue
    const file = join(root, process.platform === 'win32' ? 'git.exe' : 'git')
    try {
      accessSync(file, constants.X_OK)
      return file
    } catch { /* Try the next PATH entry. */ }
  }
  throw Error('未找到 Git，请安装 Git 并加入 PATH 后重启 ycIDE。')
}

export function redact(text: string) {
  return text.replace(/([a-z][a-z\d+.-]*:\/\/)[^\s/]*@/gi, '$1')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 1800)
}

export function fingerprint(...parts: (Buffer | string)[]) {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(String(Buffer.byteLength(part)) + ':').update(part)
  return hash.digest('hex')
}

interface Options {
  input?: Buffer
  network?: boolean
  limit?: number
  allow?: number[]
}

export class GitError extends Error {
  constructor(message: string, public readonly code: number) { super(message) }
}

export function runGit(root: string, args: string[], opts: Options = {}): Promise<Buffer> {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX|CONFIG|CONFIG_PARAMETERS|CONFIG_COUNT|CEILING_DIRECTORIES)$/i.test(key)) delete env[key]
  }
  Object.assign(env, {
    GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'file:https:http:ssh:git', LC_ALL: 'C', LANG: 'C',
  })
  const command = [
    '--no-pager', '--literal-pathspecs', '--no-optional-locks',
    '-c', 'core.quotepath=false', '-c', 'color.ui=false', '-c', 'core.fsmonitor=false',
    '-c', 'i18n.logOutputEncoding=utf-8', ...args,
  ]
  const exe = findGit()
  return new Promise((accept, reject) => {
    const child = execFile(exe, command, {
      cwd: root, windowsHide: true, shell: false, env, encoding: 'buffer',
      timeout: opts.network ? 120000 : 30000, maxBuffer: opts.limit ?? 16 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (!error || (typeof error.code === 'number' && opts.allow?.includes(error.code))) return accept(stdout)
      const message = error.killed ? 'Git 操作超时，请刷新仓库状态。'
        : error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'Git 输出过大，无法安全预览。'
        : redact(stderr.toString() || stdout.toString()) || 'Git 操作失败，请检查仓库和权限。'
      reject(new GitError(message, Number(error.code)))
    })
    child.stdin?.on('error', error => {
      if ((error as NodeJS.ErrnoException).code !== 'EPIPE') reject(error)
    })
    child.stdin?.end(opts.input)
  })
}

export async function gitText(root: string, args: string[], opts?: Options) {
  return (await runGit(root, args, opts)).toString('utf8').replace(/\r?\n$/, '')
}

export function safePath(path: string) {
  if (typeof path !== 'string' || !path || isAbsolute(path) || /[\0\\:]/.test(path) ||
      path.split('/').some(p => !p || p === '.' || p === '..' || /^\.git[ .]*$/i.test(p) ||
        (process.platform === 'win32' && /[. ]$/.test(p)))) throw Error('仅支持仓库内的相对文件路径。')
  return path
}

// Resolve each component independently. A removed file may have no remaining
// parent, but an intermediate junction must never be followed.
export async function workPath(root: string, path: string) {
  let file = root
  const segments = safePath(path).split('/')
  for (const part of segments) {
    file = join(file, part)
    const info = await lstat(file).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (info?.isSymbolicLink()) throw Error('不对符号链接或目录联接执行文件操作。')
  }
  const rel = relative(root, file)
  if (!rel || isAbsolute(rel) || rel.startsWith('..' + sep)) throw Error('文件超出仓库。')
  return file
}

export async function discover(dir: string) {
  try {
    const root = await gitText(dir, ['rev-parse', '--show-toplevel'])
    const path = await realpath(resolve(root))
    const rel = relative(path, dir)
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('工作区不在该 Git 仓库中。')
    return path
  } catch (error) {
    if (error instanceof GitError && /not a git repository/i.test(error.message)) return null
    throw error
  }
}
