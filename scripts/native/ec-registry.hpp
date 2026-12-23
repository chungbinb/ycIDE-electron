#pragma once
#include <sstream>

namespace yc_registry {
inline Bytes status(LSTATUS error){
    Bytes b(sizeof(error));
    memcpy(b.data(),&error,sizeof(error));
    return b;
}
inline bool stringType(DWORD type){
    return type==REG_SZ||type==REG_EXPAND_SZ||type==REG_MULTI_SZ;
}

// Only a predefined local root is accepted. Use a short-lived, read-only key
// and query the native view on both architectures, also when called from WOW64.
inline Bytes entry(DWORD root,const Text& path,Text name,int index){
    if(root<0x80000000u||root>0x80000005u||root==0x80000004u||path.empty()||index< -1)
        return status(ERROR_INVALID_PARAMETER);
    yc_shell::Key key;
    LSTATUS error=RegOpenKeyExW(HKEY(INT_PTR(int(root))),path.c_str(),0,KEY_QUERY_VALUE|KEY_WOW64_64KEY,&key.h);
    if(error!=ERROR_SUCCESS)return status(error);
    if(index>=0){
        name.resize(16384);
        DWORD n=DWORD(name.size());
        error=RegEnumValueW(key.h,DWORD(index),name.data(),&n,nullptr,nullptr,nullptr,nullptr);
        if(error!=ERROR_SUCCESS)return status(error);
        name.resize(n);
    }
    DWORD type=0,length=0;
    error=RegQueryValueExW(key.h,name.c_str(),nullptr,&type,nullptr,&length);
    if(error!=ERROR_SUCCESS)return status(error);
    if(length>16*1024*1024)return status(ERROR_MORE_DATA);
    Bytes data(size_t(length)+2,0);
    error=RegQueryValueExW(key.h,name.c_str(),nullptr,&type,data.data(),&length);
    if(error!=ERROR_SUCCESS)return status(error);
    if(stringType(type)){
        if(length%2)return status(ERROR_INVALID_DATA);
        auto value=reinterpret_cast<const wchar_t*>(data.data());
        int chars=int(length/2);
        if(index<0&&chars&&value[chars-1]==0)--chars;
        int n=WideCharToMultiByte(936,0,value,chars,nullptr,0,nullptr,nullptr);
        if(chars&&!n)return status(ERROR_INVALID_DATA);
        Bytes ansi(n);
        if(n)WideCharToMultiByte(936,0,value,chars,reinterpret_cast<char*>(ansi.data()),n,nullptr,nullptr);
        data=std::move(ansi);
    }else data.resize(length);
    // The original read method puts the full subkey in 键名称. Enumeration
    // uses the value name. Keep actual binary and DWORD payloads intact.
    Bytes label=yc_ec::utf16(index<0?path:name);
    DWORD header[]={ERROR_SUCCESS,type,DWORD(label.size())};
    Bytes result(sizeof(header));
    memcpy(result.data(),header,sizeof(header));
    result.insert(result.end(),label.begin(),label.end());
    result.insert(result.end(),data.begin(),data.end());
    return result;
}

inline Text display(const Text& path,int expected,const Text& name){
    yc_shell::Key key;
    if(!key.open(0,path,KEY_WOW64_64KEY))return {};
    DWORD type=0;
    Bytes data=key.read(name,true,type);
    if(type!=DWORD(expected>0?expected:REG_SZ))return {};
    if(type==REG_SZ||type==REG_EXPAND_SZ||type==REG_LINK)return yc_ec::readWide(data);
    if(type==REG_MULTI_SZ&&data.size()%2==0){
        Text values(data.size()/2,0);
        if(!data.empty())memcpy(values.data(),data.data(),data.size());
        while(!values.empty()&&!values.back())values.pop_back();
        Text result;
        for(wchar_t c:values)if(c)result+=c;else result+=L"\\0";
        return result;
    }
    if((type==REG_DWORD&&data.size()==4)||(type==REG_QWORD&&data.size()==8)){
        uint64_t n=0;
        memcpy(&n,data.data(),data.size());
        std::wostringstream stream;
        stream<<L"0x"<<std::hex<<n;
        return stream.str();
    }
    if(type==REG_BINARY||type==REG_DWORD_BIG_ENDIAN){
        constexpr wchar_t hex[]=L"0123456789ABCDEF";
        Text result;
        for(auto c:data){result+=hex[c>>4];result+=hex[c&15];}
        return result;
    }
    return {};
}

// A local kernel key handle is distinct from an application pointer. Let
// Windows validate the handle, and copy only the bounded KEY_NAME_INFORMATION.
inline Bytes keyPath(int handle){
    if(handle<=0)return {};
    using Query=LONG (NTAPI*)(HANDLE,int,void*,ULONG,ULONG*);
    static auto query=reinterpret_cast<Query>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"),"NtQueryKey"));
    if(!query)return {};
    constexpr int keyNameInformation=3;
    ULONG n=0;
    HANDLE key=HANDLE(INT_PTR(handle));
    query(key,keyNameInformation,nullptr,0,&n);
    if(n<=sizeof(ULONG)||n>65536u+sizeof(ULONG))return {};
    Bytes info(n);
    if(query(key,keyNameInformation,info.data(),ULONG(info.size()),&n)<0||
       n<=sizeof(ULONG)||n>info.size())return {};
    ULONG bytes=0;
    memcpy(&bytes,info.data(),sizeof(bytes));
    if(bytes%2||bytes>n-sizeof(bytes))return {};
    Bytes result(size_t(bytes)+2,0);
    memcpy(result.data(),info.data()+sizeof(bytes),bytes);
    return result;
}
}
