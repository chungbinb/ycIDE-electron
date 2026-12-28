import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const canRun = process.platform === 'win32' && process.arch === 'x64'
const cli = resolve('out/ycc0/ycc0.cjs')
const manifest = '标量调用.epp'
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
let projectDir: string
beforeAll(() => {
  const result = spawnSync(process.execPath, ['scripts/build-ycc0.mjs'], { encoding: 'utf8', windowsHide: true })
  expect(result.status, result.stderr).toBe(0)
  const meta = JSON.parse(readFileSync(resolve('out/ycc0/build.json'), 'utf8'))
  expect(meta.sha256).toBe(hash(cli))
  expect(meta).toMatchObject({
    stage: 0, target: 'windows-x64', node: process.version,
    bundle: { platform: 'node', target: 'node22', format: 'cjs', charset: 'utf8' },
    sourceSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    esbuild: expect.stringMatching(/^\d+\.\d+\.\d+/),
  })
  expect(meta.inputs).not.toContain('src/main/compiler.ts')
}, 120000)
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycc0 工程 '))
  copyFileSync(cli, join(projectDir, 'ycc0.cjs'))
  for (const file of [manifest, '启动.eyc', '运算.eyc']) copyFileSync(resolve('tests/fixtures/native-parameters', file), join(projectDir, file))
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function invoke(...args: string[]) {
  const result = spawnSync(process.execPath, ['ycc0.cjs', ...args], {
    cwd: projectDir, encoding: 'utf8', windowsHide: true, timeout: 10000, env: { ...process.env, NODE_PATH: '' },
  })
  expect(result.error).toBeUndefined()
  return result
}

describe('Stage 0 独立命令行', () => {
  it('将单程序集导出为源码模块，检查签名并拒绝覆盖', () => {
    writeFileSync(join(projectDir, '计算.eyc'), '.版本 2\n.程序集 计算\n.子程序 两倍, 整数型, 公开\n.参数 数, 整数型\n返回 (数 * 2)')
    const pack = invoke('pack-module', '计算.eyc', '计算.ycm')
    expect(pack.status, pack.stderr).toBe(0)
    const report = invoke('check-module', '计算.ycm', '--json')
    expect(report.status, report.stderr).toBe(0)
    expect(JSON.parse(report.stdout).symbols).toMatchObject([{ name: '两倍', params: [{ name: '数', type: '整数型' }] }])
    expect(invoke('pack-module', '计算.eyc', '计算.ycm').status).not.toBe(0)
    expect(invoke('pack-module', '启动.eyc', '错误.ycm').status).not.toBe(0)
    expect(existsSync(join(projectDir, '错误.ycm'))).toBe(false)
  })

  it.skipIf(!canRun).each([
    ['iconv', '编码往返', '真  3  228  184  173'],
    ['regex', '提取价格', '铅笔￥2.50，钢笔￥18.90'],
  ])('单文件编译器独立分发 %s，检查模式不写文件', (lib, name, output) => {
    for (const file of [name + '.eyc', name + '.epp']) {
      copyFileSync(resolve('examples', lib, file), join(projectDir, file))
    }
    const check = invoke('check', name + '.epp')
    expect(check.status, check.stderr).toBe(0)
    const file = 'yc-' + lib + '-v1.dll'
    const dll = join(projectDir, 'build/native/windows-x64', file)
    expect(existsSync(dll)).toBe(false)
    const run = invoke('run', name + '.epp')
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout).toContain(output)
    expect(hash(dll)).toBe(hash(resolve('resources/native', file)))
  })

  it('相同输入重复打包的引导工具和构建记录完全一致', () => {
    const before = hash(resolve('out/ycc0/build.json'))
    const rebuild = spawnSync(process.execPath, ['scripts/build-ycc0.mjs'], { encoding: 'utf8', windowsHide: true })
    expect(rebuild.status, rebuild.stderr).toBe(0)
    expect(hash(cli)).toBe(hash(join(projectDir, 'ycc0.cjs')))
    expect(hash(resolve('out/ycc0/build.json'))).toBe(before)
  }, 120000)

  it.each([
    ['bootstrap/lexer', '词法分析器.epp', ['启动.eyc', '扫描.eyc', '输入.eyc']],
    ['examples/native-json', 'JSON解析器.epp', ['启动.eyc', '解析.eyc', '输入.json']],
    ['examples/native-notepad', '记事本.epp', ['_启动窗口.eyc', '_启动窗口.efw']],
  ] as const)('隔离目录构建 %s 和 IDE 编译核心的 PE 逐字节一致', (sample, projectFile, inputs) => {
    for (const file of [projectFile, ...inputs]) copyFileSync(resolve(sample, file), join(projectDir, file))
    const isolated = invoke('build', projectFile, '--json')
    expect(isolated.status, isolated.stdout + isolated.stderr).toBe(0)
    const result = JSON.parse(isolated.stdout)
    const bytes = readFileSync(result.outputFile)
    expect(result.sha256).toBe(hash(result.outputFile))
    const ide = buildNativeProject({ projectDir, projectFile })
    expect(ide.error).toBeUndefined()
    expect(readFileSync(ide.outputFile)).toEqual(bytes)
  })

  it('同目录多个工程按指定的 .epp 检查，不写文件', () => {
    writeFileSync(join(projectDir, '0.epp'), 'OutputType=Dll')
    const result = invoke('check', manifest, '--json')
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({ success: true, outputFile: '', diagnostics: [] })
    expect(existsSync(join(projectDir, 'build'))).toBe(false)
    expect(invoke('check', '0.epp').status).toBe(1)
    expect(invoke('check', '不存在.epp').status).toBe(1)
    expect(invoke('check', '启动.eyc').status).toBe(2)
    expect(invoke('run', manifest, '--json').status).toBe(2)
  })

  it('IDE 与独立构建产物逐字节相同，失败保留上次成功产物', () => {
    const ide = buildNativeProject({ projectDir })
    expect(ide.success).toBe(true)
    const prior = readFileSync(ide.outputFile)
    const result = invoke('build', manifest, '--json')
    expect(result.status, result.stderr).toBe(0)
    const built = JSON.parse(result.stdout)
    expect(built.outputFile).toBe(ide.outputFile)
    expect(built.sha256).toBe(hash(ide.outputFile))
    expect(readFileSync(built.outputFile)).toEqual(prior)
    writeFileSync(join(projectDir, '启动.eyc'), '.版本 3')
    expect(invoke('build', manifest).status).toBe(1)
    expect(readFileSync(built.outputFile)).toEqual(prior)
  })

  it.each([
    ['.版本 3', 'version.unsupported', 1, 1],
    ['.版本 2\r\n  .版本 3', 'version.conflict', 2, 3],
    ['.子程序 _启动子程序\n    求和 (真, 1)', 'call.type', 2, 5],
    ['.子程序 _启动子程序\n未知 ()', 'call.unknown', 2, 1],
  ])('与 IDE 快照产生相同结构化诊断 %s', (source, code, line, column) => {
    const ide = buildNativeProject({ projectDir }, new Map([['启动.eyc', source]]))
    writeFileSync(join(projectDir, '启动.eyc'), source)
    const result = invoke('check', '--json', manifest)
    expect(result.status).toBe(1)
    const checked = JSON.parse(result.stdout)
    expect(checked.diagnostics).toEqual(ide.diagnostics)
    expect(checked.error).toBe(ide.error)
    expect(checked.diagnostics[0]).toMatchObject({ file: '启动.eyc', code, line, column })
    expect(existsSync(join(projectDir, 'build'))).toBe(false)
  })

  it.skipIf(!canRun)('只复制单文件 ycc0，在无 Electron 的目录运行自检与 PE', () => {
    expect(invoke('test').status).toBe(0)
    const result = invoke('run', manifest)
    expect(result.status).toBe(0)
    expect(result.stdout.replace(/\r\n/g, '\n')).toBe('* 42\n')
    expect(result.stderr).toBe('')
  })
})
