import { expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'

// A new noninteractive window station has its own clipboard. Check the station
// from inside the generated EXE as well. Never fall back to the user's desktop.
const launcher=String.raw`#include <windows.h>
#include <stdio.h>
int wmain(int argc,wchar_t** argv){
 if(argc!=2)return 1;
 wchar_t station[128],target[200];
 swprintf(station,128,L"ycTest%lu",GetCurrentProcessId());
 swprintf(target,200,L"%ls\\Test",station);
 HWINSTA old=GetProcessWindowStation();
 HWINSTA temp=CreateWindowStationW(station,0,WINSTA_ALL_ACCESS,0);
 if(!temp||!SetProcessWindowStation(temp))return 2;
 HDESK desk=CreateDesktopW(L"Test",NULL,NULL,0,GENERIC_ALL,0);
 if(!desk||!SetProcessWindowStation(old))return 3;
 STARTUPINFOW si={0};
 si.cb=sizeof(si);si.lpDesktop=target;
 PROCESS_INFORMATION pi={0};
 SetEnvironmentVariableW(L"YC_TEST_PRIVATE_STATION",station);
 if(!CreateProcessW(argv[1],NULL,NULL,NULL,TRUE,0,NULL,NULL,&si,&pi))return 4;
 if(WaitForSingleObject(pi.hProcess,12000)!=WAIT_OBJECT_0){TerminateProcess(pi.hProcess,8);return 5;}
 DWORD code=0;GetExitCodeProcess(pi.hProcess,&code);
 CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
 CloseDesktop(desk);CloseWindowStation(temp);return code;
}`
const guard=String.raw`#include <windows.h>
__declspec(dllexport) int WINAPI TestStation(void){
 wchar_t actual[200]={0},expected[200]={0};DWORD read=0;
 if(!GetEnvironmentVariableW(L"YC_TEST_PRIVATE_STATION",expected,199))return 0;
 if(!GetUserObjectInformationW(GetProcessWindowStation(),UOI_NAME,actual,sizeof(actual),&read))return 0;
 return !wcsncmp(actual,L"ycTest",6)&&!wcscmp(actual,expected);
}`
const source=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 文件, 文本型, , "0"
.局部变量 返回文件, 文本型, , "0"
.局部变量 剪切, 逻辑型
.局部变量 全部, 剪辑版数据, , "0"
.局部变量 数据, 剪辑版数据
.如果真 (独立站 () = 0)
    标准输出 (, “隔离失败”)
    返回 ()
.如果真结束
加入成员 (文件, “D:\临时输出\例子.txt”)
加入成员 (文件, “D:\临时输出\ABC.txt”)
标准输出 (, 剪辑板_置文件 (文件, 真), “|”, 剪辑板_取文件 (返回文件, 剪切), “|”, 剪切, “|”, 返回文件[1] = 文件[1], “|”)
标准输出 (, 剪辑板_取所有内容 (全部), “|”, 取数组成员数 (全部) >= 2, “|”, 剪辑板_置内容 (全部), “|”, 剪辑板_取文件 (返回文件, 剪切), “|”)
清除数组 (全部)
数据.剪辑版数据格式 = 8
数据.字节集数据 = {40,0,0,0,1,0,0,0,1,0,0,0,1,0,24,0,0,0,0,0,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,255,0,0,0}
数据.字节集长度 = 44
加入成员 (全部, 数据)
标准输出 (, 剪辑板_置内容 (全部), “|”, 取字节集长度 (剪辑板_取图片 (0)), “|”, 取字节集长度 (剪辑板_取位图数据B (0)))`
const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler','zig','zig.exe')
const test=it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))
for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 隔离窗口站的剪贴板文件、格式与位图',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-clip-'))
    try{
      const cwd={cwd:projectDir,windowsHide:true}
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|test.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'test.ell'),'.版本 2\n.DLL命令 独立站, 整数型, guard.dll, '+(arch==='x86'?'TestStation@0':'TestStation')+'\n')
      writeFileSync(join(projectDir,'主.eyc'),source)
      writeFileSync(join(projectDir,'launcher.c'),launcher)
      writeFileSync(join(projectDir,'guard.c'),guard)
      execFileSync(zig,['cc','-target','x86_64-windows-gnu','-municode','launcher.c','-luser32','-o','run.exe'],cwd)
      execFileSync(zig,['cc','-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-shared','guard.c','-luser32','-o','guard.dll'],cwd)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(join(projectDir,'run.exe'),[result.outputFile!],{...cwd,timeout:18000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout).toBe('真|2|真|真|真|真|真|2|真|58|58')
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },60000)
}
