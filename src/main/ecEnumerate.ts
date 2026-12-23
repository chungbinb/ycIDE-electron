// Keep the published .ec signatures. Each native record contains a byte
// length followed by UTF-16 text including its terminating wide NUL.
const recordLocals=`.局部变量 文件清单, 字节集
.局部变量 记录位置, 整数型
.局部变量 记录长度, 整数型`

function visitRecords(action:string){
  // A variable position argument to 取字节集数据 is advanced by reference.
  // Use an expression so the cursor is updated exactly once per record.
  return `记录位置 = 1
.判断循环首 (记录位置 < 取字节集长度 (文件清单))
记录长度 = 取字节集数据 (文件清单, #整数型, 记录位置 + 0)
${action}
记录位置 = 记录位置 + 4 + 记录长度
.判断循环尾 ()`
}

const record='取字节集中间 (文件清单, 记录位置 + 4, 记录长度)'
function callbacks(setup:string,lookup:string,handler:string,pathsOnly=false){
  return `${recordLocals}
.局部变量 文件全名, 文本型
.局部变量 末级目录位置, 整数型
.局部变量 末级文件名, 文本型
.局部变量 所属目录, 文本型
${setup}
文件清单 = __ycEnumerateFiles (${lookup})
${visitRecords(`文件全名 = 编码_Unicode到Ansi (${record})
${pathsOnly?'':`末级目录位置 = 倒找文本 (文件全名, “\\”, , 假)
所属目录 = 取文本左边 (文件全名, 末级目录位置)
末级文件名 = 取文本右边 (文件全名, 取文本长度 (文件全名) - 末级目录位置)`}
__ycVisitFile (${handler})`)}`
}

const videoFields=['显卡名称','驱动程序版本号','内存大小','描述','详细描述'].map(field=>{
  const value='编码_Unicode到Ansi (取字节集中间 (清单, 位置 + 4, 长度))'
  return `长度 = 取字节集数据 (清单, #整数型, 位置 + 0)
显卡.${field} = ${field==='内存大小'?'到长整数 ('+value+')':value}
位置 = 位置 + 4 + 长度`
}).join('\n')

const diskNames=`${recordLocals}
.局部变量 数量, 整数型
文件清单 = __ycLocalDiskNames ()
${visitRecords(`数量 = 数量 + 1
.如果真 (是否为空 ($1) = 假)
加入成员 ($1, 编码_Unicode到Ansi (${record}))
.如果真结束`)}
.如果真 (是否为空 ($1))
返回 (数量)
.如果真结束
返回 (取数组成员数 ($1))`

// Only these three local lookups share a dependency. Do not pull in any
// connection management code merely because the phonebook class is used.
const phonebook:Record<string,string>={
  取连接数量:`${recordLocals}
.局部变量 数量, 整数型
文件清单 = __ycPhonebookNames ()
${visitRecords('数量 = 数量 + 1')}
返回 (数量)`,
  连接是否存在:`${recordLocals}
文件清单 = __ycPhonebookNames ()
${visitRecords(`.如果真 (编码_Unicode到Ansi (${record}) = $1)
返回 (真)
.如果真结束`)}
返回 (假)`,
  取连接名称:`${recordLocals}
.局部变量 数量, 整数型
.如果真 ($1 < 1 或 $1 > 10)
返回 (“”)
.如果真结束
文件清单 = __ycPhonebookNames ()
${visitRecords(`数量 = 数量 + 1
.如果 (是否为空 ($2))
.如果真 (数量 = $1)
返回 (编码_Unicode到Ansi (${record}))
.如果真结束
.否则
加入成员 ($2, 编码_Unicode到Ansi (${record}))
.如果结束`)}
.如果真 (是否为空 ($2) = 假)
.如果真 ($1 <= 取数组成员数 ($2))
返回 ($2[$1])
.如果真结束
.如果真结束
返回 (“”)`,
}

const methods:Record<string,string>={
  系统_遍历修复补丁ID:`${recordLocals}
清除数组 ($1)
文件清单 = __ycInstalledUpdates ($2, 是否为空 ($2) = 假)
${visitRecords('加入成员 ($1, 编码_Unicode到Ansi ('+record+'))')}
返回 (取数组成员数 ($1))`,
  系统_取显卡信息列表:`.局部变量 显卡, 精易_显卡信息
.局部变量 清单, 字节集
.局部变量 长度, 整数型
.局部变量 位置, 整数型
.局部变量 数量, 整数型
.如果真 (是否为空 ($1) = 假)
清除数组 ($1)
.如果真结束
清单 = __ycVideoControllers ()
位置 = 1
.判断循环首 (位置 < 取字节集长度 (清单))
${videoFields}
数量 = 数量 + 1
.如果真 (是否为空 ($1) = 假)
加入成员 ($1, 显卡)
.如果真结束
.判断循环尾 ()
返回 (数量)`,
  文件_枚举:`${recordLocals}
.如果真 ($6 = 假)
清除数组 ($3)
.如果真结束
文件清单 = __ycEnumerateMasks ($1, $2, $4, $6)
${visitRecords('加入成员 ($3, 编码_Unicode到Ansi ('+record+'))')}
.如果真 ($5)
数组_排序 ($3, 0, )
.如果真结束
返回 (取数组成员数 ($3))`,
  文件_枚举W:`${recordLocals}
.如果真 ($5 = 假)
清除数组 ($3)
.如果真结束
文件清单 = __ycEnumerateW ($1, $2, $4, $5)
${visitRecords('加入成员 ($3, '+record+')')}
返回 (取数组成员数 ($3))`,
  文件_枚举1:callbacks('', '$1, $2, 3, -1', '$3, 所属目录, 末级文件名'),
  文件_枚举_队列:callbacks('', '$1, $2, 选择 ($3, 2, 0), -1', '$4, 所属目录, 末级文件名'),
  文件_搜索_深度:callbacks(`.如果真 (是否为空 ($3))
$3 = “*.*”
.如果真结束
.如果真 (是否为空 ($4))
$4 = -1
.如果真结束`, '$1, $3, 1, $4', '$2, 文件全名',true),
  文件_枚举EX:callbacks(`.如果真 (是否为空 ($4))
返回 ()
.如果真结束
.如果真 ($2 = “”)
$2 = “*”
.如果真结束
.如果真 (寻找文本 ($2, “*.”, , 假) = -1)
$2 = “*.” + $2
.如果真结束`, '$1, $2, 选择 ($3, 1, 0), -1', '$4, 末级文件名, 文件全名'),
}

export function adaptEnumerate(name:string,part:string,owner=''){
  const body=!owner?methods[name]:
    owner==='ADSL拨号类'&&part.includes('RasEnumEntries (')?phonebook[name]:
    owner==='类_磁盘信息'&&name==='枚举硬盘'?diskNames:
    owner==='类_系统服务'&&name==='取服务描述'?'返回 (__ycServiceText ($1, 假))':
    owner==='类_系统服务'&&name==='取显示名称'?'返回 (__ycServiceText ($1, 真))':undefined
  if(typeof body!=='string')return part
  const declaration=/^\.子程序 [^\n]+(?:\n\.参数 [^\n]+)*/.exec(part)?.[0]
  if(!declaration)return part
  const args=declaration.split('\n').map(line=>line.slice(4).split(',')[0].trim())
  return declaration+'\n'+body.replace(/\$(\d+)/g,(_,n)=>args[Number(n)])+'\n'
}
