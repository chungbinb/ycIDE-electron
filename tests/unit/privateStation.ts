import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Clipboard tests need their own window station. That station cannot show
// controls even to WindowFromPoint, so hit tests use a separate, never
// activated desktop. The child verifies the isolation before doing any work.
const launcher=String.raw`#include <windows.h>
#include <stdio.h>
int wmain(int argc,wchar_t** argv){
 if(argc!=2)return 1;
 wchar_t station[128],target[200];
 swprintf(station,128,L"ycTest%lu",GetCurrentProcessId());
#ifdef YC_PRIVATE_DESKTOP
 swprintf(target,200,L"%ls",station);
 HDESK desk=CreateDesktopW(target,NULL,NULL,0,GENERIC_ALL,0);
 if(!desk)return 3;
#else
 swprintf(target,200,L"%ls\\Test",station);
 HWINSTA old=GetProcessWindowStation();
 HWINSTA temp=CreateWindowStationW(station,0,WINSTA_ALL_ACCESS,0);
 if(!temp||!SetProcessWindowStation(temp))return 2;
 HDESK desk=CreateDesktopW(L"Test",NULL,NULL,0,GENERIC_ALL,0);
 if(!desk||!SetProcessWindowStation(old))return 3;
#endif
 STARTUPINFOW si={0};
 si.cb=sizeof(si);si.lpDesktop=target;
 PROCESS_INFORMATION pi={0};
 SetEnvironmentVariableW(L"YC_TEST_PRIVATE_STATION",station);
 if(!CreateProcessW(argv[1],NULL,NULL,NULL,TRUE,0,NULL,NULL,&si,&pi))return 4;
 if(WaitForSingleObject(pi.hProcess,12000)!=WAIT_OBJECT_0){TerminateProcess(pi.hProcess,8);return 5;}
 DWORD code=0;GetExitCodeProcess(pi.hProcess,&code);
 CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
 CloseDesktop(desk);
#ifndef YC_PRIVATE_DESKTOP
 CloseWindowStation(temp);
#endif
 return code;
}`
const guard=String.raw`#include <windows.h>
__declspec(dllexport) int WINAPI TestStation(void){
 wchar_t actual[200]={0},expected[200]={0};DWORD read=0;
 if(!GetEnvironmentVariableW(L"YC_TEST_PRIVATE_STATION",expected,199))return 0;
#ifdef YC_PRIVATE_DESKTOP
 HANDLE object=GetThreadDesktop(GetCurrentThreadId());
#else
 HANDLE object=GetProcessWindowStation();
#endif
 if(!GetUserObjectInformationW(object,UOI_NAME,actual,sizeof(actual),&read))return 0;
 return !wcsncmp(actual,L"ycTest",6)&&!wcscmp(actual,expected);
}`

export function preparePrivateStation(projectDir:string,arch:'x86'|'x64',mode:'station'|'desktop'='station'){
  const define=mode==='desktop'?['-DYC_PRIVATE_DESKTOP']:[]
  const zig=resolve('compiler','zig','zig.exe')
  const cwd={cwd:projectDir,windowsHide:true}
  writeFileSync(join(projectDir,'launcher.c'),launcher)
  writeFileSync(join(projectDir,'guard.c'),guard)
  execFileSync(zig,['cc','-target','x86_64-windows-gnu','-municode',...define,'launcher.c','-luser32','-o','run.exe'],cwd)
  execFileSync(zig,['cc','-target',arch==='x86'?'x86-windows-gnu':'x86_64-windows-gnu','-shared',...define,'guard.c','-luser32','-o','guard.dll'],cwd)
}
