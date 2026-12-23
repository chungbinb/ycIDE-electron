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

const methods:Record<string,string>={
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

export function adaptEnumerate(name:string,part:string){
  const body=methods[name]
  if(typeof body!=='string')return part
  const declaration=/^\.子程序 [^\n]+(?:\n\.参数 [^\n]+)*/.exec(part)?.[0]
  if(!declaration)return part
  const args=declaration.split('\n').map(line=>line.slice(4).split(',')[0].trim())
  return declaration+'\n'+body.replace(/\$(\d+)/g,(_,n)=>args[Number(n)])+'\n'
}
