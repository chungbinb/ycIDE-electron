import { spawnSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CompilerService, NATIVE_COMPILER_ID } from '../../src/main/compilers/compilerService'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { writePeImage } from '../../src/main/compilers/native/pe'
import { encodeX64 } from '../../src/main/compilers/native/x64'
import { BUILTIN_PLUGIN_CANDIDATES } from '../../src/shared/plugin/builtinPlugins'
import type { PluginManifest } from '../../src/shared/plugin/manifest'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-native-'))
  for (const file of ['最小控制台.epp', '启动.eyc', '计算.eyc']) {
    copyFileSync(new URL(`../fixtures/native-compiler/${file}`, import.meta.url), join(projectDir, file))
  }
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function execute(file: string) {
  const result = spawnSync(file, [], { timeout: 5000 })
  expect(result.error).toBeUndefined()
  return result.status
}

describe('自研原生编译器', () => {
  it('通过编译器服务选择内置插件并生成 Windows x64 控制台 PE', async () => {
    const manifests = BUILTIN_PLUGIN_CANDIDATES
      .map(candidate => candidate.manifest as PluginManifest)
      .filter(manifest => manifest.id === 'ycide.compiler-native')
    const service = new CompilerService({
      getManifests: () => manifests,
      builtinBackends: {
        [NATIVE_COMPILER_ID]: entry => ({
          ...entry,
          build: async request => buildNativeProject(request),
          run: async () => false,
          stop: async () => false,
          isRunning: async () => false,
          continueDebug: async () => false,
        }),
      },
      executeCommand: async () => { throw new Error('实验原生构建不得执行外部插件命令') },
      getDefaultCompilerId: () => 'ycide.zig',
      getLibraryImplementationLanguages: () => [{ library: 'krnln', languages: ['cpp'] }],
    })
    const result = await service.compile({ projectDir, mode: 'compile', debug: false }, 'windows')
    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    const image = readFileSync(result.outputFile)
    const pe = image.readUInt32LE(0x3c)
    expect(image.toString('ascii', pe, pe + 4)).toBe('PE\0\0')
    expect(image.readUInt16LE(pe + 4)).toBe(0x8664)
    expect(image.readUInt16LE(pe + 24)).toBe(0x20b)
    expect(image.readUInt16LE(pe + 24 + 68)).toBe(3)
    expect(image.includes('ExitProcess')).toBe(true)
    manifests.length = 0
    await expect(service.compile({ projectDir, mode: 'compile', debug: false }, 'windows'))
      .resolves.toMatchObject({ success: false, error: expect.stringContaining('当前不可用') })
  })

  it.skipIf(!canRun)('运行实际工程并验证调用链返回值和正常退出码', () => {
    const built = buildNativeProject({ projectDir, mode: 'run' })
    expect(built.error).toBeUndefined()
    expect(execute(built.outputFile)).toBe(0)

    const program = lowerSources(['启动.eyc', '计算.eyc'].map(file => [file, readFileSync(join(projectDir, file), 'utf8')]))
    const probe = join(projectDir, 'return-probe.exe')
    writeFileSync(probe, writePeImage(encodeX64({ ...program, entry: '取结果' })))
    expect(execute(probe)).toBe(42)
  })

  it.skipIf(!canRun)('调试输出可显示跨程序集返回的整数和逻辑值', () => {
    const files = new Map([['启动.eyc', '.程序集 启动\n.子程序 _启动子程序\n调试输出(取结果(), 真, 假, -2)\n调试输出()']])
    const built = buildNativeProject({ projectDir, mode: 'run' }, files)
    expect(built.error).toBeUndefined()
    const result = spawnSync(built.outputFile, [], { encoding: 'utf8', timeout: 5000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(result.stdout.replace(/\r\n/g, '\n')).toBe('* 42  真  假  -2\n* \n')
  })

  it.skipIf(!canRun)('短路跳过右侧调用，且支持较大的固定栈帧', () => {
    const locals = Array.from({ length: 28 }, (_, index) => `.局部变量 量${index}, 整数型`).join('\n')
    const program = lowerSources([['试验.eyc', `
.子程序 _启动子程序
.子程序 求值, 整数型
${locals}
量27 ＝ 1
.如果 (假 且 递归 () 或 非(假) 或 递归 ())
    返回 (10 - 量27 - 2)
.否则
    返回 (255)
.如果结束
.子程序 递归, 逻辑型
返回 (递归 ())
`]])
    const code = encodeX64({ ...program, entry: '求值' })
    expect(code.frames.some(frame => frame.unwind[2] === 2)).toBe(true)
    const probe = join(projectDir, 'short-circuit-probe.exe')
    writeFileSync(probe, writePeImage(code))
    expect(execute(probe)).toBe(7)
  })

  it.each([
    ['.如果真 (真)\n返回 ()', '缺少匹配的「如果真结束」'],
    ['跳出循环 ()', '只能在循环内使用'],
    ['.局部变量 标志, 逻辑型\n标志 ＝ 1', '需要逻辑型表达式'],
    ['.如果真 (真,)\n.如果真结束', '需要一个条件表达式'],
    ['.如果真 (())\n.如果真结束', '无法解析表达式'],
    ['.子程序 有条件返回, 整数型\n.如果真 (真)\n返回 (1)\n.如果真结束', '没有返回值的执行路径'],
  ])('拒绝不完整的流程或类型错误', (code, diagnostic) => {
    const result = buildNativeProject({ projectDir }, new Map([['启动.eyc', `.子程序 _启动子程序\n${code}`]]))
    expect(result).toMatchObject({ success: false, outputFile: '', error: expect.stringContaining(diagnostic) })
  })

  it('优先使用未保存内容，包括空缓冲区', () => {
    const result = buildNativeProject({ projectDir }, new Map([['启动.eyc', '']]))
    expect(result).toMatchObject({ success: false, outputFile: '', error: expect.stringContaining('缺少 _启动子程序') })
  })

  it('定位不支持的源码，并在编译前拒绝调试及其他架构', () => {
    const sources = new Map([['启动.eyc', '.子程序 _启动子程序\n未知调用 ()']])
    expect(buildNativeProject({ projectDir }, sources).error).toContain('启动.eyc:2：未知子程序')
    expect(buildNativeProject({ projectDir, debug: true }).error).toContain('暂不支持断点')
    expect(buildNativeProject({ projectDir, arch: 'arm64' }).error).toContain('仅支持 Windows x64')
  })
})
