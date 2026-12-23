import { generateKeyPairSync } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createNameResolver, parseNativeProject, constantsToText } from '../../src/main/eproject/nativeProject'
import { existsSync, appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { encodeX64 } from '../../src/main/compilers/native/x64'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-p1-'))
  writeFileSync(join(projectDir, '基础.epp'), [
    'OutputType=Console', 'Platform=x64', 'File=EYC|启动.eyc|1', 'File=EYC|库.eyc|0', 'File=EGV|全局.egv|0',
  ].join('\n'))
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function build(main: string, library = '', globals = '') {
  return buildNativeProject({ projectDir }, new Map([
    ['启动.eyc', main], ['库.eyc', library], ['全局.egv', globals],
  ]))
}

function run(main: string, library = '', globals = '', exit = 0): string {
  const result = build(main, library, globals)
  expect(result.error).toBeUndefined()
  const child = spawnSync(result.outputFile, [], { encoding: 'utf8', timeout: 3000, windowsHide: true })
  expect(child.error).toBeUndefined()
  expect(child.status,child.stdout).toBe(exit)
  return child.stdout.replace(/\r\n/g, '\n')
}

const entry = '.子程序 _启动子程序\n'

it.skipIf(!canRun)('长整数读取保留 64 位精度并更新游标',()=>{
  expect(run(entry+`.局部变量 位置, 整数型
位置 = 1
标准输出 (, 到文本 (到长整数 (“621355968000000000”)), “|”, 到文本 (取字节集数据 ({1,0,0,0,1,0,0,0,9}, #长整数型, 位置)), “|”, 位置)
标准输出 (, “|”, 到文本 (取字节集数据 ({1}, #长整数型, 位置)), “|”, 位置)`)).toBe('621355968000000000|4294967297|9|0|-1')
})

it.skipIf(!canRun)('DLL 结构中的长整数按八字节写回',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=ELL|接口.ell|1\nFile=EDT|类型.edt|1\n')
  writeFileSync(join(projectDir,'接口.ell'),'.版本 2\n.DLL命令 时间, , kernel32.dll, GetSystemTimeAsFileTime\n.参数 数据, 时刻, 参考')
  writeFileSync(join(projectDir,'类型.edt'),'.版本 2\n.数据类型 时刻\n.成员 值, 长整数型')
  expect(run(entry+'.局部变量 数据, 时刻\n时间 (数据)\n标准输出 (, 到文本 (数据.值))')).toMatch(/^\d{18}$/)
})

it.skipIf(!canRun)('同步 DLL 读取字节集只修改目标，长度超限时拒绝调用',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=ELL|接口.ell|1\n')
  writeFileSync(join(projectDir,'接口.ell'),`.版本 2
.DLL命令 标准句柄, 整数型, kernel32.dll, GetStdHandle
.参数 标识, 整数型
.DLL命令 读取, 逻辑型, kernel32.dll, ReadFile
.参数 句柄, 整数型
.参数 缓冲, 字节集, 参考
.参数 数量, 整数型
.参数 已读, 整数型, 参考
.参数 保留, 整数型`)
  for(const n of [3,5]){
    const r=build(entry+`.局部变量 数据, 字节集
.局部变量 副本, 字节集
.局部变量 已读, 整数型
数据 = {65, 66, 67, 68}
副本 = 数据
读取 (标准句柄 (-10), 数据, ${n}, 已读, 0)
标准输出 (, 已读, 到文本 (数据), 到文本 (副本))`)
    expect(r.error).toBeUndefined()
    const c=spawnSync(r.outputFile,[],{encoding:'utf8',input:'123',windowsHide:true,timeout:3000})
    expect(c.status).toBe(n===3?0:1)
    expect(c.stdout).toContain(n===3?'3123DABCD':'缓冲区长度超出')
  }
})

it.skipIf(!canRun)('结构传址成员写回原值，普通字段按值复制',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
  writeFileSync(join(projectDir,'类型.edt'),'.版本 2\n.数据类型 项目\n.成员 句柄, 长整数型, 传址\n.成员 普通, 整数型')
  expect(run(entry+`.局部变量 数据, 项目
数据.普通 = 3
修改 (数据)
标准输出 (, 到文本 (数据.句柄), 数据.普通)
.子程序 修改
.参数 项, 项目
项.句柄 = 42
项.普通 = 9`)).toBe('423')
})

it.skipIf(!canRun)('旧工程按字节和短整数宽度截断，普通工程保留字节集范围检查', () => {
  const source = entry + `.局部变量 n, 短整数型
.局部变量 b, 字节集
n = 40000
b = {256,257,258}
标准输出 (, n, 取字节集数据 (b, 1, 3))`
  expect(build(source).error).toContain('0 至 255')
  writeFileSync(join(projectDir, '基础.epp'), 'LegacyReferenceTemps=1\nOutputType=Console\nPlatform=x64\nFile=EYC|启动.eyc|1\n')
  expect(run(source)).toBe('-255362')
})

it.skipIf(!canRun)('交换变量保留文本所有权，强制换回后清空整数引用', () => {
  expect(run(entry + `.局部变量 n, 整数型
.局部变量 a, 文本型
.局部变量 b, 文本型
a = “甲”
b = “乙”
交换变量 (a,b)
强制交换变量 (n,a)
标准输出 (, n != 0,a,b)
强制交换变量 (n,a)
标准输出 (, n,a,b)`)).toBe('真甲0乙甲')
})

it.skipIf(!canRun)('多项选择仅分派到已绑定的工程子程序并保留局部数据引用',()=>{
  expect(run(`.版本 2
.支持库 shellex
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 过程, 子程序指针
.局部变量 来源, 文本型
.局部变量 句柄, 整数型
.局部变量 数据句柄, 整数型
.局部变量 数据, 字节集
.局部变量 副本, 字节集
来源 = “测试”
句柄 = 取指针地址 (来源)
数据 = {1, 2, 3}
数据句柄 = 取指针地址 (数据)
副本 = 指针到字节集 (数据句柄, 2)
过程 = 多项选择 (2, &一, &二)
执行子程序 (过程, 指针到文本 (句柄))
标准输出 (, 副本[2])
返回 (0)
.子程序 一
.参数 文本, 文本型
标准输出 (, “错”)
.子程序 二, 整数型
.参数 文本, 文本型
标准输出 (, 文本)
返回 (0)`)).toBe('测试2')
})

it.skipIf(!canRun)('类数组缩容和退出时仅逆序销毁移除的成员',()=>{
  expect(run(`.版本 2
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 列表, 项, , "0"
重定义数组 (列表, 假, 3)
列表[1].设 (1)
列表[2].设 (2)
列表[3].设 (3)
重定义数组 (列表, 真, 1)
标准输出 (, “/”)
返回 (0)`,`.版本 2
.程序集 项
.程序集变量 数, 整数型
.子程序 设, , 公开
.参数 值, 整数型
数 = 值
.子程序 _销毁
标准输出 (, 数)`)).toBe('32/1')
})

it.skipIf(!canRun)('类数组逐项构造，保留扩容只初始化新增对象',()=>{
  expect(run(`.版本 2
.程序集 主程序集
.程序集变量 列表, 项, , "2"
.子程序 _启动子程序, 整数型
列表[1].加 ()
重定义数组 (列表, 真, 3)
标准输出 (, 列表[1].读 (), 列表[2].读 (), 列表[3].读 ())
重定义数组 (列表, 假, 1)
标准输出 (, 列表[1].读 ())
返回 (0)`,`.版本 2
.程序集 项
.程序集变量 数, 整数型
.子程序 _初始化
数 = 3
.子程序 加, , 公开
数 = 数 + 1
.子程序 读, 整数型, 公开
返回 (数)`)).toBe('4333')
})

it.skipIf(!canRun)('基类数组保留派生类型并调用覆盖方法',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=EYC|派生.eyc|0\n')
  writeFileSync(join(projectDir,'派生.eyc'),`.版本 2
.程序集 派生, 基类
.子程序 显示, , 公开
标准输出 (, 数 + 10)`)
  expect(run(`.版本 2
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 列表, 基类, , "0"
.局部变量 甲, 基类
.局部变量 乙, 派生
.局部变量 i, 整数型
加入成员 (列表, 甲, 乙)
.计次循环首 (取数组成员数 (列表), i)
列表[i].显示 ()
.计次循环尾 ()
返回 (0)`,`.版本 2
.程序集 基类
.程序集变量 数, 整数型
.子程序 _初始化
数 = 3
.子程序 显示, , 公开
标准输出 (, 数)`)).toBe('313')
})

it.skipIf(!canRun)('类实例各自初始化并在提前返回时逆序销毁',()=>{
  expect(run(`.版本 2
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 甲, 计数类
.局部变量 乙, 计数类
甲.增 ()
标准输出 (, 甲.读 (), 乙.读 ())
返回 (0)`,`.版本 2
.程序集 计数类
.程序集变量 计数, 整数型
.子程序 _初始化
计数 = 1
.子程序 增, , 公开
计数 = 计数 + 1
.子程序 读, 整数型, 公开
返回 (计数)
.子程序 _销毁
标准输出 (, 计数)`)).toBe('2112')
})

it.skipIf(!canRun)('导入工程每次调用前求值并初始化参考临时变量',()=>{
  writeFileSync(join(projectDir,'基础.epp'),'OutputType=Console\nPlatform=x64\nLegacyReferenceTemps=1\nFile=EYC|启动.eyc|1')
  expect(run(`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 i, 整数型
.计次循环首 (3, i)
测试 (i + 10, 到文本 (i))
.计次循环尾 ()
测试 (80 ÷ 2, “列”)
.子程序 测试
.参数 数, 整数型, 参考
.参数 文, 文本型, 参考
标准输出 (, 数, 文)
文 = “改”
数 = 0`)).toBe('11112213340列')
})

it.skipIf(!canRun)('脚本组件执行脚本并返回方法结果',()=>{
  expect(run(`.版本 2
.支持库 script
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 脚本, 脚本组件
脚本.执行 (“function add(a,b){return Number(a)+Number(b)}”)
标准输出 (, 脚本.运行 (“add”, “15”, “9”), 脚本.错误信息)
返回 (0)`)).toBe('24')
})

it.skipIf(!canRun)('取字节集数据按单精度宽度读值并更新位置',()=>{
  expect(run(entry+`.局部变量 i, 整数型
.局部变量 数, 小数型
i = 1
数 = 取字节集数据 ({0, 0, 192, 63, 0, 0, 0, 64}, 5, i)
标准输出 (, 到文本 (数), “/”, i)
数 = 取字节集数据 ({0, 0, 192, 63, 0, 0, 0, 64}, 5, i)
标准输出 (, 到文本 (数), “/”, i)`)).toBe('1.5/52/-1')
})

const hasCoreHost = canRun && [process.env.YCIDE_KRNLN_FNE,
  ...'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(drive=>drive+':/Program Files (x86)/e/lib/krnln.fne')
].some(path=>path && existsSync(path))

const hasSignatureHost = hasCoreHost && [process.env.YCIDE_DP1_FNE,
  ...'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(drive=>drive+':/Program Files (x86)/e/lib/dp1.fne')
].some(path=>path && existsSync(path))

it.skipIf(!hasSignatureHost)('自研后端通过原版 dp1 验证签名和消息内容',()=>{
  const k=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'jwk'})
  const hex=(x:string)=>Buffer.from(x,'base64url').toString('hex').toUpperCase()
  expect(run(`.版本 2
.支持库 dp1
.程序集 主程序集
.子程序 _启动子程序, 整数型
.局部变量 文, 文本型
文 = 数字签名 ({1,2,3}, “${hex(k.d!)}”, “${hex(k.n!)}”)
标准输出 (, 签名验证 ({1,2,3}, 文, “${hex(k.e!)}”, “${hex(k.n!)}”), 签名验证 ({1,2,4}, 文, “${hex(k.e!)}”, “${hex(k.n!)}”))
返回 (0)`)).toBe('真假')
})

it.skipIf(!hasCoreHost)('兼容进程按声明保留明文前缀并往返加密文件',()=>{
  const path=join(projectDir,'加密.dat')
  const source=entry+`.局部变量 文件号, 整数型
.局部变量 标记, 整数型
.局部变量 数据, 字节集
文件号 = 打开加密文件 (“${path}”, 4, , “测试密码”, 4)
调试输出 (文件号)
调试输出 (写出数据 (文件号, 1234))
调试输出 (写出文本 (文件号, “hello”))
调试输出 (写出数据 (文件号, {1, 2, 3}))
关闭文件 (文件号)
文件号 = 打开加密文件 (“${path}”, 1, , “测试密码”, 4)
调试输出 (文件号, 取文件长度 (文件号))
调试输出 (读入数据 (文件号, 标记), 标记)
调试输出 (读入文本 (文件号, 5))
调试输出 (读入数据 (文件号, 数据), 取字节集长度 (数据))
关闭文件 (文件号)`
  const output=run(source).trim().split('\n')
  expect(output[0]).toMatch(/^\* [1-9]\d*$/)
  expect(output.slice(1,4)).toEqual(['* 真','* 真','* 真'])
  expect(output.slice(-3)).toEqual(['* 真  1234','* hello','* 真  3'])
  const bytes=readFileSync(path)
  expect(bytes.readInt32LE()).toBe(1234)
  expect(bytes.includes(Buffer.from('hello'))).toBe(false)
})

it.skipIf(!canRun)('连续赋值在条件块未执行时也正确释放文本临时变量',()=>{
  expect(run(entry+`.局部变量 甲, 文本型
.局部变量 乙, 文本型
.如果真 (假)
    连续赋值 (“无”, 甲, 乙)
.如果真结束
连续赋值 (“测试”, 甲, 乙)
调试输出 (甲, 乙)`)).toBe('* 测试  测试\n')
})

it.skipIf(!canRun).each(['sqlite3','sqlitedb'])('%s 用字段数组创建多列内存表并验证读写',id=>{
  const source=`.版本 2
.支持库 ${id}
.程序集 程序集1
.子程序 _启动子程序
.局部变量 数据库, Sqlite数据库
.局部变量 字段, Sqlite字段信息, , "2"
.局部变量 记录, Sqlite记录集
字段[1].名称 = “id”
字段[1].类型 = -1
字段[2].名称 = “title”
字段[2].类型 = 10
数据库.打开 (“”, 真)
调试输出 (数据库.创建表 (“demo”, 字段))
数据库.执行SQL语句 (“INSERT INTO demo(title) VALUES ('实际写入')”)
记录.置SQL语句 (“SELECT title FROM demo WHERE id=1”, 数据库)
记录.打开 ()
记录.到下一记录 ()
调试输出 (记录.读字段文本值 (1))`
  expect(run(source)).toBe('* 真\n* 实际写入\n')
})

it.skipIf(!canRun)('定长与动态三维数组跨子程序传递时保持各维长度及下标',()=>{
  const source=entry+`.局部变量 固定, 整数型, , "2,3,4"
.局部变量 动态, 整数型, , "0"
重定义数组 (动态, 假, 2, 3, 4)
固定[2][3][4] = 25
动态[2][3][4] = 36
检查尺寸 (固定)
检查尺寸 (动态)
.子程序 检查尺寸
.参数 数据, 整数型, 参考 数组
调试输出 (取数组下标 (数据, 1), 取数组下标 (数据, 2), 取数组下标 (数据, 3), 数据[2][3][4])`
  expect(run(source)).toBe('* 2  3  4  25\n* 2  3  4  36\n')
})

it.skipIf(!canRun)('结构数组整行复制和嵌套成员保留值且仅计算一次下标',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
  writeFileSync(join(projectDir,'类型.edt'),'.数据类型 坐标\n.成员 横, 整数型\n.成员 纵, 整数型\n.数据类型 记录行\n.成员 点, 坐标\n.成员 名称, 文本型')
  expect(run(entry+`.局部变量 表, 记录行, , "2"
.局部变量 临时, 记录行
.局部变量 副本, 坐标
表[下标 ()] = 生成 ()
表[2] = 表[1]
表[1].名称 = “新”
临时 = 表[2]
副本 = 表[2].点
输出 (临时.点)
调试输出 (副本.横, 临时.名称)
.子程序 下标, 整数型
调试输出 (99)
返回 (1)
.子程序 生成, 记录行
.局部变量 行, 记录行
.局部变量 值, 坐标
值.横 = 12
值.纵 = 34
行.点 = 值
行.名称 = “原”
返回 (行)
.子程序 输出
.参数 项, 坐标
调试输出 (项.横, 项.纵)`)).toBe('* 99\n* 12  34\n* 12  原\n')
})

it.skipIf(!canRun)('在结构数组中间插入记录时各字段一起移动',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
  writeFileSync(join(projectDir,'类型.edt'),'.数据类型 行数据\n.成员 编号, 整数型\n.成员 名字, 文本型')
  const source=entry+`.局部变量 表, 行数据, , "0"
.局部变量 行, 行数据
重定义数组 (表, 假, 2)
表[1].编号 = 10
表[2].编号 = 30
表[2].名字 = “原值”
行.编号 = 20
行.名字 = “新值”
插入成员 (表, 2, 行)
调试输出 (表[1].编号, 表[2].编号, 表[2].名字, 表[3].编号, 表[3].名字)`
  expect(run(source)).toBe('* 10  20  新值  30  原值\n')
})

it.skipIf(!canRun)('快速对象混合追加、数组临时结果和缓冲区边界',()=>{
  const source=`.版本 2
.支持库 commobj
.程序集 启动
.子程序 _启动子程序
.局部变量 文, 快速文本对象
.局部变量 数据, 快速字节集对象
.局部变量 内容, 文本型, , "0"
.局部变量 编号, 整数型
内容 = 分割文本 (“a,b,c”, , )
文.添加 (“X”, 到字节 (256), 到短整数 (65536), 123, 到小数 (7.8), 真, 内容)
调试输出 (文.取文本 (, ))
数据.添加 (到短整数 (8), {1,2}, 内容)
调试输出 (数据.取字节集 (, ))
编号 = 文.取缓冲区 (4)
调试输出 (写到内存 (“ABCD”, 编号, ), 写到内存 (“ABC”, 编号, ))
文.释放缓冲区 ()
调试输出 (文.取文本 (, ), 写到内存 (“A”, 编号, ))
打印 (分割文本 (“1,2,3”, , ))
.子程序 打印
.参数 值, 文本型, 数组
调试输出 (值)`
  expect(run(source)).toBe('* X001237.8真abc\n* {8, 0, 1, 2, 97, 0, 98, 0, 99, 0}\n* 假  真\n* ABC  假\n* {1, 2, 3}\n')
})

it('PE 导入表保留中文 DLL 导出名的 GBK 字节',()=>{
  appendFileSync(join(projectDir,'基础.epp'),'\nFile=ELL|接口.ell|1\n')
  writeFileSync(join(projectDir,'接口.ell'),'.DLL命令 提示符, , TClib.dll, 命令行')
  const result=build(entry+'提示符 ()')
  expect(result.error).toBeUndefined()
  expect(readFileSync(result.outputFile).includes(Buffer.from('c3fcc1eed0d000','hex'))).toBe(true)
})

it('导入时按二进制类型编号区分同名的支持库类型和项目类',()=>{
  const project=parseNativeProject({hasProgramSection:false,hasResourceSection:false,sections:[]})
  project.supportLibraries=['ecalc']
  project.classes.push({name:'联立方程',id:0x49000001,baseClass:-1,formId:0,comment:'',methods:[],variables:[
    {name:'求解器',dataType:0x20006,flags:0,id:0x15000001,uBound:[],comment:''},
  ]})
  const resolve=createNameResolver(project)
  expect(resolve(0x20006)).toBe('联立方程')
  expect(resolve(0x49000001)).toBe('联立方程_类')
})

it('可丢失程序段按偏移解析旧名称，并拒绝越界及未终止的字符串',()=>{
  const data=Buffer.alloc(12+4*12+10)
  data.writeUInt32LE(4,4)
  data.writeUInt32LE(data.length-12,8)
  for(const [i,offset] of [5,0,0xffffffff,9].entries()){
    data.writeUInt32LE(0x16010000+i,12+4*i)
    data.writeUInt32LE(offset,44+4*i)
  }
  data.write('left\0one\0x',60,'ascii')
  const project=parseNativeProject({hasProgramSection:false,hasResourceSection:false,sections:[
    {key:0x05007319,name:'可丢失程序段',optional:true,dataLength:data.length,data}
  ]})
  const resolve=createNameResolver(project)
  expect(resolve(0x16010000)).toBe('one')
  expect(resolve(0x16010001)).toBe('left')
  expect(resolve(0x16010002)).toBe('_Control_0x010002')
  expect(resolve(0x16010003)).toBe('_Control_0x010003')
})

it.skipIf(!canRun)('字节集调试输出保留零字节和无符号数值',()=>{
  expect(run(entry+'调试输出 ({0, 128, 255})')).toBe('* {0, 128, 255}\n')
})

it.skipIf(!canRun)('全局二维数组在其他程序集重定义后按新宽度读写',()=>{
  expect(run(entry+'重定义数组 (方格, 假, 3, 4)\n方格[3][4] = 77\n调试输出 (方格[3][4])','','.全局变量 方格, 整数型, , "1,1"')).toBe('* 77\n')
})

it.skipIf(!canRun)('分割字节集保留空段与末段中的零字节',()=>{
  expect(run(entry+'.局部变量 段, 字节集, , "0"\n段 = 分割字节集 ({1,0,0,3,0,4}, , 3)\n调试输出 (段[1], 段[2], 段[3])')).toBe('* {1}  {}  {3, 0, 4}\n')
})

it.skipIf(!canRun)('字段信息数组初始化各个成员，扩容时保留已有字段',()=>{
  expect(run(entry+`.局部变量 表项, 字段信息, , "2"
表项[1].名称 = “甲”
重定义数组 (表项, 真, 3)
表项[3].名称 = “丙”
调试输出 (表项[1].名称, 表项[3].名称)`)).toBe('* 甲  丙\n')
})

it.skipIf(!canRun)('自追加先保存原长度，定长复制保留文本值，比较按字典序执行',()=>{
  expect(run(entry+`.局部变量 甲, 文本型, , "0"
.局部变量 乙, 文本型, , "2"
.局部变量 丙, 文本型, , "2"
乙 = {“a”, “b”}
丙 = 乙
乙 [1] = “z”
加入成员 (甲, 丙)
加入成员 (甲, 甲)
调试输出 (取数组成员数 (甲))
调试输出 (甲 [3])
调试输出 (甲 [4] > 甲 [3])`)).toBe('* 4\n* a\n* 真\n')
})

it.skipIf(!canRun)('数值数组默认升序，也能对双精度数组降序排序', () => {
  expect(run(entry+`.局部变量 整数表, 整数型, , "3"
.局部变量 小数表, 双精度小数型, , "0"
整数表 = {9, -1, 2}
小数表 = {3.5, 8.25, 1.25}
数组排序 (整数表, )
数组排序 (小数表, 假)
调试输出 (整数表[1], 整数表[3], 小数表[1])`)).toBe('* -1  9  8.25\n')
})

it.skipIf(!canRun)('静态画板数组分别构造，图片复制后可读回像素', () => {
  expect(run(`.程序集 测试
.程序集变量 画布, 画板, , "2"
.子程序 _启动子程序
.局部变量 编号, 整数型
画布[1].宽度 = 8
画布[1].高度 = 8
画布[1].刷子颜色 = 255
画布[1].填充矩形 (0,0,8,8)
编号 = 载入图片 (画布[1].取图片 (, ))
画布[2].画图片 (编号,0,0,,,)
调试输出 (画布[2].取点 (1,1))
卸载图片 (编号)`)).toBe('* 255\n')
})

it.skipIf(!canRun)('程序集数组保留初始长度，插入后按值复制', () => {
  expect(run(`.程序集 测试
.程序集变量 来源, 整数型, , "2"
.子程序 _启动子程序
.局部变量 副本, 整数型, , "0"
来源[1] = 7
来源[2] = 9
插入成员 (来源, 2, 8)
副本 = 来源
来源[2] = 0
调试输出 (取数组成员数 (副本), 副本[1], 副本[2], 副本[3])`)).toBe('* 3  7  8  9\n')
})
describe('P1 控制流、整数与作用域', () => {
  it.skipIf(!canRun)('嵌套结构允许向后引用、成员数组和整数启动结果', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir, '类型.edt'), `.数据类型 布局
.成员 区域, 矩形
.成员 缓存, 整数型, , "3"
.数据类型 矩形
.成员 左边, 整数型`)
    expect(run(`.子程序 _启动子程序, 整数型
.局部变量 数据, 布局
数据.区域.左边 = 42
数据.缓存 [2] = 数据.区域.左边
修改副本 (数据)
调试输出 (数据.缓存 [2])
返回 (7)
.子程序 修改副本
.参数 副本, 布局
副本.缓存 [2] = 99
调试输出 (副本.缓存 [2])`, '', '', 7)).toBe('* 99\n* 42\n')
  })

  it.skipIf(!canRun)('程序集和局部定长矩阵作为参数保留列宽',()=>{
    expect(run(`.程序集 测试
.程序集变量 表, 整数型, , "3,2", 示例
.子程序 _启动子程序
.局部变量 小表, 整数型, , "2,3", 示例
表 [3][2] = 12
小表 [2][3] = 34
输出 (表)
输出 (小表)
.子程序 输出
.参数 数据, 整数型, 数组
调试输出 (取数组下标 (数据, 1), 取数组下标 (数据, 2), 数据 [取数组下标 (数据, 1)][取数组下标 (数据, 2)])`)).toBe('* 3  2  12\n* 2  3  34\n')
  })
  it.skipIf(!canRun)('字节数组打包后逐段读取文本和移动游标',()=>{
    expect(run(entry+`.局部变量 数据, 字节型, , "4"
.局部变量 位置, 整数型
.局部变量 缓存, 字节集
数据 = {65, 0, 66, 0}
缓存 = 到字节集 (数据)
位置 = 1
调试输出 (取字节集长度 (缓存), 取字节集数据 (缓存, #文本型, 位置), 位置)
调试输出 (取字节集数据 (缓存, #文本型, 位置), 位置)
调试输出 (取字节集数据 ({214, 208, 206, 196}, #文本型))
调试输出 (取字节集数据 (到字节集 (“中文”), #文本型))`)).toBe('* 4  A  3\n* B  -1\n* 中文\n* 中文\n')
  })
  it.skipIf(!canRun)('双精度转长整数并对超出三十二位范围的负数取余',()=>{
    expect(run(entry+`.局部变量 数, 长整数型
数 = 到数值 (“-4294967297.9”)
调试输出 (数, 数 % 3)
调试输出 (取文本中间 (“ABCDE”, 到数值 (“2”), 2))`)).toBe('* -4294967297  -2\n* BC\n')
  })

  it.skipIf(!canRun)('二维数组重排保留原顺序，子程序读取维度并连续赋值',()=>{
    expect(run(entry+`.局部变量 表, 整数型, , "0"
表 = {1, 2, 3, 4, 5, 6}
重定义数组 (表, 真, 2, 3)
改表 (表)
调试输出 (表 [2][3])
重定义数组 (表, 真, 6)
调试输出 (取数组下标 (表, 1))
.子程序 改表
.参数 数据, 整数型, 数组
调试输出 (取数组下标 (数据, 1), 取数组下标 (数据, 2), 数据 [2][1])
连续赋值 (42, 数据 [1][2], 数据 [2][3])`)).toBe('* 2  3  4\n* 42\n* 6\n')
  })
  it.skipIf(!canRun)('小数数组常量每次调用独立初始化',()=>{
    expect(run(entry+`.计次循环首 (2, )
    测试 ({-1.5, 2, 3})
.计次循环尾 ()
.子程序 测试
.参数 数组值, 双精度小数型, 数组
重定义数组 (数组值, 真, 1, 3)
调试输出 (数组值 [1][1] + 数组值 [1][2])
数组值 [1][1] = 12.5`)).toBe('* 0.5\n* 0.5\n')
  })
  it.skipIf(!canRun)('二维数组拒绝跨行下标及维度乘积溢出',()=>{
    const source=entry+'.局部变量 表, 整数型, , "0"\n'
    expect(run(source+'重定义数组 (表, 假, 2, 3)\n调试输出 (表 [1][4])','','',1)).toContain('二维数组下标越界')
    expect(run(source+'重定义数组 (表, 假, 65536, 65536)','','',1)).toContain('二维数组维度无效')
  })

  it.skipIf(!canRun)('分割文本保留空项和剩余文本，发布版检查不执行副作用',()=>{
    expect(run(entry+`.局部变量 表, 文本型, , "0"
表 = 分割文本 (“甲,,乙,丙”, , 3)
调试输出 (表 [1] + “|” + 表 [2] + “|” + 表 [3])
表 = 分割文本 (“甲,乙”, “”)
调试输出 (表 [1])
表 = 分割文本 (“”)
调试输出 (取数组成员数 (表))
检查 (有副作用 ())
.子程序 有副作用, 逻辑型
调试输出 (99)
返回 (假)`)).toBe('* 甲||乙,丙\n* 甲,乙\n* 0\n')
    expect(build(entry+'检查 (1)').error).toContain('逻辑型')
  })

  it.skipIf(!canRun)('标准输入逐行读取，标准输出区分普通与错误设备',()=>{
    const result=build(entry+`标准输出 (, 标准输入 (), “/”, 42, 真)
标准输出 (#标准错误设备, 标准输入 (假))`)
    expect(result.error).toBeUndefined()
    const child=spawnSync(result.outputFile,[],{encoding:'utf8',input:'中文 空格\r\n下一行\n',timeout:3000,windowsHide:true})
    expect(child.status).toBe(0)
    expect(child.stdout).toBe('中文 空格/42真')
    expect(child.stderr).toBe('下一行')
  })

  it.skipIf(!canRun)('取命令行覆盖旧数组并保留空参数、空格和中文',()=>{
    const result=build(entry+`.局部变量 参数表, 文本型, , "0"
加入成员 (参数表, “旧数据”)
取命令行 (参数表)
调试输出 (取数组成员数 (参数表))
.如果真 (取数组成员数 (参数表) = 3)
    调试输出 (参数表 [1] + “|” + 参数表 [2] + “|” + 参数表 [3])
.如果真结束`)
    expect(result.error).toBeUndefined()
    for (const args of [[],['中文 路径','','abc']]) {
      const child=spawnSync(result.outputFile,args,{encoding:'utf8',timeout:3000,windowsHide:true})
      expect(child.status).toBe(0)
      expect(child.stdout.replace(/\r/g,'')).toBe(args.length?'* 3\n* 中文 路径||abc\n':'* 0\n')
    }
  })

  it.skipIf(!canRun)('多项选择只计算一次索引和命中项',()=>{
    expect(run(entry+`调试输出 (多项选择 (索引 (), “甲”, “乙”, 未命中 ()))
.子程序 索引, 整数型
调试输出 (42)
返回 (2)
.子程序 未命中, 文本型
调试输出 (0)
返回 (“丙”)`)).toBe('* 42\n* 乙\n')
  })

  it.skipIf(!canRun)('复制文本数组后独立修改并删除指定区间',()=>{
    expect(run(entry+`.局部变量 原表, 文本型, , "0"
.局部变量 副本, 文本型, , "0"
加入成员 (原表, “甲”, “乙”, “丙”, “丁”)
复制数组 (副本, 原表)
删除成员 (副本, 0)
删除成员 (副本, 2, 2)
调试输出 (副本 [2])
删除成员 (副本, 2, 99)
调试输出 (取数组成员数 (副本))
调试输出 (原表 [2])
删除成员 (副本, 1)
调试输出 (取数组成员数 (副本))`)).toBe('* 丁\n* 1\n* 乙\n* 0\n')
  })

  it.skipIf(!canRun)('结构数组中的文本数组和嵌套字段可独立读写',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),`.数据类型 表项
.成员 文字, 文本型, , "2"
.成员 坐标, 点, , "2"
.数据类型 点
.成员 横, 整数型`)
    expect(run(entry+`.局部变量 行, 表项, , "2"
.局部变量 序号, 整数型, , "1"
行[1].文字 = {“甲”, “乙”}
行[1].坐标[2].横 = 7
.计次循环首 (2, 序号[1])
标准输出 (, 行[1].文字[序号[1]])
.计次循环尾 ()
标准输出 (, 行[1].坐标[2].横)
返回 ()`)).toBe('甲乙7')
  })

  it.skipIf(!canRun)('支持库格式化字符串和结构返回值成员只求值一次',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 条目\n.成员 序号, 整数型')
    expect(run('.支持库 spec\n'+entry+`标准输出 (, 取文本 (“%s=%d”, “序号”, 构造 ().序号))
返回 ()
.子程序 构造, 条目
.局部变量 结果, 条目
标准输出 (, “!”)
结果.序号 = 9
返回 (结果)`)).toBe('!序号=9')
  })

  it.skipIf(!canRun)('结构数组中的字节数组转换时保持单字节宽度',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),`.数据类型 状态
.成员 数据, 字节型, , "2"`)
    expect(run(entry+`.局部变量 表, 状态, , "2"
表[2].数据[1] = 65
表[2].数据[2] = 66
标准输出 (, 到文本 (到字节集 (表[2].数据)))`)).toBe('AB')
  })

  it.skipIf(!canRun)('读取三层记录数组的内层数量和字段',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),`.数据类型 日志
.成员 内容, 文本型
.数据类型 线程
.成员 记录, 日志, , "2"
.数据类型 核心
.成员 线程表, 线程, , "1"
.数据类型 任务
.成员 数据, 核心`)
    expect(run(entry+`.局部变量 表, 任务, , "2"
.局部变量 项, 任务
.局部变量 工作者, 线程
.局部变量 项目, 日志
工作者.记录[2].内容 = “成功”
项.数据.线程表[1] = 工作者
表[2] = 项
加入成员 (表[2].数据.线程表, 工作者)
表[2].数据.线程表[2] = 工作者
清除数组 (表[2].数据.线程表[2].记录)
项目.内容 = “追加”
加入成员 (表[2].数据.线程表[2].记录, 项目)
标准输出 (, 取数组成员数 (表[2].数据.线程表[1].记录), 表[2].数据.线程表[1].记录[2].内容)
标准输出 (, 取数组成员数 (表[2].数据.线程表[2].记录), 表[2].数据.线程表[2].记录[1].内容)`)).toBe('2成功1追加')
  })

  it.skipIf(!canRun)('结构数组参考参数能调整内层记录数量并保持各行独立',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 属性\n.成员 名称, 文本型\n.成员 编号, 整数型\n.数据类型 语言\n.成员 列表, 属性, , "1"')
    expect(run(entry+`.局部变量 语言表, 语言, , "2"
调整 (语言表)
标准输出 (, 取数组成员数 (语言表[1].列表), 取数组成员数 (语言表[2].列表), 语言表[2].列表[2].名称, 语言表[2].列表[2].编号)
.子程序 调整
.参数 表, 语言, 参考 数组
重定义数组 (表[2].列表, 假, 2)
表[2].列表[2].名称 = “测试”
表[2].列表[2].编号 = 7
重定义数组 (表[2].列表, 真, 3)`)).toBe('13测试7')
  })

  it.skipIf(!canRun)('结构返回值的数组字段独立复制',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 条目\n.成员 编号, 整数型\n.成员 列表, 整数型, , "2"')
    expect(run(entry+`.局部变量 原, 条目
.局部变量 副本, 条目
原.编号 = 7
原.列表[2] = 42
副本 = 复制条目 (原)
原.列表[2] = 1
标准输出 (, 副本.编号, 副本.列表[2])
.子程序 复制条目, 条目
.参数 来源, 条目, 参考
返回 (来源)`)).toBe('742')
  })

  it.skipIf(!canRun)('结构数组存储独立副本，参考传参写回数组字段并保留外层表达式',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 条目\n.成员 编号, 整数型\n.成员 列表, 整数型, , "1"')
    expect(run(entry+`.局部变量 集合, 条目, , "0"
.局部变量 原, 条目
.局部变量 副本, 条目
重定义数组 (原.列表, 假, 0)
加入成员 (原.列表, 123)
加入成员 (原.列表, 456)
加入成员 (集合, 原)
原.列表[1] = 5
标准输出 (, 3 + 变更 (集合[1]), 7)
标准输出 (, 集合[1].列表[2])
副本 = 集合[1]
标准输出 (, 副本.列表[1], 副本.列表[2])
返回 ()
.子程序 变更, 整数型
.参数 项, 条目, 参考
项.列表[2] = 8
返回 (2)`)).toBe('5781238')
  })

  it.skipIf(!canRun)('结构数组支持传参、添加、扩容、索引访问和清空',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 项目\n.成员 序号, 整数型\n.成员 名称, 文本型')
    expect(run(entry+`.局部变量 项, 项目
.局部变量 列表, 项目, , "0"
项.序号 = 42
项.名称 = “数据”
追加 (列表, 项)
重定义数组 (列表, 真, 2)
列表 [2].名称 = 列表 [1].名称
调试输出 (列表 [1].序号)
调试输出 (列表 [2].名称)
清除数组 (列表)
调试输出 (取数组成员数 (列表))
.子程序 追加
.参数 表, 项目, 参考 数组
.参数 行, 项目
加入成员 (表, 行)`)).toBe('* 42\n* 数据\n* 0\n')
  })

  it.skipIf(!canRun)('结构按值和参考跨子程序传递，省略时使用独立存储', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir, '类型.edt'), '.数据类型 坐标\n.成员 横, 整数型\n.成员 名称, 文本型')
    expect(run(entry + `.局部变量 点, 坐标
点 = 取原点 ()
修改 (点, 点)
调试输出 (点.横)
调试输出 (点.名称)
修改 (点, )
.子程序 修改
.参数 源, 坐标
.参数 目标, 坐标, 参考 可空
目标.横 = 源.横 + 1
目标.名称 = 源.名称 + “甲”
调试输出 (是否为空 (目标))
调试输出 (源.名称)
.子程序 取原点, 坐标
.局部变量 原, 坐标
原.横 = 42
原.名称 = “原点”
返回 (原)`)).toBe('* 假\n* 原点\n* 43\n* 原点甲\n* 真\n* 原点甲\n')
  })

  it.skipIf(!canRun)('核心扩展命令验证拼音、前缀和二进制插入',()=>{
    const file=join(projectDir,'数据.bin')
    writeFileSync(file,Buffer.from([8,0,9]))
    expect(run(entry+`.局部变量 号, 整数型
号 = 打开文件 (“${file}”, #读写, )
移到文件首 (号)
调试输出 (插入字节集 (号, {1, 0}, {2}))
关闭文件 (号)
调试输出 (发音比较 (“计算”, “计蒜机”, 假, 真))
调试输出 (输入字比较 (“jsj”, “计算机”, 假, ))
调试输出 (输入字比较 (“:jisrji”, “计算机”, 假, ))
调试输出 (输入字比较 (“;j算jA”, “计算机a”, 假, ))
调试输出 (“易语言” ?= “易”)
调试输出 (“易语言” ?= “语”)`)).toBe('* 真\n* 真\n* 真\n* 真\n* 真\n* 真\n* 假\n')
    expect(readFileSync(file)).toEqual(Buffer.from([1,0,2,8,0,9]))
  })

  it.skipIf(!canRun)('DLL 回写结构内嵌的短整数数组及尾部标量',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=ELL|接口.ell|1\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 时刻\n.成员 年月, 短整数型, , "2"\n.成员 星期, 短整数型\n.成员 其他, 短整数型, , "5"')
    writeFileSync(join(projectDir,'接口.ell'),'.DLL命令 读取时间, 无返回值, kernel32.dll, GetSystemTime\n.参数 时间, 时刻, 参考')
    expect(run(entry+'.局部变量 当前, 时刻\n读取时间 (当前)\n调试输出 (当前.年月[1] > 2000, 当前.年月[2] > 0, 当前.星期 < 7, 当前.其他[1] > 0)')).toBe('* 真  真  真  真\n')
  })

  it.skipIf(!canRun)('整数结构数组在 DLL 边界按行排列和回写',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=ELL|接口.ell|1\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 双项\n.成员 甲, 短整数型\n.成员 乙, 短整数型')
    writeFileSync(join(projectDir,'接口.ell'),'.DLL命令 读取时间, 无返回值, kernel32.dll, GetSystemTime\n.参数 时间, 双项, 参考 数组')
    expect(run(entry+'.局部变量 数据, 双项, , "4"\n读取时间 (数据)\n调试输出 (数据[1].甲 > 2000, 数据[1].乙 > 0, 数据[2].甲 < 7, 数据[2].乙 > 0)')).toBe('* 真  真  真  真\n')
  })

  it.skipIf(!canRun)('DLL 定长短整数数组及文本缓冲区回写', () => {
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=ELL|接口.ell|1\n')
    writeFileSync(join(projectDir,'接口.ell'),`.版本 2
.DLL命令 读取时间, 无返回值, kernel32.dll, GetSystemTime
.参数 时间, 短整数型, 数组
.DLL命令 读取目录, 整数型, kernel32.dll, GetCurrentDirectoryW
.参数 长度, 整数型
.参数 路径, 文本型, 参考`)
    expect(run(entry + `.局部变量 时间, 短整数型, , "8"
.局部变量 目录, 文本型
读取时间 (时间)
目录 = 取空白文本 (1024)
调试输出 (时间 [1] > 2000)
调试输出 (读取目录 (1024, 目录) > 0)
调试输出 (取文本长度 (目录) > 0)
返回 ()`)).toBe('* 真\n* 真\n* 真\n')
  })

  it.skipIf(!canRun)('DLL 命令按 Win64 ABI 传递字符串、参考参数、浮点数及栈参数', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=ELL|接口.ell|1\nFile=RES|资源_示例.bin|0\nFile=ERC|清单.erc|0\n')
    writeFileSync(join(projectDir, '资源_示例.bin'), Buffer.from([0,1,255]))
    appendFileSync(join(projectDir,'基础.epp'),'File=EDT|时间.edt|1\n')
    writeFileSync(join(projectDir,'时间.edt'),'.版本 2\n.数据类型 精易_时间\n' +
      [...'年月周日时分秒毫'].map(key=>'.成员 '+key+', 短整数型').join('\n') +
      '\n.数据类型 FILETIME\n.成员 低, 整数型\n.成员 高, 整数型')
    writeFileSync(join(projectDir, '接口.ell'), `.版本 2
.DLL命令 取时, 无返回值, kernel32.dll, GetSystemTime
.参数 时间, 精易_时间, 参考
.DLL命令 转时间, 逻辑型, kernel32.dll, SystemTimeToFileTime
.参数 时间, 精易_时间
.参数 结果, FILETIME, 参考
.DLL命令 字符数, 整数型, "kernel32.dll", "lstrlenW"
.参数 内容, 文本型
.DLL命令 字节数, 整数型, kernel32, lstrlenA
.参数 内容, 文本型
.DLL命令 计算, 整数型, kernel32.dll, MulDiv
.参数 甲, 整数型
.参数 乙, 整数型
.参数 丙, 整数型
.DLL命令 取时区, 无返回值, kernel32.dll, GetSystemTimeAdjustment
.参数 调整, 整数型, 参考
.参数 增量, 整数型, 参考
.参数 禁止, 逻辑型, 参考
.DLL命令 比较字符, 整数型, kernel32.dll, CompareStringW
.参数 区域, 整数型
.参数 标志, 整数型
.参数 左, 文本型
.参数 左长, 整数型
.参数 右, 文本型
.参数 右长, 整数型
.DLL命令 求根, 双精度小数型, msvcrt.dll, sqrt
.参数 值, 双精度小数型
.DLL命令 取扩展, 文本型, shlwapi.dll, PathFindExtensionA
.参数 路径, 文本型
.DLL命令 取名称, 文本型, shlwapi.dll, PathFindFileNameW
.参数 路径, 文本型
.DLL命令 计数频率, 逻辑型, kernel32.dll, QueryPerformanceFrequency
.参数 频率, 长整数型, 参考
.DLL命令 拆分, 双精度小数型, msvcrt.dll, modf
.参数 值, 双精度小数型
.参数 整部, 双精度小数型, 参考
.DLL命令 未调用, 整数型, missing-test.dll, NeverImported`)
    expect(run(entry + `.局部变量 甲, 整数型
.局部变量 乙, 整数型
.局部变量 禁止, 逻辑型
.局部变量 频率, 长整数型
.局部变量 整部, 双精度小数型
.局部变量 时间, 精易_时间
.局部变量 结果, FILETIME
取时 (时间)
调试输出 (时间.年 > 2000)
调试输出 (转时间 (时间, 结果))
调试输出 (结果.高 > 0)
调试输出 (取扩展 (“file.txt”))
调试输出 (取名称 (“目录\\名称.txt”))
调试输出 (计数频率 (频率))
调试输出 (拆分 (2.5, 整部))
调试输出 (整部)
取时区 (甲, 乙, 禁止)
调试输出 (乙 > 0)
调试输出 (计算 (字符数 (“中文”), 9, 3))
调试输出 (字节数 (“abc”))
调试输出 (比较字符 (1033, 0, “abc”, 3, “abc”, 3))
调试输出 (求根 (81))
调试输出 (取字节集长度 (#示例))`)).toBe('* 真\n* 真\n* 真\n* .txt\n* 名称.txt\n* 真\n* 0.5\n* 2\n* 真\n* 6\n* 3\n* 2\n* 9\n* 3\n')
  })

  it.skipIf(!canRun)('导入常量表保留数值和多行文本，局部变量优先', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=ECS|常量.ecs|1\n')
    const names = ['数量', '提示']
    const text = constantsToText(['42', '“abc,\n\\"def”'].map((valueCode, id) =>
      ({ id, name: names[id], flags: 2, comment: '', valueCode })), id => names[id])
    writeFileSync(join(projectDir, '常量.ecs'), text)
    expect(run(entry + '.局部变量 数量, 整数型\n数量 = 1\n调试输出 (#数量 + 数量)\n调试输出 (#提示)')).toBe('* 43\n* abc,\n\\"def\n')
  })

  it.skipIf(!canRun)('同一行用解压数据作赋值目标、支持库命令和实参', () => {
    const main = `.版本 2
.支持库 dp1
.程序集 测试
.子程序 _启动子程序
.局部变量 解压数据, 字节集
解压数据 ＝ 压缩数据 (到字节集 (“abc”))
解压数据 ＝ 解压数据 (解压数据)
调试输出 (解压数据 ＝ 到字节集 (“abc”))`
    expect(run(main)).toBe('* 真\n')
  })

  it.skipIf(!canRun)('值引用按作用域遮蔽，带括号调用同名命令', () => {
    const main = `.程序集 示例
.程序集变量 取文本长度, 整数型
.子程序 _启动子程序
.局部变量 取文本长度, 整数型
取文本长度 = 41
调试输出 (取文本长度 + 1, 取文本长度 (“中文”), 读程序集 ())
.子程序 读程序集, 整数型
取文本长度 = 7
返回 (取文本长度)`
    expect(run(main, '', '.全局变量 取文本长度, 整数型')).toBe('* 42  2  7\n')
  })

  it.skipIf(!canRun)('无变量时查找支持库常量，局部变量优先于同名常量', () => {
    const main = `.支持库 iconv
.程序集 示例
.子程序 _启动子程序
调试输出 (编码_GB2312, 读取 ())
.子程序 读取, 整数型
.局部变量 编码_GB2312, 整数型
编码_GB2312 = 42
返回 (编码_GB2312)`
    expect(run(main)).toBe('* GB2312  42\n')
  })

  it.skipIf(!canRun)('其他程序集的私有子程序不能遮蔽本地内置命令', () => {
    const library = '.程序集 其他\n.子程序 调试输出\n.参数 未用, 整数型'
    expect(run(entry + '调试输出 (42)', library)).toBe('* 42\n')
  })

  it.each(['“）”', '"("', '“(, 且 或 非 (”'])('调用解析跳过引号内的括号和逗号 %s', literal => {
    const result = build(entry + '调试输出 (检查 (' + literal + '))\n.子程序 检查, 整数型\n.参数 数, 整数型\n返回 (数)')
    expect(result.diagnostics?.[0]).toMatchObject({ code: 'call.type', file: '启动.eyc', line: 2 })
    expect(result.error).toContain('实际为文本型')
  })

  it.skipIf(!canRun)('循环边界按顺序只求值一次，计次变量与内部计数独立，支持嵌套、到循环尾和跳出循环', () => {
    const main = entry + `.局部变量 i, 整数型
.局部变量 j, 整数型
.局部变量 累计, 整数型
.计次循环首 (0, )
    调试输出 (-1)
.计次循环尾 ()
.计次循环首 (2)
    累计 ＝ 累计 + 1
.计次循环尾
.计次循环首 (记录 (3), i)
    .变量循环首 (5, 1, -2, j)
        .如果真 (j = 3)
            到循环尾 ()
        .如果真结束
        .如果真 (i = 2)
            跳出循环 ()
        .如果真结束
        累计 ＝ 累计 + i × j
    .变量循环尾 ()
    i ＝ 999
.计次循环尾
调试输出 (累计)
.变量循环首 (记录 (-2), 记录 (2), 记录 (2), )
    累计 ＝ 累计 + 2
.变量循环尾
调试输出 (累计)
.子程序 记录, 整数型
.参数 数, 整数型
调试输出 (数)
返回 (数)`
    expect(run(main)).toBe('* 3\n* 26\n* -2\n* 2\n* 2\n* 32\n')
  })

  it.skipIf(!canRun)('32 位上下界、向零整除、带符号余数，达到循环边界时不回绕', () => {
    expect(run(entry + `.局部变量 i, 整数型
调试输出 (2147483647 + 1, -2147483648 - 1, 65536 * 65536)
调试输出 (-20 ＼ 7, 20 \\ -7, -20 ％ 7, 20 % -7, 99 ＼ 3 ＼ 2)
调试输出 (-2147483648 ＼ -1, -2147483648 ％ -1)
.变量循环首 (2147483647, 2147483647, 1, i)
    调试输出 (i)
.变量循环尾 ()
.变量循环首 (-2147483648, -2147483648, -1, i)
    调试输出 (i)
.变量循环尾 ()`)).toBe('* -2147483648  2147483647  0\n* -2  -2  -6  6  16\n* -2147483648  0\n* 2147483647\n* -2147483648\n')
  })

  it.skipIf(!canRun)('程序集变量持续存储且按程序集隔离，全局先收集，参数和局部变量优先', () => {
    const main = `.程序集 启动
.程序集变量 次数, 整数型
.子程序 _启动子程序
次数 ＝ 10
调试输出 (共享, 完成, 次数)
.计次循环首 (2, 共享)
    增加 ()
.计次循环尾
调试输出 (共享, 完成, 次数, 取值 (44))
.子程序 取值, 整数型
.参数 次数, 整数型
.局部变量 共享, 整数型
返回 (次数 + 共享)`
    const library = `.程序集 库
.程序集变量 次数, 整数型
.子程序 增加, , 公开
次数 ＝ 次数 + 1
完成 ＝ 共享 = 2
调试输出 (次数, 共享)`
    const globals = '.版本 2\n.全局变量 共享, 整数型, 公开\n.全局变量 完成, 逻辑型'
    expect(run(main, library, globals)).toBe('* 0  假  10\n* 1  1\n* 2  2\n* 2  真  10  44\n')
  })

  it('可写静态区与只读区和代码区分离，栈帧展开记录与序言中的长度相同', () => {
    const main = '.程序集变量 值, 整数型\n' + entry + '值 ＝ 2'
    const result = build(main)
    expect(result.error).toBeUndefined()
    const pe = readFileSync(result.outputFile)
    const header = pe.readUInt32LE(0x3c)
    expect(pe.readUInt16LE(header + 6)).toBe(3)
    const section = header + 24 + pe.readUInt16LE(header + 20) + 80
    expect(pe.toString('ascii', section, section + 4)).toBe('.bss')
    expect(pe.readUInt32LE(section + 36)).toBe(0xc0000080)
    const parameters = Array.from({ length: 37 }, (_, i) => '.参数 数' + i + ', 整数型').join('\n')
    const code = encodeX64(lowerSources([['测试.eyc', main + '\n.子程序 大栈帧\n' + parameters]]))
    for (const { start, unwind } of code.frames) {
      const size = code.bytes.readUInt32LE(start + 3)
      expect(size % 16).toBe(8)
      const decoded = unwind[2] === 1 ? ((unwind[5] >> 4) + 1) * 8 : unwind.readUInt16LE(6) * 8
      expect(decoded).toBe(size)
    }
  })

  it.skipIf(!canRun).each([
    ['调试输出 (1 ＼ 数)', '除数不能为 0'],
    ['调试输出 (1 % 数)', '除数不能为 0'],
    ['.变量循环首 (1, 10, 数)\n.变量循环尾', '递增值不能为 0'],
  ])('运行时错误有源码行和非零退出码 %s', (code, error) => {
    const output = run(entry + '.局部变量 数, 整数型\n' + code, '', '', 1)
    expect(output).toContain('启动.eyc:3')
    expect(output).toContain(error)
  })

  it.each([
    ['调试输出 (2147483648)', '超出整数型范围'],
    ['调试输出 (真 ÷ 2)', '相除需要数值型操作数'],
    ['调试输出 (1 ＼ 0)', '除数不能为 0'],
    ['.计次循环首 (3, 1)', '必须是整数型变量'],
    ['.计次循环首 (假)', '整数型表达式'],
    ['.计次循环首 (,)', '需要 1 个整数型参数'],
    ['.变量循环首 (1, 3, 0)', '递增值不能为 0'],
    ['.变量循环首 (1, 2, 1)\n.计次循环尾', '缺少匹配的「变量循环尾」'],
    ['.计次循环首 (1)\n.计次循环尾 (1)', '计次循环尾不接受参数'],
    ['.局部变量 标志, 逻辑型\n.变量循环首 (1, 2, 1, 标志)', '循环变量必须是整数型变量'],
    ['调试输出 (私有值)', '未知变量'],
  ])('拒绝错误表达式、循环和作用域 %s', (code, error) => {
    expect(build(entry + code, '.程序集 库\n.程序集变量 私有值, 整数型').error).toContain(error)
  })

  it('拒绝重复的全局变量与程序集变量、无效全局变量表', () => {
    const global = '.全局变量 甲, 整数型'
    expect(build(global + '\n' + entry, '', global).error).toContain('重复声明全局变量')
    expect(build('.程序集变量 甲, 逻辑型\n.程序集变量 甲, 整数型\n' + entry).error).toContain('重复声明程序集变量')
    expect(build(entry, '', '.版本 3').error).toContain('全局.egv:1:1')
    expect(build(entry, '', '.子程序 无效').error).toContain('全局变量表')
  })

  it.skipIf(!canRun)('优先绑定本程序集同名子程序，其余调用只使用公开签名', () => {
    const main = `.版本 2
.程序集 启动
.子程序 _启动子程序
调试输出 (取值 (), 调用 (), 外部 ())
.子程序 取值, 整数型
返回 (1)`
    const library = `.程序集 甲
.子程序 取值, 整数型, 公开
.参数 甲, 整数型
返回 (甲)
.子程序 调用, 整数型, 公开
返回 (取值 (2))
.程序集 乙
.子程序 外部, 整数型, 公开
返回 (取值 (3))`
    expect(run(main, library)).toBe('* 1  2  3\n')
  })

  it.skipIf(!canRun)('编译宏保持各字面量类型并拒绝未知插件',()=>{
    expect(run(entry+`标准输出 (, 宏 (“e_plugin”, “文本”), 宏 (“e_plugin”, 8), 宏 (“e_plugin”, 假))`)).toBe('e_plugin_文本9真')
    expect(build(entry+'标准输出 (, 宏 (“unknown”, 1))').error).toContain('未注册的编译宏')
  })

  it('拒绝同程序集重复定义和跨程序集的重复公开符号', () => {
    const first = '.子程序 测试, , 公开'
    expect(build(entry + first + '\n.子程序 测试').error).toContain('重复定义子程序')
    expect(build(entry + first, first).error).toContain('首次声明在 启动.eyc:2')
    expect(build(entry, entry).error).toContain('重复定义子程序')
  })
})
