#pragma once
#include <psapi.h>
#include "ec-system.hpp"

namespace yc_process_stats {
// The compatibility layer is deliberately scoped to the calling process.
// No external process handles or per-page working-set records are needed.
inline bool current(int id){
    return id && DWORD(id)==GetCurrentProcessId();
}
inline Bytes version(int id){
    if(id&&!current(id))return {};
    OSVERSIONINFOEXW info{};
    if(!yc_ec::windowsVersion(info))return {};
    DWORD values[]={info.dwMajorVersion,info.dwMinorVersion,info.dwBuildNumber};
    Bytes data(sizeof(values));
    memcpy(data.data(),values,sizeof(values));
    return data;
}
inline long long workingSet(int id,bool privateOnly){
    if(!current(id))return 0;
    auto query=reinterpret_cast<BOOL(WINAPI*)(HANDLE,PPROCESS_MEMORY_COUNTERS,DWORD)>(
        GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"K32GetProcessMemoryInfo"));
    if(!query)return 0;
    // The bundled Windows headers predate PROCESS_MEMORY_COUNTERS_EX2.
    // PrivateUsage (commit) is not the private resident working set.
    struct Counters {
        PROCESS_MEMORY_COUNTERS_EX base;
        SIZE_T privateWorkingSetSize;
        ULONG64 sharedCommitUsage;
    } data{};
    auto info=reinterpret_cast<PPROCESS_MEMORY_COUNTERS>(&data);
    DWORD length=privateOnly?sizeof(data):sizeof(PROCESS_MEMORY_COUNTERS);
    if(!query(GetCurrentProcess(),info,length))return 0;
    return privateOnly?data.privateWorkingSetSize:data.base.WorkingSetSize;
}
} // namespace yc_process_stats

// Longs are reference-counted boxes, not unboxed machine words. Serialize
// the slot's full read/replace operation, preserving other aliases to the old
// box and the result's independent lifetime on both architectures.
inline Word ycAtomicAdd64(Frame& f){
    static SRWLOCK lock=SRWLOCK_INIT;
    struct Unlock {
        SRWLOCK* lock;
        ~Unlock(){ReleaseSRWLockExclusive(lock);}
    };
    if(!f.raw(0))return f.numeric(0LL);
    AcquireSRWLockExclusive(&lock);
    Unlock guard{&lock};
    Word old;
    memcpy(&old,reinterpret_cast<const void*>(f.raw(0)),sizeof(old));
    auto sum=f.number<uint64_t>(old)+f.number<uint64_t>(f.raw(1));
    f.wideOut(0,sum);
    return f.numeric(sum);
}
