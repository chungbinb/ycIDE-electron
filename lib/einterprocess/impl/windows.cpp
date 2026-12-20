#include "../include/yc_einterprocess.hpp"
#include <windows.h>
#include <map>
#include <mutex>
namespace ycipc {
struct State {
    HANDLE h=nullptr;
    unsigned char* view=nullptr;
    size_t length=0;
    ~State(){if(view)UnmapViewOfFile(view);if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
using Ptr=std::shared_ptr<State>;
static Ptr wrap(HANDLE h){
    if(!h||h==INVALID_HANDLE_VALUE)return {};
    auto s=std::make_shared<State>();s->h=h;return s;
}
static std::mutex lock;
static std::map<int,Ptr> pipes;
static int add(HANDLE h){
    auto s=wrap(h);if(!s)return 0;
    std::lock_guard<std::mutex> guard(lock);
    static unsigned id=0;
    do{id=id%2147483647+1;}while(pipes.count(id));
    pipes[id]=s;return id;
}
static Ptr get(int id){
    std::lock_guard<std::mutex> guard(lock);
    auto it=pipes.find(id);return it==pipes.end()?nullptr:it->second;
}
static Text path(Text name,Text folder=L"pipe",Text host=L"."){
    if(name.find(L"\\\\")==0)return name;
    if(host.empty())host=L".";
    return L"\\\\"+host+L"\\"+folder+L"\\"+name;
}
int pipe(Text n){
    return add(CreateNamedPipeW(path(n).c_str(),PIPE_ACCESS_DUPLEX,PIPE_TYPE_MESSAGE|PIPE_READMODE_MESSAGE|PIPE_WAIT,PIPE_UNLIMITED_INSTANCES,65536,65536,0,nullptr));
}
bool listen(int id){auto s=get(id);return s&&(ConnectNamedPipe(s->h,nullptr)||GetLastError()==ERROR_PIPE_CONNECTED);}
int connect(Text n,int timeout){
    auto p=path(n);
    if(!WaitNamedPipeW(p.c_str(),timeout))return 0;
    HANDLE h=CreateFileW(p.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,0,nullptr);
    DWORD mode=PIPE_READMODE_MESSAGE;
    if(h!=INVALID_HANDLE_VALUE)SetNamedPipeHandleState(h,&mode,nullptr,nullptr);
    return add(h);
}
bool receive(int id,Bytes& out){
    auto s=get(id);if(!s)return false;
    Bytes b;
    while(b.size()<67108864){
        auto offset=b.size();b.resize(offset+65536);DWORD n=0;
        BOOL ok=ReadFile(s->h,b.data()+offset,65536,&n,nullptr);
        if(!ok&&(GetLastError()!=ERROR_MORE_DATA||!n))return false;
        b.resize(offset+n);if(ok){out.swap(b);return true;}
    }
    return false;
}
int send(int id,const Bytes& b){
    auto s=get(id);DWORD n=0;
    return s&&b.size()<=67108864&&WriteFile(s->h,b.data(),DWORD(b.size()),&n,nullptr)?int(n):0;
}
void disconnect(int id){if(auto s=get(id))DisconnectNamedPipe(s->h);}
void close(int id){std::lock_guard<std::mutex> guard(lock);pipes.erase(id);}
bool Channel::server(Text name){
    close();s=wrap(CreateMailslotW(path(name,L"mailslot").c_str(),424,0,nullptr));return !!s;
}
bool Channel::client(Text host,Text name){
    close();s=wrap(CreateFileW(path(name,L"mailslot",host).c_str(),GENERIC_WRITE,FILE_SHARE_READ,nullptr,OPEN_EXISTING,0,nullptr));return !!s;
}
bool Channel::receive(Bytes& b){
    unsigned char data[424];DWORD n=0;
    if(!s||!ReadFile(s->h,data,sizeof data,&n,nullptr))return false;
    b.assign(data,data+n);return true;
}
bool Channel::send(const Bytes& b){
    DWORD n=0;return s&&b.size()<=424&&WriteFile(s->h,b.data(),DWORD(b.size()),&n,nullptr)&&n==b.size();
}
bool Channel::create(Text file,bool make,long long size,Text name){
    if(size<0)return false;
    close();
    Ptr f;
    if(!file.empty()){
        f=wrap(CreateFileW(file.c_str(),GENERIC_READ|GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,make?OPEN_ALWAYS:OPEN_EXISTING,0,nullptr));
        if(!f)return false;
    }
    s=wrap(CreateFileMappingW(f?f->h:INVALID_HANDLE_VALUE,nullptr,PAGE_READWRITE,DWORD(size>>32),DWORD(size),name.empty()?nullptr:name.c_str()));
    return !!s;
}
bool Channel::open(Text name){close();s=wrap(OpenFileMappingW(FILE_MAP_WRITE,FALSE,name.c_str()));return !!s;}
bool Channel::unmap(){
    if(!s||!s->view||!UnmapViewOfFile(s->view))return false;
    s->view=nullptr;s->length=0;return true;
}
bool Channel::map(long long start,int size){
    if(!s||start<0||size<0)return false;
    auto p=(unsigned char*)MapViewOfFile(s->h,FILE_MAP_WRITE,DWORD(start>>32),DWORD(start),size);
    if(!p)return false;
    MEMORY_BASIC_INFORMATION m{};
    if(!VirtualQuery(p,&m,sizeof m)){UnmapViewOfFile(p);return false;}
    unmap();s->view=p;s->length=size?size:m.RegionSize;return true;
}
bool Channel::read(long long pos,int n,Bytes& b){
    if(!s||!s->view||pos<0||n<0||uint64_t(pos)>s->length||size_t(n)>s->length-pos)return false;
    b.assign(s->view+pos,s->view+pos+n);return true;
}
bool Channel::write(long long pos,const Bytes& b){
    if(!s||!s->view||pos<0||uint64_t(pos)>s->length||b.size()>s->length-pos)return false;
    if(!b.empty())memcpy(s->view+pos,b.data(),b.size());return true;
}
}
