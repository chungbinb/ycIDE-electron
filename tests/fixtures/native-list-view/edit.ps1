$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ListViewProbe {
    public delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] public static extern bool EnumThreadWindows(uint id, Visit callback, IntPtr data);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr parent, int id);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);

    public static IntPtr FindForm(uint thread) {
        IntPtr result = IntPtr.Zero;
        EnumThreadWindows(thread, delegate(IntPtr h, IntPtr unused) {
            if(GetDlgItem(h,1) == IntPtr.Zero || GetDlgItem(h,3) == IntPtr.Zero) return true;
            result=h;
            return false;
        },IntPtr.Zero);
        return result;
    }
}
'@

function Test-ListViewLabel([IntPtr]$List, [int]$Character, [int]$Key) {
    # Select the first row and give the list keyboard focus without manipulating the desktop mouse.
    [void][ListViewProbe]::PostMessageW($List,0x201,1,0x001f002c)
    [void][ListViewProbe]::PostMessageW($List,0x202,0,0x001f002c)
    Start-Sleep -Milliseconds 100
    $edit = [ListViewProbe]::SendMessageW($List,0x1076,0,0) # LVM_EDITLABELW
    if ($edit -eq [IntPtr]::Zero) { throw 'Cannot edit label' }
    [void][ListViewProbe]::SendMessageW($edit,0xb1,0,-1) # EM_SETSEL
    [void][ListViewProbe]::SendMessageW($edit,0x102,$Character,0)
    [void][ListViewProbe]::PostMessageW($edit,0x100,$Key,0)
    for ($i=0;$i -lt 40;$i++) {
        Start-Sleep -Milliseconds 25
        if ([ListViewProbe]::SendMessageW($List,0x1018,0,0) -eq [IntPtr]::Zero) { return }
    }
    throw 'Editing did not finish'
}

$program = Start-Process -FilePath $env:YC_LIST_TEST_EXE -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru
try {
    if (!$program.WaitForInputIdle(6000)) { throw 'Window did not start' }
    $program.Refresh()
    foreach ($thread in $program.Threads) {
        $form = [ListViewProbe]::FindForm($thread.Id)
        if ($form -ne [IntPtr]::Zero) { break }
    }
    if (!$form.ToInt64()) { throw 'Test form missing' }
    # A hidden list cancels LVN_ENDLABELEDIT. Keep the test window visible offscreen and inactive.
    [void][ListViewProbe]::SetWindowPos($form,0,-26000,-26000,0,0,0x55)
    $first = [ListViewProbe]::GetDlgItem($form,1)
    $second = [ListViewProbe]::GetDlgItem($form,2)
    $header = [ListViewProbe]::SendMessageW($second,0x101f,0,0) # LVM_GETHEADER
    $icons = [ListViewProbe]::SendMessageW($second,0x1002,1,0) # LVM_GETIMAGELIST / LVSIL_SMALL
    $headerIcons = [ListViewProbe]::SendMessageW($header,0x1209,0,0) # HDM_GETIMAGELIST
    if (!$icons.ToInt64() -or !$headerIcons.ToInt64() -or $icons -eq $headerIcons) {
        throw 'Missing or overwritten header image list'
    }
    Test-ListViewLabel $first 90 13 # commit Z
    Test-ListViewLabel $first 88 27 # cancel X
    [void][ListViewProbe]::SendMessageW($first,0x100,32,0) # space toggles the checkbox
    Test-ListViewLabel $second 82 13 # event rejects R
    [void][ListViewProbe]::SendMessageW([ListViewProbe]::GetDlgItem($form,3),0xf5,0,0)
} finally {
    if (!$program.HasExited) {
        [void]$program.CloseMainWindow()
        if (!$program.WaitForExit(1000)) { $program.Kill(); [void]$program.WaitForExit(1500) }
    }
    $program.Dispose()
}
