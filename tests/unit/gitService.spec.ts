import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import iconv from 'iconv-lite'
import { GitService } from '../../src/main/git/service'
import { checkRef, parseStatus } from '../../src/main/git/repository'
import { redact, safePath, workPath } from '../../src/main/git/process'
import type { GitAction, GitContext, GitRepository, GitRequest, GitResponse } from '../../src/shared/git'

let temp: string, root: string, session: GitContext, service: GitService
let allow = true
const confirm = vi.fn(async (_title: string, _message: string, _detail: string) => allow)
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, {
  cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore','pipe','pipe'],
}).replace(/\r?\n$/, '')
const run = (...args: string[]) => git(root, ...args)
const file = '中文 空格[1].eyc'
const before = '.子程序 甲\n原文\n保持\n末尾\n'
const after = '.子程序 甲\n改动\n保持\n更新\n'
const write = (content: string | Buffer, path = file) => writeFileSync(join(root, path), content)
const read = (path = file) => readFileSync(join(root, path), 'utf8')
const ask = <T extends GitRequest>(request: T) => service.request(session.dir, request) as Promise<GitResponse<T>>
const status = () => ask({op:'status'}) as Promise<GitRepository>
const act = async (action: GitAction, state?: GitRepository) => ask({op:'act', action, version:(state ?? await status()).version})
const preview = (view: 'work'|'index'|'conflict', path = file) => ask({ op:'preview', file:{view,path} })
function commit() {
  run('add','--',file)
  run('commit','-m','首次提交')
}

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'yc-git-'))
  root = join(temp, '仓库 a')
  mkdirSync(root)
  // Never use user identity, hooks or remote configuration in tests.
  for (const key of Object.keys(process.env)) {
    if (/^GIT_/i.test(key)) vi.stubEnv(key, undefined)
  }
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(temp, 'empty-config'))
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  run('init','-b','main')
  run('config','user.name','Test')
  run('config','user.email','git-test@example.invalid')
  run('config','core.autocrlf','false')
  run('config','core.hooksPath', join(temp, 'no-hooks'))
  write(before)
  allow = true
  confirm.mockClear()
  session = { dir:root, session:'test', dirty:[], busy:false }
  service = new GitService({context:async () => session, confirm})
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(temp, {recursive:true,force:true,maxRetries:5})
})

describe('临时 Git 仓库', () => {
  it('找不到系统 Git 时给出安装提示，忽略相对搜索路径', async () => {
    vi.stubEnv('PATH', '.')
    await expect(status()).rejects.toThrow(/未找到 Git/)
  })

  it('未创建仓库时仅在确认后初始化，上级仓库授权按会话隔离', async () => {
    const other = join(temp, '未初始化')
    mkdirSync(other)
    session.dir = other
    expect((await status()).kind).toBe('empty')
    allow = false
    await expect(ask({op:'init'})).rejects.toThrow(/取消/)
    allow = true
    expect((await ask({op:'init'})).kind).toBe('repo')
    session.dir = join(root, '子目录')
    mkdirSync(session.dir)
    expect((await status()).kind).toBe('parent')
    await expect(ask({op:'history',query:{}})).rejects.toThrow(/授权/)
    await ask({op:'allowParent'})
    expect((await status()).kind).toBe('repo')
    session.session = 'next'
    expect((await status()).kind).toBe('parent')
  }, 30000)

  it('关联工作树分别识别分支、暂存区、文件和提交，禁止切到另一个工作树已检出的分支', async () => {
    commit()
    const original = run('rev-parse','HEAD')
    const linked = join(temp,'关联工作树')
    run('worktree','add','-b','工作树乙',linked)
    write(after)
    session = { ...session, session:'linked', dir:linked }
    expect((await status()).branch).toBe('工作树乙')
    expect((await status()).changes).toEqual([])
    await expect(act({kind:'switch',branch:'main'})).rejects.toThrow()
    writeFileSync(join(linked,file),'只改乙\n')
    await act({kind:'stage',path:file})
    expect((await preview('index')).after).toBe('只改乙\n')
    expect(run('diff','--cached')).toBe('')
    await act({kind:'commit',message:'乙的修改'})
    expect(git(linked,'show','HEAD:'+file)).toBe('只改乙')
    expect(run('rev-parse','HEAD')).toBe(original)
    expect(read()).toBe(after)
  }, 40000)

  it('中文特殊文件名、首次暂存和撤销、仅提交暂存区、根提交与重命名历史', async () => {
    expect(await ask({op:'history',query:{}})).toEqual([])
    write('另一个文件','其他.txt')
    await act({kind:'stage',path:file})
    expect((await preview('index')).before).toBe('')
    await act({kind:'unstage',path:file})
    expect(read()).toBe(before)
    expect(run('ls-files')).toBe('')
    await act({kind:'stage',path:file})
    write(after)
    await act({kind:'commit',message:'根提交'})
    expect(run('show','HEAD:' + file)).toBe(before.trimEnd())
    expect(read()).toBe(after)
    const initial = (await status()).head
    expect(await ask({op:'files',commit:initial})).toHaveLength(1)
    const p = await ask({op:'preview',file:{view:'history',path:file,commit:initial}})
    expect([p.before,p.after]).toEqual(['',before])
    write(before)
    const next = '新名称.eyc'
    run('mv','--',file,next)
    expect((await status()).changes[0]).toMatchObject({path:next,from:file,index:'R'})
    expect((await preview('index',next)).before).toBe(before)
    await act({kind:'unstage',path:next})
    expect(read(next)).toBe(before)
    run('add','-A','--',next,file)
    run('commit','-m','改名')
    const commits = await ask({op:'history',query:{path:next}})
    expect(commits.map(c => c.subject)).toEqual(['改名','根提交'])
    expect(await ask({op:'files',commit:commits[0].id})).toEqual([expect.objectContaining({path:next,from:file})])
  }, 60000)

  it('分块暂存、反向取消、局部还原与安全撤销，拒绝过期预览', async () => {
    commit()
    write(after)
    const part = {path:file, selected:[0], count:2}
    const old = await preview('work')
    write(after+'外部改动')
    await expect(act({...part,kind:'stageParts',token:old.token})).rejects.toThrow(/变化/)
    write(after)
    await act({...part,kind:'stageParts',token:(await preview('work')).token})
    expect((await preview('index')).after).toBe(before.replace('原文','改动'))
    expect(read()).toBe(after)
    await act({...part,kind:'unstageParts',token:(await preview('index')).token,count:1})
    expect(run('diff','--cached')).toBe('')
    await act({...part,kind:'restoreParts',token:(await preview('work')).token})
    expect(read()).toBe(after.replace('改动','原文'))
    await act({kind:'undo',path:file})
    expect(read()).toBe(after)
    await act({...part,kind:'restoreParts',token:(await preview('work')).token})
    write('不可覆盖')
    await expect(act({kind:'undo',path:file})).rejects.toThrow(/更改/)
    expect(read()).toBe('不可覆盖')
  }, 60000)

  it('连续修改两个参数声明，逐条暂存与撤销时不连带相邻参数', async () => {
    const original = '.子程序 计价\n.参数 数量, 整数型\n.参数 单价, 整数型\n返回 (数量 × 单价)\n'
    const modified = original.replace('数量, 整数型', '数量, 长整数型').replace('单价, 整数型', '单价, 双精度小数型')
    write(original)
    commit()
    write(modified)
    const part = { path:file, selected:[1], count:2 }
    await act({ ...part, kind:'stageParts', token:(await preview('work')).token })
    expect(run('show', ':' + file)).toBe(original.replace('单价, 整数型','单价, 双精度小数型').trimEnd())
    expect(read()).toBe(modified)
    await act({ kind:'stage', path:file })
    await act({ ...part, kind:'unstageParts', token:(await preview('index')).token })
    expect(run('show', ':' + file)).toBe(original.replace('数量, 整数型','数量, 长整数型').trimEnd())
    expect(read()).toBe(modified)
  }, 30000)

  it('外部切换到同一提交的其他分支时，不沿用旧分支的还原记录', async () => {
    commit()
    write(after)
    await act({kind:'restoreParts',path:file,token:(await preview('work')).token,count:2,selected:[0,1]})
    expect((await status()).undoPath).toBe(file)
    run('switch','-c','新分支')
    expect((await status()).undoPath).toBeUndefined()
    await expect(act({kind:'undo',path:file})).rejects.toThrow(/没有可撤销/)
    expect(read()).toBe(before)
  }, 30000)

  it('Windows 换行与非文本属性，分块暂存和还原保持索引与磁盘各自的换行', async () => {
    run('config','core.autocrlf','true')
    write('*.eyc text eol=crlf\n','.gitattributes')
    run('add','.gitattributes')
    const crlf = (s: string) => s.replaceAll('\n','\r\n')
    write(crlf(before))
    commit()
    write(crlf(after))
    const p = await preview('work')
    expect(p.before).toBe(before)
    expect(p.after).toBe(crlf(after))
    await act({kind:'stageParts',path:file,token:p.token,count:2,selected:[0]})
    expect((await preview('index')).after).toBe(before.replace('原文','改动'))
    expect(read()).toBe(crlf(after))
    await act({kind:'restoreParts',path:file,token:(await preview('work')).token,count:1,selected:[0]})
    expect(read()).toBe(crlf(before.replace('原文','改动')))
    expect(run('diff')).toBe('')
    await act({kind:'undo',path:file})
    expect(read()).toBe(crlf(after))
    write('单行')
    commit()
    write('单行\r\n下一行\r\n')
    await act({kind:'stageParts',path:file,token:(await preview('work')).token,count:1,selected:[0]})
    expect((await preview('index')).after).toBe('单行\n下一行\n')
    expect(read()).toBe('单行\r\n下一行\r\n')
    write('*.eyc -text\n','.gitattributes')
    write(crlf(after))
    await act({kind:'stageParts',path:file,token:(await preview('work')).token,count:1,selected:[0]})
    expect((await preview('index')).after).toBe(crlf(after))
    write(crlf(before))
    write('*.eyc filter=custom\n','.gitattributes')
    expect((await preview('work')).partial).toBe(false)
    await expect(act({kind:'stageParts',path:file,token:(await preview('work')).token,count:1,selected:[0]})).rejects.toThrow(/分块/)
  }, 45000)

  it('二进制不误解码，GBK 与带 BOM 的 UTF-8 和 UTF-16 还原不丢字节', async () => {
    for (const encode of [(s:string)=>iconv.encode(s,'gbk'),(s:string)=>Buffer.from('\uFEFF'+s),
      (s:string)=>Buffer.from('\uFEFF'+s,'utf16le'), (s:string)=>iconv.encode('\uFEFF'+s,'utf16be')]) {
      write(encode(before))
      commit()
      write(encode(after))
      const p = await preview('work')
      expect(p.after).toBe(after)
      await act({kind:'restoreParts',path:file,token:p.token,count:2,selected:[1]})
      expect(readFileSync(join(root,file))).toEqual(encode(before.replace('原文','改动')))
    }
    write(Buffer.from([0,1,2,3]))
    await expect(preview('work')).rejects.toThrow(/二进制/)
  }, 60000)

  it('窗口局部还原或暂存不能生成无效 JSON，保留原始工作区与暂存区', async () => {
    const path = '页面.efw'
    const a = '{\n  "title": "原先",\n  "width": 240\n}\n'
    const b = '{\n  "controls": [\n  {\n  "width": 240\n  }\n  ]\n}\n'
    write(a,path)
    run('add',path)
    commit()
    write(b,path)
    const token = (await preview('work',path)).token
    for (const kind of ['stageParts','restoreParts'] as const) {
      await expect(act({kind,path,token,count:2,selected:[0]})).rejects.toThrow(/窗口 JSON/)
    }
    expect(read(path)).toBe(b)
    expect(run('diff','--cached')).toBe('')
  }, 35000)

  it('会话和 AI 记录首次落盘不令预览过期，显式跟踪后按正常文件保护', async () => {
    commit()
    run('branch','work')
    const initial = await status()
    write('{}','.ycide-session.json')
    write('[]','.ycide-ai-chat.json')
    const created = await status()
    expect(created.changes).toEqual([])
    expect(created.version).toBe(initial.version)
    session.dirty = [join(root,file)]
    await expect(act({kind:'switch',branch:'work'},initial)).rejects.toThrow(/未保存/)
    expect(run('branch','--show-current')).toBe('main')
    session.dirty = []
    run('add','-f','--','.ycide-session.json')
    const tracked = await status()
    expect(tracked.changes.map(c=>c.path)).toEqual(['.ycide-session.json'])
    expect(tracked.version).not.toBe(initial.version)
    await expect(act({kind:'switch',branch:'work'},initial)).rejects.toThrow(/变化/)
    write('普通文件','.ycide-ai-chat.json.bak')
    expect((await status()).version).not.toBe(tracked.version)
  })

  it('保护未保存、工作区、暂存、未跟踪更改，拒绝过期状态与参数注入', async () => {
    commit()
    const state = await status()
    session.dirty = [join(root,file)]
    await expect(act({kind:'create',branch:'work'},state)).rejects.toThrow(/未保存/)
    write(after)
    await expect(act({kind:'stage',path:file})).rejects.toThrow(/未保存/)
    session.dirty = []
    await expect(act({kind:'create',branch:'work'},state)).rejects.toThrow(/变化/)
    await expect(act({kind:'create',branch:'work'})).rejects.toThrow(/未提交/)
    await act({kind:'stage',path:file})
    await expect(act({kind:'create',branch:'work'})).rejects.toThrow(/暂存/)
    run('commit','-m','保存')
    write('本地','未跟踪.txt')
    await expect(act({kind:'create',branch:'work'})).rejects.toThrow(/未跟踪/)
    await expect(act({kind:'stage',path:'../outside'})).rejects.toThrow()
    await expect(ask({op:'files',commit:'--help'})).rejects.toThrow()
    expect(run('branch','--show-current')).toBe('main')
    expect(read('未跟踪.txt')).toBe('本地')
    expect(read()).toBe(after)
  }, 45000)

  it('实际分支合并冲突，支持写入、撤销、重选、标记解决与合并提交', async () => {
    commit()
    await act({kind:'create',branch:'工作'})
    write('传入\n')
    commit()
    await act({kind:'switch',branch:'main'})
    write('本地\n')
    commit()
    const merged = await act({kind:'merge',branch:'工作'})
    expect(merged.conflict).toBe(true)
    const original = read()
    const p = await preview('conflict')
    expect([p.before,p.after]).toEqual(['本地\n','传入\n'])
    await expect(act({kind:'resolved',path:file})).rejects.toThrow(/冲突标记/)
    await act({kind:'resolve',path:file,choices:['theirs'],token:p.token})
    expect(read()).toBe('传入\n')
    await act({kind:'undo',path:file})
    expect(read()).toBe(original)
    await act({kind:'resolve',path:file,choices:['both'],token:(await preview('conflict')).token})
    await act({kind:'resolved',path:file})
    await act({kind:'commit',message:'完成合并'})
    expect(run('rev-list','--parents','-1','HEAD').split(' ')).toHaveLength(3)
    expect(read()).toBe('本地\n传入\n')
    expect((await status()).changes).toEqual([])
  }, 65000)

  it('只允许中止 IDE 发起的合并，保护确认期间的未保存修改和相同冲突状态下的外部改动', async () => {
    commit()
    run('switch','-c','另一分支')
    write('另一边\n')
    commit()
    run('switch','main')
    write('本地\n')
    commit()
    const branch = '另一分支'
    const head = run('rev-parse','HEAD')
    await act({kind:'merge',branch})
    const merged = read()
    const state = await status()
    expect(state.canAbortMerge).toBe(true)
    const abort = {kind:'abortMerge'} as const
    allow = false
    await act(abort,state)
    expect(read()).toBe(merged)
    allow = true
    confirm.mockImplementationOnce(async () => {
      session.dirty = [join(root,file)]
      return true
    })
    await expect(act(abort,state)).rejects.toThrow(/未保存/)
    session.dirty = []
    confirm.mockImplementationOnce(async () => {
      write('手动解决的内容\n')
      return true
    })
    await expect(act(abort,state)).rejects.toThrow(/变化/)
    expect(read()).toBe('手动解决的内容\n')
    write(merged)
    expect((await act(abort,state)).reload).toBe('all')
    expect(read()).toBe('本地\n')
    expect((await status()).operation).toBe('')
    expect(run('rev-parse','HEAD')).toBe(head)
    expect(() => run('merge','--no-commit',branch)).toThrow()
    expect((await status()).canAbortMerge).toBe(false)
    await expect(act(abort)).rejects.toThrow(/仅可/)
    expect(read()).toContain('<<<<<<<')
  }, 60000)

  it('只暂存指定的删除，撤销暂存不把文件写回磁盘', async () => {
    commit()
    unlinkSync(join(root,file))
    const p = await preview('work')
    expect([p.before,p.after,p.partial]).toEqual([before,'',false])
    await act({kind:'stage',path:file})
    expect((await preview('index')).after).toBe('')
    await act({kind:'unstage',path:file})
    expect(() => read()).toThrow()
    expect((await status()).changes[0].work).toBe('D')
  }, 35000)

  it('本地分支改名、删除取消、保护未合并提交，拒绝覆盖被忽略文件', async () => {
    write('缓存.txt\n','.gitignore')
    run('add','.gitignore')
    commit()
    await act({kind:'create',branch:'本地'})
    await act({kind:'renameBranch',branch:'本地',next:'已改名'})
    expect((await status()).branch).toBe('已改名')
    await act({kind:'switch',branch:'main'})
    allow = false
    await act({kind:'deleteBranch',branch:'已改名'})
    expect((await status()).branches).toContain('已改名')
    allow = true
    await act({kind:'deleteBranch',branch:'已改名'})
    expect((await status()).branches).not.toContain('已改名')
    run('switch','-c','待合并')
    write('跟踪版本','缓存.txt')
    run('add','-f','缓存.txt')
    run('commit','-m','记录缓存')
    run('switch','main')
    write('本地文件','缓存.txt')
    await expect(act({kind:'deleteBranch',branch:'待合并'})).rejects.toThrow(/未合并/)
    await expect(act({kind:'switch',branch:'待合并'})).rejects.toThrow()
    expect(read('缓存.txt')).toBe('本地文件')
  }, 60000)

  it('远程配置拒绝口令、多地址和确认时被换掉的目标，支持获取后跟踪', async () => {
    commit()
    const dest = join(temp,'dest.git'), other = join(temp,'other.git')
    for (const path of [dest,other]) git(temp,'init','--bare','-b','main',path)
    await expect(act({kind:'addRemote',remote:'origin',address:'https://user:secret@example.invalid/dir'})).rejects.toThrow(/密码/)
    await act({kind:'addRemote',remote:'origin',address:dest})
    expect((await status()).remotes.map(r=>r.name)).toEqual(['origin'])
    const push = {kind:'push',remote:'origin',branch:'from-origin'} as const
    confirm.mockImplementationOnce(async () => {
      run('remote','set-url','origin',other)
      return true
    })
    await expect(act(push)).rejects.toThrow(/变化/)
    run('remote','set-url','--add','--push','origin',other)
    run('remote','set-url','--add','--push','origin',dest)
    await expect(act(push)).rejects.toThrow(/多地址/)
    for (const path of [dest,other]) expect(git(path,'branch')).toBe('')
    run('config','--unset-all','remote.origin.pushurl')
    await act(push)
    await act({kind:'fetch',remote:'origin'})
    await act({kind:'create',branch:'本地副本',from:'origin/from-origin'})
    expect((await status()).upstream).toBe('origin/from-origin')
  }, 60000)

  it('确认等待期间切换项目或停用后，原来的请求不能写入', async () => {
    commit()
    const dest = join(temp,'dest.git')
    git(temp,'init','--bare','-b','main',dest)
    run('remote','add','origin',dest)
    confirm.mockImplementationOnce(async () => {
      session = { ...session, session:'other' }
      return true
    })
    await expect(act({kind:'push',remote:'origin',branch:'main'})).rejects.toThrow(/工作区已切换/)
    expect(git(dest,'branch')).toBe('')
  },30000)

  it('两座独立的本地裸仓库，推送目标确认、取消、获取、快进与分叉保护', async () => {
    commit()
    const first = join(temp, 'first.git'), second = join(temp, '另一端.git')
    for (const [name,dir] of [['origin',first],['第二',second]]) {
      git(temp,'init','--bare','-b','main',dir)
      run('remote','add',name,dir)
    }
    const push = {kind:'push',remote:'第二',branch:'main'} as const
    allow = false
    expect((await act(push)).message).toMatch(/取消/)
    expect(confirm.mock.calls.at(-1)?.[2]).toContain('第二/main')
    expect(git(second,'branch')).toBe('')
    allow = true
    await act(push)
    expect(git(first,'branch')).toBe('')
    expect(git(second,'rev-parse','main')).toBe(run('rev-parse','HEAD'))
    const other = join(temp,'peer')
    git(temp,'clone',second,other)
    const peer = (text:string) => {
      writeFileSync(join(other,file),text)
      git(other,'-c','user.name=Peer','-c','user.email=peer@example.invalid','commit','-am','peer')
      git(other,'push','origin','main')
    }
    peer(after)
    await act({kind:'fetch',remote:'第二'})
    expect(read()).toBe(before)
    await act({...push,kind:'pull'})
    expect(read()).toBe(after)
    peer('对方\n')
    write('不能覆盖\n')
    commit()
    await expect(act({...push,kind:'pull'})).rejects.toThrow(/分叉/)
    await expect(act(push)).rejects.toThrow()
    expect(read()).toBe('不能覆盖\n')
    expect(git(second,'rev-parse','main')).toBe(git(other,'rev-parse','HEAD'))
  }, 95000)
})

it('拒绝路径越界、危险引用、符号链接与凭据展示', async () => {
  for (const name of ['.git/HEAD','../dir','C:/x','a//b','..\\p','a:abc']) expect(() => safePath(name)).toThrow()
  for (const name of ['--force','x:y','../main','a..b','bad.lock','a b','p[q']) expect(() => checkRef(name)).toThrow()
  expect(redact('https://u:secret@host/repo.git?token=test')).toBe('https://host/repo.git')
  symlinkSync(temp, join(root,'link'),process.platform === 'win32' ? 'junction' : 'dir')
  await expect(workPath(root,'link/test')).rejects.toThrow(/链接/)
  expect(parseStatus('? .ycide-ai-chat.json\0? .ycide-session.json\0').changes).toHaveLength(0)
})
