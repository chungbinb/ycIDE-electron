import { desktopBodies } from './ecDesktop'

// Replacements only for the known Jingyi release. Preserve its actual
// declaration (including optional/ByRef parameters) and module dependencies.
// Both variants consume a response immediately on the calling thread. The
// legacy S variant also supplies the raw bytes and the HTTP status to its caller.
function webRequest(text:boolean){
  const guard=text?`.如果真 (网站登录用户名 != “” 或 网站登录密码 != “” 或 代理帐号 != “” 或 代理密码 != “”)
    返回状态文本 = “707 暂不支持网站或代理身份验证”
    返回 (“”)
.如果真结束`:`.如果真 (是否使用socks4代理)
    返回 ({})
.如果真结束`
  return `.局部变量 内容, 字节集
.局部变量 发送数据, 字节集
${guard}
.如果 (是否为空 (字节集提交))
    发送数据 = 到字节集 (提交信息)
.否则
    发送数据 = 字节集提交
.如果结束
内容 = __ycHttp (网址, 访问方式, 发送数据, 提交Cookies, 附加协议头, 禁止重定向, 代理地址, ${text?'超时时间':'30'}, 是否为空 (是否补全必要协议头) 或 是否补全必要协议头, 是否为空 (是否处理协议头大小写) 或 是否处理协议头大小写)
返回协议头 = __ycHttpField (1)
返回Cookies = __ycHttpField (2)
.如果真 (提交Cookies != “” 且 (是否为空 (是否自动合并更新Cookie) 或 是否自动合并更新Cookie))
    返回Cookies = 网页_Cookie合并更新 (提交Cookies, 返回Cookies)
.如果真结束
${text?`返回重定向 = __ycHttpField (3)
返回状态文本 = __ycHttpField (4)
返回原始数据 = 内容
返回 (到文本 (内容))`:'返回 (内容)'}`
}
const operations = new Map<string,string>([
  ['网页_访问',webRequest(false)],
  ['网页_访问S',webRequest(true)],
  ['时间_取NTP服务器时间戳','返回 (__ycNtp (选择 (是否为空 (NTP服务器), “time.windows.com”, NTP服务器)))'],
  ['文件_下载','__ycDownloadDialog (网络文件地址)'],
  ['网页_断点续传','__ycResume (编码_Ansi到Unicode (欲下载的Url, ), 编码_Ansi到Unicode (欲写入文件的路径, ))'],
  ['网页_断点续传W','__ycResume (欲下载的Url, 欲写入文件的路径)'],
  ['文件_下载1','返回 (__ycDownload (下载地址, 保存路径, 任务类型))'],
  ['程序_执行文本子程序','返回 (__ycCallText (欲执行的子程序, 参数一, 参数二, 参数三))'],
  ['程序_执行整数子程序','返回 (__ycCallInt (子程序, 参数一, 参数二, 参数三))'],
  ['窗口_按类名枚举',`.局部变量 列表, 字节集
.局部变量 序号, 整数型
列表 = __ycEnumWindows (0, 类名)
.计次循环首 (取字节集长度 (列表) ÷ 4, 序号)
    __ycVisitWindow (子程序地址, 取字节集数据 (列表, #整数型, 序号 * 4 - 3), 备用参数)
.计次循环尾 ()`],
  ['窗口_屏蔽编辑框右键','返回 (__ycEditMenu (菜单回调子程序, 编辑框句柄))'],
  ['窗口_屏蔽浏览器右键','返回 (__ycBrowserMenu (菜单回调子程序, 浏览器句柄))'],
  ['窗口_热键注册','返回 (__ycHotKey (响应热键事件, 窗口句柄, 功能键, 键代码, 热键ID))'],
  ['窗口_热键卸载','返回 (__ycDropHotKey (窗口句柄, 热键ID))'],
  ['窗口_热键卸载所有','__ycDropHotKeys (窗口句柄)'],
  ['窗口_控件调整_创建','__ycAdjustControl (窗口句柄, 真)'],
  ['窗口_控件调整_销毁','__ycAdjustControl (窗口句柄, 假)'],
  ['窗口_发送拖放消息','返回 (__ycDropFile (参_句柄, 参_路径))'],
  ['窗口_注册窗口热键','返回 (__ycBindShortcut (子程序指针, 窗口句柄, 功能键状态, 键代码, 热键响应类型, 选择 (允许继续输入, 1, 0)))'],
  ['窗口_撤销窗口热键','返回 (__ycUnbindShortcut (窗口句柄, 键代码))'],
  ['窗口_监视热键_注册','__ycShortcutEvents (响应监视事件, 1)'],
  ['窗口_监视热键_卸载','__ycStopShortcutEvents ()'],
  ['程序_禁用固定设置','返回 (__ycPreventPinning (窗口句柄))'],
  ['系统_清除托盘残留','__ycTrayRefresh (-1)'],
  ['系统_清除托盘残留1','__ycTrayRefresh (-1)'],
  ['窗口_监视锁屏_注册','返回 (__ycLockEvent (响应监视事件, 窗口句柄))'],
  ['鼠标_添加鼠标移入移出事件','__ycMouseBind (移入事件, 句柄, 1)\n__ycMouseBind (移出事件, 句柄, 2)'],
  ['鼠标_删除鼠标移入移出事件','返回 (__ycMouseDrop (组件句柄, 假))'],
  ['鼠标_删除所有鼠标移入移出事件','__ycMouseDrop (0, 真)'],
  ['窗口_监视锁屏_卸载','返回 (__ycDropLockEvent (窗口句柄))'],
  ['系统_取DOS执行结果','返回 (__ycConsoleText (即时回显, 命令行文本, 假))'],
  ['系统_取DOS执行结果T','返回 (__ycConsoleBytes (即时回显, 命令行文本, UNICODE))'],
  ['文本_到语音W','返回 (__ycVoiceText (要发音的数据, 保存文件名))'],
  ['系统_取外网IP','返回 (__ycRelayAddress ())'],
  ['系统_设置时区','返回 (__ycSetTimeZone (选择 (是否为空 (时区代码), “China Standard Time”, 删首尾空 (时区代码))))'],
  ['键盘_组合按键1',`.局部变量 键, 字节集
.局部变量 序号, 整数型
.如果真 (取数组成员数 (键代码) > 32)
    返回 (0)
.如果真结束
.计次循环首 (取数组成员数 (键代码), 序号)
    .如果真 (键代码[序号] < 8 或 键代码[序号] > 254)
        返回 (0)
    .如果真结束
    键 = 键 + 取字节集左边 (到字节集 (键代码[序号]), 1)
.计次循环尾 ()
返回 (__ycLocalChord (键))`],
  ['系统_去掉屏保','返回 (__ycDisplayIdle (假))'],
  ['系统_恢复屏保','返回 (__ycDisplayIdle (真))'],
  ['网页_开始屏蔽信息框','返回 (__ycBlockPrompt (真))'],
  ['网页_停止屏蔽信息框','__ycBlockPrompt (假)'],
  ['网页_自动点击网页信息框_带返回值','返回 (__ycAcknowledge (网页信息框的标题, 按钮的标题, 超时返回, 监控间隔))'],
  ['进程通信_接收端_初始化','__ycAttachPacket (参数_窗口句柄)'],
  ['进程通信_接收端_开始监听','返回 (__ycListenPacket (参数_回调函数, 参数_标志文本))'],
  ['进程通信_接收端_关闭监听','__ycRemovePacket (参数_标志文本)'],
  ['进程通信_接收端_停止监听','__ycAttachPacket (0)'],
  ['进程通信_接收端_取出数据','返回 (__ycReadPacket (参数_标识文本))'],
  ['进程通信_接收端_清除数据','__ycClearPacket (参数_标志文本, 假)'],
  ['进程通信_接收端_清空数据','__ycClearPacket (“”, 真)'],
  ['进程通信_发送端_发送数据','返回 (__ycSendPacket (参数_窗口句柄, 参数_标志文本, 参数_欲发送的数据))'],
  ['剪贴板_监听','__ycWatchClipboard (回调函数, 窗口句柄)'],
  ['剪贴板_停止监听','__ycUnwatchClipboard (窗口句柄)'],
  ['剪辑板_取图片','返回 (__ycClipImage (窗口句柄))'],
  ['剪辑板_取位图数据B','返回 (__ycClipImage (窗口句柄))'],
  ['剪辑板_置文件',`.局部变量 序号, 整数型
__ycClipReset ()
.计次循环首 (取数组成员数 (文件数组), 序号)
    .如果真 (__ycClipAdd (0, 文件数组[序号], {}, 0) = 假)
        __ycClipReset ()
        返回 (假)
    .如果真结束
.计次循环尾 ()
返回 (__ycClipWrite (真, 状态))`],
  ['剪辑板_取文件',`.局部变量 序号, 整数型
.局部变量 数量, 整数型
数量 = __ycClipRead (真)
状态 = __ycClipCut ()
清除数组 (文件数组)
.计次循环首 (数量, 序号)
    加入成员 (文件数组, __ycClipFile (序号))
.计次循环尾 ()
__ycClipReset ()
返回 (取数组成员数 (文件数组))`],
  ['剪辑板_取所有内容',`.局部变量 序号, 整数型
.局部变量 数量, 整数型
.局部变量 当前项, 剪辑版数据
数量 = __ycClipRead (假)
.如果真 (数量 < 0)
    返回 (假)
.如果真结束
清除数组 (参_剪辑版数据)
.计次循环首 (数量, 序号)
    当前项.剪辑版数据格式 = __ycClipFormat (序号)
    当前项.文本型数据 = __ycClipName (序号)
    当前项.字节集数据 = __ycClipData (序号)
    当前项.字节集长度 = 取字节集长度 (当前项.字节集数据)
    加入成员 (参_剪辑版数据, 当前项)
.计次循环尾 ()
__ycClipReset ()
返回 (真)`],
  ['剪辑板_置内容',`.局部变量 序号, 整数型
__ycClipReset ()
.计次循环首 (取数组成员数 (参_剪辑版数据), 序号)
    .如果真 (__ycClipAdd (参_剪辑版数据[序号].剪辑版数据格式, 参_剪辑版数据[序号].文本型数据, 参_剪辑版数据[序号].字节集数据, 参_剪辑版数据[序号].字节集长度) = 假)
        __ycClipReset ()
        返回 (假)
    .如果真结束
.计次循环尾 ()
返回 (__ycClipWrite (假, 假))`],
  ['系统_IP路由是否启用','返回 (__ycNetworkFlag (假))'],
  ['系统_WINS代理是否启用','返回 (__ycNetworkFlag (真))'],
  ['系统_置桌面背景','返回 (__ycWallpaper (图片路径, 填充方式))'],
  ['系统_光驱开关','__ycOptical (打开关闭)'],
  ['时钟_创建','返回 (__ycStartTimer (时钟_周期事件, 窗口句柄, 时钟标识, 时钟周期))'],
  ['时钟_销毁','返回 (__ycStopTimer (窗口句柄, 时钟标识))'],
  ['窗口_限制尺寸','返回 (__ycWndSize (窗口句柄, 最小宽度, 最小高度, 最大宽度, 最大高度))'],
  ['窗口_屏蔽控件右键','返回 (__ycDisableMenu (窗口句柄))'],
  ['窗口_更换鼠标指针','__ycWndCursor (参_窗口句柄, 参_光标路径, 参_光标指针)'],
  ['窗口_写字','__ycDrawText (窗口句柄, 选择 (是否为空 (内容), “精易论坛 bbs.125.la”, 内容), 选择 (是否为空 (字体), “宋体”, 字体), 选择 (是否为空 (字体大小), 26, 字体大小), 选择 (是否为空 (字体颜色), 255, 字体颜色), 横坐标, 纵坐标)'],
  ['系统_置屏幕分辨率','返回 (__ycDisplayMode (色深, 屏幕宽度, 屏幕高度, 屏幕刷新率, 设置模式, 显示器索引))'],
  ['发送消息逻辑','返回 (__ycWndBoolean (窗口句柄, 消息号, 消息参数1, 消息参数2))'],
  ['发送消息文本','返回 (__ycControlText (窗口句柄, 消息号, 消息参数1, 消息参数2))'],
  ['窗口_取父句柄EX','返回 (__ycParentWindow (窗口句柄))'],
  ['窗口_枚举所有子窗口',`.局部变量 列表, 字节集
.局部变量 序号, 整数型
列表 = __ycEnumWindows (父窗口句柄, 类名)
清除数组 (子窗口数组)
.计次循环首 (取字节集长度 (列表) ÷ 4, 序号)
    加入成员 (子窗口数组, 取字节集数据 (列表, #整数型, 序号 * 4 - 3))
.计次循环尾 ()
返回 (取数组成员数 (子窗口数组))`],
  ['窗口_枚举',`.局部变量 列表, 字节集
.局部变量 序号, 整数型
.局部变量 当前项, 精易_窗口信息
列表 = __ycEnumWindows (0, “”)
清除数组 (窗口信息)
.计次循环首 (取字节集长度 (列表) ÷ 4, 序号)
    当前项.窗口句柄 = 取字节集数据 (列表, #整数型, 序号 * 4 - 3)
    当前项.进程ID = 窗口_句柄取进程ID (当前项.窗口句柄)
    当前项.线程ID = 窗口_句柄取线程ID (当前项.窗口句柄)
    当前项.窗口标题 = 窗口_取标题 (当前项.窗口句柄)
    当前项.窗口类名 = __ycWndClass (当前项.窗口句柄)
    加入成员 (窗口信息, 当前项)
.计次循环尾 ()
返回 (取数组成员数 (窗口信息))`],
  ['文件_文件操作W','返回 (__ycFileOp (命令类型, 一个或多个源文件名, 目标文件或目录名称, 文件操作选项))'],
  ['目录_删除目录W','返回 (__ycRemoveTree (欲删除的目录))'],
  ['目录_监控文件修改W','__ycWatchFolder (要监视的目录的完整路径, 监视在指定的目录中的目录树)'],
  ['系统_通过逻辑盘符获取物理设备号','返回 (__ycDiskNumber (盘符))'],
  ['系统_创建桌面快捷方式W','返回 (__ycMakeLink (lnk路径, 目标, 命令行, 图标路径, 起始位置, 快捷键, 运行方式, 备注))'],
  ['校验_取sha256','返回 (__ycDigest (数据, {}, 256))'],
  ['校验_取sha512','返回 (__ycDigest (数据, {}, 512))'],
  ['校验_取hmac_md5','返回 (__ycDigest (数据, __ycAnsi (密钥), 1))'],
  ['校验_取md5_进度',`.局部变量 摘要, 整数型
.局部变量 进度, 整数型
摘要 = __ycOpenDigest (文件路径)
.如果真 (摘要 = 0)
    返回 (“”)
.如果真结束
.循环判断首 ()
    进度 = __ycFeedDigest (摘要)
    .如果真 (进度 < 0)
        返回 (“”)
    .如果真结束
    .如果真 (是否为空 (进度回调) = 假)
        __ycVisitPercent (进度回调, 进度)
    .如果真结束
.循环判断尾 (进度 < 100)
返回 (__ycEndDigest (摘要))`],
  ['汇编_取随机数_硬件版','返回 (__ycCpuRandom (选择 (欲取随机数的最小值 = 0, 1, 欲取随机数的最小值), 选择 (欲取随机数的最大值 = 0, 9999, 欲取随机数的最大值), 假))'],
  ['汇编_取随机数种子_硬件版','返回 (__ycCpuRandom (0, 0, 真))'],
  ['窗口_毛玻璃特效','返回 (__ycBlur (窗口句柄))'],
  ['外部超级列表框_取鼠标处列坐标',`.局部变量 位置, 精易_坐标
.局部变量 数据, 字节集
数据 = __ycLvPoint (超级列表框句柄, 超级列表框行号)
.如果真 (取字节集长度 (数据) = 8)
    位置.横 = 取字节集数据 (数据, #整数型, 1)
    位置.纵 = 取字节集数据 (数据, #整数型, 5)
.如果真结束
返回 (位置)`],
  ['外部超级列表框_取鼠标处行列号',`.局部变量 结果, 字节集
结果 = __ycLvHit (超级列表框句柄)
超级列表框行号 = 取字节集数据 (结果, #整数型, 1)
超级列表框列号 = 取字节集数据 (结果, #整数型, 5)`],
  ['窗口_禁止关闭','返回 (__ycCloseMenu (窗口句柄, 是否为空 (禁止关闭) 或 禁止关闭))'],
  ['鼠标_取指针移动速度','返回 (__ycMouseSpeed ())'],
  ['控制台_快速编辑模式','__ycQuickEdit (是否为空 (参_是否禁止) 或 参_是否禁止)'],
  ['易语言_取易语言安装目录',`.局部变量 安装位置, 文本型
安装位置 = 系统_取文本注册项 (#HKEY_CURRENT_USER, “Software\\FlySky\\E\\Install”, “Path”, 假)
.如果真 (取文本长度 (安装位置) < 4)
    返回 (“”)
.如果真结束
返回 (取文本左边 (安装位置, 取文本长度 (安装位置) - 4) + 选择 (是否需要文件名, “e.exe”, “”))`],
  ['字体_枚举W',`.局部变量 字体数据, 字节集
.局部变量 位置, 整数型
.局部变量 字节数, 整数型
清除数组 (字体名称)
字体数据 = __ycFontNames ()
位置 = 1
.判断循环首 (位置 <= 取字节集长度 (字体数据))
    字节数 = 取字节集数据 (字体数据, #字节型, 位置 + 0)
    加入成员 (字体名称, 取字节集中间 (字体数据, 位置 + 1, 字节数))
    位置 = 位置 + 字节数 + 1
.判断循环尾 ()`],
  ['目录_取特定目录W',`.如果真 (是否为空 (csidl) = 假)
    返回 (__ycFolder (csidl))
.如果真结束
.如果真 (欲获取目录类型 < 1 或 欲获取目录类型 > 13)
    欲获取目录类型 = 3
.如果真结束
返回 (__ycFolder (多项选择 (欲获取目录类型, #CSIDL_PERSONAL, #CSIDL_FAVORITES, #CSIDL_DESKTOPDIRECTORY, #CSIDL_FONTS, #CSIDL_STARTMENU, #CSIDL_PROGRAMS, #CSIDL_STARTUP, #CSIDL_APPDATA, #CSIDL_WINDOWS, #CSIDL_SYSTEM, -1, #CSIDL_INTERNET_CACHE, #CSIDL_COMMON_APPDATA)))`],
  ['内部_取文件长度','返回 (__ycFileLength (文件句柄))'],
  ['内部_读入字节集',`.如果真 (内部_取文件长度 (文件句柄) < 0 或 欲读入数据的长度 < 0)
    返回 (-1)
.如果真结束
存放数据的变量 = __ycFileRead (文件句柄, 欲读入数据的长度)
返回 (取字节集长度 (存放数据的变量))`],
  ['文件_寻找文件W','返回 (__ycFindFile (欲寻找的文件或目录名称, 欲寻找文件的属性))'],
  ['系统_写文本注册项W','返回 (__ycWriteSetting (根目录, 全路径注册项名, 注册表值类型, 项名称, 欲写入值, 是否为64位注册表))'],
  ['系统_写数值注册项W','返回 (__ycWriteSetting (根目录, 全路径注册项名, 注册表值类型, 项名称, 到字节集 (欲写入值), 是否为64位注册表))'],
  ['剪辑板_取文本W',`.局部变量 文字, 文本型
文字 = 取剪辑板文本 ()
.如果真 (文字 = “”)
    返回 ({})
.如果真结束
返回 (编码_Ansi到Unicode (文字, ))`],
  ['剪辑板_置字节集',`.如果真 (取字节集长度 (欲置剪辑版的数据) > 0)
    置剪辑板文本 (编码_Unicode到Ansi (欲置剪辑版的数据))
.如果真结束`],
  ['目录_创建W','__ycMkdir (目录名)'],
  ['文件_创建','返回 (__ycSizeFile (文件路径, 要创建的大小))'],
  ['文件_取尺寸','返回 (__ycMeasureFile (参_文件名, 参_格式化))'],
  ['文件_置时间W','返回 (__ycFileTime (文件名, 创建时间, 最后修改时间, 最后访问时间))'],
  ['文件_取文件版本号',`.局部变量 版本号, 文本型
版本号 = __ycVersion (FullFileName, 0)
.如果真 (版本号 = “”)
    错误信息 = “获取文件版本信息失败”
.如果真结束
返回 (版本号)`],
  ['文件_取文件版本信息W',`.局部变量 信息, 文本型
信息 = __ycVersion (编码_Unicode到Ansi (文件名), 类型)
.如果真 (信息 = “”)
    返回 ({})
.如果真结束
返回 (编码_Ansi到Unicode (信息, ))`],
  ['文件_取文件信息',`.如果真 (类型 <= 0 或 类型 > 12)
    类型 = 1
.如果真结束
返回 (__ycVersion (文件路径, 多项选择 (类型, 8, 1, 2, 0, 3, 4, 5, 6, 9, 7, 12, 10)))`],
  ['文件_是否为64位W','返回 (__ycBinary64 (文件路径))'],
  ['系统_取符号链接所在位置W','返回 (__ycLinkTarget (符号链接路径))'],
  ['程序_生成GUID','返回 (__ycGuidString (__ycNewGuid (), 假))'],
  ['程序_COM生成GUID',`.局部变量 值, 字节集
.局部变量 序号, 整数型
值 = __ycNewGuid ()
.如果真 (取字节集长度 (值) != 16)
    返回 (“”)
.如果真结束
.如果真 (是否为空 (GUID))
    返回 (__ycGuidString (值, 真))
.如果真结束
GUID.Data1 = 取字节集数据 (值, #整数型, 1)
GUID.Data2 = 取字节集数据 (值, #短整数型, 5)
GUID.Data3 = 取字节集数据 (值, #短整数型, 7)
.计次循环首 (8, 序号)
    GUID.Data4[序号] = 值[8 + 序号]
.计次循环尾 ()
返回 (__ycGuidString (值, 真))`],
  ['程序_取命令行','取命令行 (命令行数组)\n返回 (取数组成员数 (命令行数组))'],
  ['目录_取当前目录W','返回 (__ycDirectory (真))'],
  ['目录_取运行目录W','返回 (__ycDirectory (假))'],
  ['系统_取文本注册项W','返回 (__ycRegistryW (根目录, 全路径注册项名, 项名称, 是否为64位注册表))'],
  ['系统_取数值注册项W',`.局部变量 值, 字节集
值 = __ycRegistryW (根目录, 全路径注册项名, 项名称, 是否为64位注册表)
.如果真 (取字节集长度 (值) != 4)
    返回 (0)
.如果真结束
返回 (取字节集数据 (值, #整数型, 1))`],
  ['系统_取IE版本',`.局部变量 版本值, 文本型
版本值 = 系统_取文本注册项 (#HKEY_LOCAL_MACHINE, “SOFTWARE\\Microsoft\\Internet Explorer”, “svcVersion”, 真)
.如果真 (版本值 = “”)
    版本值 = 系统_取文本注册项 (#HKEY_LOCAL_MACHINE, “SOFTWARE\\Microsoft\\Internet Explorer”, “Version”, 真)
.如果真结束
返回 (版本值)`],
  ['系统_读环境变量W','返回 (__ycExpand (环境变量名称))'],
  ['外部选择列表框_取项目文本','返回 (__ycControlItem (选择列表框句柄, 项目索引 - 1, 假))'],
  ['外部列表框_取项目文本','返回 (__ycControlItem (列表框句柄, 项目索引, 假))'],
  ['外部组合框_取项目文本','返回 (__ycControlItem (句柄, 项目索引, 真))'],
  ['外部组合框_向上展开列表','__ycComboAbove (参_窗口句柄)'],
  ['外部编辑框_取指定行文本','返回 (__ycEditLine (编辑框句柄, 行号))'],
  ['外部编辑框_加入文本','__ycEdit (编辑框句柄, 2, 0)\n文本_发送 (编辑框句柄, 文本内容)'],
  ['外部编辑框_置四边距','__ycEdit (编辑框句柄, 1, 边距距离)'],
  ['系统_取所有时区',`.局部变量 序号, 整数型
.局部变量 信息, 精易_时区信息
.如果真 (是否为空 (时区信息) = 假)
    清除数组 (时区信息)
.如果真结束
.判断循环首 (序号 < 4096)
    信息.时区代码 = __ycZone (序号, 0)
    .如果真 (信息.时区代码 = “”)
        跳出循环 ()
    .如果真结束
    .如果真 (是否为空 (时区信息) = 假)
        信息.时区名 = __ycZone (序号, 1)
        信息.时区 = __ycZone (序号, 2)
        加入成员 (时区信息, 信息)
    .如果真结束
    序号 = 序号 + 1
.判断循环尾 ()
返回 (序号)`],
  ['窗口_取标题W','返回 (__ycWindowText (窗口句柄))'],
  ['文件_取大小W','返回 (__ycFileSize (文件的绝对路径))'],
  ['取错误信息文本_API','返回 (__ycErrorText (选择 (是否为空 (错误码), GetLastError (), 错误码), 模块名))'],
  ['系统_取操作系统类别','返回 (__ycWinVersion (假))'],
  ['系统_是否为Server版本','返回 (__ycWinVersion (真) != 0)'],
  ['系统_是否64位操作系统','返回 (__ycIs64 ())'],
  ['文本_数字字符串格式化','返回 (__ycFormatNumber (欲格式化的数字字符串, 选择 (是否为空 (每组数字中的位数), 3, 每组数字中的位数)))'],
  ['CPU_IsSSE2_ASM','返回 (__ycFeature (10))'],
  ['CPU_IsAVX2_ASM','返回 (__ycFeature (40))'],
  ['系统_取启动时间','返回 (__ycUptime ())'],
  ['系统_取系统启动时间','返回 (__ycBootDate ())'],
  ['系统_取系统版本_汇编','返回 (__ycVersionCode ())'],
  ['文件_取MIME类型W','返回 (__ycMime (文件路径))'],
  ['系统_取磁盘驱动器卷标名称W','返回 (__ycVolume (盘符))'],
  ['系统_取CPU名称','返回 (__ycCpuId (0))'],
  ['系统_取CPU型号','返回 (删首尾空 (__ycCpuId (0)))'],
  ['系统_取CPU描述','返回 (__ycCpuId (2))'],
  ['系统_取CPU序列号','返回 (__ycCpuId (3))'],
  ['系统_取CPU一级缓存','返回 (__ycCacheSize (1))'],
  ['系统_取CPU二级缓存','返回 (__ycCacheSize (2))'],
  ['系统_取CPU时钟频率','返回 (__ycCpuMHz ())'],
  ['系统_取屏幕数量','返回 (__ycScreenCount ())'],
  ['系统_取屏幕分辨率',`.局部变量 显示参数, 字节集
显示参数 = __ycDisplay (显示器索引)
.如果真 (取字节集长度 (显示参数) = 16)
    色深 = 取字节集数据 (显示参数, #整数型, 1)
    屏幕宽度 = 取字节集数据 (显示参数, #整数型, 5)
    屏幕高度 = 取字节集数据 (显示参数, #整数型, 9)
    屏幕刷新率 = 取字节集数据 (显示参数, #整数型, 13)
.如果真结束`],
])

export function controlText(part:string){
  return part.replace(/SendMessageA \(([\p{L}\d_]+), (#?[\p{L}\d_]+), ([\p{L}\d_ +\-]+), 取指针文本_ \(([\p{L}\d_]+)\)\)/gu,
    '__ycControlText ($1, $2, $3, $4)')
}

export function adaptSystem(name:string,part:string){
  if(name==='EnumParenthwnd'){
    const header=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
    if(header)return header.replace('EnumParentProc, 整数型','EnumParentProc, 子程序指针')+`.局部变量 列表, 字节集
.局部变量 序号, 整数型
.局部变量 候选窗口, 整数型
.如果真 (dwPid != GetCurrentProcessId ())
    返回 (0)
.如果真结束
列表 = __ycEnumWindows (0, “”)
.计次循环首 (取字节集长度 (列表) ÷ 4, 序号)
    候选窗口 = 取字节集数据 (列表, #整数型, 序号 * 4 - 3)
    .如果真 (__ycWndClass (候选窗口) != “” 且 GetAncestor (候选窗口, 2) = 候选窗口)
        .如果真 (__ycVisitParent (EnumParentProc, 候选窗口) = 1)
            返回 (候选窗口)
        .如果真结束
    .如果真结束
.计次循环尾 ()
返回 (0)
`
  }
  if(name==='程序_禁止重复运行')return part.replace(/调用子程序_ \(到整数 \(挂接事件\).*$/m,'执行子程序 (挂接事件)')
  if(name==='窗口_取点标题'||name==='窗口_取鼠标处控件标题')
    return part.replace(/^SendMessageA \(WindowFromPoint .*$/m,'返回 (窗口_取标题 (__ycAtPoint (水平位置, 垂直位置)))')
  if(/^外部编辑框_取光标所在行和列号W?$/.test(name))
    return part.replace(/^SendMessage([WA]) \(句柄, 176, 取指针整数_ \((\w+)\), 0\)$/m,
      (_,encoding,id)=>id+' = __ycEdit (句柄, '+(encoding==='A'?3:0)+', 0)')
  if(name==='窗口_取控件大小')return part.replace(/= GetClientRect \([^\n]+\)/,s=>s+' != 0')
  const transform=/^取对称算法(加密|解密)_(块|流)$/.exec(name)
  if(transform){
    const params=Array.from(part.matchAll(/^\.参数 ([^,]+),/gm),m=>m[1])
    if(transform[2]==='流')params.push('{}','0','0')
    const end=part.indexOf('.局部变量 ')
    if(params.length===6&&end>0)return part.slice(0,end)+'返回 (__ycProviderCrypt ('+params.join(', ')+', '+(transform[1]==='加密'?'真':'假')+'))\n'
  }
  if(name==='文件_遍历PE导入表'||name==='文件_遍历PE导出表'){
    const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
    const imports=name==='文件_遍历PE导入表'
    const output=imports?'导入DLL文件的名称':'导出函数名称'
    if(header)return header+`.局部变量 名称, 文本型
清除数组 (${output})
名称 = __ycPeNames (读入文件 (文件路径), ${imports?'假':'真'})
.如果真 (名称 != “”)
    ${output} = 分割文本 (名称, 字符 (10), )
.如果真结束
返回 (取数组成员数 (${output}))
`
  }
  const body=operations.get(name)??desktopBodies.get(name)
  if(body){
    const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
    if(header)return header+body+'\n'
  }
  if(name==='系统_取CPU制造商'){
    const dest=/^\.局部变量 ([^,]+), 文本型/m.exec(part)?.[1]
    if(dest)return part.replace(/^置入代码 .*$/m,dest+' = __ycCpuId (1)')
  }
  if(name==='窗口_置控件内容'||name==='文本_发送'||/^外部(编辑框|列表框|选择列表框|组合框)_/.test(name)){
    return controlText(part)
  }
  if(!part.includes('FindWindowExA'))return part
  // Win32 distinguishes null (no filter) from a pointer to an empty string.
  return part.replace(/FindWindowExA \(([\p{L}\d_]+), ([\p{L}\d_]+), (?:取指针文本_|取指针_文本型) \(([\p{L}\d_]+|“[^”\n]*”)\), (?:(?:取指针文本_|取指针_文本型) \(([\p{L}\d_]+)\)|0)\)/gu,
    (_,parent,after,cls,title)=>'__ycFindWindow ('+[parent,after,cls,title??'“”'].join(', ')+')')
}
