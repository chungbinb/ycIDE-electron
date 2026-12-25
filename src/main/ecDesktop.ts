// Compatibility bodies for the verified Jingyi 10.3.5 module. Declarations
// are indexed like module DLLs, so unused imports never reach the executable.
const tableParams = `.参数 表, 整数型, 数组
.参数 长度, 整数型, 参考
.参数 排序, 整数型
.参数 地址族, 整数型
.参数 表类型, 整数型
.参数 保留, 整数型`

export const desktopImports = `.DLL命令 __ycTcpOwners, 整数型, iphlpapi.dll, GetExtendedTcpTable
${tableParams}
.DLL命令 __ycUdpOwners, 整数型, iphlpapi.dll, GetExtendedUdpTable
${tableParams}
.DLL命令 __ycLocalPort, 短整数型, ws2_32.dll, ntohs
.参数 网络端口, 整数型
.DLL命令 __ycTaskbarVerb, 整数型, shell32.dll, ShellExecuteW
.参数 父窗口, 整数型
.参数 操作, 文本型
.参数 文件路径, 字节集
.参数 参数, 整数型
.参数 工作目录, 整数型
.参数 显示, 整数型
.DLL命令 __ycDiskOpen, 整数型, kernel32.dll, CreateFileW
.参数 路径, 文本型
.参数 权限, 整数型
.参数 共享, 整数型
.参数 安全, 整数型
.参数 打开方式, 整数型
.参数 属性, 整数型
.参数 模板, 整数型
.DLL命令 __ycDiskClose, 逻辑型, kernel32.dll, CloseHandle
.参数 设备, 整数型
.DLL命令 __ycDiskDescriptor, 逻辑型, kernel32.dll, DeviceIoControl
.参数 设备, 整数型
.参数 类型, 整数型
.参数 查询, 整数型, 数组
.参数 查询长度, 整数型
.参数 描述, 字节型, 数组
.参数 描述长度, 整数型
.参数 返回长度, 整数型, 参考
.参数 重叠, 整数型
.DLL命令 __ycSessionCookies, 逻辑型, wininet.dll, InternetGetCookieW
.参数 网址, 文本型
.参数 全部名称, 整数型
.参数 缓冲, 文本型, 参考
.参数 容量, 整数型, 参考`

// MIB_TCPTABLE_OWNER_PID and MIB_UDPTABLE_OWNER_PID contain only DWORDs
// for IPv4 on both architectures. Keep the snapshot inside an owned array.
function ownerTable(tcp:boolean, byPort:boolean){
  const width=tcp?6:3, port=tcp?2:1
  return `容量 = 4
.计次循环首 (4, )
    重定义数组 (表, 假, 容量 ÷ 4)
    长度 = 容量
    状态 = ${tcp?'__ycTcpOwners':'__ycUdpOwners'} (表, 长度, 1, 2, ${tcp?5:1}, 0)
    .如果真 (状态 = 0)
        .如果真 (表[1] >= 0 且 表[1] <= (取数组成员数 (表) - 1) ÷ ${width})
            .计次循环首 (表[1], 行号)
                起点 = 2 + (行号 - 1) * ${width}
                本地端口 = 位与 (__ycLocalPort (表[起点 + ${port}]), 65535)
                属主 = 表[起点 + ${width-1}]
                .如果真 (${byPort?'本地端口 = 端口号':'属主 = PID'})
                    返回 (${byPort?'属主':'本地端口'})
                .如果真结束
            .计次循环尾 ()
        .如果真结束
        跳出循环 ()
    .如果真结束
    .如果真 (状态 != 122 或 长度 <= 容量 或 长度 > 16777216)
        跳出循环 ()
    .如果真结束
    容量 = (长度 + 3) ÷ 4 * 4
.计次循环尾 ()`
}

function portLookup(byPort:boolean){
  return `.局部变量 表, 整数型, , "0"
.局部变量 容量, 整数型
.局部变量 长度, 整数型
.局部变量 状态, 整数型
.局部变量 行号, 整数型
.局部变量 起点, 整数型
.局部变量 本地端口, 整数型
.局部变量 属主, 整数型
.如果真 (${byPort?'端口号 < 1 或 端口号 > 65535':'PID < 1'})
    返回 (0)
.如果真结束
${ownerTable(true,byPort)}
${ownerTable(false,byPort)}
返回 (0)`
}

// Use only the fixed system executable through the existing local console
// bridge. No PATH search, command interpreter or caller-supplied arguments.
export const systemInfoCall='返回 (系统_取DOS执行结果 (字符 (34) + 目录_取特定目录 (10, ) + “systeminfo.exe” + 字符 (34), ))'

function taskbar(pin:boolean){
  return `.局部变量 路径, 文本型
.如果真 (取字节集长度 (文件路径) < 6 或 取字节集长度 (文件路径) % 2 != 0)
    返回 (假)
.如果真结束
路径 = 编码_Unicode到Ansi (文件路径)
.如果真 (取文本中间 (路径, 2, 2) != “:\\” 或 文件是否存在 (路径) = 假)
    返回 (假)
.如果真结束
返回 (__ycTaskbarVerb (0, “${pin?'taskbarpin':'taskbarunpin'}”, 文件路径 + {0, 0}, 0, 0, 1) > 32)`
}

// STORAGE_PROPERTY_QUERY for the device descriptor needs no read/write
// access. Keep the 1024-byte, zero-padded input to the module's own CRC.
function diskInfo(primary:boolean){
  return `.局部变量 设备, 整数型
.局部变量 查询, 整数型, , "3"
.局部变量 数据, 字节型, , "0"
.局部变量 描述, 字节集
.局部变量 长度, 整数型
.局部变量 成功, 逻辑型
${primary?`.局部变量 特征字, 整数型
.局部变量 位置, 整数型
特征字 = 取硬盘特征字 ()
.如果真 (特征字 != 0)
    返回 (特征字)
.如果真结束
.如果真 (iDrive < 0 或 iDrive > 255)
    返回 (0)
.如果真结束`:''}
重定义数组 (数据, 假, 1024)
设备 = __ycDiskOpen (“\\\\.\\PhysicalDrive” + 到文本 (${primary?'iDrive':'0'}), 0, 3, 0, 3, 0, 0)
.如果真 (设备 = -1)
    返回 (0)
.如果真结束
成功 = __ycDiskDescriptor (设备, 2954240, 查询, 12, 数据, 1024, 长度, 0)
__ycDiskClose (设备)
.如果真 (成功 = 假 或 长度 < 36 或 长度 > 1024)
    返回 (0)
.如果真结束
描述 = 到字节集 (数据)
${primary?`.如果真 (是否为空 (硬盘序列号) = 假)
    位置 = 取字节集数据 (描述, #整数型, 25)
    .如果真 (位置 >= 36 且 位置 < 长度)
        硬盘序列号 = 删首尾空 (取字节集数据 (描述, #文本型, 位置 + 1))
    .如果真结束
.如果真结束
.如果真 (是否为空 (硬盘模型号) = 假)
    位置 = 取字节集数据 (描述, #整数型, 17)
    .如果真 (位置 >= 36 且 位置 < 长度)
        硬盘模型号 = 删首尾空 (取字节集数据 (描述, #文本型, 位置 + 1))
    .如果真结束
.如果真结束`:''}
返回 (get_crc32 (描述))`
}

// Restrict expiry to the requested host. The old helper walked every
// WinINet cache entry and used a substring comparison on its URL.
const clearCookies=`.局部变量 网址, 文本型
.局部变量 缓冲, 文本型
.局部变量 容量, 整数型
.局部变量 条目, 文本型, , "0"
.局部变量 名称, 文本型
.局部变量 过期值, 文本型
.局部变量 序号, 整数型
.局部变量 分隔, 整数型
.如果真 (域名 = “” 或 网页_取域名 (域名, 假, 假, ) != 到小写 (域名) 或 寻找文本 (域名, “;”, , 假) != -1)
    返回 ()
.如果真结束
网址 = “http://” + 域名 + “/”
容量 = 65536
缓冲 = 取空白文本 (容量)
.如果真 (__ycSessionCookies (网址, 0, 缓冲, 容量) = 假)
    返回 ()
.如果真结束
条目 = 分割文本 (缓冲, “;”, )
过期值 = “deleted; expires=Fri, 01 Jan 1999 00:00:00 GMT; path=/”
.计次循环首 (取数组成员数 (条目), 序号)
    分隔 = 寻找文本 (条目[序号], “=”, , 假)
    .如果真 (分隔 > 1)
        名称 = 删首尾空 (取文本左边 (条目[序号], 分隔 - 1))
        .如果真 (名称 != “”)
            InternetSetCookieA (网址, 名称, 过期值)
            InternetSetCookieA (网址, 名称, 过期值 + “; domain=” + 域名)
        .如果真结束
    .如果真结束
.计次循环尾 ()`

export const desktopBodies=new Map<string,string>([
  ['系统_取硬盘特征字',diskInfo(true)],
  ['系统_取硬盘特征字1',diskInfo(false)],
  ['网页_清除Cookie',clearCookies],
  ['进程_端口取PID',portLookup(true)],
  ['进程_PID取端口',portLookup(false)],
  ['系统_取系统信息',systemInfoCall],
  ['程序_锁定到任务栏W',taskbar(true)],
  ['程序_从任务栏解锁W',taskbar(false)],
])
