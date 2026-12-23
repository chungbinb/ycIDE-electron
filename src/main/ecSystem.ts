// Replacements only for the known Jingyi release. Preserve its actual
// declaration (including optional/ByRef parameters) and module dependencies.
const operations = new Map<string,string>([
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
  if(name==='窗口_取点标题'||name==='窗口_取鼠标处控件标题')
    return part.replace(/^SendMessageA \(WindowFromPoint .*$/m,'返回 (窗口_取标题 (__ycAtPoint (水平位置, 垂直位置)))')
  if(/^外部编辑框_取光标所在行和列号W?$/.test(name))
    return part.replace(/^SendMessage([WA]) \(句柄, 176, 取指针整数_ \((\w+)\), 0\)$/m,
      (_,encoding,id)=>id+' = __ycEdit (句柄, '+(encoding==='A'?3:0)+', 0)')
  if(name==='窗口_取控件大小')return part.replace(/= GetClientRect \([^\n]+\)/,s=>s+' != 0')
  const body=operations.get(name)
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
  return part.replace(/FindWindowExA \(([\p{L}\d_]+), ([\p{L}\d_]+), 取指针文本_ \(([\p{L}\d_]+|“[^”\n]*”)\), (?:取指针文本_ \(([\p{L}\d_]+)\)|0)\)/gu,
    (_,parent,after,cls,title)=>'__ycFindWindow ('+[parent,after,cls,title??'“”'].join(', ')+')')
}
