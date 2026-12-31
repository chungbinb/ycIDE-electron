import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

let dir:string
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),'yc-native-'))
  writeFileSync(join(dir,'app.epp'),'OutputType=Console\nPlatform=windows\nFile=EYC|main.eyc|1\n')
})
afterEach(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))

function run(arch:string,staticLink:boolean,source:string,input=''){
  writeFileSync(join(dir,'main.eyc'),'.版本 2\n'+source)
  const built=buildNativeProject({projectDir:dir,arch,mode:'compile',
    target:staticLink?{outputType:'Project',staticLink:true}:undefined})
  expect(built.error).toBeUndefined()
  const pe=readFileSync(built.outputFile)
  expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
  if(staticLink)expect(readdirSync(dirname(built.outputFile))).toEqual(['app.exe'])
  const child=spawnSync(built.outputFile,[],{cwd:dir,input,encoding:'utf8',windowsHide:true,timeout:5000})
  expect(child.error).toBeUndefined()
  expect(child.status,child.stdout+child.stderr).toBe(0)
  return child.stdout
}

function packet(msg:object){
  const body=JSON.stringify({jsonrpc:'2.0',...msg})
  return 'Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body
}

describe.skipIf(process.platform!=='win32').each(['x86','x64'])('%s 独立后端',arch=>{
  it('局部数据引用按运行路径判空，自动化对象可与零双向比较',()=>{
    const source=`.支持库 shellex
.程序集 主程序集
.子程序 _启动子程序
.局部变量 值, 长整数型
.局部变量 文本值, 文本型
.局部变量 表格, 对象
.如果真 (假)
    文本值 = “不会执行”
    值 = 取指针地址 (文本值)
.如果真结束
标准输出 (, 值 = 0, “|”, 表格 = 0, “|”, 0 ≠ 表格, “|”)
文本值 = “示例”
值 = 取指针地址 (文本值)
标准输出 (, 0 ≠ 值, “|”, 指针到文本 (值))`
    for(const single of [false,true])expect(run(arch,single,source)).toBe('真|真|假|真|示例')
  })

  it('取指针地址不允许借用临时字符串的地址',()=>{
    writeFileSync(join(dir,'main.eyc'),'.版本 2\n.支持库 shellex\n.程序集 主程序集\n.子程序 _启动子程序\n.局部变量 值, 长整数型\n值 = 取指针地址 (“临时值”)')
    const built=buildNativeProject({projectDir:dir,arch,mode:'compile',checkOnly:true})
    expect(built.error).toContain('取指针地址 需要变量')
  })

  it('导入工程按 GBK 字节定位笔画表，原生工程继续按 Unicode 字符定位',()=>{
    writeFileSync(join(dir,'app.epp'),'OutputType=Console\nPlatform=windows\nLegacyReferenceTemps=1\nLegacyTextCodePage=936\nFile=EYC|main.eyc|1\nFile=RES|资源_字典.bin|0\n')
    writeFileSync(join(dir,'资源_字典.bin'),Buffer.from([0xd2,0xbb,49,44,0xd6,0xd0,52,44]))
    const source=`.程序集 主程序集
.子程序 _启动子程序
.局部变量 原文, 文本型
.局部变量 位置, 整数型
.局部变量 尾, 整数型
原文 = 到文本 (#字典)
位置 = 寻找文本 (原文, “中”, , 假)
尾 = 寻找文本 (原文, “,”, 位置, 假)
标准输出 (, 取文本长度 (原文), “|”, 位置, “|”, 尾, “|”, 取文本中间 (原文, 位置 + 2, 尾 - 位置 - 2), “|”, 取文本左边 (原文, 2), “|”, 取代码 (原文, 5), “|”, 寻找文本 (原文, “1”))`
    for(const single of [false,true])expect(run(arch,single,source)).toBe('8|5|8|4|一|214|3')
  })

  it.each(['sqlite3','sqlitedb'])('%s 读取数值和空字段，取全部记录后游标复位',id=>{
    const source=`.支持库 ${id}
.程序集 主程序集
.子程序 _启动子程序
.局部变量 数据库, Sqlite数据库
.局部变量 记录, Sqlite记录集
.局部变量 数值, 双精度小数型
.局部变量 内容, 字节集
.局部变量 数组, 文本型, , "0"
数据库.打开 (“”, 真)
数据库.执行SQL语句 (“create table demo (num real, raw blob)”)
记录.置SQL语句 (“insert into demo (num) values (?)”, 数据库)
记录.绑定参数 (1, 2.25)
记录.打开 ()
记录.关闭 ()
记录.置SQL语句 (“select num, raw from demo”, 数据库)
记录.打开 ()
标准输出 (, 记录.读字段值 (1, 数值), “|”)
记录.到下一记录 ()
标准输出 (, 记录.读字段值 (“NUM”, 数值), “|”, 数值, “|”, 记录.读字段文本值 (1, ), “|”, 数值 = 2.25, “|”)
内容 = { 1, 2 }
标准输出 (, 记录.读字段值 (2, 内容), “|”, 取字节集长度 (内容), “|”)
标准输出 (, 记录.读字段值 (“missing”, 数值), “|”, 记录.读字段值 (3, 内容), “|”)
数组 = 记录.取所有记录 (真)
标准输出 (, 记录.首记录前 (), “|”, 记录.到下一记录 (), “|”, 记录.读字段小数值 (1, ))`
    for(const single of [false,true]){
      expect(run(arch,single,source)).toBe('假|真|2.25|2.25|真|真|0|假|假|真|真|2.25')
    }
  })

  it('静态与普通压缩流双向兼容，含空数据、零字节、重复段和损坏的输入',()=>{
    const source='.支持库 dp1\n.程序集 主\n.子程序 _启动子程序\n'
    const data=Buffer.concat([Buffer.from([0,255,0,1]),Buffer.from('ABCD'.repeat(120)+'中文')])
    const pack=source+'写到文件 (“packed”, 压缩数据 (读入文件 (“original”)))'
    const unpack=source+'写到文件 (“copy”, 解压数据 (读入文件 (“packed”)))'
    for(const bytes of [data,Buffer.alloc(0)])for(const staticLink of [false,true]){
      writeFileSync(join(dir,'original'),bytes)
      run(arch,staticLink,pack)
      if(bytes.length)expect(readFileSync(join(dir,'packed')).length).toBeLessThan(bytes.length)
      writeFileSync(join(dir,'copy'),'old')
      run(arch,!staticLink,unpack)
      expect(readFileSync(join(dir,'copy'))).toEqual(bytes)
    }
    writeFileSync(join(dir,'packed'),Buffer.from([89,68,80,49,3,0,0,0,0,0,0]))
    writeFileSync(join(dir,'copy'),'old')
    run(arch,true,unpack)
    expect(readFileSync(join(dir,'copy'))).toHaveLength(0)
  })

  it('静态字节集按值复制，文本按 Unicode 码点处理',()=>{
    const source='.程序集 主\n.子程序 _启动子程序\n.局部变量 原, 字节集\n.局部变量 副, 字节集\n'+
      '原 = 取空白字节集 (4)\n原 [2] = 255\n副 = 原\n副 [2] = 0\n'+
      '标准输出 (, 原 [2], “|”, 副 [2], “|”, 取文本中间 (“甲😀乙”, 2, 2), “|”, 取代码 (“甲😀乙”, 2), “|”, 到数值 (“0xFF”))'
    expect(run(arch,true,source)).toBe('255|0|😀乙|128512|255')
  })

  it('动态数组在成员传址时不可重分配',()=>{
    writeFileSync(join(dir,'main.eyc'),'.版本 2\n.程序集 主\n.程序集变量 表, 整数型, , "0"\n.子程序 _启动子程序\n加入成员 (表, 1)\n表 [1] = 修改 ()\n.子程序 修改, 整数型\n重定义数组 (表, 真, 100)\n返回 (0)')
    const result=buildNativeProject({projectDir:dir,arch,mode:'compile'})
    expect(result.error).toBeUndefined()
    const child=spawnSync(result.outputFile,[],{encoding:'utf8',windowsHide:true,timeout:3000})
    expect(child.status).toBe(1)
    expect(child.stdout).toContain('正被参考')
  })

  it('编码转换保留宿主的全局变量、代理对和句柄生命周期',()=>{
    const source=`.支持库 iconv
.程序集 主程序集
.程序集变量 校验, 整数型
.程序集变量 文本, 文本型
.子程序 _启动子程序
.局部变量 号, 整数型
.局部变量 正确, 逻辑型
.局部变量 数据, 字节集
校验 = 97
文本 = “汉🌏”
号 = 编码转换_打开 (“UTF-8”, “UTF-32BE”)
数据 = 编码转换_转换 (号, 到字节集 (文本), 正确)
调试输出 (取字节集长度 (数据), 正确, 编码转换_关闭 (号), 编码转换_关闭 (号))
调试输出 (到文本 (编码转换 (数据, “UTF32BE”, “UTF8”)), 到文本 (编码转换 (编码转换 (到字节集 (文本), “UTF8”, “UTF16BE”), “UTF16BE”, “UTF8”)))
调试输出 (取字节集长度 (编码转换_转换 (号, 数据, 正确)), 正确, 校验, 文本)`
    expect(run(arch,true,source)).toBe(run(arch,false,source))
  })

  it.each([false,true])('插件协议收发多帧和嵌套参数，静态 %s',staticLink=>{
    const input=[
      {id:1,method:'initialize'},
      {id:2,method:'plugin/activate',params:{id:'demo',storagePath:'D:\\测试'}},
      {id:3,method:'commands/execute',params:{command:'test',args:['中文🌏','ABC\\D',{a:[1,2]}]}},
      {id:4,method:'shutdown'},
    ].map(packet).join('')
    const output=run(arch,staticLink,`.支持库 ycplugin
.程序集 主程序集
.子程序 _启动子程序
.局部变量 命令, 文本型
命令 = 插件_等待请求 ()
插件_回复 (命令 + “|” + 插件_取插件标识 () + “|” + 插件_取存储目录 () + “|” + 到文本 (插件_取参数数量 ()) + “|” + 插件_取参数 (1) + “|” + 插件_取参数 (2) + “|” + 插件_取参数 (3))
插件_等待请求 ()`,input)
    expect(output).toBe([
      {id:1,result:{protocolVersion:'0.2'}},
      {id:2,result:{commands:[]}},
      {id:3,result:'test|demo|D:\\测试|3|中文🌏|ABC\\D|{"a":[1,2]}'},
      {id:4,result:null},
    ].map(packet).join(''))
  })
})
