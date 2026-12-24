import { controlText } from './ecSystem'
import { taskbarMethod } from './ecTaskbar'

// Query shell state using pointer-sized Win32 structures in the native runtime.
// COM interfaces are acquired for the operation and released on its own thread.
const shellCalls=['全部最小化','撤销全部最小化','层叠窗口','堆叠显示窗口','并排显示窗口','显示桌面','属性','切换窗口']
const tabs=['创建','显示','隐藏','激活','标记激活','置进度条值','置进度条状态','注册选项卡','卸载选项卡','置选项卡顺序','激活选项卡','置覆盖图标','置缩略图提示文本','置缩略图区域']
const appbar=new Map<string,string>([
  ['_初始化','HotKeyStatus = 假'],
  ['_销毁','取消热键 ()'],
  ['注册热键','取消热键 ()\n_ycTaskShortcut = __ycApplicationKey (执行事件, 功能键, 主热键)'],
  ['取消热键','HotKeyStatus = __ycCancelApplicationKey (_ycTaskShortcut)\n_ycTaskShortcut = 0\n返回 (HotKeyStatus)'],
  ['监视全屏','__ycFullScreen (处理程序, 窗口句柄)'],
  ['取句柄','返回 (__ycFindWindow (0, 0, “Shell_TrayWnd”, “”))'],
  ['是否隐藏','返回 (__ycAppAutoHide (-1))'],
  ['自动隐藏','返回 (__ycAppAutoHide (选择 (启用, 1, 0)))'],
  ['取矩形',`.局部变量 位置信息, 字节集
位置信息 = __ycAppBar ()
.如果真 (取字节集长度 (位置信息) != 20)
    返回 (0)
.如果真结束
矩形.左边 = 取字节集数据 (位置信息, #整数型, 1)
矩形.顶边 = 取字节集数据 (位置信息, #整数型, 5)
矩形.右边 = 取字节集数据 (位置信息, #整数型, 9)
矩形.底边 = 取字节集数据 (位置信息, #整数型, 13)
返回 (1)`],
  ['取高度',`.局部变量 位置信息, 字节集
位置信息 = __ycAppBar ()
.如果真 (取字节集长度 (位置信息) != 20)
    返回 (0)
.如果真结束
返回 (取字节集数据 (位置信息, #整数型, 13) - 取字节集数据 (位置信息, #整数型, 5))`],
  ['取位置','返回 (取字节集数据 (__ycAppBar (), #整数型, 17))'],
])

const registry=new Map<string,string>([
  ['是否存在','返回 (__ycRegType (项名称, 键名, 是否为空 (键名)) >= 0)'],
  ['取字节集',`类型 = __ycRegType (项名称, 键名, 假)
返回 (__ycRegRead (项名称, 键名))`],
  ['枚举键名',`.局部变量 总数, 整数型
.局部变量 序号, 整数型
.局部变量 当前名, 文本型
清除数组 (键名)
清除数组 (键值)
清除数组 (类型)
总数 = __ycRegCount (项名称)
.计次循环首 (总数, 序号)
    当前名 = __ycRegName (项名称, 序号 - 1)
    加入成员 (键名, 当前名)
    加入成员 (键值, __ycRegRead (项名称, 当前名))
    加入成员 (类型, __ycRegType (项名称, 当前名, 假))
.计次循环尾 ()
返回 (总数)`],
])

export function adaptShell(owner:string,name:string,part:string){
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)return part
  let body:string|undefined
  if(owner==='类_屏蔽菜单'){
    if(name==='初始化')return header.replace('回调子程序, 整数型','回调子程序, 子程序指针')+`销毁 ()
.如果真 (__ycBlockMenu (回调子程序, 窗口句柄))
    OldhWnd = 窗口句柄
.如果真结束
`
    if(name==='销毁')body='__ycShellUnbind (OldhWnd, 真)\nOldhWnd = 0'
  }
  if(owner==='文件拖放'){
    if(name==='拖放对象_注册')body=`拖放对象_撤销 ()
.如果真 (__ycDropListen (挂接拖放事件, 窗口句柄, 选择 (使用Unicode字符集, 1, 0)))
    hWndControl = 窗口句柄
.如果真结束`
    if(name==='拖放对象_撤销')body='__ycDropStop (hWndControl)\nhWndControl = 0'
  }
  if(owner==='类_外部状态条'){
    if(name==='初始化')body=`集_状态条句柄 = 0
.如果真 (参_是否为外部进程 或 __ycStatusSet (参_状态条句柄, -1, “”) = 假)
    返回 (假)
.如果真结束
集_状态条句柄 = 参_状态条句柄
返回 (真)`
    if(name==='取文本')body='返回 (__ycStatusGet (集_状态条句柄, 参_栏目索引))'
    if(name==='置文本')body='__ycStatusSet (集_状态条句柄, 参_栏目索引, 参_栏目文本)'
  }
  if(owner==='类_环境存取'&&name==='枚举环境变量'){
    body=`.局部变量 路径, 文本型
.局部变量 总数, 整数型
.局部变量 序号, 整数型
.局部变量 名称, 文本型
路径 = 选择 (用户环境变量, “HKEY_CURRENT_USER\\Environment”, “HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment”)
总数 = __ycRegCount (路径)
.如果真 (总数 < 0)
    返回 (-1)
.如果真结束
.计次循环首 (总数, 序号)
    名称 = __ycRegName (路径, 序号 - 1)
    .如果真 (名称 != “”)
        加入成员 (环境变量列表, 名称 + “=” + 到文本 (__ycRegRead (路径, 名称)))
    .如果真结束
.计次循环尾 ()
返回 (取数组成员数 (环境变量列表))`
  }
  if(owner==='类_任务栏'){
    const shell=shellCalls.indexOf(name)
    const icon=['显示图标','隐藏图标','激活图标','取消激活'].indexOf(name)
    if(shell>=0)body='返回 (__ycShell ('+shell+'))'
    else if(icon>=0)body='返回 (__ycTaskbar ('+(icon+1)+', 窗口句柄, 0, 0, 0, 0, “”))'
    else body=appbar.get(name)
  }
  if(owner==='类_任务栏自身'){
    body=taskbarMethod(name)
    const op=tabs.indexOf(name)
    if(name==='销毁'||name==='_销毁')body='__ycTaskClose (_ycTaskId)\n_ycTaskId = 0'
    if(name==='取指针')body='返回 (__ycTaskToken (_ycTaskId))'
    if(op===0)body='销毁 ()\n_ycTaskId = __ycTaskCreate ()\n返回 (_ycTaskId != 0)'
    if(op>0){
      const params=[...header.matchAll(/^\.参数 ([^,]+), ([^,\n]+)/gm)]
      const numbers=params.filter(p=>p[2]==='整数型').map(p=>p[1])
      const text=params.find(p=>p[2]==='文本型')?.[1]??'“”'
      while(numbers.length<5)numbers.push('0')
      body='返回 (__ycTaskCall (_ycTaskId, '+[op,...numbers,text].join(', ')+'))'
    }
  }
  if(owner==='类_外部选择夹'){
    if(name==='插入子夹')body='返回 (__ycTab (集_选择夹句柄, 0, 选择 (是否为空 (插入位置), -1, 插入位置), 子夹标题, 子夹项目数值, 选择 (是否为空 (图片索引), -1, 图片索引)))'
    if(name==='取子夹标题')body='返回 (__ycTabTitle (集_选择夹句柄, 子夹索引))'
    if(name==='取子夹数值')body='返回 (__ycTab (集_选择夹句柄, 1, 子夹索引, “”, 0, 0))'
    if(name==='置子夹标题')body='返回 (__ycTab (集_选择夹句柄, 2, 子夹索引, 欲置入的子夹标题, 0, 0) != 0)'
    if(name==='置子夹数值')body='返回 (__ycTab (集_选择夹句柄, 3, 子夹索引, “”, 欲置入的子夹数值, 0) != 0)'
    if(name==='置子夹图片')body='返回 (__ycTab (集_选择夹句柄, 4, 子夹索引, “”, 0, 图片索引) != 0)'
  }
  if(owner==='类_托盘'){
    if(name==='_初始化')body='集_窗口句柄 = 0'
    if(name==='取图标数')body='返回 (__ycTrayCount (隐藏区域))'
    if(name==='取图标标题')body='返回 (__ycTrayTitle (图标索引))'
    if(name==='刷新托盘')body='__ycTrayRefresh (选择 (隐藏区域, 1, 0))'
    const operation=['取图标ID','删除图标','隐藏图标','显示图标','禁用图标','启用图标'].indexOf(name)
    if(operation>=0)body='返回 (__ycTrayCommand ('+operation+', 图标索引)'+(operation?' != 0':'')+')'
    if(name==='挂接事件')body='__ycTrayEvent (执行事件, 集_窗口句柄)'
    // Native NOTIFYICONDATA's dwState and dwStateMask are the two DWORDs
    // following the UTF-8/ANSI tooltip in the decoded EC structure.
    if(name==='创建')body=`.如果真 (__ycTray (0, 窗口句柄, 图标数据, 提示信息, “”, 位与 (集_通知结构._StructMem_0x01E48B, 集_通知结构._StructMem_0x01E48C), 0))
    集_窗口句柄 = 窗口句柄
    返回 (真)
.如果真结束
返回 (假)`
    if(name==='销毁')body=`.如果真 (__ycTray (1, 集_窗口句柄, {}, “”, “”, 0, 0))
    集_窗口句柄 = 0
    返回 (真)
.如果真结束
返回 (假)`
    if(name==='置提示信息')body='返回 (__ycTray (2, 集_窗口句柄, {}, 提示信息, “”, 0, 0))'
    if(name==='置图标数据')body='返回 (__ycTray (3, 集_窗口句柄, 图标数据, “”, “”, 0, 0))'
    if(name==='气泡提示')body='返回 (__ycTray (4, 集_窗口句柄, {}, 提示标题, 提示内容, 提示图标, 显示时间))'
  }
  if(owner==='类_日志输出'&&name==='输出编辑框')return controlText(part)
  if(owner==='类_环境存取'&&name==='取命令行')
    body='取命令行 (命令行数组)\n返回 (取数组成员数 (命令行数组))'
  if(owner==='类_配置项ex'&&name==='窗口位置_保存_New')body=`.局部变量 位置数据, 字节集
位置数据 = __ycPlacement (窗口句柄)
.如果真 (取字节集长度 (位置数据) = 44)
    初始化 (, , )
    写 (节点名, “wndpl”, 字节集_字节集到十六进制 (位置数据), )
.如果真结束`
  if(owner==='类_配置项ex'&&name==='窗口位置_读取_New')body=`初始化 (, , )
__ycRestorePlacement (窗口句柄, 字节集_十六进制到字节集 (读 (节点名, “wndpl”, , )), 选择 (是否为空 (窗口显示状态), -1, 窗口显示状态))`
  if(owner==='注册表操作'){
    body=registry.get(name)
    if(name==='取键名类型'){
      const start=part.indexOf('.判断开始')
      const key=/\.判断 \((\w+) = 0\)/.exec(part)?.[1]
      if(start>=0&&key)body='.局部变量 '+key+', 整数型\n'+key+' = __ycRegType (项名称, 键名, 假)\n'+part.slice(start).replace(/^RegCloseKey .*$/m,'')
    }
  }
  if(owner==='类_任务栏'&&name==='取矩形'&&body)
    return header.replace('.参数 矩形, 精易_矩形, ,','.参数 矩形, 精易_矩形, 参考,')+body+'\n'
  return body?header+body+'\n':part
}
