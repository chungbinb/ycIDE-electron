#include "../include/yc_enetintercept.hpp"
#include <winsock2.h>
#include <ws2spi.h>
#include <windows.h>
#include <algorithm>
namespace ycnetdata {
bool Address::set(int a,int b,int c,int d,int p) {
    if (unsigned(a|b|c|d)>255 || unsigned(p)>65535) return false;
    family=2; port=p;
    ip[0]=a; ip[1]=b; ip[2]=c; ip[3]=d;
    return true;
}
bool Data::allocate(int n) {
    if (n<0) return false;
    try { Bytes(n,0).swap(bytes); return true; }
    catch (...) { return false; }
}
bool Data::assign(const Bytes& data) {
    try { Bytes(data).swap(bytes); return true; }
    catch (...) { return false; }
}
bool Data::fromText(const wchar_t* s) {
    if (!s || !*s) return allocate(0);
    int len=int(wcslen(s));
    int n=WideCharToMultiByte(CP_UTF8,0,s,len,nullptr,0,nullptr,nullptr);
    return n && allocate(n) && WideCharToMultiByte(CP_UTF8,0,s,len,(char*)bytes.data(),n,nullptr,nullptr)==n;
}
std::wstring Data::text() const {
    std::wstring result(bytes.size(),0);
    int n=MultiByteToWideChar(CP_UTF8,0,(const char*)bytes.data(),int(bytes.size()),result.data(),int(result.size()));
    result.resize(n);
    std::replace(result.begin(),result.end(),wchar_t(0),L' ');
    return result;
}
}

namespace ycnetdata {
Caller::Caller():pid(GetCurrentProcessId()),tid(GetCurrentThreadId()) {
    wchar_t path[32768];
    DWORD n=GetModuleFileNameW(nullptr,path,32768);
    if(n && n<32768) {
        name.assign(path,n);
        name.erase(0,name.find_last_of(L"\\/")+1);
    }
}
// 仅读取 Winsock 目录与文件属性，不加载、安装或修改提供者。
int providerVersion() {
    DWORD size=0;
    int error=0;
    WSCEnumProtocols(nullptr,nullptr,&size,&error);
    if(!size) return 0;
    std::vector<WSAPROTOCOL_INFOW> rows(size/sizeof(WSAPROTOCOL_INFOW)+1);
    int n=WSCEnumProtocols(nullptr,rows.data(),&size,&error);
    wchar_t sys[MAX_PATH];
    if(!GetSystemDirectoryW(sys,MAX_PATH)) return 0;
    int found=0;
    for(int i=0;i<n;i++) {
        wchar_t raw[MAX_PATH],path[MAX_PATH];
        int length=MAX_PATH;
        if(WSCGetProviderPath(&rows[i].ProviderId,raw,&length,&error)) continue;
        DWORD need=ExpandEnvironmentStringsW(raw,path,MAX_PATH);
        if(!need || need>MAX_PATH) continue;
        std::wstring file(path);
        auto pos=file.find_last_of(L"\\/");
        if(pos==file.npos || _wcsicmp(file.substr(0,pos).c_str(),sys)) continue;
        auto base=file.substr(pos+1);
        if(base.size()!=10 || _wcsnicmp(base.c_str(),L"ESPI",4) || _wcsicmp(base.c_str()+6,L".dll")) continue;
        if(!iswdigit(base[4]) || !iswdigit(base[5])) continue;
        DWORD attr=GetFileAttributesW(path);
        if(attr!=INVALID_FILE_ATTRIBUTES && !(attr&FILE_ATTRIBUTE_DIRECTORY))
            found=std::max(found,int((base[4]-48)*10+base[5]-48));
    }
    return found;
}
}
