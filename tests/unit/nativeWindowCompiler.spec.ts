import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-native-window-'))
  for (const file of ['原生窗口.epp', '_启动窗口.efw', '_启动窗口.eyc']) {
    copyFileSync(new URL(`../fixtures/native-window/${file}`, import.meta.url), join(projectDir, file))
  }
})
afterEach(() => rmSync(projectDir, { recursive: true, force: true }))

it('生成 Windows GUI PE，并使用未保存的窗口标题', () => {
  const form = JSON.parse(readFileSync(join(projectDir, '_启动窗口.efw'), 'utf8'))
  form.title = '未保存的标题'
  const result = buildNativeProject({ projectDir }, new Map([['_启动窗口.efw', JSON.stringify(form)]]))
  expect(result.error).toBeUndefined()
  const image = readFileSync(result.outputFile)
  expect(image.readUInt16LE(image.readUInt32LE(0x3c) + 24 + 68)).toBe(2)
  expect(image.includes('RegisterClassExW')).toBe(true)
  expect(image.includes(Buffer.from('未保存的标题', 'utf16le'))).toBe(true)
})

it('指出原生后端暂未支持的控件', () => {
  const form = JSON.stringify({ name: '_启动窗口', controls: [{ name: '图片框1', type: '图片框' }] })
  const result = buildNativeProject({ projectDir }, new Map([['_启动窗口.efw', form]]))
  expect(result).toMatchObject({ success: false, error: expect.stringContaining('暂不支持控件「图片框1」') })
})

it.skipIf(!canRun)('在 Windows 创建实际窗口，执行创建和按钮事件，再正常关闭', async () => {
  const result = buildNativeProject({ projectDir, mode: 'run' })
  expect(result.error).toBeUndefined()
  const child = spawn(result.outputFile, [], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  try {
    expect(child.pid).toBeDefined()
    const verifyWindow = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace ycIDE -Name WindowProbe -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="FindWindowExW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr FindChild(System.IntPtr parent, System.IntPtr after, string className, System.IntPtr title);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr SendMessage(System.IntPtr window, uint msg, System.IntPtr wParam, System.IntPtr lParam);
'@
$process = Get-Process -Id ${child.pid}
for ($i = 0; $i -lt 100; $i++) {
  $process.Refresh()
  if ($process.MainWindowHandle -ne [IntPtr]::Zero) { break }
  if ($process.HasExited) { throw 'native process exited before showing a window' }
  Start-Sleep -Milliseconds 50
}
if ($process.MainWindowTitle -ne '自研编译器窗口') { throw "unexpected window: $($process.MainWindowTitle)" }
$zero = [IntPtr]::Zero
$window = $process.MainWindowHandle
$button = [ycIDE.WindowProbe]::FindChild($window, $zero, 'Button', $zero)
$label = [ycIDE.WindowProbe]::FindChild($window, $zero, 'Static', $zero)
$input = [ycIDE.WindowProbe]::FindChild($window, $zero, 'Edit', $zero)
if ($button -eq $zero -or $label -eq $zero -or $input -eq $zero) { throw 'missing native controls' }
$null = [ycIDE.WindowProbe]::SendMessage($button, 0x00f5, $zero, $zero)
if (-not $process.CloseMainWindow()) { throw 'could not close window' }
`
    const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(verifyWindow, 'utf16le').toString('base64')], {
      timeout: 11000, windowsHide: true, encoding: 'utf8',
    })
    expect(probe.error).toBeUndefined()
    expect(probe.status, probe.stderr).toBe(0)
    expect(await Promise.race([exited, delay(3000, '未退出', { ref: false })])).toBe(0)
    expect(stdout.replace(/\r\n/g, '\n')).toBe('* 17\n* 42\n* 19\n')
  } finally {
    if (child.exitCode === null) child.kill()
    await exited.catch(() => undefined)
  }
}, 15000)
