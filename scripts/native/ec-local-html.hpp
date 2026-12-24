#pragma once
#include <oleacc.h>
#include <urlmon.h>
#include <wininet.h>
#include <ws2tcpip.h>

// Extract a document only from MSHTML in this process and apartment. Never
// look up a shell browser, remote automation endpoint or external document.
namespace yc_local_html {
using yc_automation::Value;
using yc_local_property::Ref;
constexpr IID html2={0x626fc520,0xa41e,0x11cf,{0xa7,0x31,0x00,0xa0,0xc9,0x08,0x26,0x37}};
inline bool local(HWND h){
    DWORD pid=0;
    return h&&GetWindowThreadProcessId(h,&pid)==GetCurrentThreadId()&&pid==GetCurrentProcessId();
}
inline bool html(Value& document){
    auto object=document.dispatch();
    if(!object||!GetModuleHandleW(L"mshtml.dll"))return false;
    // Reject marshalled COM proxies before requesting any document data.
    Ref<IClientSecurity> proxy;
    if(SUCCEEDED(object->QueryInterface(IID_PPV_ARGS(&proxy.p))))return false;
    Ref<IDispatch> typed;
    if(FAILED(object->QueryInterface(html2,reinterpret_cast<void**>(&typed.p))))return false;
    Ref<IOleWindow> site;
    HWND h=nullptr;
    if(SUCCEEDED(typed.p->QueryInterface(IID_PPV_ARGS(&site.p)))&&
       SUCCEEDED(site.p->GetWindow(&h))&&h&&!local(h))return false;
    // Accept only the in-memory blank document, including standalone
    // HTMLFile instances. No navigation or resource loading occurs here.
    return !_wcsicmp(document.invoke(L"URL",DISPATCH_PROPERTYGET,{}).text().c_str(),L"about:blank");
}
struct Lookup {
    HWND server=nullptr;
    POINT point{};
    bool atPoint=false;
    bool matches(HWND h){
        if(!local(h)||!yc_controls::named(h,L"Internet Explorer_Server"))return false;
        if(atPoint){
            POINT p=point;
            RECT bounds{};
            if(!ScreenToClient(h,&p)||!GetClientRect(h,&bounds)||!PtInRect(&bounds,p))return false;
        }
        server=h;
        return true;
    }
    static BOOL CALLBACK child(HWND h,LPARAM state){
        return !reinterpret_cast<Lookup*>(state)->matches(h);
    }
    static BOOL CALLBACK root(HWND h,LPARAM state){
        auto self=reinterpret_cast<Lookup*>(state);
        if(local(h)&&!self->matches(h))EnumChildWindows(h,child,state);
        return !self->server;
    }
    Value find(int handle){
        // The caller may balance its own OleInitialize as soon as it destroys
        // the host. Keep COM alive until the runtime drops the last DOM value.
        yc_automation::init();
        if(handle)root(HWND(INT_PTR(handle)),LPARAM(this));
        else if(atPoint)EnumThreadWindows(GetCurrentThreadId(),root,LPARAM(this));
        if(!local(server))return {};
        // Keep both LRESULT and the COM pointer at native width on Win64.
        auto msg=RegisterWindowMessageW(L"WM_HTML_GETOBJECT");
        DWORD_PTR result=0;
        if(!msg||!SendMessageTimeoutW(server,msg,0,0,SMTO_ABORTIFHUNG,1000,&result)||!result)return {};
        Value document;
        if(FAILED(ObjectFromLresult(LRESULT(result),html2,0,reinterpret_cast<void**>(&document.v.pdispVal))))return {};
        document.v.vt=VT_DISPATCH;
        if(!local(server)||!html(document))return {};
        return document;
    }
};
inline Value element(int handle,int x,int y){
    Lookup lookup;
    lookup.atPoint=true;
    lookup.point={x,y};
    if(!x&&!y&&!GetCursorPos(&lookup.point))return {};
    auto document=lookup.find(handle);
    if(!document.dispatch()||!ScreenToClient(lookup.server,&lookup.point))return {};
    auto found=document.invoke(L"elementFromPoint",DISPATCH_METHOD,{{},int(lookup.point.x),int(lookup.point.y)});
    if(!found.dispatch())return {};
    auto tag=found.invoke(L"tagName",DISPATCH_PROPERTYGET,{}).text();
    if(!_wcsicmp(tag.c_str(),L"INPUT")){
        auto type=found.invoke(L"type",DISPATCH_PROPERTYGET,{}).text();
        if(!_wcsicmp(type.c_str(),L"file")||!_wcsicmp(type.c_str(),L"password"))return {};
    }
    return found;
}
inline Text content(Value& document,bool source){
    if(!html(document))return {};
    auto root=document.invoke(L"documentElement",DISPATCH_PROPERTYGET,{});
    if(!root.dispatch())return {};
    return root.invoke(source?L"outerHTML":L"innerText",DISPATCH_PROPERTYGET,{}).text();
}

// URLMON session settings apply only to this process. Never change the
// per-connection options, registry or broadcast a settings change.
struct Proxy {
    DWORD type=0;
    std::string server,bypass;
    bool read(){
        DWORD n=0;
        InternetQueryOptionA(nullptr,INTERNET_OPTION_PROXY,nullptr,&n);
        if(n<sizeof(INTERNET_PROXY_INFOA)||n>1024*1024)return false;
        Bytes data(n);
        if(!InternetQueryOptionA(nullptr,INTERNET_OPTION_PROXY,data.data(),&n))return false;
        auto info=reinterpret_cast<const INTERNET_PROXY_INFOA*>(data.data());
        type=info->dwAccessType;
        server=info->lpszProxy?info->lpszProxy:"";
        bypass=info->lpszProxyBypass?info->lpszProxyBypass:"";
        return type==INTERNET_OPEN_TYPE_DIRECT||type==INTERNET_OPEN_TYPE_PROXY;
    }
    bool apply()const{
        // WinINet can prepend the server to its effective bypass list.
        // Do not add it twice when restoring a pre-existing proxy.
        const char* exclusions=bypass.c_str();
        if(!server.empty()&&bypass==server)exclusions="";
        else if(!server.empty()&&bypass.rfind(server+" ",0)==0)exclusions+=server.size()+1;
        INTERNET_PROXY_INFOA info{type,server.c_str(),exclusions};
        return UrlMkSetSessionOption(INTERNET_OPTION_PROXY,&info,sizeof(info),0)==S_OK;
    }
    bool matches(const Proxy& other)const{
        return type==other.type&&server==other.server&&bypass==other.bypass;
    }
private:
    // URLMON consumes the ANSI form even in a Unicode build.
    struct INTERNET_PROXY_INFOA {DWORD dwAccessType;const char* lpszProxy;const char* lpszProxyBypass;};
};
inline SRWLOCK proxyLock=SRWLOCK_INIT;
struct Guard {
    Guard(){AcquireSRWLockExclusive(&proxyLock);}
    ~Guard(){ReleaseSRWLockExclusive(&proxyLock);}
};
inline Proxy previous,applied;
inline Text endpoint;
inline bool setProxy(const Text& address){
    Guard lock;
    Proxy now,updated;
    if(!now.read())return false;
    if(address.empty()){
        if(endpoint.empty())return true;
        if(!now.matches(applied)||!previous.apply()||!updated.read()||!updated.matches(previous))return false;
        endpoint.clear();
        applied=previous=Proxy{};
        return true;
    }
    auto colon=address.find(L':');
    if(colon==Text::npos||colon>15||colon+1>=address.size()||address.size()-colon>6)return false;
    IN_ADDR ip{};
    if(InetPtonW(AF_INET,address.substr(0,colon).c_str(),&ip)!=1)return false;
    unsigned port=0;
    for(size_t i=colon+1;i<address.size();++i){
        if(address[i]<L'0'||address[i]>L'9')return false;
        port=port*10+address[i]-L'0';
    }
    if(!port||port>65535||(!endpoint.empty()&&!now.matches(applied)))return false;
    std::string value(address.begin(),address.end());
    Proxy chosen{INTERNET_OPEN_TYPE_PROXY,"ftp="+value+" http="+value+" socks="+value,{}};
    if(!chosen.apply())return false;
    if(!updated.read()||updated.type!=chosen.type||updated.server!=chosen.server){
        now.apply();
        return false;
    }
    if(endpoint.empty())previous=now;
    applied=updated;
    endpoint=address;
    return true;
}
inline Text proxyInfo(){
    Guard lock;
    Proxy now;
    if(!now.read()||(!endpoint.empty()&&!now.matches(applied)))return L"?";
    // Never expose the user's existing system proxy to the module.
    return endpoint;
}
}
