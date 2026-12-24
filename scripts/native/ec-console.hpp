#pragma once
#include "ec-local-app.hpp"

namespace yc_console {
using yc_local_app::Handle;
struct Attributes {
    LPPROC_THREAD_ATTRIBUTE_LIST value=nullptr;
    ~Attributes(){if(value)DeleteProcThreadAttributeList(value);}
};
// Only use an explicit local executable, just as for 进程_创建. No shell,
// search path, profile, elevation, hidden window, or inherited IDE handles.
inline Handle open(const Text& command,Handle& read){
    if(command.empty()||command.find(L'\0')!=Text::npos)return {};
    auto quoted=command.front()==L'"';
    auto end=command.find_first_of(quoted?L"\"":L" \t",quoted?1:0);
    if(quoted&&end==Text::npos)return {};
    Text path=command.substr(quoted?1:0,end-(quoted?1:0)),args;
    if(end!=Text::npos){
        if(quoted)++end;
        if(end<command.size()&&command[end]!=L' '&&command[end]!=L'\t')return {};
        auto start=command.find_first_not_of(L" \t",end);
        if(start!=Text::npos)args=command.substr(start);
    }
    SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
    HANDLE r=nullptr,w=nullptr;
    if(!CreatePipe(&r,&w,&sa,0))return {};
    read.reset(r);
    Handle write(w);
    if(!SetHandleInformation(r,HANDLE_FLAG_INHERIT,0))return {};
    auto in=CreateFileW(L"NUL",GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,nullptr);
    if(in==INVALID_HANDLE_VALUE)return {};
    Handle input(in);
    HANDLE allowed[]={in,w};
    SIZE_T size=0;
    InitializeProcThreadAttributeList(nullptr,1,0,&size);
    if(!size)return {};
    Bytes storage(size);
    auto data=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
    if(!InitializeProcThreadAttributeList(data,1,0,&size))return {};
    Attributes attr{data};
    if(!UpdateProcThreadAttribute(data,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,allowed,sizeof(allowed),nullptr,nullptr))return {};
    STARTUPINFOEXW si{};
    si.StartupInfo.cb=sizeof(si);
    si.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput=in;
    si.StartupInfo.hStdOutput=si.StartupInfo.hStdError=w;
    si.lpAttributeList=data;
    Text resolved;
    auto pi=yc_local_app::launch(path,args,L"",0,resolved,&si);
    if(!pi.hProcess)return {};
    CloseHandle(pi.hThread);
    return Handle(pi.hProcess);
}
inline Text decode(const Bytes& data){
    if(data.empty())return {};
    auto p=reinterpret_cast<const char*>(data.data());
    int n=int(data.size());
    auto cp=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,p,n,nullptr,0)?CP_UTF8:936;
    if(cp==CP_UTF8&&n>=3&&data[0]==239&&data[1]==187&&data[2]==191){p+=3;n-=3;}
    Text text(MultiByteToWideChar(cp,0,p,n,nullptr,0),0);
    if(!text.empty())MultiByteToWideChar(cp,0,p,n,text.data(),int(text.size()));
    return text;
}
inline Word run(Frame& f,bool binary){
    Text command;
    if(binary){
        if(!yc_local_app::utf16(bytes(f.raw(0)),command))return f.bin({});
    }else command=wide((void*)f.raw(0));
    bool unicode=binary&&f.raw(1)!=0;
    HWND owner=HWND(f.raw(2));
    auto callback=f.raw(3);
    Handle read;
    auto child=open(command,read);
    Bytes data;
    size_t start=0;
    auto deliver=[&](size_t end){
        if(!callback||start==end)return false;
        if(owner&&GetWindowThreadProcessId(owner,nullptr)!=GetCurrentThreadId())return true;
        auto value=f.text(decode(Bytes(data.begin()+start,data.begin()+end)));
        start=end;
        return (sizeof(void*)==4||owner
            ?reinterpret_cast<int(*)(HWND,Word)>(callback)(owner,value)
            :reinterpret_cast<int(*)(Word)>(callback)(value))!=0;
    };
    if(child){
        for(;;){
            DWORD available=0;
            if(!PeekNamedPipe(read.get(),nullptr,0,nullptr,&available,nullptr))break;
            if(available){
                BYTE buffer[8192];
                DWORD count=0;
                if(!ReadFile(read.get(),buffer,std::min<DWORD>(available,sizeof(buffer)),&count,nullptr)||!count)break;
                if(data.size()+count>32*1024*1024)return binary?f.bin({}):f.text(L"");
                data.insert(data.end(),buffer,buffer+count);
                if(callback)for(size_t i=data.size()-count;i<data.size();i++){
                    if(data[i]=='\n'&&deliver(i+1))return binary?f.bin({}):f.text(L"");
                }
            }else if(WaitForSingleObject(child.get(),10)==WAIT_OBJECT_0){
                if(!PeekNamedPipe(read.get(),nullptr,0,nullptr,&available,nullptr)||!available)break;
            }
        }
        if(WaitForSingleObject(child.get(),0)==WAIT_TIMEOUT){
            read.reset();
            WaitForSingleObject(child.get(),INFINITE);
        }
        if(!data.empty()&&deliver(data.size()))data.clear();
    }
    if(!binary)return f.text(decode(data));
    if(!unicode)return f.bin(data);
    auto text=decode(data);
    Bytes bytesOut(text.empty()?0:(text.size()+1)*2);
    if(!text.empty())memcpy(bytesOut.data(),text.data(),bytesOut.size());
    return f.bin(bytesOut);
}
}
