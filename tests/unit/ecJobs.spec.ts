import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
function run(arch:'x86'|'x64',body:string,reject?:string,dll?:string){
  const projectDir=mkdtempSync(join(tmpdir(),'ec-jobs-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(original,join(projectDir,'modules',file))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\n'+(dll?'File=ELL|接口.ell|1\n':'')+'Module=modules/'+file+'\n')
    writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n'+body)
    if(dll)writeFileSync(join(projectDir,'接口.ell'),dll)
    const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
    if(reject){
      expect(result.error).toContain(reject)
      return ''
    }
    expect(result.error).toBeUndefined()
    const pe=readFileSync(result.outputFile!)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    const child=spawnSync(result.outputFile!,[],{cwd:projectDir,timeout:15000,windowsHide:true,encoding:'utf8'})
    expect(child.status,child.stderr).toBe(0)
    return child.stdout
  }finally{
    rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
  }
}
for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 线程等待、多参数和独立托管副本',()=>{
    expect(run(arch,`.局部变量 h, 整数型
.局部变量 id, 整数型
h = 线程_启动 (&任务, 42, id)
.如果真 (线程_等待 (h, 5000))
    标准输出 (, “|”, id > 0, “|”, 线程_关闭句柄 (h))
.如果真结束
.子程序 任务
.参数 数字, 整数型
标准输出 (, 数字)`)).toBe('42|真|真')
    expect(run(arch,`.局部变量 h, 整数型
h = 线程_启动多参_文本型 (&任务, 5, “精易”, “x86”, “x64”, “GG”, )
标准输出 (, 线程_等待 (h, 5000), “|”, 线程_关闭句柄 (h))
.子程序 任务
.参数 数字, 整数型
.参数 甲, 文本型
.参数 乙, 文本型
.参数 丙, 文本型
.参数 丁, 文本型
标准输出 (, 甲 + 乙 + 丙 + 丁, 数字, “|”)`)).toBe('精易x86x64GG5|真|真')
    expect(run(arch,`.局部变量 h, 整数型
.局部变量 id, 整数型
h = 线程_启动多参_整数型 (&任务, 3, 4, 5, , , id)
标准输出 (, 线程_等待 (h, 5000), “|”, id > 0, “|”, 线程_关闭句柄 (h), “|”)
h = 线程_启动1 (到整数 (&回显), 55, )
标准输出 (, 线程_等待 (h, 5000), “|”, 线程_关闭句柄 (h), “|”)
.如果真 (线程_启动2 (&回显, 66, h, id))
    标准输出 (, 线程_等待 (h, 5000), “|”, id > 0, “|”, 线程_关闭句柄 (h))
.如果真结束
.子程序 任务
.参数 甲, 整数型
.参数 乙, 整数型
.参数 丙, 整数型
标准输出 (, 甲 + 乙 + 丙, “|”)
.子程序 回显
.参数 数, 整数型
标准输出 (, 数, “|”)`)).toBe('12|真|真|真|55|真|真|66|真|真|真')
    expect(run(arch,`.局部变量 h, 整数型
.局部变量 id, 整数型
.局部变量 大数, 长整数型
大数 = 合并长整数 (13, 1)
h = 线程_启动_4字节 (到整数 (&甲), , id, 77, 真)
标准输出 (, 线程_等待 (h, 5000), “|”, 线程_关闭句柄 (h), “|”)
h = 线程_启动_8字节 (&乙, , , 大数, 3.5)
标准输出 (, 线程_等待 (h, 5000), “|”, 线程_关闭句柄 (h), “|”)
h = 线程_启动_文本型 (&丙, , , “中文”, {0,1,2})
标准输出 (, 线程_等待 (h, 5000), “|”, 线程_关闭句柄 (h), “|”, 程序_取参数个数 (到整数 (&乙)))
.子程序 甲
.参数 数, 整数型
.参数 对, 逻辑型
标准输出 (, 数, 对, “|”)
.子程序 乙
.参数 数, 长整数型
.参数 实数, 双精度小数型
标准输出 (, 数, “/”, 实数 = 3.5, “|”)
.子程序 丙
.参数 内容, 文本型
.参数 数据, 字节集
标准输出 (, 内容, 取字节集长度 (数据), “|”)`)).toBe('77真|真|真|4294967309/真|真|真|中文3|真|真|4')
  },60000)
  test(arch+' .ec 递归许可证、直接子程序引用和数组实参',()=>{
    expect(run(arch,`.局部变量 许可, 线程许可证
许可 = 线程_创建许可证 ()
线程_进入许可区 (许可)
线程_进入许可区 (许可)
线程_退出许可区 (许可)
线程_退出许可区 (许可)
标准输出 (, 许可.锁信号量 > 0)
线程_删除许可证 (许可)
线程_删除许可证 ()`)).toBe('真')
    expect(run(arch,`.局部变量 列, 整数型, , "0"
加入成员 (列, 4)
加入成员 (列, 6)
加入成员 (列, 8)
标准输出 (, 程序_执行整数子程序1 (到整数 (&加), 1, 2, 3), “|”, 程序_Call (&加, 2, 3, 4), “|”, 调用子程序_ (到整数 (&加), 3, 4, 5), “|”, 调用子程序_数组 (&加, 列, ))
.子程序 加, 整数型
.参数 甲, 整数型
.参数 乙, 整数型
.参数 丙, 整数型
返回 (甲 + 乙 + 丙)`)).toBe('6|9|12|18')
  },60000)
  test(arch+' .ec 线程池按序处理并排空任务，时钟可暂停恢复',()=>{
    expect(run(arch,`.局部变量 池, 类_线程池
标准输出 (, 池.启动 (1, &执行, ), “|”, 池.取状态 (), “|”)
池.加入工作 (42)
池.加入工作 (-11)
池.加入工作 (0)
标准输出 (, 池.关闭 (-1, , ), “|”, 池.取状态 (), “|”, 池.加入工作 (7))
.子程序 执行
.参数 值, 整数型
标准输出 (, 值, “|”)`)).toBe('真|真|42|-11|0|真|假|假')
    const ticks=run(arch,`.局部变量 时钟, 类_时钟
时钟.创建 (&周期, 20, 42)
延时 (300)
时钟.置周期 (0)
时钟.置周期 (500)
时钟.销毁 ()
.子程序 周期
.参数 值, 整数型
.参数 触发, 逻辑型
标准输出 (, 值, 触发, “|”)`)
    expect(ticks).toMatch(/^(42真\|)+$/)
  },60000)
  test(arch+' .ec 工程子程序编号与可调用签名',()=>{
    expect(run(arch,`.局部变量 编号, 整数型
.局部变量 无效, 整数型
编号 = 程序_取子程序地址 (&加法)
标准输出 (, 编号 > 0, “|”, 取指针地址_子程序指针 (&加法) = 编号, “|”, 程序_取参数个数 (编号), “|”)
标准输出 (, 程序_Call (编号, 4, 9), “|”, 程序_Call (编号, 9), “|”, 程序_Call (程序_取子程序地址 (&常数)), “|”)
无效 = 123456
标准输出 (, 程序_Call (无效, 1, 2))
.子程序 加法, 整数型
.参数 甲, 整数型
.参数 乙, 整数型
返回 (甲 + 乙)
.子程序 常数, 整数型
返回 (33)`)).toBe('真|真|2|13|0|33|0')
  },60000)
  test(arch+' .ec 工程声明的 DLL 整数调用、回调与错误参数',()=>{
    const dll=`.版本 2
.DLL命令 整数乘除, 整数型, kernel32.dll, MulDiv
.参数 甲, 整数型
.参数 乙, 整数型
.参数 丙, 整数型
`
    const body=`.局部变量 编号, 整数型
编号 = 程序_取函数地址_API (“kernel32.dll”, “MulDiv”)
标准输出 (, 编号 > 0, “|”, 程序_取参数个数 (编号), “|”, 程序_Call (编号, 14, 3, 2), “|”)
标准输出 (, 程序_调用DLL命令 (“KERNEL32.dll”, “MulDiv”, 20, 4, 2), “|”, 程序_调用DLL命令 (“kernel32.dll”, “MulDiv”, 2, 4), “|”)
标准输出 (, 程序_取函数地址_API (“kernel32.dll”, “NotDeclared”), “|”, 程序_调用DLL命令 (“unused.dll”, “MulDiv”, 1, 2, 3))`
    expect(run(arch,body,undefined,dll)).toBe('真|3|21|40|-1|0|-1')
    expect(run(arch,body)).toBe('假|0|0|-1|-1|0|-1')
  },60000)
  test(arch+' .ec 拒绝整数地址和错误线程签名',()=>{
    run(arch,'程序_取子程序地址 (&错误)\n.子程序 错误\n.参数 值, 文本型','回调编号仅支持')
    run(arch,'线程_启动1 (12345, 1, )','只接受可验证的工程内子程序引用')
    run(arch,'程序_Call (12345)','只接受可验证的工程内子程序引用')
    run(arch,'线程_启动 (&任务, 1, )\n.子程序 任务\n.参数 数据, 文本型','需要匹配的工程内线程子程序')
  },30000)
}
