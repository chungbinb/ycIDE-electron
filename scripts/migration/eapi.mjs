// 兼容 3.1 的中文命令名，保留 3.2 的原始槽号。未接入者单独标为仅接口。
export function configureEapi(files) {
  const info = files['eapi.library.json']
  const commands = files['eapi.commands.ycmd.json']
  const types = { 系统信息:'System', 硬盘信息:'Disk', CPU信息:'Cpu', BIOS信息:'Bios', 网卡信息:'Adapter', 进程信息:'Process', 矩形数据: 'Rect', 显示模式信息: 'Mode', 文件版本信息: 'Version', 打印信息: 'PrintInfo' }
  for (const t of info.dataTypes) if (types[t.name]) t.nativeType = 'yceapi::' + types[t.name]
  const old = { 打开屏幕: '打开监视器', 关闭屏幕: '关闭监视器', 是否联网: '是否与互联网连接', 格式化字符串: '格式化文本' }
  const native = {
    SimulateKey:'keys(yceapi::key({0}),yceapi::key({1|0}),yceapi::key({2|0}))',
    SimulateMouse:'mouse({0},{1},{2|0})',
    GetHDInfo:'disk({0},{1|0})',PopupCdrom:'tray(true)',CloseCdrom:'tray(false)',
    IsDiskInside_10:'processes()',SimulateKey_11:'requestClose({0})',GetDllList:'modules({0})',GetHungProgramList:'hung()',
    GetSystemInfo:'systemInfo({0})',GetBiosInfo:'bios({0})',GetCpuInfo:'cpu({0})',
    AddRightMenu:'menu({0|L"*"}, {1}, {2|L""}, {3|L""}, {4|L""}, {5|false})',
    DeleteRightMenu:'menu({0},{1},nullptr,L"",L"",false)',
    DeleteTempFile:'cleanup({0|0})',
    GetIconFromResource:'extract({0},{1|0},{2|L""},{3|0})',GetIEVersion:'ieVersion()',
    CreateProgramGroup:'group({0},{1|0},true)',DeleteProgramGroupGroup:'group({0},{1|0},false)',
    CreateProgramItem:'link({0},{1},{2},{3|0})',DeleteProgramItem:'link({0},{1},nullptr,{2|0})',
    GetApapterList:'adapters()',GetLocalAdapterName:'adapter({0|1},false)',GetLocalMac:'adapter({0|1},true)',
    GetRemoteName:'resolve({0},true)',GetRemoteName_47:'resolve({0},false)',GetNetList:'providers()',
    OpenSysWindow:'panel({0},{1|L""})',
    HideDesktopIcon:'shellVisible(0,false)',ShowDesktopIcon:'shellVisible(0,true)',
    HideTaskBar:'shellVisible(1,false)',ShowTaskBar:'shellVisible(1,true)',
    HideClock:'shellVisible(2,false)',ShowClock:'shellVisible(2,true)',
    HideStartButton:'shellVisible(3,false)',ShowStartButton:'shellVisible(3,true)',
    SetDeskWallPaper:'wallpaper({0},{1|0})',SetResolveRatio:'resolution({0},{1},{2|0},{3|0})',
    GetScreenBitma:'screenshot({0|yceapi::Rect()},{1|2},{2|L""})',
    GetAllWindowsList:'windows()',NetAddConnection:'networkDrive({1},{0})',CancelNetConnection:'networkDrive({0},nullptr)',
    NetSendMessage:'message({0|L""},{1})',GetDiskNumber:'diskId()',
    GetKeyboardLockState: 'keyLight({0|0})',
    GetDrivesNum: 'driveCount({0|0})',
    GetDrivesList: 'drives({0|0})',
    GetCdrom: 'cdrom()',
    IsDiskInside: 'hasDisc()',
    GetFileVersionInfoW: 'fileVersion({0}, {1})',
    GetCpuUsges: 'cpuUsage()',
    GetMemoryInfo: 'memory({0|0})',
    GetAudioCard: 'soundCard()',
    OpenMonitor: 'monitor(true)',
    CloseMonitor: 'monitor(false)',
    GetFontList: 'fonts()',
    AddFont: 'installFont({0})',
    RemoveFont: 'uninstallFont({0})',
    GetImageWidth: 'image({0}).width',
    GetImageHeight: 'image({0}).height',
    GetShortCutTarget: 'shortcut({0}, yceapi::out({1|nullptr}), yceapi::out({2|nullptr}), yceapi::out({3|nullptr}), yceapi::out({4|nullptr}), yceapi::out({5|nullptr}), yceapi::out({6|nullptr}), yceapi::out({7|nullptr}))',
    RunEmailAddr: 'open({0}, true)',
    IsConnectToInternet: 'online()',
    IsLoginNet: 'network()',
    OpenURL: 'open({0|nullptr}, false)',
    SetDiaphaneity: 'transparency({0}, {1|255}, {2|-1}, {3|false})',
    GetVideoList: 'modes()',
    GetCurVideo: 'mode()',
    ChangeUnit: 'convert({0}, {1|0}, {2|0})',
    GetPointRGB: 'pixel({0}, {1}, {2})',
    SetCapture: 'capture({0})',
    ReleaseCapture: 'release()',
    GetWindowTextW: 'windowText({0},false)',
    GetClassNameW: 'windowText({0},true)',
    GetHwndFromPoint: 'atCursor()',
    sprintf: 'format({args})',
    GetPrinterList: 'printers()',
    GetDefaultPrinterW: 'defaultPrinter()',
    SetDefaultPrinterW: 'setPrinter({0})',
    OpenPrintSetDlg: 'printerDialog({0|0}, yceapi::out({1|nullptr}))',
    GetMoniterDPI: 'dpi({0|0})',
    HideCursor: 'showMouse(false)',
    ShowCursor: 'showMouse(true)',
    GetPictureFormat: 'image({0}).format',
    MessageBeep: 'beep({0|0})',
    RoundedWindow: 'rounded({0}, {1|12}, {2|12})',
    SetForegroundWindow: 'onTop({0}, {1|false})',
  }
  const extra = {
    SetAutoRun: 'setAutoRun({0}, {1}, {2|0})',
    ClearHistory: 'clearHistory({0|0})',
    AddButtonToIE: 'addButtonToIE({0}, {1}, {2}, {3|nullptr}, {4|true})',
    DeleteButtonFromIE: 'deleteButtonFromIE({0})',
    GetRemoteMac: 'remoteMac({0})',
    GetGroupList: 'groups({0|nullptr})',
    GetComputerList: 'computers({0|nullptr})',
    CheckPort: 'checkPort({0}, {1|nullptr})',
    GetShareResourceList: 'shares({0|nullptr}, {1|0})',
    CancelAutoRun: 'cancelAutoRun({0})',
  }
  const bindings = [], extraBindings = []
  for (const c of commands.commands) {
    const name = c.commandId.split('.')[1]
    if (name === 'SetAutoRun') c.summary = '仅支持当前用户的注册表或启动组，程序文件名应为绝对路径。'
    if (name === 'ClearHistory') c.summary = '仅清除当前用户指定的历史列表值，支持类型 0、5、6、7、8。其他类型或操作失败返回假，不删除文件、密码或收藏夹。'
    if (c.commandIndex===11) c.summary='请求本程序创建的直接子进程正常退出。接受进程号、文件名或窗口标题，多个匹配时拒绝。不会强制结束进程。'
    if (c.commandIndex===23) c.summary='为当前用户添加文件右键菜单。仅允许绑定当前程序，可省略命令行。首次写入前显示确认。'
    if (c.commandIndex===24) c.summary='移除当前程序注册的右键菜单。'
    if (c.commandIndex===26) c.summary='经系统确认清空回收站，或将当前用户临时目录中过期的普通临时文件送入回收站。'
    if (c.commandIndex===74) {
      c.returnType='字节集'
      c.summary='返回 BMP 字节集。另可选择保存文件或复制到剪贴板，失败返回空字节集。'
    }
    if ([1,2].includes(c.commandIndex)) c.summary+=' 只对本进程窗口生效。'
    if (old[c.displayName]) c.aliases = [old[c.displayName]]
    const target = native[name] || extra[name]
    if (!target) { c.interfaceOnly = true; continue }
    if (['IsDiskInside', 'IsConnectToInternet', 'IsLoginNet'].includes(name)) c.returnType = '逻辑型'
    if (name === 'IsConnectToInternet') c.summary = '读取 Windows 的互联网连接状态。'
    if (name === 'GetMemoryInfo') c.params[0].optional = true
    if (name === 'GetImageHeight') c.summary = '取得指定图片的高度。失败返回 0。'
    if (name === 'sprintf') {
      c.returnType = '文本型'
      c.params[0] = { ...c.params[0], name: '格式', type: '文本型', description: '支持 %s、%c、%d、%f、%o、%x、%X、%% 及字段宽度、精度。' }
      c.params[1] = { ...c.params[1], name: '参数', description: '按格式中出现的顺序提供数据。' }
      c.summary = '按 3.1 版格式化文本语法返回 Unicode 文本。'
    }
    if (name === 'SetDiaphaneity') c.params[1].description = '0 表示透明，255 表示完全不透明。'
    let call = 'yceapi::' + target
    if (c.returnType === '文本型') call = 'YC_TEXT(' + call + ')'
    if (c.returnType === '文本型数组') call = 'yc_ary_from_text(' + call + ')'
    const output = extra[name] ? extraBindings : bindings
    for (const command of [c.displayName, ...(c.aliases || [])]) output.push({ command, nativeCall: call })
  }
  const n = commands.commands.filter(c => !c.interfaceOnly && !c.isHidden && !['eapi.SimulateKey', 'eapi.SimulateKey_11'].includes(c.commandId)).length
  files['plugin.json'].displayName = commands.libraryDisplayName += '（部分实现）'
  files['plugin.json'].description = info.description = '已接入 ' + n + ' 个应用接口命令。程序提权仅保留接口，模拟按键和终止进程不提供原生桥接。'
  files['eapi.compile-protocol.json'] = { version: '1.0', commandBindings: [...bindings, ...extraBindings] }
}
