import { staticPath } from './staticCoff'
import { fail } from './diagnostic'
import { identifier } from './declarations'

// An ordinal occupies the low 16 bits of an IMAGE_THUNK_DATA entry.
export function dllOrdinal(entry: string): number | undefined {
  if (!/^#[1-9]\d{0,4}$/.test(entry)) return undefined
  const ordinal = Number(entry.slice(1))
  return ordinal <= 0xffff ? ordinal : undefined
}

export interface DllCommand {
  staticFiles?: string[]
  dll: string
  entry: string
  result: string
  params: { type: string; ref: boolean; optional: boolean; array: boolean }[]
}

// Some legacy declarations omit the module for standard Win32 drawing APIs.
// Only fill known imports. Never probe arbitrary DLLs or override explicit paths.
const implicitGdiExports = new Set([
  'CreateFontA', 'CreateFontW', 'SelectObject', 'DeleteObject',
  'CreateDCA', 'CreateDCW', 'PatBlt', 'CreateCompatibleDC', 'DeleteDC', 'CreateCompatibleBitmap', 'BitBlt',
  'CreateSolidBrush', 'CreatePen', 'SetTextColor', 'SetBkMode', 'GetStockObject',
])

const implicitModules=new Map<string,string>()
for(const [moduleName,exports] of Object.entries({
  gdi32:[...implicitGdiExports,'CreateBrushIndirect','CreateHatchBrush','CreatePenIndirect','DeleteEnhMetaFile','Ellipse','ExtFloodFill','FloodFill','GetEnhMetaFileA','LineTo','MoveToEx','PlayEnhMetaFile','Polygon','Polyline','Rectangle','RoundRect','SetBkColor','SetEnhMetaFileBits','SetGraphicsMode','StretchBlt','TextOutA','PolyBezier','EnumFontsA','EnumFontsW'],
  user32:['DrawIcon','DrawTextA','FillRect','FlashWindow','LoadCursorFromFileA','SetClassLongA','SetParent','SetWindowRgn','BringWindowToTop','IsRectEmpty','GetWindowWord','LoadIconA','LoadIconW','keybd_event','SetCapture','ReleaseCapture','ShowCursor','GetMenu','GetSubMenu','InsertMenuA','GetMenuItemID','GetSystemMenu','EnumChildWindows','SetTimer','KillTimer','GetKeyState','ClipCursor','ClientToScreen','ScreenToClient','GetWindowLongA','GetWindowLongW','SetWindowLongW','CallWindowProcW','FindWindowA','FindWindowW','IsIconic','IsWindowVisible','FindWindowExA','FindWindowExW','PostMessageA','PostMessageW','IsWindow','SendMessageA','SendMessageW','SetWindowTextA','GetWindowTextA','GetParent','SetWindowLongA','GetWindowLongA','CallWindowProcA','GetWindowRect','MoveWindow','GetClientRect','GetCursorPos','SetForegroundWindow','ShowWindow','GetPropA','GetPropW','MessageBoxA','MessageBoxW','SetCursorPos','GetDC','ReleaseDC','EnumDisplayDevicesA','EnumDisplaySettingsA'],
  shell32:['DragAcceptFiles','DragQueryFileA','DragQueryFileW','DragFinish','ShellAboutA','ShellAboutW','ShellExecuteA','ShellExecuteW','ShellExecuteExA','ShellExecuteExW','SHBrowseForFolderA','SHGetPathFromIDListA','SHGetSpecialFolderPathA','SHGetSpecialFolderPathW'],
  kernel32:['CreateToolhelp32Snapshot','Process32First','Process32Next','Module32First','Module32Next','GetCurrentProcessId','OpenProcess','TerminateProcess','GetCurrentProcess','GetCurrentThread','SetPriorityClass','SetThreadPriority','GetVersionExA','GetVersionExW','CreateThread','TerminateThread','GetModuleFileNameA','GetModuleFileNameW','GetModuleHandleA','GetModuleHandleW','GetWindowsDirectoryA','GetWindowsDirectoryW','GetShortPathNameA','MultiByteToWideChar','WideCharToMultiByte','WritePrivateProfileStringA','GetPrivateProfileIntA','GetPrivateProfileStringA','GlobalFindAtomA','GlobalAddAtomA','GlobalDeleteAtom','CreateEventA','CreateEventW','OpenEventA','OpenEventW','CloseHandle'],
  ole32:['CoCreateGuid'],
})){
  for(const name of exports)implicitModules.set(name,moduleName)
}

// Keep unused declarations out of the PE import table. Only a bound call
// needs a compatible ABI and a resolvable export on the target machine.
export function readDllCommands(file: string, source: string, commands: Map<string, DllCommand>) {
  let current: DllCommand | undefined
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line || line.startsWith("'") || /^\.版本\s+[23]$/.test(line)) continue
    const location = file + ':' + (index + 1)
    const match = /^\.(DLL命令|参数)\s+(.+)$/i.exec(line)
    if (!match) fail(location, 'DLL 声明格式错误')
    const [name, type = '', third = '', fourth = ''] = match[2].split(/[,，]/, 4).map(v => v.trim().replace(/^"(.*)"$/, '$1'))
    if (/^DLL/i.test(match[1])) {
      if (!identifier.test(name) || commands.has(name)) fail(location, '无效或重复的 DLL 命令名「' + name + '」')
      const entry = !third&&!fourth&&name==='DragQueryFile'?'DragQueryFileA':!third && fourth==='ShellExecuteEx' ? 'ShellExecuteExW' : fourth || name
      const moduleName = third || implicitModules.get(entry) || ''
      const dll = moduleName && !moduleName.includes('.') ? moduleName + '.dll' : moduleName
      current = { dll, entry, result: type === '无返回值' ? '' : type, params: [] }
      if(staticPath(third)||third.toLowerCase()==='user32.lib'){
        const fields=match[2].split(/[,，]/).map(s=>s.trim().replace(/^"(.*)"$/,'$1'))
        let i=3
        while(staticPath(fields[i]??''))i++
        current.staticFiles=fields.slice(2,i)
        current.entry=fields[i]??''
      }
      commands.set(name, current)
    } else {
      if (!current) fail(location, '参数缺少所属 DLL 命令')
      current.params.push({ type: type || '整数型', ref: /传址|参考/.test(third), optional: third.includes('可空'), array: third.includes('数组') || !!fourth })
    }
  }
}
