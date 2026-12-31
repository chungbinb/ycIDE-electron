param([string]$Executable,[string]$Mode)
$ErrorActionPreference='Stop'
Add-Type -Namespace Test -Name MCP -MemberDefinition '
[System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr FindWindowEx(System.IntPtr h,System.IntPtr last,string cls,string name);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr SendMessage(System.IntPtr h,int m,System.IntPtr w,System.IntPtr l);'
$app = Start-Process -FilePath $Executable -PassThru
try {
    for($i=0;$i -lt 80;$i++){
        $app.Refresh()
        if($app.HasExited){throw "Program exited with $($app.ExitCode)"}
        if($app.MainWindowHandle.ToInt64()){
            $progress=[Test.MCP]::FindWindowEx($app.MainWindowHandle,0,'msctls_progress32',$null)
            if($progress.ToInt64()){break}
        }
        Start-Sleep -Milliseconds 50
    }
    if(!$progress.ToInt64()){throw 'Progress control missing'}
    $value=[Test.MCP]::SendMessage($progress,0x408,0,0).ToInt32()
    if($value -ne 67){throw "Unexpected progress value $value"}
    [void][Test.MCP]::SendMessage($progress,0x201,1,((12 -shl 16)+42))
    if([Test.MCP]::SendMessage($progress,0x408,0,0).ToInt32() -ne 42){throw 'Mouse event failed'}
    if($Mode -ne "dynamic" -and $app.Modules.ModuleName -match '^yc-.*\.dll$'){throw 'Unexpected runtime library'}
} finally {
    if(!$app.HasExited){$app.Kill();$app.WaitForExit()}
    $app.Dispose()
}
