import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler','zig','zig.exe')
const tool=`#include <windows.h>
int WINAPI WinMain(HINSTANCE instance,HINSTANCE prev,LPSTR args,int show){
    unsigned char text[]={65,10,228,184,173,230,150,135,66};
    DWORD written=0;
    if(!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),text,5,&written,NULL)||written!=5)return 1;
    Sleep(25);
    return WriteFile(GetStdHandle(STD_ERROR_HANDLE),text+5,4,&written,NULL)&&written==4?0:2;
}`
const program=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 路径, 文本型
.局部变量 数据, 字节集
路径 = 字符 (34) + 取运行目录 () + “\回显 工具.exe” + 字符 (34)
标准输出 (, 系统_取DOS执行结果 (路径, &回显) = “A” + 字符 (10) + “中文B”, “|”)
数据 = 系统_取DOS执行结果T (编码_Ansi到Unicode (路径, 真), , 假)
标准输出 (, 数据 = {65,10,228,184,173,230,150,135,66}, “|”)
数据 = 系统_取DOS执行结果T (编码_Ansi到Unicode (路径, 假), , 真)
标准输出 (, 数据 = 编码_Ansi到Unicode (“A” + 字符 (10) + “中文B”, 假), “|”)
标准输出 (, 系统_取DOS执行结果 (路径, &停止) = “”, “|”, 系统_取DOS执行结果 (“回显 工具.exe”, ) = “”)
.子程序 回显, 逻辑型
.参数 消息, 文本型
标准输出 (, “[”, 消息, “]”)
返回 (假)
.子程序 停止, 逻辑型
.参数 消息, 文本型
返回 (真)`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))(arch+' .ec 本地工具输出流、编码转换与回调',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-console-'))
    const cwd={cwd:projectDir,windowsHide:true}
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'主.eyc'),program)
      writeFileSync(join(projectDir,'tool.c'),tool)
      execFileSync(zig,['cc','-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-Wl,--subsystem,windows','tool.c','-o','tool.exe'],cwd)
      const build=()=>buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'compile'})
      const result=build()
      expect(result.error).toBeUndefined()
      copyFileSync(join(projectDir,'tool.exe'),join(dirname(result.outputFile!),'回显 工具.exe'))
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(result.outputFile!,[],{...cwd,timeout:15000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      // Windows 控制台输出可能扩展换行。上面程序仍逐字节核对原始 UTF-8 和 UTF-16 数据。
      expect(child.stdout.replace(/\r\n/g,'\n')).toBe('[A\n][中文B]真|真|真|真|真')
      writeFileSync(join(projectDir,'主.eyc'),program.replace('.参数 消息, 文本型','.参数 消息, 整数型'))
      expect(build().error).toContain('回调签名不匹配')
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:6,retryDelay:150})
    }
  },45000)
}
