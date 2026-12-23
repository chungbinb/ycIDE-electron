import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')
const zig=resolve('compiler','zig','zig.exe')

it.skipIf(process.platform!=='win32'||!existsSync(file)||!existsSync(zig))('精易 EC 受管 IStream 生命周期及跨架构只读字符串资源',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'ec-stream-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
    // A resource-only PE has no executable entry point. Both targets read
    // the same 64-bit file, including a Chinese string and a missing ID.
    writeFileSync(join(projectDir,'sample.rc'),'STRINGTABLE\nBEGIN\n237 "仅资源测试"\n238 "Resource Only"\nEND\n')
    const options={cwd:projectDir,timeout:10000,windowsHide:true}
    execFileSync(zig,['rc','/c','65001','sample.rc','sample.res'],options)
    execFileSync(zig,['lld-link','/dll','/noentry','/machine:x64','/out:sample.dll','sample.res'],options)
    writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 文件, 文本型
.局部变量 资源, 字节集
.局部变量 流, 字节流
.局部变量 另一个, 字节流
.局部变量 句柄, 整数型
.局部变量 数据, 字节集
数据 = { 0, 49, 128, 255, 0 }
句柄 = 流.创建字节流 (数据)
标准输出 (, 句柄 != 0, “|”, 句柄 = 流.取字节流指针 (), “|”, 流.取字节流尺寸 (), “|”, 流.取出字节集 () = 数据, “|”)
标准输出 (, 另一个.创建字节流 () != 0, “|”, 另一个.取字节流尺寸 (), “|”, 另一个.取字节流指针 () != 句柄, “|”)
另一个.释放字节流 ()
另一个.释放字节流 ()
标准输出 (, 另一个.取字节流指针 (), “|”, 另一个.取字节流尺寸 (), “|”, 流.取出字节集 () = 数据, “|”)
标准输出 (, 流.创建字节流 ({7, 8}) != 句柄, “|”, 流.取字节流尺寸 (), “|”, 流.取出字节集 () = {7, 8}, “|”)
流.释放字节流 ()
标准输出 (, 流.取字节流尺寸 (), “|”, 取字节集长度 (流.取出字节集 ()))
标准输出 (, “|”)
文件 = “${join(projectDir,'sample.dll')}”
资源 = 进程_取资源字符串W (编码_Ansi到Unicode (文件, ), 237)
标准输出 (, 编码_Unicode到Ansi (资源), “|”, 取字节集长度 (资源), “|”)
标准输出 (, 进程_取资源字符串 (文件, 238), “|”, 进程_取资源字符串 (文件, 101), “|”, 进程_取资源字符串 (文件 + “.missing”, 238))`)
    for(const arch of ['x86','x64'] as const){
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{...options,encoding:'utf8'})
      expect(run.status,arch+' '+run.stderr).toBe(0)
      expect(run.stdout).toBe('真|真|5|真|真|0|真|0|0|真|真|2|真|0|0|仅资源测试|12|Resource Only||')
    }
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
},60000)
