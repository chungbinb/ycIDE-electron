import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

let projectDir: string
function copyCalculator(name: string): void {
  const example = resolve(name === '标准计算器' ? 'examples/standard-calculator' : 'examples/scientific-calculator')
  for (const file of [name + '.epp', '_启动窗口.eyc', '_启动窗口.efw']) {
    copyFileSync(join(example, file), join(projectDir, file))
  }
}
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-calculator-'))
})
afterEach(() => rmSync(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

it('科学计算器生成包含原生窗口和数学函数的 PE', () => {
  copyCalculator('科学计算器')
  const result = buildNativeProject({ projectDir })
  expect(result.error).toBeUndefined()
  const image = readFileSync(result.outputFile)
  for (const name of ['GetDlgItemTextW', 'SetDlgItemTextW', 'wcstod', 'sin', 'pow', 'sqrt']) {
    expect(image.includes(name)).toBe(true)
  }
})

it.each([
  ['结果.标题 = 到文本 (到数值 (其他.内容))', '未知控件'],
  ['左值.标题 = “1”', '仅支持「内容」'],
  ['结果.标题 = 到文本 (求正弦 (1,))', '无法解析'],
  ['结果.标题 = 到文本 (求次方 (2))', '需要 2 个参数'],
  ['结果.标题 = 到文本 (求正弦 (1, 2))', '需要 1 个参数'],
])('控件表达式报错定位到源码 %s', (statement, error) => {
  copyCalculator('科学计算器')
  const files = new Map([['_启动窗口.eyc', '.子程序 _加法_被单击\n' + statement]])
  const result = buildNativeProject({ projectDir }, files)
  expect(result.error).toContain('_启动窗口.eyc:2：')
  expect(result.error).toContain(error)
})

it('标准计算器生成包含文本操作和系统控件主题的 PE', () => {
  copyCalculator('标准计算器')
  const result = buildNativeProject({ projectDir })
  expect(result.error).toBeUndefined()
  const image = readFileSync(result.outputFile)
  for (const name of ['memcmp', 'memcpy', 'GetWindowTextLengthW', 'WideCharToMultiByte', 'MultiByteToWideChar', 'Microsoft.Windows.Common-Controls']) {
    expect(image.includes(name)).toBe(true)
  }
})

it.skipIf(process.platform !== 'win32' || process.arch !== 'x64').each(['科学计算器', '标准计算器'])('实际单击%s的所有按钮', async name => {
  copyCalculator(name)
  const result = buildNativeProject({ projectDir })
  expect(result.error).toBeUndefined()
  const child = spawn(result.outputFile)
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  try {
    const probe = readFileSync(new URL('../fixtures/calculatorProbe.ps1', import.meta.url), 'utf8')
    const script = '$processId = ' + child.pid + '\n' + probe
    const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      timeout: 12000, windowsHide: true, encoding: 'utf8',
    })
    expect(run.error).toBeUndefined()
    expect(run.status, run.stdout + run.stderr).toBe(0)
  } finally {
    if (child.exitCode === null) child.kill()
    await exited
  }
}, 16000)
