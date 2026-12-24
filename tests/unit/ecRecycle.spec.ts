import { expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { adaptLocalInfo } from '../../src/main/ecLocalInfo'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler','zig','zig.exe')

// Real Shell use is limited to SHQueryRecycleBinW. Exercise the row encoder
// and the generated decoder against artificial entries only.
const fixture=String.raw`#include "ec-recycle.hpp"
extern "C" __declspec(dllexport) int WINAPI CheckCount(int n){
    SHQUERYRBINFO info{};
    info.cbSize=sizeof(info);
    return SUCCEEDED(SHQueryRecycleBinW(nullptr,&info))&&info.i64NumItems==n;
}
extern "C" __declspec(dllexport) int WINAPI Sample(int index){
    static const auto data=[](){
        ycbridge::Bytes rows;
        SYSTEMTIME when{2024,3,0,14,12,0,0,0};
        FILETIME time{};
        SystemTimeToFileTime(&when,&time);
        yc_recycle::append(rows,L"D:\\Fixture\\$Item1",L"D:\\Fixture",L"样例.txt",time);
        yc_recycle::append(rows,L"D:\\Fixture\\$Item2",L"",L"Folder",FILETIME{});
        return rows;
    }();
    if(index<=0)return int(data.size());
    return size_t(index)<=data.size()?data[index-1]:0;
}`

const decode=adaptLocalInfo(`.子程序 解码测试, 整数型
.参数 回收站中的文件信息, 精易_回收站中的文件信息, 可空 数组
`,'','系统_遍历取回收站中的文件').replace('__ycRecycleRows ()','样例数据 ()').replace('__ycRecycleCount ()','-1')
const program=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 列表, 精易_回收站中的文件信息, , "0"
.如果真 (解码测试 () != -1)
返回 ()
.如果真结束
标准输出 (, 核对数量 (系统_遍历取回收站中的文件 ()) != 0)
标准输出 (, “|”, 解码测试 (列表) = 2, “|”, 取数组成员数 (列表) = 2)
标准输出 (, “|”, 列表[1].当前的路径 = “D:\Fixture\$Item1”, “|”, 列表[1].原路径 = “D:\Fixture\样例.txt”, “|”, 取年份 (列表[1].删除时间) = 2024)
标准输出 (, “|”, 列表[2].原路径 = “Folder”, “|”, 解码测试 (列表) = 2)
.子程序 样例数据, 字节集
.局部变量 数据, 字节集
.局部变量 索引, 整数型
数据 = 取空白字节集 (样例字节 (0))
.计次循环首 (取字节集长度 (数据), 索引)
数据[索引] = 样例字节 (索引)
.计次循环尾 ()
返回 (数据)
${decode}`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))(arch+' 精易成品模块只核对回收站数量，使用人工构造的记录验证字段',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-recycle-'))
    const suffix=arch==='x86'?'@4':''
    try{
      const cwd={cwd:projectDir,windowsHide:true}
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|测试.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'测试.ell'),`.版本 2
.DLL命令 核对数量, 整数型, fixture.dll, CheckCount${suffix}
.参数 数量, 整数型
.DLL命令 样例字节, 整数型, fixture.dll, Sample${suffix}
.参数 索引, 整数型
`)
      writeFileSync(join(projectDir,'主.eyc'),program)
      writeFileSync(join(projectDir,'fixture.cpp'),fixture)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      execFileSync(zig,['c++','-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-shared','-I',resolve('scripts/native'),'fixture.cpp','-lshell32','-loleaut32','-o',join(dirname(result.outputFile!),'fixture.dll')],cwd)
      const child=spawnSync(result.outputFile!,[],{...cwd,timeout:15000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout.split('|')).toEqual(Array(8).fill('真'))
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },60000)
}
