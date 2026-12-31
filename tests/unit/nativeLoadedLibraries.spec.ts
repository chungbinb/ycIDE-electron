import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { MessageChannel } from 'node:worker_threads'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { libraryManager } from '../../src/main/libraryManager'
import { setRuntimeEnv } from '../../src/main/runtimeEnv'

let projectDir: string

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'yc-loaded-libs-'))
  setRuntimeEnv({ appPath: resolve('.'), userDataPath: projectDir, isPackaged: false, appVersion: 'test' })
  writeFileSync(join(projectDir, 'p.epp'), 'Version=1\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|main.eyc|1\nFile=EDT|types.edt|0\nFile=ELL|dll.ell|0\n')
  writeFileSync(join(projectDir, 'types.edt'), '.数据类型 窗口类\n.成员 回调函数, 长整数型\n')
  writeFileSync(join(projectDir, 'dll.ell'), '')
  writeFileSync(join(projectDir, 'main.eyc'), '.版本 2\n.程序集 主程序集\n.子程序 _启动子程序, 整数型\n返回 (0)')
})

afterEach(() => {
  libraryManager.setDisabledLibraries([])
  rmSync(projectDir, { recursive: true, force: true, maxRetries: 5 })
})

const pasted = `.版本 2
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 窗口类, 窗口类
.局部变量 数, 整数型
窗口类.回调函数 = 取子程序地址 (&回调函数)
数 = 42
标准输出 (, 窗口类.回调函数 ≠ 0, “|”, 窗口类.回调函数 ＝ 取子程序地址 (&回调函数), “|”, 指针到整数 (取变量数据地址 (数)))
返回 (0)
.子程序 回调函数, 整数型
.参数 句柄, 长整数型
.参数 消息, 整数型
.参数 参数一, 长整数型
.参数 参数二, 长整数型
返回 (0)`

function check(source: string, loadedLibraries?: string[]) {
  return buildNativeProject({ projectDir, checkOnly: true, loadedLibraries }, new Map([['main.eyc', source]]))
}

it('未声明支持库时，编译读取当前加载状态，切换后不复用上一次的绑定', () => {
  writeFileSync(join(projectDir, 'library-state.json'), JSON.stringify({ loadedLibs: [] }))
  libraryManager.scan()
  const compile = () => buildNativeProject({ projectDir, checkOnly: true, ...libraryManager.getNativeBuildLibraries() },
    new Map([['main.eyc', pasted]]))
  const disabled = compile()
  expect(disabled.error).toContain('启用 spec')
  expect(disabled.diagnostics?.[0]).toMatchObject({ file: 'main.eyc', line: 6 })
  expect(libraryManager.load('spec').success).toBe(true)
  expect(compile().error).toBeUndefined()
  libraryManager.setDisabledLibraries(['spec'])
  expect(compile().success).toBe(false)
  libraryManager.setDisabledLibraries([])
  expect(compile().error).toBeUndefined()
  libraryManager.unload('spec')
  expect(compile().success).toBe(false)
  expect(check(pasted.replace('.版本 2', '.版本 2\n.支持库 spec'), []).error).toBeUndefined()
  expect(check(pasted).success).toBe(false)
  expect(readFileSync(join(projectDir, 'main.eyc'), 'utf8')).not.toContain('取子程序地址')
})

it.skipIf(process.platform !== 'win32').each(['x86', 'x64'])('%s 直接粘贴带四个形参的回调可按 spec 声明的语义编译运行', arch => {
  writeFileSync(join(projectDir, 'main.eyc'), pasted)
  for (const staticLink of [false, true]) {
    const result = buildNativeProject({
      projectDir, arch, mode: 'compile', loadedLibraries: ['spec'],
      target: staticLink ? { outputType: 'Project', staticLink } : undefined,
    })
    expect(result.error).toBeUndefined()
    const child = spawnSync(result.outputFile, [], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
    expect(child.status, child.stderr).toBe(0)
    expect(child.stdout).toBe('真|真|42')
  }
})

it('工程子程序和 DLL 声明优先，同名命令不能掩盖实际缺失的回调', () => {
  const source = '.版本 2\n.程序集 主程序集\n.子程序 _启动子程序, 整数型\n返回 (取子程序地址 ())'
  expect(check(source + '\n.子程序 取子程序地址, 整数型\n返回 (7)', ['spec']).error).toBeUndefined()
  expect(check(pasted.replace('&回调函数', '&不存在'), ['spec']).error).toContain('未知子程序「不存在」')
  writeFileSync(join(projectDir, 'dll.ell'), '.DLL命令 取子程序地址, 整数型, "kernel32.dll", "GetCurrentProcessId"')
  expect(check(source, ['spec']).error).toBeUndefined()
})

it('显式声明其他支持库时仍可补全已加载的原生命令、桥接命令及其常量', () => {
  const source = `.版本 2
.支持库 xplib
.程序集 主程序集
.子程序 _启动子程序, 整数型
调试输出 (内码转换 (“汉”, #GBK简体到繁体))
调试输出 (压缩数据 ({1, 2, 3}), #DES算法)
返回 (0)`
  expect(check(source, ['cncnv', 'dp1']).error).toBeUndefined()
  expect(check(source, ['cncnv']).success).toBe(false)
  expect(check(source, ['dp1']).success).toBe(false)
})

it('仅加载 spec 保留核心库指针命令，使用 spec 内存句柄时才切换到对应实现', () => {
  const compile = (body: string) => {
    const source = `.版本 2
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 数, 整数型
.局部变量 数据, 字节集
${body}
返回 (0)`
    const program = lowerSources([['main.eyc', source]], true, undefined, undefined, false, false, undefined, false, undefined, { loadedLibraries: ['spec'] })
    return program.functions[0].body
  }
  const assignment = (op: number) => expect.objectContaining({
    kind: 'store', value: expect.objectContaining({ bridge: expect.objectContaining({ op }) }),
  })
  expect(compile('调试输出 (“取变量地址 (数)”)\n数据 = 指针到字节集 (0, 4) \' 申请内存 (4)')).toContainEqual(assignment(191))
  expect(compile('数据 = 指针到字节集 (取变量地址 (数), 4)')).toContainEqual(assignment(10973))
})

it('常驻编译线程对每次粘贴编译都使用主进程最新的加载状态', async () => {
  // 用真实消息端口连接两端，既覆盖结构化克隆，也不依赖预先打包的 worker 脚本。
  const { port1, port2 } = new MessageChannel()
  const requests: boolean[] = []
  port2.on('message', message => requests.push(message.nativeLibraries?.loadedLibraries.includes('spec')))
  vi.doMock('worker_threads', () => ({
    parentPort: port2, workerData: null, Worker: function () { return port1 },
  }))
  vi.doMock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
  try {
    await import('../../src/main/compile-worker')
    const { compileViaWorker } = await import('../../src/main/compileWorkerClient')
    const options = { projectDir, backend: 'native' as const, checkOnly: true }
    const compile = () => compileViaWorker(options, { 'main.eyc': pasted })
    libraryManager.scan()
    libraryManager.load('spec')
    expect((await compile()).success).toBe(true)
    libraryManager.unload('spec')
    expect((await compile()).diagnostics?.[0].code).toBe('library.disabled')
    libraryManager.load('spec')
    expect((await compile()).success).toBe(true)
    expect(requests).toEqual([true, false, true])
  } finally {
    port1.close()
    port2.close()
    vi.doUnmock('worker_threads')
    vi.doUnmock('electron')
  }
})
