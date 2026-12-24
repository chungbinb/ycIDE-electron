import { expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler','zig','zig.exe')

// This GUI-subsystem fixture creates no windows and writes nothing. Only a
// correctly launched child with the expected arguments stays alive to wait on.
const helper=String.raw`#include <windows.h>
#include <wchar.h>
int WINAPI wWinMain(HINSTANCE app,HINSTANCE prev,LPWSTR args,int show){
    wchar_t folder[1024],exe[1024];
    if(show!=SW_SHOWNORMAL||!GetCurrentDirectoryW(1024,folder)||!GetModuleFileNameW(NULL,exe,1024))return 2;
    wchar_t* last=wcsrchr(exe,L'\\');
    if(!last)return 3;
    *last=0;
    if(_wcsicmp(exe,folder))return 4;
    if(wcscmp(args,L"plain")&&wcscmp(args,L"wait")&&wcscmp(args,L"wide"))return 5;
    Sleep(wcscmp(args,L"plain")?400:1200);
    return 0;
}`
const dll=`.版本 2
.DLL命令 测试本程序ID, 整数型, kernel32.dll, GetCurrentProcessId
.DLL命令 等待结束, 整数型, kernel32.dll, WaitForSingleObject
.参数 句柄, 整数型
.参数 时间, 整数型
.DLL命令 关闭, 逻辑型, kernel32.dll, CloseHandle
.参数 句柄, 整数型
.DLL命令 测试时刻, 整数型, kernel32.dll, GetTickCount
`
const body=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 程序, 文本型
.局部变量 路径, 字节集
.局部变量 结构, 精易_进程结构
.局部变量 编号, 整数型
.局部变量 开始, 整数型
.局部变量 子名, 字节集
.局部变量 本名, 文本型
.局部变量 另一个, 整数型
.局部变量 编号表, 整数型, , "0"
.局部变量 另一结构, 精易_进程结构
.局部变量 账户, 文本型
.局部变量 级别, 整数型
.局部变量 本机表, 精易_进程信息数组, , "0"
程序 = 取运行目录 () + “\示例 程序.exe”
路径 = 编码_Ansi到Unicode (程序, )
标准输出 (, 取文本长度 (进程_PID取路径 (测试本程序ID ())) > 3, “|”, 进程_PID取路径 (-1) = “”)
本名 = 进程_PID取路径 (测试本程序ID ())
本名 = 取文本右边 (本名, 取文本长度 (本名) - 倒找文本 (本名, “\”, , 假))
账户 = 进程_取用户名 (测试本程序ID ())
级别 = 进程_取执行权限级别 ()
标准输出 (, “|”, 账户 != “”, “|”, 级别 >= 0 且 级别 <= 3, “|”, 进程_取执行权限级别 (测试本程序ID ()) = 级别)
标准输出 (, “|”, 进程_是否有管理员特权 (测试本程序ID ()) = 进程_是否有管理员特权 (), “|”, 进程_取用户名 (0) = “”)
标准输出 (, “|”, 进程_按用户名枚举进程 (账户, 编号表) = 1, “|”, 编号表[1] = 测试本程序ID (), “|”, 进程_取系统进程列表 (本机表) = 1)
标准输出 (, “|”, 本机表[1].进程名称 = 本名, “|”, 本机表[1].进程标识符 = 测试本程序ID (), “|”, 本机表[1].父进程标识符 = 0)
子名 = 编码_Ansi到Unicode (“示例 程序.exe”, )
标准输出 (, “|”, 进程_取同名ID (本名, 编号表) = 1, “|”, 编号表[1] = 测试本程序ID ())
标准输出 (, “|”, 进程_取同名IDW (子名, 编号表) = 0, “|”, 取数组成员数 (编号表) = 0)
编号 = 进程_创建 (程序, “plain”, , 结构)
标准输出 (, “|”, 编号 > 0, “|”, 编号 = 结构.进程标识符, “|”, 结构.线程标识符 > 0, “|”, 进程_PID取路径 (编号) = 程序)
标准输出 (, “|”, 进程_取同名ID (“示例 程序.EXE”) = 1, “|”, 进程_取同名ID (“示例 程序.EXE”, , 真) = 0)
标准输出 (, “|”, 进程_取子进程ID (测试本程序ID (), “示例 程序.EXE”) = 编号, “|”, 进程_取子进程IDW (测试本程序ID (), 子名) = 编号)
标准输出 (, “|”, 进程_取子进程ID (编号, “示例 程序.exe”) = 0)
另一个 = 进程_创建 (程序, “plain”, , 另一结构)
标准输出 (, “|”, 另一个 > 0, “|”, 进程_取同名IDW (子名, 编号表, 真) = 2, “|”, 编号表[1] = 编号, “|”, 编号表[2] = 另一个)
标准输出 (, “|”, 进程_取ID数组 (“示例 程序.exe”, 编号表) = 2, “|”, 取数组成员数 (编号表) = 2)
标准输出 (, “|”, 进程_取用户名 (编号) = “”, “|”, 进程_取执行权限级别 (编号) = -1, “|”, 取反 (进程_是否有管理员特权 (编号)))
标准输出 (, “|”, 进程_按用户名枚举进程W (编码_Ansi到Unicode (账户, ), 编号表) = 3, “|”, 编号表[2] = 编号, “|”, 编号表[3] = 另一个)
标准输出 (, “|”, 进程_按用户名枚举进程 (“”, 编号表) = 0, “|”, 取数组成员数 (编号表) = 0)
标准输出 (, “|”, 进程_取系统进程列表 (本机表) = 3, “|”, 本机表[2].进程标识符 = 编号, “|”, 本机表[2].父进程标识符 = 测试本程序ID ())
标准输出 (, “|”, 本机表[2].进程名称 = “示例 程序.exe”, “|”, 本机表[3].进程标识符 = 另一个, “|”, 本机表[3].父进程标识符 = 测试本程序ID ())
标准输出 (, “|”, 等待结束 (结构.进程句柄, 3000) = 0, “|”, 等待结束 (结构.线程句柄, 1000) = 0, “|”, 进程_PID取路径 (编号) = “”)
标准输出 (, “|”, 关闭 (结构.进程句柄), “|”, 关闭 (结构.线程句柄))
标准输出 (, “|”, 等待结束 (另一结构.进程句柄, 3000) = 0, “|”, 关闭 (另一结构.进程句柄), “|”, 关闭 (另一结构.线程句柄))
标准输出 (, “|”, 进程_取同名IDW (子名, 编号表) = 0, “|”, 取数组成员数 (编号表) = 0, “|”, 进程_取子进程IDW (测试本程序ID (), 子名) = 0)
标准输出 (, “|”, 进程_取系统进程列表 (本机表) = 1, “|”, 进程_按用户名枚举进程 (账户, 编号表) = 1)
开始 = 测试时刻 ()
编号 = 进程_创建Ex (程序, “wait”, 真, 2, 取运行目录 (), 结构)
标准输出 (, “|”, 编号 > 0, “|”, 编号 = 结构.进程标识符, “|”, 测试时刻 () - 开始 >= 300, “|”, 等待结束 (结构.进程句柄, 0) = 0)
标准输出 (, “|”, 关闭 (结构.进程句柄), “|”, 关闭 (结构.线程句柄))
标准输出 (, “|”, 进程_创建Ex (程序, “wait”, 真) > 0)
开始 = 测试时刻 ()
编号 = 进程_创建W (路径, 编码_Ansi到Unicode (“wide”, ), 真, , )
标准输出 (, “|”, 编号 > 0, “|”, 测试时刻 () - 开始 >= 300)
标准输出 (, “|”, 进程_创建 (“示例 程序.exe”) = 0, “|”, 进程_创建 (程序, , “.”) = 0)
标准输出 (, “|”, 进程_创建Ex (程序, , , 1, , 结构) = 0, “|”, 结构.进程句柄 = 0, “|”, 结构.进程标识符 = 0)
标准输出 (, “|”, 进程_创建W (路径, , , 7) = 0, “|”, 进程_创建W (路径, , , , , 真) = 0)
标准输出 (, “|”, 进程_创建W (路径, , , , , , , 测试本程序ID ()) = 0, “|”, 进程_创建W (路径, , , , , , , , 真) = 0)`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))(arch+' 精易成品模块直接启动本地应用、等待及查询自身与子进程路径',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-local-app-'))
    try{
      const cwd={cwd:projectDir,windowsHide:true}
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|test.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'test.ell'),dll)
      writeFileSync(join(projectDir,'主.eyc'),body)
      writeFileSync(join(projectDir,'child.c'),helper)
      execFileSync(zig,['cc','-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-municode','-Wl,--subsystem,windows','child.c','-o','child.exe'],cwd)
      const fixture=readFileSync(join(projectDir,'child.exe'))
      expect(fixture.readUInt16LE(fixture.readUInt32LE(60)+24+68)).toBe(2)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      copyFileSync(join(projectDir,'child.exe'),join(dirname(result.outputFile!),'示例 程序.exe'))
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(result.outputFile!,[],{...cwd,timeout:15000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout.split('|')).toEqual(Array(77).fill('真'))
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },45000)
}
