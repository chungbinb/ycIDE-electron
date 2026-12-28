param([int]$ParentId, [switch]$NoRestart)
$ErrorActionPreference = 'Stop'
if ($ParentId -le 0 -or (Split-Path -Leaf $PSScriptRoot) -notmatch '^\.ycide-update-[a-z0-9]{6}$') { throw 'Invalid staging directory' }
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'ycIDE.exe'
$parent = Get-Process -Id $ParentId -ErrorAction SilentlyContinue
# Open the process handle before signalling readiness. The parent can exit immediately.
if ($parent) { [void]$parent.Handle }
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'ready'), '1')
if ($parent -and !$parent.WaitForExit(120000)) { throw 'ycIDE did not exit' }

if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'confirmed'))) { exit 1 }

function TargetPath($relative) {
    $target = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $relative))
    if (!$target.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) -or
        $relative -match '[:\\]|(^|/)\.\.?(/|$)|^(compiler|\.ycide-update[^/]*)(/|$)') {
        throw "Invalid path: $relative"
    }
    for ($p = $target; $p -ne $root; $p = [IO.Path]::GetDirectoryName($p)) {
        if ((Test-Path -LiteralPath $p) -and
            ([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Linked path: $relative"
        }
    }
    return $target
}

$done = New-Object Collections.Stack
try {
    $plan = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'plan.json') -Encoding UTF8 -Raw | ConvertFrom-Json
    $i = 0
    foreach ($file in $plan) {
        $target = TargetPath $file.path
        $new = Join-Path $PSScriptRoot "$i.new"
        $backup = Join-Path $PSScriptRoot "$i.old"
        $stream = [IO.File]::OpenRead($new)
        $algorithm = [Security.Cryptography.SHA256]::Create()
        try { $digest = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '') }
        finally { $algorithm.Dispose(); $stream.Dispose() }
        if ($digest -ne $file.sha256) {
            throw "Staged file changed: $target"
        }
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        if ([IO.File]::Exists($target)) {
            [IO.File]::Replace($new, $target, $backup)
        } else {
            [IO.File]::Move($new, $target)
        }
        $done.Push(@{target=$target; backup=$backup})
        $i++
    }
    if (!$NoRestart) { Start-Process -FilePath $exe -WorkingDirectory $root }
} catch {
    $reason = $_.Exception.Message
    $failed = $false
    foreach ($item in $done) {
        try {
            if ([IO.File]::Exists($item.backup)) {
                [IO.File]::Replace($item.backup, $item.target, $item.backup + '.failed')
            } else {
                [IO.File]::Delete($item.target)
            }
        } catch { $failed = $true; $reason += [Environment]::NewLine + $_.Exception.Message }
    }
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'error.txt'), $reason)
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show("更新失败，请检查以下文件并保留备份目录。$PSScriptRoot  $reason", 'ycIDE')
    if (!$failed -and !$NoRestart) { Start-Process -FilePath $exe -WorkingDirectory $root }
    exit 1
}
Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force
