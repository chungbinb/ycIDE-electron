import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {it,expect,describe} from 'vitest'
import {buildNativeProject} from '../../src/main/compilers/native/build'
import {lowerSources} from '../../src/main/compilers/native/frontend'

const sample=`.版本 3
.程序集 测试
.子程序 _启动子程序, 整数型
.局部变量 地址, 指针型
.局部变量 计时, 长整数型
.局部变量 数据, 长整数型
.局部变量 小数值, 短整数型
.如果编译 (#目标架构 ＝ #架构_x86)
地址 ＝ 32
.否则编译
地址 ＝ 64
.如果编译结束
.如果编译 (#静态编译)
标准输出 (, “S”)
.否则编译
标准输出 (, “D”)
.如果编译结束
标准输出 (, 地址, “|”, 取指针大小 (), “|”, 取数据类型大小 (结构), “|”, 取成员偏移 (结构, 地址))
计时 ＝ 取高精度计时 ()
标准输出 (, “|”, 计时 > 0, “|”, 取计时频率 () > 0, “|”, 取高精度时间戳 () > 0)
数据 ＝ 1
小数值 ＝ 1
标准输出 (, “|”, 字节序转换 (小数值), “|”, 字节序转换 (1), “|”, 字节序转换 (数据))
标准输出 (, “|”, 取处理器信息 (#处理器_架构), “|”, 取处理器特性 (#处理器特性_SSE2), “|”, 取处理器信息 (#处理器_厂商), “|”, 取处理器信息 (#处理器_名称))
标准输出 (, “|T”, 读计数 () > 0)
返回 (0)
.子程序 读计数, 长整数型
.如果编译 (#指针大小 ＝ 4)
置入代码 ({[x86] 15,49,201,195})
.否则编译
置入代码 ({[x64] 15,49,72,193,226,32,72,9,208,195})
.如果编译结束`
// Multi-byte NOPs with a recognizable displacement. No registers or flags are changed.
const marker = [15,31,132,0,17,34,51,68,144]
function inlineProgram(version:number, arch:string, tag=true) {
  return [
    '.版本 '+version, '.程序集 测试', '.子程序 _启动子程序, 整数型',
    '标准输出 (0, “before”)',
    '置入代码 ({'+(tag?'['+arch+'] ':'')+marker.join(',')+'})',
    '标准输出 (0, “after”)', '返回 (0)'
  ].join('\n')
}
function run(arch:'x86'|'x64',staticLink:boolean,text:string,dll='',extra='',types=''){
 const projectDir=mkdtempSync(join(tmpdir(),'yc-v3-'))
 try{
  writeFileSync(join(projectDir,'p.epp'),'Version=1\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|程序.eyc|1\nFile=EDT|type.edt|0\nFile=ELL|api.ell|0\nFile=EYC|extra.eyc|0\n')
  writeFileSync(join(projectDir,'api.ell'),dll)
  writeFileSync(join(projectDir,'extra.eyc'),extra||'.版本 2')
  writeFileSync(join(projectDir,'type.edt'),types || '.版本 3\n.数据类型 结构\n.成员 头, 整数型\n.成员 地址, 指针型\n.成员 长度, 整数型')
  writeFileSync(join(projectDir,'程序.eyc'),text)
  const result=buildNativeProject({projectDir,arch,mode:'compile',target:staticLink?{outputType:'Project',staticLink:true}:undefined})
  if(!result.success)throw Error(result.error)
  const pe=readFileSync(result.outputFile)
  if(text.includes(marker.join(","))) expect(pe.includes(Buffer.from(marker))).toBe(true)
  expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
  const proc=spawnSync(result.outputFile,[],{cwd:dirname(result.outputFile),windowsHide:true,encoding:'utf8',timeout:10000})
  expect(proc.status,proc.stdout+proc.stderr).toBe(0)
  return proc.stdout
 }finally{rmSync(projectDir,{recursive:true,force:true,maxRetries:5})}
}
describe.skipIf(process.platform!=='win32').each(['x86','x64'] as const)('%s V3',arch=>{
 it.each([2,3])('V%d 通用置入代码',version=>{
  for(const single of [true,false]){
   expect(run(arch,single,inlineProgram(version,arch))).toBe('beforeafter')
   if(arch==='x86')expect(run(arch,single,inlineProgram(version,arch,false))).toBe('beforeafter')
   else expect(()=>run(arch,single,inlineProgram(version,arch,false))).toThrow(/默认x86/)
  }
 })
 it.each([true,false])('运行九个命令 static=%s',single=>{
  const output=run(arch,single,sample)
  const expected=(single?'S':'D')+(arch==='x86'?'32|4|12|4':'64|8|24|8')+'|真|真|真|256|16777216|72057594037927936|'+arch+'|真|'
  expect(output).toContain(expected)
  expect(output).toContain("|T真")
  expect(output.slice(expected.length)).toMatch(/^.{12}\|.+/)
 })
})

import {compileProject,setCompilerHost} from '../../src/main/compiler'
import {setRuntimeEnv} from '../../src/main/runtimeEnv'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
const root=resolve(__dirname,'../..')
it.skipIf(!existsSync(join(root,'compiler/zig/zig.exe'))).each(['x86','x64'] as const)('Zig V3 %s',async arch=>{
 const projectDir=mkdtempSync(join(tmpdir(),'yc-v3-zig-'))
 const errors:string[]=[]
 try{
  setRuntimeEnv({appPath:root,isPackaged:false,userDataPath:projectDir,appVersion:'test'})
  setCompilerHost({emitOutput:m=>{if(m.type==='error')errors.push(m.text)},requestFocusIdeWindow:()=>{},notifyProcessExit:()=>{},openPathExternally:async()=>''})
  writeFileSync(join(projectDir,'p.epp'),'ProjectName=Demo\nOutputType=Console\nPlatform=windows\nFile=EYC|main.eyc|0\nFile=EDT|type.edt|0\n')
  writeFileSync(join(projectDir,'type.edt'),'.版本 3\n.数据类型 结构\n.成员 头, 整数型\n.成员 地址, 指针型\n.成员 长度, 整数型')
  writeFileSync(join(projectDir,'main.eyc'),sample.replaceAll('标准输出 (,','标准输出 (0,'))
  const r=await compileProject({projectDir,arch,mode:'compile'})
  expect(r.success,errors.join('\n')).toBe(true)
  const proc=spawnSync(r.outputFile!,[],{cwd:dirname(r.outputFile!),encoding:'utf8',windowsHide:true,timeout:10000})
  expect(proc.status,proc.stderr).toBe(0)
  expect(proc.stdout).toContain("|T真")
  expect(proc.stdout).toContain(arch==='x86'?'32|4|12|4':'64|8|24|8')
  expect(proc.stdout).toContain('256|16777216|72057594037927936')
  for(const version of [2,3]){
    writeFileSync(join(projectDir,'main.eyc'),inlineProgram(version,arch))
    const built=await compileProject({projectDir,arch,mode:'compile'})
    expect(built.success,errors.join('\n')).toBe(true)
    expect(readFileSync(built.outputFile!).includes(Buffer.from(marker))).toBe(true)
    const test=spawnSync(built.outputFile!,[],{cwd:dirname(built.outputFile!),encoding:'utf8',windowsHide:true,timeout:10000})
    expect(test.status,test.stderr).toBe(0)
    expect(test.stdout).toContain('beforeafter')
  }
 }finally{rmSync(projectDir,{recursive:true,force:true,maxRetries:4})}
},180000)

describe.skipIf(process.platform!=='win32').each(['x86','x64'] as const)('%s 跨版本和指针',arch=>{
 const main='.版本 3\n.支持库 spec\n.程序集 示例\n.子程序 _启动子程序, 整数型\n'
 it('指针参数、数组、返回值与 Windows API',()=>{
  const dll='.版本 3\n.DLL命令 文长, 整数型, kernel32.dll, lstrlenA\n.参数 地址, 指针型'
  const body=`.局部变量 文, 文本型
.局部变量 地址, 指针型
.局部变量 组, 指针型, , "2"
文 ＝ “Hello”
地址 ＝ 取变量数据地址 (文)
组 [1] ＝ 地址
标准输出 (, 文长 (传递 (组 [1])), “|”, 老函数 ())
返回 (0)
.子程序 传递, 指针型
.参数 值, 指针型
返回 (值)`
  expect(run(arch,false,main+body,dll,'.版本 2\n.程序集 旧\n.子程序 老函数, 整数型, 公开\n返回 (42)')).toBe('5|42')
 })
 it('拒绝错误架构或未知标识',()=>{
  for(const tag of [arch==='x64'?'[x86]':'[x64]','[ARM64]','[bad]',...(arch==='x64'?['']:[])]){
   expect(()=>run(arch,false,main+'置入代码 ({'+tag+' 15,49,201,195})')).toThrow(/架构|目标|预留/)
  }
 })
})

describe.skipIf(process.platform !== 'win32')('x86 置入代码的记录基址', () => {
  it('不向普通函数、非连续布局或隔着其他语句的汇编注入基址', () => {
    const plan = (type: string, tail: string) => lowerSources([
      ['类型.edt', '.版本 2\n.数据类型 坐标\n.成员 横, 整数型\n.成员 纵, ' + type],
      ['主.eyc', '.版本 2\n.程序集 主\n.子程序 _启动子程序, 整数型\n.局部变量 点, 坐标\n.局部变量 数, 整数型\n点.横 ＝ 4\n' + tail + '\n返回 (0)']
    ], true, undefined, undefined, false, false, undefined, false, undefined, {pointerSize:4})
      .functions.some(f => f.preserveX86Ebx)
    expect(plan('整数型', '置入代码 ({144})')).toBe(true)
    expect(plan('整数型', '')).toBe(false)
    expect(plan('整数型', '数 ＝ 3\n置入代码 ({144})')).toBe(false)
    expect(plan('长整数型', '置入代码 ({144})')).toBe(false)
    expect(plan('字节型', '置入代码 ({144})')).toBe(false)
  })
  const fields = '.版本 2\n.数据类型 记录\n.成员 甲, 整数型\n.成员 乙, 整数型\n.成员 丙, 整数型\n.成员 丁, 整数型'
  it.each([false,true])('从非首成员定位，连续汇编、分支与不同存储区，静态=%s', single => {
    const text = `.版本 2
.支持库 spec
.程序集 测试
.程序集变量 共享, 记录
.子程序 _启动子程序, 整数型
.局部变量 左, 记录
.局部变量 右, 记录
左.丙 ＝ 7
置入代码 ({199, 3, 11, 0, 0, 0})
置入代码 ({199, 67, 12, 17, 0, 0, 0})
.如果真 (左.甲 ＝ 11)
右.丁 ＝ 左.丙 ＋ 2
置入代码 ({[x86] 199, 67, 4, 23, 0, 0, 0})
.如果真结束
共享.乙 ＝ 13
置入代码 ({199, 67, 8, 29, 0, 0, 0})
调试输出 (左.甲, 左.丙, 左.丁, 右.乙, 右.丁, 共享.乙, 共享.丙)
返回 (0)`
    expect(run('x86',single,text,'','',fields)).toContain('* 11  7  17  23  9  13  29')
  })
})
