#pragma once
#include <map>
#include <mutex>
#include "ec-local-file.hpp"
#include "ec-enumerate.hpp"

// A module number is a process-local label for a DLL path, never an HMODULE,
// load address or pointer. It supports equality tests and display only.
namespace yc_self_dll {
using namespace ycbridge;
inline DWORD label(const Text& path){
    static std::map<Text,DWORD,yc_local_file::OrdinalLess> labels;
    static std::mutex mutex;
    std::lock_guard<std::mutex> lock(mutex);
    auto existing=labels.find(path);
    if(existing!=labels.end())return existing->second;
    // Odd labels below the first usable memory page cannot alias a module.
    if(labels.size()>=32768)return 0;
    auto id=DWORD(labels.size()*2+1);
    labels.emplace(path,id);
    return id;
}
template<typename F> inline bool visit(DWORD pid,F accept){
    if(!pid||pid!=GetCurrentProcessId())return false;
    using List=BOOL(WINAPI*)(HANDLE,HMODULE*,DWORD,DWORD*);
    static auto list=reinterpret_cast<List>(GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"K32EnumProcessModules"));
    if(!list)return false;
    // Only the current-process pseudo-handle is used. Do not open or
    // inspect the PID supplied as an argument, including our own children.
    std::vector<HMODULE> modules(128);
    DWORD bytes=0;
    for(int tries=0;;++tries){
        auto capacity=DWORD(modules.size()*sizeof(HMODULE));
        if(!list(GetCurrentProcess(),modules.data(),capacity,&bytes)||bytes%sizeof(HMODULE))return false;
        if(bytes<=capacity)break;
        if(tries>=3||bytes/sizeof(HMODULE)>32768)return false;
        modules.resize(bytes/sizeof(HMODULE));
    }
    modules.resize(bytes/sizeof(HMODULE));
    auto exe=GetModuleHandleW(nullptr);
    std::vector<wchar_t> buffer(32768);
    for(auto module:modules){
        if(!module||module==exe)continue;
        auto n=GetModuleFileNameW(module,buffer.data(),DWORD(buffer.size()));
        if(n<=4||n>=buffer.size()||_wcsicmp(buffer.data()+n-4,L".dll"))continue;
        Text path(buffer.data(),n);
        auto id=label(path);
        if(!id||!accept(id,path))return false;
    }
    return true;
}
inline void append(Bytes& data,DWORD id){
    auto offset=data.size();
    data.resize(offset+sizeof(id));
    memcpy(data.data()+offset,&id,sizeof(id));
}
inline Bytes rows(DWORD pid,int bits){
    if(bits&&bits!=int(sizeof(void*)*8))return {};
    Bytes result;
    auto ok=visit(pid,[&](DWORD id,const Text& path){
        if(result.size()>size_t(INT_MAX)-sizeof(id))return false;
        append(result,id);
        return yc_enumerate::append(result,path);
    });
    return ok?result:Bytes{};
}
inline Bytes ids(DWORD pid){
    Bytes result;
    // Only this signature documents an omitted PID as the current program.
    auto ok=visit(pid?pid:GetCurrentProcessId(),[&](DWORD id,const Text&){
        append(result,id);
        return true;
    });
    return ok?result:Bytes{};
}
inline int lookup(DWORD pid,const Text& name){
    if(name.empty()||name.find(L'\0')!=Text::npos)return 0;
    DWORD id=0;
    visit(pid,[&](DWORD number,const Text& path){
        auto pos=path.find_last_of(L"\\/");
        auto base=path.c_str()+(pos==Text::npos?0:pos+1);
        if(CompareStringOrdinal(base,-1,name.c_str(),-1,TRUE)!=CSTR_EQUAL)return true;
        id=number;
        return false;
    });
    return int(id);
}
}
