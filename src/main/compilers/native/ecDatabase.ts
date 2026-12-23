// Scoped to the verified module. Replace the ODBC calls that pass a native
// handle, SQLLEN or an output address through an 易语言 integer. Keep the
// module's field-name lookup and its query for counting records.
const ensureConnection=`.如果真 (m_hDBC = 0)
    m_hDBC = __ycDbCreate ()
.如果真结束`
const cursorTypes=['释放记录集','到下一条','到首记录','到尾记录','到上一条','移到','执行记录集']
const transactions=['开始事务','回滚事务','提交事务']
const reads=new Map([
  ['文本','Text'],['字节集','Bytes'],['整数','Int'],['单精度','Float'],['双精度','Double'],
])

function execute(prepared:boolean){
  const bindings=prepared?['一','二','三','四','五'].map((n,i)=>`
.如果真 (是否为空 (参数${n}) = 假)
    .如果真 (绑定参数 (结果集, ${i+1}, 参数${n}) = 假)
        释放记录集 (结果集)
        返回 (假)
    .如果真结束
.如果真结束`).join('')+`
.如果真 (执行记录集 (结果集) = 假)
    释放记录集 (结果集)
    返回 (假)
.如果真结束`:''
  return `.局部变量 结果集, 整数型
结果集 = __ycDbQuery (m_hDBC, 参数_SQL语句, 0, ${prepared?'真':'假'})
.如果真 (结果集 = 0)
    返回 (假)
.如果真结束${bindings}
.如果真 (是否为空 (参数_影响行) = 假)
    参数_影响行 = __ycDbMeta (m_hDBC, 结果集, 0, 4)
.如果真结束
释放记录集 (结果集)
返回 (真)`
}

function body(name:string):string|undefined{
  if(name==='_初始化')return 'm_hDBC = 0'
  if(name==='_销毁')return '关闭 ()'
  if(name==='连接')return ensureConnection+'\n返回 (__ycDbConnect (m_hDBC, 参数_连接字符串))'
  if(name==='关闭')return `.局部变量 已关闭, 逻辑型
已关闭 = __ycDbClose (m_hDBC)
m_hDBC = 0
返回 (已关闭)`
  if(name==='查询'||name==='置SQL语句'){
    return `.如果真 (是否为空 (参数_光标类型))
    参数_光标类型 = #光标类型_键集
.如果真结束
返回 (__ycDbQuery (m_hDBC, 参数_SQL语句, 参数_光标类型, ${name==='查询'?'假':'真'}))`
  }
  if(name==='执行SQL'||name==='执行')return execute(name==='执行')
  if(name==='绑定参数')return '返回 (__ycDbBind (m_hDBC, 参数_记录集句柄, 参数_参数索引, 参数_字节集))'
  const move=cursorTypes.indexOf(name)
  if(move>=0)return '返回 (__ycDbStep (m_hDBC, 参数_记录集句柄, '+move+', '+(move===5?'参数_行号':'0')+'))'
  const tx=transactions.indexOf(name)
  if(tx>=0)return '返回 (__ycDbTransaction (m_hDBC, '+tx+'))'
  if(name==='设超时时间')return ensureConnection+'\n返回 (__ycDbTimeout (m_hDBC, 参数_要设置的时间, 真) != 0)'
  if(name==='取超时时间')return ensureConnection+'\n返回 (__ycDbTimeout (m_hDBC, 0, 假))'
  if(name==='取字段数')return '返回 (__ycDbMeta (m_hDBC, 参数_记录集句柄, 0, 0))'
  if(name==='取字段名')return '返回 (__ycDbName (m_hDBC, 参数_记录集句柄, 参数_列号))'
  if(name==='取字段类型')return '返回 (__ycDbMeta (m_hDBC, 参数_记录集句柄, 参数_列号, 1))'
  if(name==='取字段定义长度')return '返回 (__ycDbMeta (m_hDBC, 参数_记录集句柄, 参数_列号, 2))'
  if(name==='字段是否可空')return '返回 (__ycDbMeta (m_hDBC, 参数_记录集句柄, 参数_字段序号, 3) != 0)'
  if(name==='取最后错误')return `.如果真 (是否为空 (参数_错误状态) = 假)
    参数_错误状态 = __ycDbErrorText (m_hDBC, 假)
.如果真结束
.如果真 (是否为空 (参数_错误描述) = 假)
    参数_错误描述 = __ycDbErrorText (m_hDBC, 真)
.如果真结束
返回 (__ycDbError (m_hDBC))`
  if(name.startsWith('读字段')&&reads.has(name.slice(3))){
    return '返回 (读'+name.slice(3)+' (参数_记录集句柄, 字段名到序号 (参数_记录集句柄, 参数_字段名)))'
  }
  const read=name.startsWith('读')&&reads.get(name.slice(1))
  if(read)return '返回 (__ycDb'+read+' (m_hDBC, 参数_记录集句柄, 参数_列号))'
}

// The old driver browser owns its own raw environment. Keep its original
// dependency closure intact for standalone callers. It cannot share an
// instance with the managed connection/statement operations above.
const legacyMethods=['枚举SQL服务器','枚举SQL数据库']
export function databaseMode(calls:ReadonlySet<string>){
  const legacy=legacyMethods.some(name=>calls.has(name))
  const explicitClose=calls.has('关闭')
  return (name:string)=>{
    if(!legacy)return name==='取查询信息'?'conflict':'managed'
    if(legacyMethods.includes(name)||name==='_初始化'||name==='_销毁'||name==='取查询信息'||
      (name==='关闭'&&!explicitClose))return 'legacy'
    return 'conflict'
  }
}

export function adaptDatabase(part:string,owner:string,name:string){
  if(owner!=='类_ODBC数据库')return part
  if(name==='取记录数')return part.replace(/SQLFreeHandle \(#SQL_HANDLE_STMT, (\w+)\)/g,'释放记录集 ($1)')
  const replacement=body(name)
  if(!replacement)return part
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  return header?header+replacement+'\n':part
}
