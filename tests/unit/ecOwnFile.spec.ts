import { expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler','zig','zig.exe')

// Create only a new file under the fresh project directory. Start with
// metadata/delete rights but no data access. The null SID is not a user:
// its marker ACE makes wholesale replacement of the DACL detectable.
const fixture=String.raw`#include <windows.h>
#include <aclapi.h>
#define BASE (DELETE|READ_CONTROL|WRITE_DAC|SYNCHRONIZE|FILE_READ_ATTRIBUTES|FILE_WRITE_ATTRIBUTES)
#define NAME L"TEST_FILE"
#define LINK L"TEST_LINK"
static int created;
static unsigned char tokenInfo[2048],marker[SECURITY_MAX_SID_SIZE];
static PSID user;
__declspec(dllexport) int WINAPI Prepare(void){
    HANDLE token;
    DWORD len=sizeof(marker);
    if(created||!CreateWellKnownSid(WinNullSid,NULL,marker,&len)||
       !OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token))return 0;
    int ok=GetTokenInformation(token,TokenUser,tokenInfo,sizeof(tokenInfo),&len);
    CloseHandle(token);
    if(!ok)return 0;
    user=((TOKEN_USER*)tokenInfo)->User.Sid;
    SECURITY_DESCRIPTOR desc;
    unsigned char buffer[1024];
    PACL acl=(PACL)buffer;
    if(!InitializeAcl(acl,sizeof(buffer),ACL_REVISION)||
       !AddAccessAllowedAce(acl,ACL_REVISION,BASE,user)||
       !AddAccessAllowedAce(acl,ACL_REVISION,FILE_READ_ATTRIBUTES,marker)||
       !InitializeSecurityDescriptor(&desc,SECURITY_DESCRIPTOR_REVISION)||
       !SetSecurityDescriptorOwner(&desc,user,FALSE)||
       !SetSecurityDescriptorDacl(&desc,TRUE,acl,FALSE)||
       !SetSecurityDescriptorControl(&desc,SE_DACL_PROTECTED,SE_DACL_PROTECTED))return 0;
    SECURITY_ATTRIBUTES attrs={sizeof(attrs),&desc,FALSE};
    HANDLE h=CreateFileW(NAME,READ_CONTROL,0,&attrs,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,NULL);
    if(h==INVALID_HANDLE_VALUE)return 0;
    CloseHandle(h);
    created=1;
    return 1;
}
static int accessData(int write){
    HANDLE h=CreateFileW(NAME,(write?FILE_WRITE_DATA:FILE_READ_DATA)|SYNCHRONIZE,0,NULL,OPEN_EXISTING,0,NULL);
    if(h==INVALID_HANDLE_VALUE)return GetLastError()==ERROR_ACCESS_DENIED?0:-1;
    DWORD n=0;char c='x';
    int ok=write?WriteFile(h,&c,1,&n,NULL)&&n==1:ReadFile(h,&c,1,&n,NULL);
    CloseHandle(h);
    return ok?1:-1;
}
__declspec(dllexport) int WINAPI Verify(int mode){
    if(!created)return 0;
    if(mode==4)return CreateHardLinkW(LINK,NAME,NULL);
    if(mode==5)return DeleteFileW(LINK);
    if(accessData(0)!=!!(mode&1)||accessData(1)!=!!(mode&2))return 0;
    HANDLE f=CreateFileW(NAME,READ_CONTROL,0,NULL,OPEN_EXISTING,0,NULL);
    if(f==INVALID_HANDLE_VALUE)return 0;
    PSECURITY_DESCRIPTOR desc=NULL;
    PSID owner=NULL;
    PACL acl=NULL;
    DWORD revision;
    SECURITY_DESCRIPTOR_CONTROL control;
    ACCESS_ALLOWED_ACE *a=NULL,*b=NULL;
    int ok=GetSecurityInfo(f,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION|DACL_SECURITY_INFORMATION,
        &owner,NULL,&acl,NULL,&desc)==ERROR_SUCCESS&&EqualSid(owner,user)&&acl&&acl->AceCount==2&&
        GetSecurityDescriptorControl(desc,&control,&revision)&&(control&SE_DACL_PROTECTED)&&
        GetAce(acl,0,(void**)&a)&&EqualSid(&a->SidStart,user)&&a->Mask==(BASE|mode)&&
        GetAce(acl,1,(void**)&b)&&EqualSid(&b->SidStart,marker)&&b->Mask==FILE_READ_ATTRIBUTES;
    if(desc)LocalFree(desc);
    CloseHandle(f);
    return ok;
}`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))(arch+' 精易成品模块只修改本人新建文件的数据权限，保留其他 ACE',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-file-access-'))
    const symbols=arch==='x86'?['Prepare@0','Verify@4']:['Prepare','Verify']
    const body=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 路径, 文本型
.局部变量 账户, 文本型
.如果真 (测试准备 () = 0)
返回 ()
.如果真结束
路径 = “${join(projectDir,'acl-test.txt')}”
账户 = 进程_取用户名 (本程序ID ())
标准输出 (, 测试核对 (0) != 0)
标准输出 (, “|”, 文件_修改访问权限 (路径, 账户, 1, 2), “|”, 测试核对 (1) != 0)
标准输出 (, “|”, 文件_修改访问权限W (编码_Ansi到Unicode (路径, ), 编码_Ansi到Unicode (账户, ), 2, 2), “|”, 测试核对 (2) != 0)
标准输出 (, “|”, 文件_修改访问权限 (路径, 账户, 3, 2), “|”, 测试核对 (3) != 0)
标准输出 (, “|”, 取反 (文件_修改访问权限 (路径, 账户 + “_not_self”, 1, 2)))
标准输出 (, “|”, 取反 (文件_修改访问权限 (路径, “”, 1, 2)), “|”, 取反 (文件_修改访问权限 (路径, 账户, 4, 2)))
标准输出 (, “|”, 取反 (文件_修改访问权限 (路径, 账户, 1, 3)), “|”, 测试核对 (3) != 0)
标准输出 (, “|”, 测试核对 (4) != 0, “|”, 取反 (文件_修改访问权限 (路径, 账户, 1, 2)), “|”, 测试核对 (5) != 0, “|”, 测试核对 (3) != 0)`
    try{
      const cwd={cwd:projectDir,windowsHide:true}
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|测试.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'测试.ell'),`.版本 2
.DLL命令 本程序ID, 整数型, kernel32.dll, GetCurrentProcessId
.DLL命令 测试准备, 整数型, fixture.dll, ${symbols[0]}
.DLL命令 测试核对, 整数型, fixture.dll, ${symbols[1]}
.参数 模式, 整数型
`)
      writeFileSync(join(projectDir,'主.eyc'),body)
      writeFileSync(join(projectDir,'fixture.c'),fixture
        .replace('"TEST_FILE"',JSON.stringify(join(projectDir,'acl-test.txt')))
        .replace('"TEST_LINK"',JSON.stringify(join(projectDir,'acl-link.txt'))))
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      execFileSync(zig,['cc','-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-shared','fixture.c','-ladvapi32','-o',join(dirname(result.outputFile!),'fixture.dll')],cwd)
      const child=spawnSync(result.outputFile!,[],{...cwd,timeout:10000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout.split('|')).toEqual(Array(16).fill('真'))
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },45000)
}
