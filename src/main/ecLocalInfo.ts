// The verified module's public types stay in .ec. Each UTF-16 field is
// prefixed by its byte length. No SCM pointers or architecture-specific
// structure offsets are represented in the generated procedures.
const locals=`.局部变量 信息块, 字节集
.局部变量 位置, 整数型
.局部变量 长度, 整数型`

const numbers=new Set(['进程ID','进程标识符','父进程标识符','网卡类型n','状态','IPv6索引'])
const booleans=new Set(['是否启用DHCP','启用DHCP'])

function fields(target:string,names:string[],trim=false){
  return names.map(name=>{
    const text='编码_Unicode到Ansi (取字节集中间 (信息块, 位置 + 4, 长度))'
    const value=trim?'删首尾空 ('+text+')':numbers.has(name)?'到整数 ('+text+')':
      booleans.has(name)?text+' = “1”':name==='服务状态'?'GetServiceState (到整数 ('+text+'))':text
    // Passing the position as an expression keeps 取字节集数据 from advancing
    // the local by reference as well as the explicit step below.
    return `长度 = 取字节集数据 (信息块, #整数型, 位置 + 0)
${target}.${name} = ${value}
位置 = 位置 + 4 + 长度`
  }).join('\n')
}

const base=['服务名称','显示名称','描述','文件路径','启动类型','服务状态','登陆为']
const extended=[...base,'进程ID']
function services(ex:boolean){
  return `${locals}
.局部变量 项, 精易_系统服务列表${ex?'Ex':''}
清除数组 (服务列表)
信息块 = __ycServices (${ex?'服务状态, 真':'服务类型, 假'})
位置 = 1
.判断循环首 (位置 < 取字节集长度 (信息块))
${fields('项',ex?extended:base)}
加入成员 (服务列表, 项)
.判断循环尾 ()
返回 (取数组成员数 (服务列表))`
}

const operations=new Map([
  ['枚举服务',services(false)],
  ['枚举服务Ex',services(true)],
  ['取指定服务信息',`${locals}
信息块 = __ycServiceInfo (参_服务状态, 参_服务名称)
.如果真 (取字节集长度 (信息块) > 0)
位置 = 1
${fields('参_服务信息',extended)}
.如果真结束`],
])

const disk=`${locals}
信息块 = __ycDiskInfo (磁盘ID)
.如果真 (取字节集长度 (信息块) = 0)
返回 (假)
.如果真结束
位置 = 1
${fields('磁盘信息',['型号','序列号','固件版本'],true)}
返回 (真)`

function adapters(mode:number,output:string,type:string,names:string[]){
  const guard=(line:string)=>mode===2?'.如果真 (是否为空 ('+output+') = 假)\n'+line+'\n.如果真结束':line
  return `${locals}
.局部变量 项, ${type}
.局部变量 数量, 整数型
${guard('清除数组 ('+output+')')}
信息块 = __ycLocalAdapters (${mode})
位置 = 1
.判断循环首 (位置 < 取字节集长度 (信息块))
${fields('项',names)}
${mode===1?'项.网卡类型 = GetAdapterInfoType (项.网卡类型n)':''}
${guard('加入成员 ('+output+', 项)')}
数量 = 数量 + 1
.判断循环尾 ()
返回 (数量)`
}

function createProcess(extended:boolean){
  return `.局部变量 启动结果, 字节集
启动结果 = __ycLocalStart (程序路径, 命令行, 运行目录, ${extended?'是否等待, 显示方式':'假, 2'}, 取反 (是否为空 (进程结构)), ${extended?'真':'假'})
.如果真 (是否为空 (进程结构) = 假)
进程结构.进程句柄 = 取字节集数据 (启动结果, #整数型, 1)
进程结构.线程句柄 = 取字节集数据 (启动结果, #整数型, 5)
进程结构.进程标识符 = 取字节集数据 (启动结果, #整数型, 9)
进程结构.线程标识符 = 取字节集数据 (启动结果, #整数型, 13)
.如果真结束
返回 (取字节集数据 (启动结果, #整数型, 9))`
}

// Both public record layouts use the same path-based label. Numeric labels
// cannot be used as native module handles or dereferenced as addresses.
function dllRows(bits:0|32|64,asClass:boolean){
  const array=asClass?'模块':'模块信息'
  const field=asClass?'模块路径':'模块完整路径'
  const pid=asClass?'进程ID':'pid'
  return `${locals}
.局部变量 项, ${asClass?'模块信息':'进程_模块信息'}
.局部变量 编号, 整数型
清除数组 (${array})
信息块 = __ycSelfDllRows (${pid}, ${bits})
位置 = 1
.判断循环首 (位置 < 取字节集长度 (信息块))
编号 = 取字节集数据 (信息块, #整数型, 位置 + 0)
位置 = 位置 + 4
项.模块句柄 = ${asClass?'取十六进制文本':'到长整数'} (编号)
${fields('项',[field])}
${asClass?'':'项.模块文件名 = 取文本右边 (项.模块完整路径, 取文本长度 (项.模块完整路径) - 倒找文本 (项.模块完整路径, “\\”, , 假))'}
加入成员 (${array}, 项)
.判断循环尾 ()
${asClass?`集_错误信息 = “”
.如果真 (取数组成员数 (模块) = 0)
集_错误信息 = “仅支持本程序当前架构下已加载的 DLL”
.如果真结束
${bits?'返回 (取数组成员数 (模块) > 0)':''}`:'返回 (取数组成员数 (模块信息))'}`
}

const dllMethods=new Map([
  ['枚举进程模块',dllRows(0,true)],
  ['枚举32位进程模块',dllRows(32,true)],
  ['枚举64位进程模块',dllRows(64,true)],
  ['模块名取句柄',`.局部变量 编号, 整数型
编号 = __ycSelfDllToken (进程ID, 模块名)
.如果真 (编号 = 0)
返回 (“”)
.如果真结束
返回 (取十六进制文本 (编号))`],
])

const localMethods=new Map([
  ['进程_枚举进程模块',dllRows(0,false)],
  ['进程_取模块句柄1','返回 (到长整数 (__ycSelfDllToken (pid, 模块名称)))'],
  ['进程_ID取模块句柄列表',`.局部变量 编号表, 字节集
.局部变量 数量, 整数型
.局部变量 索引, 整数型
编号表 = __ycSelfDllIds (进程ID)
数量 = 取字节集长度 (编号表) ÷ 4
.如果真 (是否为空 (模块句柄列表) = 假)
清除数组 (模块句柄列表)
.计次循环首 (数量, 索引)
加入成员 (模块句柄列表, 取字节集数据 (编号表, #整数型, 索引 * 4 - 3))
.计次循环尾 ()
.如果真结束
返回 (数量)`],
  ['进程_创建',createProcess(false)],
  ['进程_创建Ex',createProcess(true)],
  ['进程_创建W',`.如果真 (以挂起的方式创建 或 目标进程PID != 0 或 同一任务组ID)
返回 (0)
.如果真结束
返回 (__ycLocalStartW (程序路径, 命令行, 运行目录, 是否等待, 显示方式))`],
  ['进程_PID取路径','返回 (__ycLocalPathOf (PID))'],
  ['进程_取子进程IDW','返回 (__ycLocalChildId (进程ID, 子进程名))'],
  ['进程_取同名IDW',`.局部变量 编号表, 字节集
.局部变量 数量, 整数型
.局部变量 索引, 整数型
.如果真 (是否为空 (进程ID数组) = 假)
清除数组 (进程ID数组)
.如果真结束
编号表 = __ycLocalNamedIds (进程名, 区分大小写)
.如果真 (取字节集长度 (编号表) = 1)
返回 (-1)
.如果真结束
数量 = 取字节集长度 (编号表) ÷ 4
.如果真 (是否为空 (进程ID数组) = 假)
.计次循环首 (数量, 索引)
加入成员 (进程ID数组, 取字节集数据 (编号表, #整数型, 索引 * 4 - 3))
.计次循环尾 ()
.如果真结束
返回 (数量)`],
  ['文件_修改访问权限W','返回 (__ycOwnFileAccess (文件路径, 用户名, 权限, 类型))'],
  ['进程_取用户名','返回 (__ycSelfName (进程PID))'],
  ['进程_取执行权限级别','返回 (__ycSelfIntegrity (pid))'],
  ['进程_是否有管理员特权','返回 (__ycSelfAdmin (进程ID))'],
  ['进程_按用户名枚举进程W',`.局部变量 编号表, 字节集
.局部变量 索引, 整数型
清除数组 (进程ID数组)
编号表 = __ycAppOwnedIds (用户名)
.计次循环首 (取字节集长度 (编号表) ÷ 4, 索引)
加入成员 (进程ID数组, 取字节集数据 (编号表, #整数型, 索引 * 4 - 3))
.计次循环尾 ()
返回 (取数组成员数 (进程ID数组))`],
  // The launch registry does not track individual threads or this program's
  // external parent. Leave unknown fields at the record's default zero.
  ['进程_取系统进程列表',`${locals}
.局部变量 项, 精易_进程信息数组
清除数组 (进程信息数组)
信息块 = __ycAppRows ()
位置 = 1
.判断循环首 (位置 < 取字节集长度 (信息块))
${fields('项',['进程名称','进程标识符','父进程标识符'])}
加入成员 (进程信息数组, 项)
.判断循环尾 ()
返回 (取数组成员数 (进程信息数组))`],
  ['进程_ID是否有效','返回 (__ycSelfProcess (进程ID))'],
  ['进程_取系统版本',`.局部变量 信息块, 字节集
信息块 = __ycSelfVersion (进程ID)
.如果真 (取字节集长度 (信息块) != 12)
返回 (假)
.如果真结束
.如果真 (是否为空 (主要版本号) = 假)
主要版本号 = 取字节集数据 (信息块, #整数型, 1)
.如果真结束
.如果真 (是否为空 (次要版本号) = 假)
次要版本号 = 取字节集数据 (信息块, #整数型, 5)
.如果真结束
.如果真 (是否为空 (内部版本号) = 假)
内部版本号 = 取字节集数据 (信息块, #短整数型, 9)
.如果真结束
返回 (真)`],
  ['进程_内存使用',`.如果真 (是否为空 (返回单位) 或 返回单位 < 0)
返回 (__ycSelfWorkingSet (PID, 假) ÷ 1024)
.如果真结束
返回 (__ycSelfWorkingSet (PID, 假) ÷ 求次方 (1024, 返回单位))`],
  ['进程_取内存占用','返回 (__ycSelfWorkingSet (进程ID, 真))'],
  ['InterlockedAddNoFence64','返回 (__ycAtomicAdd64 (Addend, Value))'],
  ['系统_遍历取回收站中的文件',`${locals}
.局部变量 项, 精易_回收站中的文件信息
.如果真 (是否为空 (回收站中的文件信息))
返回 (__ycRecycleCount ())
.如果真结束
清除数组 (回收站中的文件信息)
信息块 = __ycRecycleRows ()
位置 = 1
.判断循环首 (位置 < 取字节集长度 (信息块))
${fields('项',['当前的路径','原路径'])}
项.删除时间 = 取字节集数据 (信息块, #日期时间型, 位置 + 0)
位置 = 位置 + 8
加入成员 (回收站中的文件信息, 项)
.判断循环尾 ()
返回 (取数组成员数 (回收站中的文件信息))`],
  ['系统_取磁盘信息',disk],
  ['系统_取MAC地址','返回 (__ycLocalMac (目标IP))'],
  ['系统_取网卡信息',adapters(0,'网卡信息','精易_网卡信息',
    ['名称','连接名称','Mac','Ip','掩码','网关','DNS1','DNS2'])],
  ['系统_取网卡信息_彗星版',adapters(1,'网卡信息数组','精易_网卡信息_彗星',
    ['网卡名称','网卡类型n','是否启用DHCP','网卡描述','连接名称','MAC地址','IP地址','子网掩码','网关地址','首选DNS服务器','备用DNS服务器'])],
  ['系统_取网络适配器配置',adapters(2,'网络适配器配置','精易_网络适配器配置',
    ['状态','描述','适配器名称','物理地址','启用DHCP','IPv4地址','IPv4子网掩码','IPv4默认网关','DHCP服务器','IPv4DNS服务器',
      '本地IPv6地址','IPv6索引','IPv6默认网关','IPv6DNS服务器'])],
])

export function adaptLocalInfo(part:string,owner:string,name:string){
  const body=owner==='类_系统服务'?operations.get(name):
    owner==='类_模块枚举'?dllMethods.get(name):
    !owner?localMethods.get(name):undefined
  if(!body)return part
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  return header?header+body+'\n':part
}
