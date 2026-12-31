param([string]$Executable)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ControlEvents {
    delegate bool Visit(IntPtr h, IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr context);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h, int message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern int GetWindowLongW(IntPtr h,int key);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] public static extern IntPtr GetPropW(IntPtr h,string key);
    public static IntPtr Find(int process, int id) {
        IntPtr window = IntPtr.Zero;
        EnumWindows((h,c) => {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid == process && GetDlgItem(h,id) != IntPtr.Zero) window = h;
            return window == IntPtr.Zero;
        }, IntPtr.Zero);
        return window;
    }
}
"@
$app = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
try {
    for ($i = 0; $i -lt 100; $i++) {
        if($app.HasExited){throw "Exit $($app.ExitCode)"}
        $window = [ControlEvents]::Find($app.Id, 1008)
        if ($window -ne [IntPtr]::Zero) { break }
        Start-Sleep -Milliseconds 50
    }
    if ($window -eq [IntPtr]::Zero) { throw 'Test window did not initialize' }
    $progress = [ControlEvents]::GetDlgItem($window, 1001)
    function Read-ControlValue($id,$msg) {
        [ControlEvents]::SendMessageW([ControlEvents]::GetDlgItem($window,$id),$msg,0,0).ToInt64()
    }
    $sheet=[ControlEvents]::GetDlgItem($window,1002)
    function Send-SheetMouse($msg,$x,$y){
        [void][ControlEvents]::SendMessageW($sheet,$msg,0,(($y -shl 16) + $x))
    }
    Send-SheetMouse 0x201 145 32
    if((Read-ControlValue 1001 0x408) -ne 15){throw 'Cursor event failed'}
    Send-SheetMouse 0x202 50 32
    if((Read-ControlValue 1001 0x408) -ne 16){throw 'Selection event failed'}
    Send-SheetMouse 0x201 10 48
    Send-SheetMouse 0x202 10 58
    if((Read-ControlValue 1001 0x408) -ne 17){throw 'Row sizing failed'}
    Send-SheetMouse 0x201 130 10
    Send-SheetMouse 0x202 140 10
    if((Read-ControlValue 1001 0x408) -ne 18){throw 'Column sizing failed'}
    $nav=[ControlEvents]::GetDlgItem($window,1003)
    foreach($button in 3,5,6){
        [void][ControlEvents]::SendMessageW([ControlEvents]::GetDlgItem($nav,$button),0xF5,0,0)
        $value=Read-ControlValue 1001 0x408
        if($value -ne @{3=11;5=12;6=13}[$button]){throw "Navigator $button returned $value"}
    }
    if((Read-ControlValue 1004 0x147) -lt 0){throw 'Drive missing'}
    if((Read-ControlValue 1005 0x18B) -lt 1){throw 'Folder missing'}
    if((Read-ControlValue 1006 0x18B) -ne 2 -or (Read-ControlValue 1006 0x190) -ne 2){throw "File count $(Read-ControlValue 1006 0x18B) selected $(Read-ControlValue 1006 0x190)"}
    foreach($id in 1004,1005,1006){
        if(!(Read-ControlValue $id 0x31)){throw "Missing font $id"}
        if($id -gt 1004 -and !([ControlEvents]::GetWindowLongW([ControlEvents]::GetDlgItem($window,$id),-16) -band 0x800000)){throw 'Border missing'}
    }
    $picker=[ControlEvents]::GetDlgItem($window,1007)
    if([ControlEvents]::GetPropW($picker,'yc.color').ToInt32() -ne 197121 -or ![ControlEvents]::GetPropW($picker,'yc.transparent').ToInt32()){throw 'Picker failed'}
    if(([ControlEvents]::GetWindowLongW([ControlEvents]::GetDlgItem($window,1008),-16) -band 0x140) -ne 0x140){throw 'Spin style missing'}
} finally {
    if (!$app.HasExited) { $app.Kill(); $app.WaitForExit() }
    $app.Dispose()
}
