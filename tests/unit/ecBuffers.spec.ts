import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
function run(arch:'x86'|'x64',body:string){
  const projectDir=mkdtempSync(join(tmpdir(),'ec-buffers-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(original,join(projectDir,'modules',file))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
    writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n'+body)
    writeFileSync(join(projectDir,'中文.dat'),Buffer.from('abcdefg'))
    const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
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
  test(arch+' .ec 仅在自己的缓冲区中查找、读取文本和数值',()=>{
    expect(run(arch,`.局部变量 缓冲, 类_内存
.局部变量 匹配, 整数型, , "0"
.局部变量 数据, 字节集
.局部变量 地址, 整数型
.局部变量 当前, 整数型
.局部变量 数, 双精度小数型
当前 = 进程_取自进程ID ()
数据 = {65,66,0,67,255,0,67,255}
地址 = 内存_拷贝字节集 (数据)
标准输出 (, 缓冲.读文本 (当前, 地址, ), “|”, 缓冲.读字节集 (当前, 地址, ) = 数据, “|”, 缓冲.读字节集 (当前, 地址 + 3, 2) = {67,255}, “|”)
标准输出 (, 缓冲.读字节集 (当前, 地址, 9) = {}, “|”, 缓冲.读字节集 (0, 地址, ) = {}, “|”)
标准输出 (, 缓冲.搜索 (当前, {0,67,255}, 匹配), “|”, 匹配[1] = 地址 + 2, “|”, 匹配[2] = 地址 + 5, “|”, 缓冲.搜索 (0, 数据, 匹配), “|”)
数 = 45001.25
地址 = 取指针双精度_ (数)
标准输出 (, 缓冲.读双精度小数 (当前, 地址) = 数, “|”, 到整数 (缓冲.读日期时间 (当前, 地址)) = 45001)`)).toBe('AB|真|真|真|真|2|真|真|0|真|真')
  },60000)
  test(arch+' .ec 私有缓冲区宽度和边界',()=>{
    expect(run(arch,`.局部变量 地址, 整数型
.局部变量 源, 整数型
地址 = 内存_申请内存 (12)
源 = 内存_拷贝字节集 ({1,0,0,0,1,0,0,0})
内存_写到内存 (地址, 源, 8)
标准输出 (, 地址 != 0, “|”, 指针_到长整数型_汇编 (地址), “|”, 指针_到整数 (地址 + 4), “|”, 指针_到逻辑型_汇编 (地址), “|”)
__set (地址, 0, -7)
__set_short (地址, 4, -16)
__set_byte (地址, 6, 255)
标准输出 (, __get (地址, 0), “|”, __get_short (地址, 4), “|”, __get_byte (地址, 6), “|”, 指针_到字节型_汇编 (地址 + 6), “|”, 指针_到短整数型_汇编 (地址 + 4), “|”)
标准输出 (, 内存_修改内存 (地址 + 7, {3,4,0}, 3), “|”, 指针_到字节集 (地址 + 6, 4) = {255,3,4,0}, “|”, 内存_修改内存 (地址 + 11, {3,4,0}, 3), “|”, __get (地址, 11), “|”, __get (0, 0))`)).toBe('真|4294967297|1|真|-7|-16|255|255|-16|真|真|假|0|0')
    expect(run(arch,`.局部变量 甲, 文本型
.局部变量 乙, 字节集
.局部变量 丙, 整数型
.局部变量 丁, 小数型
.局部变量 戊, 双精度小数型
甲 = “中文Test”
乙 = {65,0,66,0,0,0}
丙 = -123
丁 = 1.25
戊 = 123.125
标准输出 (, 指针_到文本 (取指针_文本型 (甲)), “|”, 指针_到文本 (取指针文本_ (甲)), “|”, 指针_到整数 (取指针整数_ (丙)), “|”, 指针_到小数型_汇编 (取指针小数_ (丁)) = 1.25, “|”, 指针_到双精度小数型_汇编 (取指针双精度_ (戊)) = 123.125, “|”)
标准输出 (, 到整数 (指针_到日期时间型_汇编 (取指针双精度_ (戊))) = 123, “|”, 文本_指针到文本W (取指针地址_字节集型 (乙)), “|”, 文本_文本比较W (字节集_取指针 ({97,0,98,0}), 取指针字节集_ (乙), 假), “|”, 文本_文本比较W (取指针_字节集型 (乙), 字节集_取指针 ({97,0,98,0}), 真))`)).toBe('中文Test|中文Test|-123|真|真|真|AB|0|-1')
    expect(run(arch,`.局部变量 数, 整数型
.局部变量 整数列, 整数型, , "0"
.局部变量 字节, 字节集
.局部变量 值, 整数型
.局部变量 指, 整数型
数 = -55
字节 = {1,2,3,4}
加入成员 (整数列, 4)
加入成员 (整数列, 7)
指针到变量 (取指针_通用型 (数), 值)
标准输出 (, 取数据_通用型 (数), “|”, 值, “|”)
指 = 取数据_通用型_数组 (整数列)
标准输出 (, __get (指, 0), “|”, __get (指, 4), “|”)
指 = 取指针_通用型_数组 (整数列)
标准输出 (, __get (指针_到整数 (指), 4), “|”)
指 = 取变量堆栈地址_字节集 (字节)
标准输出 (, __get_byte (指针_到整数 (指), 10))`)).toBe('-55|-55|4|7|2|3')
  },60000)
  test(arch+' .ec 位图快照、变体和 PE 名称表',()=>{
    expect(run(arch,`.局部变量 图, 类_位图操作
.局部变量 地址, 整数型
标准输出 (, 图.取指针 () = 0, “|”)
图.创建空白位图 (4, 3, 24)
图.置某点颜色 (0, 2, 255)
地址 = 图.取指针 ()
标准输出 (, __get (地址, 0), “|”, __get (地址, 4), “|”, __get (地址, 8), “|”, 图.取颜色表指针 () = 0, “|”, __get_byte (图.取颜色点阵地址 (), 2), “|”)
图.创建空白位图 (4, 3, 8)
标准输出 (, 图.取颜色表指针 () != 0, “|”, 图.取颜色点阵地址 () != 0)`)).toBe('真|40|4|3|真|255|真|真')
    expect(run(arch,`.局部变量 值, 变体型
.局部变量 地址, 整数型
值.赋值 (“中文AB”)
地址 = 取变体型指针 (值)
标准输出 (, __get_short (地址, 0), “|”, 文本_指针到文本W (__get (地址, 8)))`)).toBe('8|中文AB')
    expect(run(arch,String.raw`.局部变量 名单, 文本型, , "0"
.局部变量 数量, 整数型
数量 = 文件_遍历PE导入表 (取运行目录 () + “\主.exe”, 名单)
标准输出 (, 数量 > 0, “|”, 数量 = 取数组成员数 (名单), “|”)
数量 = 文件_遍历PE导出表 (取运行目录 () + “\yc-krnln-v1.dll”, 名单)
标准输出 (, 数量 > 0, “|”, 数量 = 取数组成员数 (名单), “|”)
标准输出 (, 文件_遍历PE导出表 (“中文.dat”, 名单), “|”, 取数组成员数 (名单))`)).toBe('真|真|真|真|0|0')
  },60000)
  test(arch+' .ec COM 引用计数、接口查询和本地命名空间',()=>{
    expect(run(arch,`.局部变量 字典, 对象
.局部变量 接口, 整数型
.局部变量 结果, 整数型
.局部变量 标识, 整数型
.局部变量 服务, 整数型
字典.创建 (“Scripting.Dictionary”)
接口 = 取对象指针 (字典)
标识 = 内存_拷贝字节集 ({0,0,0,0,0,0,0,0,192,0,0,0,0,0,0,70})
标准输出 (, 接口 != 0, “|”, COM_AddRef (接口), “|”, COM_Release (接口), “|”)
标准输出 (, COM_QueryInterface (接口, 标识, 结果), “|”, 结果 != 0, “|”, SafeRelease (结果), “|”, 结果, “|”)
标准输出 (, CallObject (接口, 1), “|”, COM_调用COM方法 (接口, 3), “|”, CallObject (接口, 77) < 0, “|”, SafeRelease (接口), “|”)
服务 = COM_连接命名空间 (“ROOT\\CIMV2”)
标准输出 (, 服务 != 0, “|”, SafeRelease (服务), “|”, COM_连接命名空间 (“无效”) = 0)`)).toBe('真|2|1|0|真|0|0|2|1|真|0|真|0|真')
  },60000)
}
