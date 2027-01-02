import { windowsDll, windowsSource } from './builtinWindows'
import { pluginSource, pluginDll } from './builtinPlugin'
import { iconvDll, iconvSource } from './builtinIconv'
import { lowerSources } from './frontend'
import type { NativeProgram, RuntimeCall } from './ir'

// Compile the library with a separate symbol table. Calls inside the project
// have already been resolved by library ID and opcode at this point.
const bodies:Record<string,string>={
  // A single-file ZIP with method 0 (stored). Local and central headers share
  // the CRC and sizes. Reject unrepresentable names and unsafe path components.
  zipBytes:String.raw`
.子程序 字节集归档, 整数型
.参数 提示, 文本型, 参考
.参数 内容, 字节集
.参数 路径, 文本型
.参数 文件名, 文本型
.参数 国际, 逻辑型
.局部变量 名称, 字节集
.局部变量 标记, 字节集
.局部变量 公共头, 字节集
.局部变量 目录, 字节集
.局部变量 输出, 字节集
.局部变量 长度, 整数型
.局部变量 字节, 整数型
.局部变量 组件长, 整数型
.局部变量 索引, 整数型
.局部变量 校验, 整数型
.局部变量 临时, 整数型
提示 = “无效的 ZIP 文件名”
名称 = 到字节集 (文件名)
长度 = 取字节集长度 (名称)
.如果真 (长度 < 1 或 长度 > 65535)
    返回 (-1)
.如果真结束
.计次循环首 (长度, 索引)
    字节 = 名称 [索引]
    .如果真 (字节 = 92)
        名称 [索引] = 47
        字节 = 47
    .如果真结束
    .如果真 (字节 < 32 或 字节 = 58 或 字节 = 60 或 字节 = 62 或 字节 = 34 或 字节 = 124 或 字节 = 63 或 字节 = 42)
        返回 (-1)
    .如果真结束
    .如果真 (字节 > 127 且 国际 = 假)
        提示 = “非 ASCII 文件名需要启用 UTF8 字符集”
        返回 (-1)
    .如果真结束
    .如果 (字节 = 47)
        .如果真 (组件长 = 0)
            返回 (-1)
        .如果真结束
        .如果真 (名称 [索引 - 1] = 46 或 名称 [索引 - 1] = 32)
            返回 (-1)
        .如果真结束
        组件长 = 0
    .否则
        组件长 = 组件长 + 1
    .如果结束
.计次循环尾 ()
.如果真 (组件长 = 0 或 字节 = 46 或 字节 = 32)
    返回 (-1)
.如果真结束
标记 = { 0, 0 }
.如果真 (国际)
    标记 = { 0, 8 }
.如果真结束
校验 = -1
.计次循环首 (取字节集长度 (内容), 索引)
    校验 = 位异或 (校验, 内容 [索引])
    .计次循环首 (8, )
        临时 = 位与 (校验, 2147483647) \ 2
        .如果真 (校验 < 0)
            临时 = 临时 + 1073741824
        .如果真结束
        .如果真 (位与 (校验, 1) = 1)
            临时 = 位异或 (临时, -306674912)
        .如果真结束
        校验 = 临时
    .计次循环尾 ()
.计次循环尾 ()
公共头 = {20,0} + 标记 + {0,0,0,0,33,0} + 到字节集 (位取反 (校验)) + 到字节集 (取字节集长度 (内容)) + 到字节集 (取字节集长度 (内容)) + 到字节集 (长度)
输出 = {80,75,3,4} + 公共头 + 名称 + 内容
目录 = {80,75,1,2,20,0} + 公共头 + 取空白字节集 (14) + 名称
输出 = 输出 + 目录 + {80,75,5,6,0,0,0,0,1,0,1,0} + 到字节集 (取字节集长度 (目录)) + 到字节集 (取字节集长度 (输出)) + {0,0}
.如果真 (写到文件 (路径, 输出))
    提示 = “压缩完成”
    返回 (1)
.如果真结束
提示 = “文件写入失败”
返回 (0)
`,
  pack:String.raw`
.子程序 打包, 字节集
.参数 输入, 字节集
.局部变量 输出, 字节集
.局部变量 总长, 整数型
.局部变量 读, 整数型
.局部变量 写, 整数型
.局部变量 候选, 整数型
.局部变量 距离, 整数型
.局部变量 长度, 整数型
.局部变量 最佳, 整数型
总长 = 取字节集长度 (输入)
.如果真 (总长 > 1073741800)
    返回 ({})
.如果真结束
输出 = 取空白字节集 (总长 * 2)
读 = 1
写 = 1
.判断循环首 (读 <= 总长)
    最佳 = 0
    候选 = 读 - 4095
    .如果真 (候选 < 1)
        候选 = 1
    .如果真结束
    .判断循环首 (候选 < 读)
        长度 = 0
        .判断循环首 (长度 < 18 且 读 + 长度 <= 总长)
            .如果真 (输入 [候选 + 长度] ≠ 输入 [读 + 长度])
                跳出循环 ()
            .如果真结束
            长度 = 长度 + 1
        .判断循环尾 ()
        .如果真 (长度 > 最佳)
            最佳 = 长度
            距离 = 读 - 候选
            .如果真 (最佳 = 18)
                跳出循环 ()
            .如果真结束
        .如果真结束
        候选 = 候选 + 1
    .判断循环尾 ()
    .如果 (最佳 >= 3)
        输出 [写] = 0
        输出 [写 + 1] = 距离 % 256
        输出 [写 + 2] = 距离 \ 256 + (最佳 - 3) * 16
        读 = 读 + 最佳
        写 = 写 + 3
    .否则
        输出 [写] = 1
        输出 [写 + 1] = 输入 [读]
        读 = 读 + 1
        写 = 写 + 2
    .如果结束
.判断循环尾 ()
返回 ({89,68,80,49} + 到字节集 (总长) + 取字节集左边 (输出, 写 - 1))
`,
  unpack:String.raw`
.子程序 解包, 字节集
.参数 输入, 字节集
.局部变量 输出, 字节集
.局部变量 总长, 整数型
.局部变量 读, 整数型
.局部变量 写, 整数型
.局部变量 距离, 整数型
.局部变量 长度, 整数型
.局部变量 上限, 整数型
上限 = 取字节集长度 (输入)
.如果真 (上限 < 8)
    返回 ({})
.如果真结束
.如果真 (输入 [1] ≠ 89 或 输入 [2] ≠ 68 或 输入 [3] ≠ 80 或 输入 [4] ≠ 49)
    返回 ({})
.如果真结束
总长 = 取字节集数据 (输入, #整数型, 5)
.如果真 (总长 < 0 或 总长 \ 6 > 上限 - 8)
    返回 ({})
.如果真结束
输出 = 取空白字节集 (总长)
读 = 9
写 = 1
.判断循环首 (读 <= 上限)
    .如果真 (写 > 总长)
        返回 ({})
    .如果真结束
    .如果 (输入 [读] = 1)
        .如果真 (读 >= 上限)
            返回 ({})
        .如果真结束
        输出 [写] = 输入 [读 + 1]
        读 = 读 + 2
        写 = 写 + 1
    .否则
        .如果真 (输入 [读] ≠ 0 或 读 > 上限 - 2)
            返回 ({})
        .如果真结束
        距离 = 输入 [读 + 1] + (输入 [读 + 2] % 16) * 256
        长度 = 输入 [读 + 2] \ 16 + 3
        .如果真 (距离 < 1 或 距离 >= 写 或 长度 > 总长 - 写 + 1)
            返回 ({})
        .如果真结束
        .判断循环首 (长度 > 0)
            输出 [写] = 输出 [写 - 距离]
            写 = 写 + 1
            长度 = 长度 - 1
        .判断循环尾 ()
        读 = 读 + 3
    .如果结束
.判断循环尾 ()
.如果真 (写 - 1 ≠ 总长)
    返回 ({})
.如果真结束
返回 (输出)
`,
}

// Imported .e projects use one-based byte positions in code page 936.
// Keep native Unicode text intact outside these operations.
const legacyText=`
.子程序 编码, 字节集
.参数 原文, 文本型
.局部变量 成功, 逻辑型
返回 (转换 (到字节集 (原文), 65001, 936, 成功))
.子程序 解码, 文本型
.参数 数据, 字节集
.局部变量 成功, 逻辑型
返回 (到文本 (转换 (数据, 936, 65001, 成功)))
.子程序 字长, 整数型
.参数 原文, 文本型
.局部变量 数据, 字节集
.局部变量 中间, 字节集
.局部变量 长度, 整数型
.局部变量 数量, 整数型
数据 = 到字节集 (原文)
长度 = 取字节集长度 (数据)
' The builtin itself has Unicode semantics. In valid UTF-8 only ASCII
' has one byte per code point, and its length is unchanged in CP936.
.如果真 (长度 = 取文本长度 (原文))
    返回 (长度)
.如果真结束
数量 = 转宽 (65001, 0, 数据, 长度, {}, 0)
.如果真 (数量 <= 0 或 数量 > 1073741800)
    返回 (0)
.如果真结束
中间 = 取空白字节集 (数量 * 2)
.如果真 (转宽 (65001, 0, 数据, 长度, 中间, 数量) ≠ 数量)
    返回 (0)
.如果真结束
返回 (转窄 (936, 0, 中间, 数量, {}, 0, 0, 0))
.子程序 字码, 整数型
.参数 原文, 文本型
.参数 位置, 整数型
.局部变量 数据, 字节集
数据 = 到字节集 (原文)
.如果真 (取字节集长度 (数据) ≠ 取文本长度 (原文))
    数据 = 编码 (原文)
.如果真结束
.如果真 (位置 < 1 或 位置 > 取字节集长度 (数据))
    返回 (-1)
.如果真结束
返回 (数据 [位置])
.子程序 截取, 文本型
.参数 原文, 文本型
.参数 位置, 整数型
.参数 数量, 整数型
.如果真 (位置 < 1 或 数量 < 1)
    返回 (“”)
.如果真结束
.如果真 (取字节集长度 (到字节集 (原文)) = 取文本长度 (原文))
    返回 (取文本中间 (原文, 位置, 数量))
.如果真结束
返回 (解码 (取字节集中间 (编码 (原文), 位置, 数量)))
.子程序 替换, 文本型
.参数 原文, 文本型
.参数 位置, 整数型
.参数 数量, 整数型
.参数 内容, 文本型
.局部变量 数据, 字节集
.局部变量 起, 整数型
.局部变量 留, 整数型
.如果真 (取字节集长度 (到字节集 (原文)) = 取文本长度 (原文))
    返回 (文本替换 (原文, 位置, 数量, 内容))
.如果真结束
数据 = 编码 (原文)
起 = 位置
.如果真 (起 < 1)
    起 = 1
.如果真结束
.如果真 (起 > 取字节集长度 (数据))
    返回 (原文)
.如果真结束
留 = 数量
.如果真 (留 < 0)
    留 = 0
.如果真结束
.如果真 (起 - 1 + 留 > 取字节集长度 (数据))
    留 = 取字节集长度 (数据) - (起 - 1)
.如果真结束
返回 (解码 (取字节集左边 (数据, 起 - 1) + 编码 (内容) + 取字节集右边 (数据, 取字节集长度 (数据) - (起 - 1) - 留)))
.子程序 右侧, 文本型
.参数 原文, 文本型
.参数 数量, 整数型
返回 (解码 (取字节集右边 (编码 (原文), 数量)))`

// Native cursor semantics for both SQLite support libraries. Empty tables
// satisfy BOF and EOF. Committing a new record must not move the cursor
// away from BOF. After a delete the caller has to position the table again.
function sqliteCursors(library:'sqlite3'|'sqlitedb'){
  const readers:string[]=[]
  for(const owner of ['表','记录集'])for(const key of ['文本型','整数型']){
    for(const type of ['双精度小数','字节集','长整数']){
      readers.push(`
.子程序 读${owner}${key}${type}, 逻辑型
.参数 集, Sqlite${owner}
.参数 字段, ${key}
.参数 输出, ${type==='字节集'?type:type+'型'}, 参考
.局部变量 列名, 文本型, , "0"
.局部变量 n, 整数型
.局部变量 i, 整数型
.如果真 (集.是否已打开 () = 假 或 集.首记录前 () 或 集.尾记录后 ())
    返回 (假)
.如果真结束
${key==='整数型'?`i = 字段`:`列名 = 集.取所有字段 ()
.计次循环首 (取数组成员数 (列名), n)
    .如果真 (到小写 (列名 [n]) = 到小写 (字段))
        i = n
        跳出循环 ()
    .如果真结束
.计次循环尾 ()`}
.如果真 (i < 1 或 i > 集.取字段个数 ())
    返回 (假)
.如果真结束
输出 = 集.读字段${type}值 (i, )
返回 (真)`)
    }
  }
  return `.版本 2
.支持库 ${library}
.程序集 记录指针
.子程序 _启动子程序
返回 ()
.子程序 表尾, 逻辑型
.参数 表, Sqlite表
返回 (表.尾记录后 () 或 (表.是否已打开 () 且 表.取记录个数 () = 0))
.子程序 记录集尾, 逻辑型
.参数 集, Sqlite记录集
返回 (集.尾记录后 () 或 (集.是否已打开 () 且 集.取记录个数 () = 0))
.子程序 提交修改, 逻辑型
.参数 表, Sqlite表
.局部变量 位置, 整数型
位置 = 表.取记录号 ()
.如果真 (表.提交 () = 假)
    返回 (假)
.如果真结束
表.跳到 (位置)
返回 (真)
.子程序 删除记录, 逻辑型
.参数 表, Sqlite表
.如果真 (表.删除 () = 假)
    返回 (假)
.如果真结束
表.跳到 (0)
返回 (真)
.子程序 复位, Sqlite表
.参数 表, Sqlite表
表.跳到 (0)
返回 (表)
${readers.join('\n')}`
}

// Move the independent library's statics after the user's globals. Prefix
// only internal calls, never DLL entry names or the caller's declarations.
export function linkBuiltinLibrary(program:NativeProgram,call:RuntimeCall,library:'plugin'|'iconv'|'win32'|'win64'|'legacyText'|'sqlite3'|'sqlitedb',method:string){
  const prefix='$builtin.'+library+'.'
  const name=prefix+method
  if(!program.functions.some(f=>f.name.startsWith(prefix))){
    const [source,dll]=library==='legacyText'?[iconvSource+legacyText,iconvDll]:library==='sqlite3'||library==='sqlitedb'?[sqliteCursors(library),'.版本 2']:library==='plugin'?[pluginSource,pluginDll]:library==='iconv'?[iconvSource,iconvDll]:[windowsSource(library==='win32'),windowsDll]
    const unit=lowerSources(new Map([[library+'.eyc',source],[library+'.ell',dll]]),true)
    const functions=unit.functions.filter(f=>f.name!==unit.entry)
    const seen=new WeakSet<object>()
    function relocate(v:unknown):void{
      if(!v||typeof v!=='object'||seen.has(v))return
      seen.add(v)
      if('storage' in v&&v.storage==='static'&&'slot' in v&&typeof v.slot==='number')v.slot+=program.staticCount
      if('kind' in v&&v.kind==='call'&&'name' in v)v.name=prefix+v.name
      for(const part of Object.values(v))relocate(part)
    }
    relocate(functions)
    relocate(unit.managedStatics)
    for(const f of functions)f.name=prefix+f.name
    program.functions.push(...functions)
    program.managedStatics.push(...unit.managedStatics)
    program.staticCount+=unit.staticCount
  }
  if(!program.functions.some(f=>f.name===name))throw Error('缺少内置实现 '+name)
  delete call.bridge
  Object.assign(call,{kind:'call',name,location:name})
}

export function linkBuiltin(program:NativeProgram,call:RuntimeCall,id:string){
  const name='$builtin.'+id
  if(!program.functions.some(f=>f.name===name)){
    const unit=lowerSources(new Map([[id+'.eyc','.版本 2\n.程序集 内置库\n.子程序 _启动子程序\n返回 ()\n'+bodies[id]]]),true)
    const fns=unit.functions.filter(f=>f.name!==unit.entry)
    if(unit.staticCount||fns.length!==1)throw Error('内置函数不应包含额外符号 '+id)
    const fn=fns[0]
    fn.name=name
    program.functions.push(fn)
  }
  delete call.bridge
  Object.assign(call,{kind:'call',name,location:name})
}
