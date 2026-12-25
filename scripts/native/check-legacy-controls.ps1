# Run against the temporary output directory printed by check-e-samples.mjs --emit.
param([Parameter(Mandatory)][string]$BuildRoot)
$ErrorActionPreference = 'Stop'
Add-Type -Namespace YcNativeControls -Name Probe -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetDlgItem(System.IntPtr h, int id);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr SendMessageW(System.IntPtr h,int msg,System.IntPtr wp,System.IntPtr lp);
public static string ClassOf(System.IntPtr h){var s=new System.Text.StringBuilder(128); GetClassNameW(h,s,128); return s.ToString();}
private delegate bool Visit(System.IntPtr h,System.IntPtr unused);
[System.Runtime.InteropServices.DllImport("user32.dll")]
private static extern bool EnumWindows(Visit callback,System.IntPtr unused);
[System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
private static extern int GetClassNameW(System.IntPtr h,System.Text.StringBuilder s,int n);
public static System.IntPtr FindOwned(uint pid) {return Locate(pid,"ycIDE.NativeWindow");}
public static System.IntPtr Locate(uint pid, string name) {
  System.IntPtr found=System.IntPtr.Zero;
  EnumWindows(delegate(System.IntPtr h,System.IntPtr unused) {
    uint owner;
    GetWindowThreadProcessId(h,out owner);
    if(owner==pid) {
      var s=new System.Text.StringBuilder(256);
      GetClassNameW(h,s,256);
      if(s.ToString().StartsWith(name)){found=h;return false;}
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
[System.Runtime.InteropServices.DllImport("user32.dll",EntryPoint="SendMessageW",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int ReadText(System.IntPtr h,int msg,System.IntPtr wp,System.Text.StringBuilder text);
"@
function Test-SampleDialog($tree,$path,$insert,$expected) {
  $app=Start-Process -FilePath $path -WorkingDirectory (Split-Path -LiteralPath $path) -WindowStyle Hidden -PassThru
  try{
    $h=[IntPtr]::Zero
    for($i=0;$i -lt 35 -and !$h.ToInt64();$i++) {
      if($app.HasExited){throw "exit $($app.ExitCode)"}
      Start-Sleep -Milliseconds 75
      $h=[YcNativeControls.Probe]::FindOwned($app.Id)
    }
    if(!$h.ToInt64()){throw '没有找到程序主窗体'}
    Start-Sleep -Milliseconds 400
    $cls=if($tree){'SysTreeView32'}else{'SysListView32'}
    $caption=if($tree){'取项目数'}else{'取表项数'}
    $idx=if($tree){37}else{53}
    $ctrl=[YcNativeControls.Probe]::GetDlgItem($h,$idx)
    $actual=[YcNativeControls.Probe]::ClassOf($ctrl)
    if($actual -ne $cls){throw "控件 $ctrl $actual"}
    $btn=[YcNativeControls.Probe]::Find($h,0,'Button',$caption)
    $dialog=[YcNativeControls.Probe]::Locate($app.Id,"#32770")
    if($dialog.ToInt64()){
      $text=[System.Text.StringBuilder]::new(120)
      [void][YcNativeControls.Probe]::ReadText([YcNativeControls.Probe]::GetDlgItem($dialog,65535),13,120,$text)
      throw "启动消息 $text"
    }
    if(!$btn.ToInt64() -or !$ctrl.ToInt64()){throw "未找到 $cls $ctrl $btn"}
    $msg=if($tree){0x1105}else{0x1004}
    $insertButton=[YcNativeControls.Probe]::GetDlgItem($h,$insert)
    [void][YcNativeControls.Probe]::PostMessageW($insertButton,245,0,0)
    if($insert -ne 37){
      for($n=0;$n -lt 600 -and !$app.HasExited;$n++){
        Start-Sleep -Milliseconds 60
        $timer=[YcNativeControls.Probe]::Locate($app.Id,"#32770")
        if($timer.ToInt64()){break}
      }
      if(!$timer.ToInt64()){throw "无计时框 $($app.ExitCode)"}
      Start-Sleep -Milliseconds 100
      [void][YcNativeControls.Probe]::PostMessageW($timer,273,1,0)
    }
    Start-Sleep -Milliseconds 240
    $count=[YcNativeControls.Probe]::SendMessageW($ctrl,$msg,0,0).ToInt32()
    if($app.HasExited){throw "提前退出 $($app.ExitCode)"}
    if($count -ne $expected){throw "控件项目数应为 $expected，实际为 $count"}
    [void][YcNativeControls.Probe]::PostMessageW($btn,245,0,0)
    for($n=0;$n -lt 32;$n++){
      Start-Sleep -Milliseconds 60
      $dlg=[YcNativeControls.Probe]::Locate($app.Id,"#32770")
      if($dlg.ToInt64()){break}
    }
    if(!$dlg.ToInt64()){throw "未找到结果框 $count"}
    Start-Sleep -Milliseconds 120
    $s=[System.Text.StringBuilder]::new(120)
    [void][YcNativeControls.Probe]::ReadText([YcNativeControls.Probe]::GetDlgItem($dlg,65535),13,120,$s)
    if($s.ToString() -notmatch "(^|：)$count$"){throw "期望 $count 实际 $s"}
    [void][YcNativeControls.Probe]::PostMessageW($dlg,273,1,0)
    Start-Sleep -Milliseconds 150
    [void][YcNativeControls.Probe]::PostMessageW($h,16,0,0)
    if(!$app.WaitForExit(2600)){throw '关闭失败'}
    if($app.ExitCode -ne 0){throw "exit $($app.ExitCode)"}
    "PASS $cls $insert $count $s"
  }
  finally{if(!$app.HasExited){$app.Kill()};$app.Dispose()}
}
$target=Get-Content -LiteralPath (Join-Path $BuildRoot 'target.json') -Raw | ConvertFrom-Json
if($target.staticLink -or !$target.emit){throw '需要普通编译的可执行文件'}
$rows=Get-Content -LiteralPath (Join-Path $BuildRoot 'report.json') -Raw | ConvertFrom-Json
foreach($name in '树型框操作类','超级列表框操作类'){
  $row=@($rows | Where-Object { [IO.Path]::GetFileName($_.file) -eq "$name.e" })
  if($row.Count -ne 1 -or $row[0].stage -ne 'ok'){throw "$name 编译结果缺失"}
  $exe=Join-Path $BuildRoot $row[0].exe
  if($name -eq '树型框操作类'){
    Test-SampleDialog $true $exe 22 10000
  }else{
    # The two bulk actions append 10,000 rows to an initial one-row array.
    Test-SampleDialog $false $exe 37 1
    Test-SampleDialog $false $exe 36 10001
    Test-SampleDialog $false $exe 18 10001
  }
}
