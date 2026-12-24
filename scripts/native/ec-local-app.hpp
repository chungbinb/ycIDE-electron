#pragma once
#include <mutex>
#include "ec-local-file.hpp"

namespace yc_local_app {
using namespace ycbridge;
struct Close {
    void operator()(HANDLE h)const{CloseHandle(h);}
};
using Handle=std::unique_ptr<void,Close>;
inline Handle waitHandle(HANDLE h){
    HANDLE copy=nullptr;
    DuplicateHandle(GetCurrentProcess(),h,GetCurrentProcess(),&copy,SYNCHRONIZE,FALSE,0);
    return Handle(copy);
}

// The path lookup has no way to open a supplied PID. A wait-only handle
// keeps the ID associated with the exact child until that child exits.
struct Child {DWORD id;Handle wait;Text path;};
struct Children {
    std::mutex mutex;
    std::vector<Child> entries;
    template<typename F> void visit(F action){
        std::lock_guard<std::mutex> guard(mutex);
        entries.erase(std::remove_if(entries.begin(),entries.end(),[](const Child& c){
            return WaitForSingleObject(c.wait.get(),0)!=WAIT_TIMEOUT;
        }),entries.end());
        action(entries);
    }
};
inline Children& children(){
    static Children registry;
    return registry;
}
inline Text pathOf(DWORD pid){
    if(!pid)return {};
    if(pid!=GetCurrentProcessId()){
        Text path;
        children().visit([&](const auto& rows){
            for(auto& row:rows)if(row.id==pid){path=row.path;break;}
        });
        return path;
    }
    Text path(32768,0);
    auto length=GetModuleFileNameW(nullptr,path.data(),DWORD(path.size()));
    if(!length||length>=path.size())return {};
    path.resize(length);
    return path;
}
inline Text absolute(Text path){
    if(path.size()<3||path.size()>32760)return {};
    std::replace(path.begin(),path.end(),L'/',L'\\');
    if(!((path[0]>=L'A'&&path[0]<=L'Z')||(path[0]>=L'a'&&path[0]<=L'z'))||
       path[1]!=L':'||path[2]!=L'\\')return {};
    while(path.size()>3&&path.back()==L'\\')path.pop_back();
    if(path.size()>3&&!yc_local_file::relative(path.substr(3)))return {};
    return yc_local_file::localPath(path);
}
inline bool application(const Text& path){
    if(path.size()<=4||_wcsicmp(path.c_str()+path.size()-4,L".exe"))return false;
    auto name=path.substr(path.rfind(L'\\')+1);
    for(auto host:{L"cmd.exe",L"powershell.exe",L"powershell_ise.exe",L"pwsh.exe",L"wscript.exe",L"cscript.exe",
                   L"mshta.exe",L"rundll32.exe",L"regsvr32.exe",L"runas.exe",L"wsl.exe",L"bash.exe",L"sh.exe",
                   L"wt.exe",L"conhost.exe",L"explorer.exe"})
        if(!_wcsicmp(name.c_str(),host))return false;
    return true;
}
struct Result {
    DWORD process=0,thread=0,pid=0,tid=0;
    Bytes bytes()const{
        Bytes out(sizeof(*this));
        memcpy(out.data(),this,sizeof(*this));
        return out;
    }
};
static_assert(sizeof(Result)==16);
inline PROCESS_INFORMATION launch(const Text& input,const Text& args,const Text& directory,int mode,Text& path,STARTUPINFOEXW* stream=nullptr){
    if(mode!=0&&mode!=2&&mode!=4&&mode!=5)return {};
    path=absolute(input);
    if(path.empty()||!application(path)||args.size()>32766||args.find(L'\0')!=Text::npos||
       args.find_first_of(L"\r\n")!=Text::npos||args.find(L"\\\\")!=Text::npos||args.find(L"//")!=Text::npos)return {};
    auto parent=path.substr(0,path.rfind(L'\\'));
    if(parent.size()==2)parent+=L'\\';
    auto cwd=directory.empty()?parent:absolute(directory);
    yc_local_file::Paths folders;
    if(cwd.empty()||!folders.folder(parent,false)||!folders.folder(cwd,false))return {};
    yc_local_file::File file{CreateFileW(path.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ,nullptr,
        OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    BY_HANDLE_FILE_INFORMATION attrs{};
    if(file.h==INVALID_HANDLE_VALUE||!GetFileInformationByHandle(file.h,&attrs)||
       (attrs.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))return {};
    Text longPath(32768,0);
    auto n=GetLongPathNameW(path.c_str(),longPath.data(),DWORD(longPath.size()));
    if(!n||n>=longPath.size())return {};
    longPath.resize(n);
    if(!application(longPath))return {};
    // Pass a verified absolute executable separately from its argument text.
    // There is no shell, path search, inherited handle or alternate token.
    Text command=L"\""+path+L"\"";
    if(!args.empty())command+=L" "+args;
    if(command.size()>32766)return {};
    STARTUPINFOW si{};
    si.cb=sizeof(si);
    si.dwFlags=STARTF_USESHOWWINDOW;
    si.wShowWindow=mode==4?SW_SHOWMAXIMIZED:mode==5?SW_SHOWNOACTIVATE:SW_SHOWNORMAL;
    PROCESS_INFORMATION pi{};
    // A console reader may inherit only its two explicit stdio handles.
    auto info=stream?&stream->StartupInfo:&si;
    if(!CreateProcessW(path.c_str(),command.data(),nullptr,nullptr,stream!=nullptr,
                      stream?EXTENDED_STARTUPINFO_PRESENT:0,nullptr,cwd.c_str(),info,&pi))return {};
    return pi;
}
inline Result start(const Text& input,const Text& args,const Text& directory,bool wait,int mode,bool out,bool idle){
    Text path;
    auto pi=launch(input,args,directory,mode,path);
    if(!pi.hProcess)return {};
    Handle process(pi.hProcess),thread(pi.hThread);
    Result result{0,0,pi.dwProcessId,pi.dwThreadId};
    if(out){
        auto p=waitHandle(process.get()),t=waitHandle(thread.get());
        if(p&&t){
            result.process=DWORD(UINT_PTR(p.release()));
            result.thread=DWORD(UINT_PTR(t.release()));
        }
    }
    auto track=waitHandle(process.get());
    if(track)children().visit([&](auto& rows){rows.push_back({result.pid,std::move(track),path});});
    if(wait){
        WaitForSingleObject(process.get(),INFINITE);
        children().visit([](const auto&){});
    }else if(idle)WaitForInputIdle(process.get(),1000);
    return result;
}
inline bool utf16(const Bytes& bytes,Text& text){
    if(bytes.size()%2||bytes.size()>65534)return false;
    text.resize(bytes.size()/2);
    if(!bytes.empty())memcpy(text.data(),bytes.data(),bytes.size());
    while(!text.empty()&&!text.back())text.pop_back();
    return text.find(L'\0')==Text::npos;
}
inline bool matches(const Text& path,const Text& name,bool sensitive){
    if(name.empty()||path.empty())return false;
    const auto base=path.rfind(L'\\');
    return CompareStringOrdinal(path.c_str()+(base==Text::npos?0:base+1),-1,name.c_str(),-1,!sensitive)==CSTR_EQUAL;
}
// Only the executable running this DLL and entries recorded by start() are
// candidates. Names are compared literally; no pattern or system lookup.
inline Bytes namedIds(const Bytes& input,bool sensitive){
    Text name;
    if(!utf16(input,name))return {0}; // malformed UTF-16, not a DWORD array
    Bytes result;
    auto append=[&](DWORD id){
        auto offset=result.size();
        result.resize(offset+sizeof(id));
        memcpy(result.data()+offset,&id,sizeof(id));
    };
    auto self=GetCurrentProcessId();
    if(matches(pathOf(self),name,sensitive))append(self);
    children().visit([&](const auto& rows){
        for(auto& row:rows)if(matches(row.path,name,sensitive))append(row.id);
    });
    return result;
}
inline DWORD childId(DWORD parent,const Bytes& input){
    if(parent!=GetCurrentProcessId())return 0;
    Text name;
    if(!utf16(input,name))return DWORD(-1);
    DWORD id=0;
    children().visit([&](const auto& rows){
        for(auto& row:rows)if(matches(row.path,name,false)){id=row.id;break;}
    });
    return id;
}
inline DWORD startWide(const Bytes& image,const Bytes& arguments,const Bytes& directory,bool wait,int mode){
    Text path,args,cwd;
    if(!utf16(image,path)||!utf16(arguments,args)||!utf16(directory,cwd))return 0;
    return start(path,args,cwd,wait,mode,false,true).pid;
}
}
