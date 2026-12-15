import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const canRun = process.platform === 'win32' && process.arch === 'x64'

it.skipIf(!canRun)('真实多行编辑框读写中文笔记，重开和空文本保存均不截断', async () => {
  const projectDir = mkdtempSync(join(tmpdir(), '易承 记事本-'))
  try {
    const initial = '原始内容😀\r\n'.repeat(120)
    const modified = '修改后的笔记😀\r\n'.repeat(170) + '末尾'
    const filename = join(projectDir, '笔记.txt')
    for (const name of ['记事本.epp', '_启动窗口.efw', '_启动窗口.eyc']) {
      copyFileSync(resolve('examples/native-notepad', name), join(projectDir, name))
    }
    writeFileSync(filename, initial)
    const result = buildNativeProject({ projectDir, mode: 'run' })
    expect(result.error).toBeUndefined()
    for (const [original, replacement] of [[initial, modified], [modified, '']]) {
      const child = spawn(result.outputFile, [], { cwd: projectDir, stdio: ['ignore', 'pipe', 'pipe'] })
      const exited = new Promise((resolve, reject) => {
        child.once('close', resolve)
        child.once('error', reject)
      })
      let log = ''
      child.stdout.setEncoding('utf8').on('data', chunk => { log += chunk })
      try {
        const script = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace ycIDE -Name NoteProbe -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetDlgItem(System.IntPtr form, int index);
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr Read(System.IntPtr h, int message, int capacity, System.Text.StringBuilder result);
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr Write(System.IntPtr h, int message, int value, string text);
'@
function Read-NoteText([IntPtr]$handle) {
  $buffer = New-Object System.Text.StringBuilder 20000
  $null = [ycIDE.NoteProbe]::Read($handle, 13, $buffer.Capacity, $buffer)
  return $buffer.ToString()
}
$p = Get-Process -Id ${child.pid}
for ($i = 0; $i -lt 100; $i++) {
  $p.Refresh()
  if ($p.MainWindowHandle -ne [IntPtr]::Zero) { break }
  if ($p.HasExited) { throw 'notepad terminated' }
  Start-Sleep -Milliseconds 50
}
$edit = [ycIDE.NoteProbe]::GetDlgItem($p.MainWindowHandle, 4)
$save = [ycIDE.NoteProbe]::GetDlgItem($p.MainWindowHandle, 2)
$open = [ycIDE.NoteProbe]::GetDlgItem($p.MainWindowHandle, 1)
$status = [ycIDE.NoteProbe]::GetDlgItem($p.MainWindowHandle, 5)
if ((Read-NoteText $edit) -cne $env:ORIGINAL_NOTE) { throw 'opened text mismatch' }
$next = [string]$env:NEW_NOTE
$null = [ycIDE.NoteProbe]::Write($edit, 12, 0, $next)
$null = [ycIDE.NoteProbe]::Write($save, 245, 0, $null)
if ((Read-NoteText $status) -cne '已保存   ·   ${Buffer.byteLength(replacement)} 字节') { throw 'failed to save' }
$null = [ycIDE.NoteProbe]::Write($edit, 12, 0, '临时输入')
$null = [ycIDE.NoteProbe]::Write($open, 245, 0, $null)
if ((Read-NoteText $edit) -cne $next) { throw 'reopen mismatch' }
if (-not $p.CloseMainWindow()) { throw 'close failed' }
`
        const probe = spawnSync('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
        ], { encoding: 'utf8', timeout: 12000, windowsHide: true, env: { ...process.env, ORIGINAL_NOTE: original, NEW_NOTE: replacement } })
        expect(probe.error).toBeUndefined()
        expect(probe.status, probe.stderr + log).toBe(0)
        expect(await Promise.race([exited, delay(3000, '未退出', { ref: false })])).toBe(0)
        expect(readFileSync(filename)).toEqual(Buffer.from(replacement))
      } finally {
        if (child.exitCode === null) child.kill()
        await exited.catch(() => undefined)
      }
    }
  } finally {
    await rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}, 35000)
