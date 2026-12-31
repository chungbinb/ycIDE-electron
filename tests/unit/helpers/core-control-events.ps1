param([string]$Executable, [int]$Count, [int]$ProgressId)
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
        $window = [ControlEvents]::Find($app.Id, 1000 + $Count)
        if ($window -ne [IntPtr]::Zero) { break }
        Start-Sleep -Milliseconds 50
    }
    if ($window -eq [IntPtr]::Zero) { throw 'Test window did not initialize' }
    $progress = [ControlEvents]::GetDlgItem($window, $ProgressId)
    for ($i = 0; $i -lt $Count; $i++) {
        $control = [ControlEvents]::GetDlgItem($window, 1001 + $i)
        if ($control -eq [IntPtr]::Zero) { throw "Missing control at index $i" }
        # WM_LBUTTONDOWN at (3, 7) with MK_CONTROL. The handler writes its index + 11.
        [void][ControlEvents]::SendMessageW($control, 0x201, 9, ((7 -shl 16) + 3))
        $position = [ControlEvents]::SendMessageW($progress, 0x408, 0, 0).ToInt32()
        if ($position -ne ($i + 11)) { throw "Index $i returned $position" }
    }
    [void][ControlEvents]::SendMessageW($window, 0x10, 0, 0)
    if ([ControlEvents]::SendMessageW($progress, 0x408, 0, 0).ToInt32() -ne 88) { throw 'WM_CLOSE veto failed' }
} finally {
    if (!$app.HasExited) { $app.Kill(); $app.WaitForExit() }
    $app.Dispose()
}
