import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { preparePrivateStation } from './privateStation'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler/zig/zig.exe')

// Elevated shells can assign the Administrators group as the default owner.
// Explicitly use the current SID only for two newly created test files.
const createFiles=String.raw`#include <windows.h>
int main(void){
    HANDLE token;
    DWORD size;
    unsigned char info[2048];
    if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token))return 1;
    BOOL ok=GetTokenInformation(token,TokenUser,info,sizeof(info),&size);
    CloseHandle(token);
    SECURITY_DESCRIPTOR desc;
    if(!ok||!InitializeSecurityDescriptor(&desc,SECURITY_DESCRIPTOR_REVISION)||
       !SetSecurityDescriptorOwner(&desc,((TOKEN_USER*)info)->User.Sid,FALSE))return 2;
    SECURITY_ATTRIBUTES attrs={sizeof(attrs),&desc,FALSE};
    const wchar_t* names[]={L"test-one.txt",L"test-two.txt"};
    for(int i=0;i<2;i++){
        HANDLE f=CreateFileW(names[i],GENERIC_WRITE,0,&attrs,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,NULL);
        if(f==INVALID_HANDLE_VALUE)return 3;
        CloseHandle(f);
    }
    return 0;
}`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))(arch+' 精易 EC 私有窗口站枚举文件菜单并复制',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-menu-'))
    const first=join(projectDir,'test-one.txt')
    const second=join(projectDir,'test-two.txt')
    try{
      const cwd={cwd:projectDir,windowsHide:true}
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      preparePrivateStation(projectDir,arch)
      writeFileSync(join(projectDir,'files.c'),createFiles)
      execFileSync(zig,['cc','files.c','-ladvapi32','-o','files.exe'],cwd)
      execFileSync(join(projectDir,'files.exe'),[],cwd)
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|test.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'test.ell'),'.版本 2\n.DLL命令 独立站, 整数型, guard.dll, '+(arch==='x86'?'TestStation@0':'TestStation')+'\n')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 文件, 文本型, , "0"
.局部变量 剪切, 逻辑型
.如果真 (独立站 () = 0)
    返回 ()
.如果真结束
标准输出 (, 系统_遍历右键菜单并执行 (“${first}”, “复制”), “|”, 剪辑板_取文件 (文件, 剪切), “|”, 剪切, 文件[1] = “${first}”)
标准输出 (, “|”, 系统_遍历右键菜单并执行 (“${second}”, “other”), 系统_遍历右键菜单并执行 (“${projectDir}”, “copy”))
标准输出 (, 系统_遍历右键菜单并执行W ({1}, 编码_Ansi到Unicode (“copy”, 真)), “|”, 剪辑板_取文件 (文件, 剪切), 文件[1] = “${first}”)
标准输出 (, “|”, 系统_遍历右键菜单并执行W (编码_Ansi到Unicode (“${second}”, 真), 编码_Ansi到Unicode (“Copy”, 真)))
标准输出 (, “|”, 剪辑板_取文件 (文件, 剪切), 剪切, 文件[1] = “${second}”)`)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(join(projectDir,'run.exe'),[result.outputFile!],{...cwd,timeout:18000,encoding:'utf8'})
      expect(run.status,run.stderr+' '+run.stdout).toBe(0)
      expect(run.stdout).toBe('真|1|假真|假假假|1真|真|1假真')
      expect(readFileSync(first).length).toBe(0)
      expect(readFileSync(second).length).toBe(0)
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },60000)
}
