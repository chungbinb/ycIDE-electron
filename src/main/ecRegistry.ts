// Keep the .ec registry declarations, with native queries returning a bounded
// record (status, value type, UTF-16 label byte count, label, raw payload).
const locals=`.局部变量 原始记录, 字节集
.局部变量 名称长度, 整数型`

function unpack(item:string){
  return `名称长度 = 取字节集数据 (原始记录, #整数型, 9)
${item}.类型 = 取字节集数据 (原始记录, #整数型, 5)
${item}.键名称 = 编码_Unicode到Ansi (取字节集中间 (原始记录, 13, 名称长度))
${item}.键值 = 取字节集右边 (原始记录, 取字节集长度 (原始记录) - 名称长度 - 12)`
}

export function adaptRegistry(part:string,owner:string,name:string){
  const header=/^\.子程序 [^\n]+(?:\n\.参数 [^\n]+)*/.exec(part)?.[0]
  if(!header)return part
  if(!owner&&name==='GetKeyPathFromHKEY')return header+'\n返回 (__ycRegKeyPath (hKey))\n'
  if(owner==='注册表操作'&&name==='取字符串值_CMD')
    return header+'\n返回 (__ycRegDisplay (项名称, 类型, 键名))\n'
  if(owner!=='注册表操作Ex')return part
  if(name==='读取键值Ex')return `${header}
${locals}
原始记录 = __ycRegExEntry (键根目录, 全路径注册项名, 键名称, -1)
m_Error = 取字节集数据 (原始记录, #整数型, 1)
.如果真 (m_Error = 0)
${unpack('项目信息_out')}
.如果真结束
返回 (m_Error)
`
  if(name==='枚举键信息Ex')return `${header}
${locals}
.局部变量 当前记录, 注册表_键
.局部变量 序号, 整数型
清除数组 (注册表键信息)
.判断循环首 (真)
原始记录 = __ycRegExEntry (键根目录, 全路径注册项名, “”, 序号)
m_Error = 取字节集数据 (原始记录, #整数型, 1)
.如果真 (m_Error != 0)
跳出循环 ()
.如果真结束
${unpack('当前记录')}
加入成员 (注册表键信息, 当前记录)
序号 = 序号 + 1
.判断循环尾 ()
.如果真 (m_Error = #ERROR_NO_MORE_ITEMS)
m_Error = 0
返回 (序号)
.如果真结束
返回 (-1)
`
  return part
}
