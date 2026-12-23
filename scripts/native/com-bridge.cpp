#include "bridge.hpp"
#include <commctrl.h>
#include <initguid.h>
#include <mscoree.h>
#include <unordered_map>
#include <stdexcept>
using namespace ycbridge;
using namespace std;
namespace {
struct Ref {int id;};
struct Listener { HWND form;Word fn;int mode;Hooks hooks; };
unordered_map<uint64_t,Listener> listeners;
uint64_t key(int h,int id){return (uint64_t(unsigned(h))<<32)|unsigned(id);}
void deliver(const string&);
// A matching control lives in the EXE, on its own STA thread. Use the
// same request protocol as the WOW64 host, without replacing console handles.
struct LocalHost { Text exe; HANDLE rd,wr; };
DWORD WINAPI startLocal(void *parameter){
    unique_ptr<LocalHost> ctx(static_cast<LocalHost*>(parameter));
    ACTCTXW act{sizeof(act)};
    act.dwFlags=ACTCTX_FLAG_RESOURCE_NAME_VALID;
    act.lpSource=ctx->exe.c_str();act.lpResourceName=MAKEINTRESOURCEW(1);
    HANDLE manifest=CreateActCtxW(&act);
    ULONG_PTR cookie=0;
    bool activated=manifest!=INVALID_HANDLE_VALUE&&ActivateActCtx(manifest,&cookie);
    HRESULT com=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    using Bind=HRESULT(WINAPI*)(LPCWSTR,LPCWSTR,DWORD,REFCLSID,REFIID,LPVOID*);
    auto clr=LoadLibraryExW(L"mscoree.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    auto bind=clr?(Bind)GetProcAddress(clr,"CorBindToRuntimeEx"):nullptr;
    ICLRRuntimeHost *host=nullptr;
    DWORD result=1;
    if(activated&&SUCCEEDED(com)&&bind&&SUCCEEDED(bind(L"v4.0.30319",L"wks",0,CLSID_CLRRuntimeHost,IID_ICLRRuntimeHost,(void**)&host))){
        if(SUCCEEDED(host->Start())){
            Text handles=to_wstring((uintptr_t)ctx->rd)+L","+to_wstring((uintptr_t)ctx->wr);
            host->ExecuteInDefaultAppDomain(ctx->exe.c_str(),L"ComHost",L"RunLocal",handles.c_str(),&result);
        }
        host->Release();
    }
    if(SUCCEEDED(com))CoUninitialize();
    if(activated)DeactivateActCtx(0,cookie);
    if(manifest!=INVALID_HANDLE_VALUE)ReleaseActCtx(manifest);
    CloseHandle(ctx->rd);CloseHandle(ctx->wr);
    return result;
}
struct Client {
    HANDLE input=nullptr,output=nullptr,process=nullptr;
    unordered_map<HWND,int> controls;
    ~Client(){close();}
    void close(){
        for(auto h:{input,output,process})if(h)CloseHandle(h);
        input=output=process=nullptr;
    }
    void start(){
        if(process)return;
        wchar_t path[32768];
        DWORD n=GetModuleFileNameW(nullptr,path,32768);
        if(!n||n>=32768)throw "path";
        Text dir=Text(path,n);dir.resize(dir.find_last_of(L'\\')+1);
        Text exe=dir+L"yc-com-host.exe";
        SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
        HANDLE rd=nullptr,wr=nullptr;
        STARTUPINFOW si{};si.cb=sizeof(si);si.dwFlags=STARTF_USESTDHANDLES;
        PROCESS_INFORMATION pi{};
        bool ok=CreatePipe(&rd,&input,&sa,0)&&CreatePipe(&output,&wr,&sa,0)
            &&SetHandleInformation(input,HANDLE_FLAG_INHERIT,0)&&SetHandleInformation(output,HANDLE_FLAG_INHERIT,0);
        DWORD binary=0;
        const DWORD target=sizeof(void*)==8?SCS_64BIT_BINARY:SCS_32BIT_BINARY;
        if(ok&&GetBinaryTypeW(exe.c_str(),&binary)&&binary==target){
            SetHandleInformation(rd,HANDLE_FLAG_INHERIT,0);
            SetHandleInformation(wr,HANDLE_FLAG_INHERIT,0);
            auto ctx=new LocalHost{exe,rd,wr};
            process=CreateThread(nullptr,0,startLocal,ctx,0,nullptr);
            if(process)return;
            delete ctx;
            ok=false;
        }
        si.hStdInput=rd;si.hStdOutput=wr;si.hStdError=wr;
        Text command=L"\""+exe+L"\" --native";
        if(ok)ok=CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW,nullptr,dir.c_str(),&si,&pi);
        if(rd)CloseHandle(rd);if(wr)CloseHandle(wr);
        if(!ok){close();throw "cannot start yc-com-host";}
        process=pi.hProcess;CloseHandle(pi.hThread);
    }
    void write(const string& data){
        DWORD n=0;
        if(!WriteFile(input,data.data(),DWORD(data.size()),&n,nullptr)||n!=data.size())throw "host write failed";
    }
    string line(){
        string s;
        auto begin=GetTickCount64();
        for(;;){
            DWORD count=0;
            if(!PeekNamedPipe(output,nullptr,0,nullptr,&count,nullptr))throw "host exited";
            if(!count){
                // Dispatch synchronous messages during cross-process parenting and COM events.
                MSG msg;PeekMessageW(&msg,nullptr,0,0,PM_NOREMOVE|PM_QS_SENDMESSAGE);
                if(GetTickCount64()-begin<2){SwitchToThread();continue;}
                if(WaitForSingleObject(process,1)!=WAIT_TIMEOUT)throw "host exited";
                continue;
            }
            char ch;
            if(!ReadFile(output,&ch,1,&count,nullptr)||!count)throw "host read failed";
            if(ch=='\n')return s;
            if(ch!='\r')s+=ch;
            if(s.size()>16777216)throw "reply too large";
        }
    }
};
Client client;
void deliver(const string& s){
    int h,id,a=0,b=0,c=0,d=0;
    if(sscanf(s.c_str(),"e%d %d %d %d %d %d",&h,&id,&a,&b,&c,&d)<2)throw "invalid event";
    auto it=listeners.find(key(h,id));
    if(it!=listeners.end()&&IsWindow(it->second.form)){
        auto cb=it->second;
        Frame f{nullptr,&cb.hooks};
        switch(cb.mode){
        case 0:((void(*)(HWND))cb.fn)(cb.form);break;
        case 6:((void(*)(HWND,int))cb.fn)(cb.form,a);break;
        case 1:((void(*)(HWND,int*))cb.fn)(cb.form,&a);break;
        case 2:((void(*)(HWND,int,int,int,int))cb.fn)(cb.form,a,b,c,d);break;
        case 3:case 5:{
            Word arg=f.box(Ref{a});
            if(cb.mode==3)((void(*)(HWND,Word))cb.fn)(cb.form,arg);
            else ((void(*)(HWND,Word,int,int))cb.fn)(cb.form,arg,b,c);
            cb.hooks.release((void*)arg);break;
        }
        case 4:{
            Bytes bytes;
            for(size_t i=s.rfind(' ')+1;i+1<s.size();i+=2){
                char data[]={s[i],s[i+1],0};bytes.push_back((unsigned char)strtol(data,nullptr,16));
            }
            Word arg=f.bin(bytes);
            ((void(*)(HWND,Word))cb.fn)(cb.form,arg);
            cb.hooks.release((void*)arg);break;
        }
        }
    }
    client.write("{\"ack\":true}\n");
}
string quotedText(Word raw){
    string result="\"";
    const auto data=(const unsigned char*)raw;
    for(int i=0;i<size(data);i++){
        unsigned char c=data[i];
        if(c<32){char b[8];snprintf(b,sizeof b,"\\u%04x",c);result+=b;}
        else {if(c=='"'||c=='\\')result+='\\';result+=char(c);}
    }
    return result+'"';
}
LRESULT CALLBACK surface(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR child){
    if(m==WM_SIZE)SetWindowPos((HWND)child,nullptr,0,0,LOWORD(l),HIWORD(l),SWP_NOZORDER|SWP_NOACTIVATE|SWP_ASYNCWINDOWPOS);
    if(m==WM_TIMER&&w==0x5a73){
        DWORD available=0;
        while(PeekNamedPipe(client.output,nullptr,0,nullptr,&available,nullptr)&&available){
            try{deliver(client.line());}catch(...){break;}
        }
        return 0;
    }
    if(m==WM_NCDESTROY){KillTimer(h,0x5a73);for(auto it=listeners.begin();it!=listeners.end();)if(int(it->first>>32)==client.controls[h])it=listeners.erase(it);else ++it;client.controls.erase(h);RemoveWindowSubclass(h,surface,id);}
    return DefSubclassProc(h,m,w,l);
}
}
extern "C" __declspec(dllexport) void yc_register(HINSTANCE){}
extern "C" __declspec(dllexport) Word yc_invoke(int op,Arg* args,Hooks* hooks) noexcept {
    try{
        Frame f{args,hooks};
        client.start();
        if(op==-1){
            auto h=(HWND)f.raw(0);
            int id=args[0].tag==5?f.object<Ref>(0).id:client.controls.at(h);
            listeners[key(id,int(f.raw(3)))]={(HWND)f.raw(1),f.raw(2),int(f.raw(4)),*hooks};
            if(args[0].tag==8)SetTimer(h,0x5a73,20,nullptr);
            return 1;
        }
        const int argc=op&31;
        bool out=(op&0x1000000)!=0;
        string request="{\"native\":"+to_string(op)+",\"args\":[";
        for(int i=0;i<argc;i++){
            if(i)request+=',';
            if(out&&i==argc-1){request+="null";continue;}
            Word raw=f.raw(i);
            switch(args[i].tag){
            case 0:request+="null";break;
            case 1:request+=to_string(int(raw));break;
            case 2:request+=raw?"true":"false";break;
            case 3:request+=quotedText(raw);break;
            case 4:{
                request+="{\"bytes\":\"";
                const char* hex="0123456789ABCDEF";
                for(auto b:bytes(raw)){request+=hex[b>>4];request+=hex[b&15];}
                request+="\"}";break;
            }
            case 5:request+="{\"handle\":"+to_string(f.object<Ref>(i).id)+"}";break;
            case 6:request+=to_string(f.number<int64_t>(raw));break;
            case 7:{char buf[64];snprintf(buf,sizeof buf,"%.17g",f.number<double>(raw));request+=buf;break;}
            case 8:{
                auto it=client.controls.find((HWND)raw);
                if(it!=client.controls.end())request+="{\"handle\":"+to_string(it->second)+"}";
                else request+=to_string(int(raw));
                break;
            }
            default:throw "unsupported COM argument";
            }
        }
        client.write(request+"]}\n");
        auto reply=client.line();
        while(!reply.empty()&&reply.front()=='e'){deliver(reply);reply=client.line();}
        if(reply.empty())throw "missing COM response";
        const char* p=reply.c_str()+1;
        if(out){
            if(reply[0]=='n'){
                if(args[argc-1].tag==1||args[argc-1].tag==2)*(int*)f.raw(argc-1)=0;
                else {
                    auto dst=(Word*)f.raw(argc-1);
                    hooks->release((void*)*dst);
                    *dst=args[argc-1].tag==3?f.text(L""):f.numeric(0.0);
                }
                return 0;
            }
            if(reply[0]=='i'){*(int*)f.raw(argc-1)=atoi(p);return 1;}
            if(reply[0]=='s'||reply[0]=='r'){
                auto dst=(Word*)f.raw(argc-1);
                Word value;
                if(reply[0]=='r')value=f.numeric(strtod(p,nullptr));
                else{
                    Bytes data;
                    for(size_t i=1;i+1<reply.size();i+=2){char b[]={reply[i],reply[i+1],0};data.push_back((unsigned char)strtol(b,nullptr,16));}
                    value=f.bin(data);
                }
                hooks->release((void*)*dst);*dst=value;
                return 1;
            }
        }
        switch(reply[0]){
        case 'w':{
            HWND h=(HWND)f.raw(0);
            int id,child;
            if(sscanf(p,"%d %d",&id,&child)!=2)throw "invalid COM surface";
            client.controls[h]=id;
            if(child)SetWindowSubclass(h,surface,1,DWORD_PTR((HWND)(intptr_t)child));
            return id;
        }
        case 'o':return f.box(Ref{atoi(p)});
        case 'i':return Word(atoi(p));
        case 'r':return f.numeric(strtod(p,nullptr));
        case 's':{
            Bytes b;for(size_t i=1;i+1<reply.size();i+=2){char data[]={reply[i],reply[i+1],0};b.push_back((unsigned char)strtol(data,nullptr,16));}
            return f.bin(b);
        }
        case '!':MessageBoxW(nullptr,fromUtf8(p).c_str(),L"ycIDE COM",MB_ICONERROR);ExitProcess(1);
        default:throw "unknown COM reply";
        }
    }catch(...){MessageBoxW(nullptr,L"COM host communication failed",L"ycIDE",MB_ICONERROR);ExitProcess(1);}
}
