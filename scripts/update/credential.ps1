param([ValidateSet('save','get','stdin')][string]$Mode = 'save',
      [string]$Account = 'update_ycide')
$ErrorActionPreference = 'Stop'
if ($Account -notmatch '^[A-Za-z0-9._-]+$') { throw 'Invalid account name' }
$target = "ycIDE:ftps:update.ycide.dev:$Account"
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PublishCredential {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct Entry {
        public uint flags, type;
        public string target, comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME time;
        public uint size;
        public IntPtr data;
        public uint persist, count;
        public IntPtr attributes;
        public string alias, username;
    }
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredWriteW(ref Entry credential, uint flags);
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredReadW(string target, uint type, uint flags, out IntPtr result);
    [DllImport("advapi32.dll")]
    public static extern void CredFree(IntPtr result);
}
'@
$ptr = [IntPtr]::Zero
if ($Mode -eq 'get') {
    if (![Console]::IsOutputRedirected) { throw 'Credential output to the terminal is disabled.' }
    if (![PublishCredential]::CredReadW($target, 1, 0, [ref]$ptr)) { throw 'Run npm run release:setup first.' }
    try {
        $entry = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][PublishCredential+Entry])
        $bytes = New-Object byte[] $entry.size
        [Runtime.InteropServices.Marshal]::Copy($entry.data, $bytes, 0, $bytes.Length)
        [Console]::OpenStandardOutput().Write($bytes, 0, $bytes.Length)
    } finally { [PublishCredential]::CredFree($ptr) }
    exit
}
if ($Mode -eq 'stdin') {
    $password = ConvertTo-SecureString ([Console]::ReadLine()) -AsPlainText -Force
} else {
    $password = Read-Host "FTPS password for $Account" -AsSecureString
}
if (!$password.Length) { throw 'Empty password' }
$entry = New-Object PublishCredential+Entry
$entry.target = $target
$entry.username = $Account
$entry.type = 1
$entry.persist = 2
$entry.size = 2 * $password.Length
$entry.data = [Runtime.InteropServices.Marshal]::SecureStringToCoTaskMemUnicode($password)
try {
    if (![PublishCredential]::CredWriteW([ref]$entry, 0)) { throw 'Failed to store Windows credential.' }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($entry.data)
    $password.Dispose()
}
Write-Host "Saved Windows credential $target"
