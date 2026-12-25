param([string]$Program,[int]$Expected,[string]$Library)
$ErrorActionPreference = 'Stop'
Add-Type -Namespace YcNative -Name Probe -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetDlgItem(System.IntPtr h, int id);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr SendMessageW(System.IntPtr h,int msg,System.IntPtr wp,System.IntPtr lp);
[System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int GetWindowTextW(System.IntPtr h,System.Text.StringBuilder text,int size);
private delegate bool Visit(System.IntPtr h,System.IntPtr unused);
[System.Runtime.InteropServices.DllImport("user32.dll")]
private static extern bool EnumWindows(Visit callback,System.IntPtr unused);
[System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
private static extern int GetClassNameW(System.IntPtr h,System.Text.StringBuilder s,int n);
public static System.IntPtr FindOwned(uint pid) {
  System.IntPtr found=System.IntPtr.Zero;
  EnumWindows(delegate(System.IntPtr h,System.IntPtr unused) {
    uint owner;
    GetWindowThreadProcessId(h,out owner);
    if(owner==pid) {
      var s=new System.Text.StringBuilder(256);
      GetClassNameW(h,s,256);
      if(s.ToString()=="ycIDE.NativeWindow" || s.ToString().StartsWith("ycIDE.NativeWindow.",System.StringComparison.Ordinal)){found=h;return false;}
    }
    return true;
  }, System.IntPtr.Zero);
  return found;
}
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="FindWindowExW",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr Find(System.IntPtr parent,System.IntPtr after,string cls,string title);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetWindowThreadProcessId(System.IntPtr h,out uint id);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool PostMessageW(System.IntPtr h,uint m,System.IntPtr w,System.IntPtr l);
"@
$child = Start-Process -FilePath $Program -WorkingDirectory (Split-Path $Program) -WindowStyle Hidden -PassThru
try {
  $h = [IntPtr]::Zero
  for ($i=0;$i -lt 80 -and !$child.HasExited;$i++) {
    Start-Sleep -Milliseconds 50
    $h = [YcNative.Probe]::FindOwned($child.Id)
    if ($h -ne [IntPtr]::Zero) { break }
  }
  if ($h -eq [IntPtr]::Zero) {throw "No window, status $($child.ExitCode)"}
  Start-Sleep -Milliseconds 350
  $count=0
  for ($i=1;$i -le 100;$i++) {
    if ([YcNative.Probe]::GetDlgItem($h,$i) -ne [IntPtr]::Zero) { $count++ }
  }
  if ($count -lt $Expected) {throw "Found $count controls, expected $Expected. Status $($child.ExitCode)"}
  if ($Library -eq 'native-sdk') {
    $button = [YcNative.Probe]::GetDlgItem($h,1)
    foreach ($expectedText in @('7','14')) {
      [void][YcNative.Probe]::SendMessageW($button,245,[IntPtr]::Zero,[IntPtr]::Zero)
      $value=New-Object System.Text.StringBuilder 32
      [void][YcNative.Probe]::GetWindowTextW($button,$value,32)
      if ($value.ToString() -ne $expectedText) {throw "Unexpected SDK button text $value"}
    }
  }
  if ($Library -eq 'ecompress-2') {
    $status = [YcNative.Probe]::GetDlgItem($h,5)
    $bar = [YcNative.Probe]::GetDlgItem($h,4)
    foreach ($id in @(8,9)) {
      [void][YcNative.Probe]::SendMessageW([YcNative.Probe]::GetDlgItem($h,$id),245,[IntPtr]::Zero,[IntPtr]::Zero)
      $message=New-Object System.Text.StringBuilder 256
      [void][YcNative.Probe]::GetWindowTextW($status,$message,256)
      $percent = [YcNative.Probe]::SendMessageW($bar,1032,[IntPtr]::Zero,[IntPtr]::Zero).ToInt32()
      if (!$message.Length -or ($id -eq 8 -and ($percent -ne 100 -or $message.ToString() -notmatch '7')) -or ($id -eq 9 -and $message.ToString() -match '7 ')) {throw "ZIP event $id ($percent) $message"}
    }
  }
  if ($Library -in @('figures','echartbar')) {
    $button=if ($Library -eq 'figures') {3} else {5}
    $label=if ($Library -eq 'figures') {2} else {5}
    $target=[YcNative.Probe]::GetDlgItem($h,$label)
    $before=New-Object System.Text.StringBuilder 256
    $after=New-Object System.Text.StringBuilder 256
    [void][YcNative.Probe]::GetWindowTextW($target,$before,256)
    [void][YcNative.Probe]::SendMessageW([YcNative.Probe]::GetDlgItem($h,$button),245,[IntPtr]::Zero,[IntPtr]::Zero)
    [void][YcNative.Probe]::GetWindowTextW($target,$after,256)
    if (!$after.Length -or $before.ToString() -eq $after.ToString() -or ($Library -eq 'figures' -and $after.ToString() -notmatch '5')) { throw "Button did not update expected text" }
  }
  [void][YcNative.Probe]::PostMessageW($h,16,[IntPtr]::Zero,[IntPtr]::Zero)
  if (!$child.WaitForExit(5000) -or $child.ExitCode -ne 0) {throw "Exit status $($child.ExitCode)"}
  Write-Output "controls=$count"
} finally {
  if (!$child.HasExited) {$child.Kill();$child.WaitForExit()}
}
