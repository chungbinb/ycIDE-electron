import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { YCIDE_FILE_EXTENSIONS } from './fileOpen'

// Use per-user registration for the unpacked Windows release as well as installed copies.
const register = `
$ErrorActionPreference = 'Stop'
$exe = $env:YCIDE_ASSOCIATION_EXE
$extensions = $env:YCIDE_ASSOCIATION_EXTENSIONS.Split(',')
$legacyProgId = 'ycIDE.Document'
$capabilitiesPath = 'Software\\ycIDE\\Capabilities'
$user = [Microsoft.Win32.Registry]::CurrentUser
$classes = $user.CreateSubKey('Software\\Classes')
$merged = [Microsoft.Win32.Registry]::ClassesRoot

$class = $classes.CreateSubKey($legacyProgId)
$class.SetValue('', 'ycIDE 文件')
$class.CreateSubKey('DefaultIcon').SetValue('', ('"{0}",0' -f $exe))
$class.CreateSubKey('shell\\open\\command').SetValue('', ('"{0}" "%1"' -f $exe))

$capabilities = $user.CreateSubKey($capabilitiesPath)
$capabilities.SetValue('ApplicationName', 'ycIDE')
$capabilities.SetValue('ApplicationDescription', 'ycIDE 易承语言集成开发环境')
$capabilities.SetValue('ApplicationIcon', ('"{0}",0' -f $exe))
$fileTypes = $capabilities.CreateSubKey('FileAssociations')
$user.CreateSubKey('Software\\RegisteredApplications').SetValue('ycIDE', $capabilitiesPath)

foreach ($extension in $extensions) {
    $suffix = $extension.TrimStart('.')
    $progId = "ycIDE.Document.$suffix"
    $icon = Join-Path $env:YCIDE_ASSOCIATION_ICONS "$suffix.ico"
    if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) { $icon = $exe }
    $class = $classes.CreateSubKey($progId)
    $class.SetValue('', "ycIDE $suffix 文件")
    $class.CreateSubKey('DefaultIcon').SetValue('', ('"{0}",0' -f $icon))
    $class.CreateSubKey('shell\\open\\command').SetValue('', ('"{0}" "%1"' -f $exe))
    $registered = $merged.OpenSubKey($extension)
    $choice = $user.OpenSubKey("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\$extension\\UserChoice")
    $default = if ($registered) { $registered.GetValue('') }
    $chosenProgId = if ($choice) { $choice.GetValue('ProgId') }
    $key = $classes.CreateSubKey($extension)
    if ((-not $default -or $default -eq $legacyProgId) -and -not $chosenProgId) { $key.SetValue('', $progId) }
    $key.CreateSubKey('OpenWithProgids').SetValue($progId, [byte[]] @(), [Microsoft.Win32.RegistryValueKind]::None)
    $fileTypes.SetValue($extension, $progId)
}

Add-Type -Namespace ycIDE -Name ShellNotify -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll")]
public static extern void SHChangeNotify(uint eventId, uint flags, System.IntPtr item1, System.IntPtr item2);
'@
[ycIDE.ShellNotify]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
`

export function registerWindowsFileAssociations(executable: string): void {
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  execFile(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(register, 'utf16le').toString('base64')], {
    env: {
      ...process.env,
      YCIDE_ASSOCIATION_EXE: executable,
      YCIDE_ASSOCIATION_ICONS: join(process.resourcesPath, 'file-icons'),
      YCIDE_ASSOCIATION_EXTENSIONS: YCIDE_FILE_EXTENSIONS.join(','),
    },
    windowsHide: true,
    timeout: 15000,
  }, error => {
    if (error) console.warn('注册 ycIDE 文件关联失败', error.message)
  })
}
