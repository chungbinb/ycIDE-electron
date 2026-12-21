#include "../include/yc_isapi.hpp"
#include <windows.h>
#include <httpext.h>
#include <httpfilt.h>
#include <oleauto.h>
#include <algorithm>
#include <map>
#include <mutex>
#include <cstring>
namespace ychttp {
static std::string narrow(Text t){
    int n=WideCharToMultiByte(CP_UTF8,0,t.data(),int(t.size()),nullptr,0,nullptr,nullptr);
    std::string b(n,0);if(n)WideCharToMultiByte(CP_UTF8,0,t.data(),int(t.size()),b.data(),n,nullptr,nullptr);return b;
}
static Text wide(std::string b){
    int n=MultiByteToWideChar(CP_UTF8,0,b.data(),int(b.size()),nullptr,0);
    Text t(n,0);if(n)MultiByteToWideChar(CP_UTF8,0,b.data(),int(b.size()),t.data(),n);return t;
}
static Text wide(const char* p){return p?wide(std::string(p)):Text();}
static void emit(Output out,const char* p){if(out)out(wide(p).c_str());}
static bool clean(Text t){return t.find_first_of(L"\r\n")==t.npos;}
template<class F> static Text query(F f){
    DWORD n=1024;std::vector<char> b(n+1);
    if(!f(b.data(),&n)){
        if(n<=1024||n>1048576)return {};
        b.resize(n+1);if(!f(b.data(),&n))return {};
    }
    return wide(b.data());
}
using ECB=EXTENSION_CONTROL_BLOCK;
bool Request::version(intptr_t addr,const wchar_t* desc){
    auto p=(HSE_VERSION_INFO*)addr;if(!p)return false;
    p->dwExtensionVersion=HSE_VERSION;lstrcpynA(p->lpszExtensionDesc,narrow(desc).c_str(),sizeof p->lpszExtensionDesc);return true;
}
void Request::init(intptr_t addr){ctx=(void*)addr;offset=0;session.clear();extra.clear();}
bool Request::writeText(const wchar_t* t){auto b=narrow(t);return write(Bytes(b.begin(),b.end()));}
bool Request::write(const Bytes& b){
    auto e=(ECB*)ctx;DWORD n=DWORD(b.size());
    return e&&e->WriteClient&&e->WriteClient(e->ConnID,(void*)b.data(),&n,HSE_IO_SYNC)&&n==b.size();
}
static Text variableOf(ECB* e,const char* name){
    if(!e||!e->GetServerVariable)return {};
    return query([&](char* b,DWORD* n){return e->GetServerVariable(e->ConnID,(char*)name,b,n);});
}
Text Request::variable(int i){
    static const char* names[]={"ALL_HTTP","ALL_RAW","APPL_MD_PATH","APPL_PHYSICAL_PATH","AUTH_PASSWORD","AUTH_TYPE","AUTH_USER","CERT_COOKIE","CERT_FLAGS","CERT_ISSUER","CERT_KEYSIZE","CERT_SECRETKEYSIZE","CERT_SERIALNUMBER","CERT_SERVER_ISSUER","CERT_SERVER_SUBJECT","CERT_SUBJECT","CONTENT_LENGTH","CONTENT_TYPE","GATEWAY_INTERFACE","HTTP_ACCEPT","HTTP_USER_AGENT","HTTPS","HTTPS_KEYSIZE","HTTPS_SECRETKEYSIZE","HTTPS_SERVER_ISSUER","HTTPS_SERVER_SUBJECT","INSTANCE_ID","INSTANCE_META_PATH","LOCAL_ADDR","LOGON_USER","PATH_INFO","PATH_TRANSLATED","QUERY_STRING","REMOTE_ADDR","REMOTE_HOST","REMOTE_PORT","REMOTE_USER","REQUEST_METHOD","SCRIPT_NAME","SERVER_NAME","SERVER_PORT","SERVER_PORT_SECURE","SERVER_PROTOCOL","SERVER_SOFTWARE","URL"};
    return i>=0&&i<45?variableOf((ECB*)ctx,names[i]):Text();
}
Text Request::field(int i){
    auto e=(ECB*)ctx;if(!e)return {};
    const char* fields[]={e->lpszMethod,e->lpszContentType,e->lpszPathInfo,e->lpszPathTranslated,e->lpszQueryString};
    return i>=0&&i<5?wide(fields[i]):Text();
}
Bytes Request::read(int size){
    auto e=(ECB*)ctx;if(!e||offset>=e->cbTotalBytes||size<0)return {};
    DWORD n=std::min<DWORD>(e->cbTotalBytes-offset,size?size:67108864);
    if(n>67108864)return {};
    Bytes b(n);DWORD used=0;
    if(offset<e->cbAvailable&&e->lpbData){
        used=std::min<DWORD>(n,e->cbAvailable-offset);memcpy(b.data(),e->lpbData+offset,used);
    }
    while(used<n&&e->ReadClient){
        DWORD count=n-used;
        if(!e->ReadClient(e->ConnID,b.data()+used,&count)||!count||count>n-used)break;
        used+=count;
    }
    offset+=used;b.resize(used);return b;
}
Text Request::readText(){
    if(field(0)==L"GET")return field(4);
    auto b=read(0);return wide(std::string(b.begin(),b.end()));
}
Text Request::encode(const wchar_t* t,int sep){
    static const wchar_t* digits=L"0123456789ABCDEF";Text s;
    for(unsigned char c:narrow(t)){
        if(c==' ')s+=wchar_t(sep);
        else if(c!=sep&&(isalnum(c)||strchr("-_.~",c)))s+=c;
        else{s+=L'%';s+=digits[c>>4];s+=digits[c&15];}
    }
    return s;
}
Text Request::decode(const wchar_t* t,int sep){
    auto b=narrow(t);std::string s;
    for(size_t i=0;i<b.size();++i){
        if(b[i]=='%'&&i+2<b.size()&&isxdigit((unsigned char)b[i+1])&&isxdigit((unsigned char)b[i+2])){
            s+=char(strtol(b.substr(i+1,2).c_str(),nullptr,16));i+=2;
        }else s+=b[i]==sep?' ':b[i];
    }
    return wide(s);
}
Text Request::key(const wchar_t* src,const wchar_t* name,int sep){
    Text s=src,k=Text(name)+L"=";
    for(size_t i=0;i<s.size();){
        auto j=s.find(wchar_t(sep),i);while(i<s.size()&&s[i]==' ')++i;
        if(s.compare(i,k.size(),k)==0)return s.substr(i+k.size(),j-i-k.size());
        if(j==s.npos)break;i=j+1;
    }
    return {};
}
bool Request::marks(const wchar_t* a,const wchar_t* b){before=a;after=b;return true;}
bool Request::getMarks(Output a,Output b){if(a)a(before.c_str());if(b)b(after.c_str());return true;}
bool Request::setCookie(Text name,Text val,Text path,Text domain,bool secure,double date){
    if(name.empty()||name.find_first_of(L" ;=")!=name.npos)return false;
    Text h=L"Set-Cookie: "+name+L"="+val;
    if(!path.empty())h+=L"; Path="+path;
    if(!domain.empty())h+=L"; Domain="+domain;
    if(secure)h+=L"; Secure";
    SYSTEMTIME st{};
    if(date&&VariantTimeToSystemTime(date,&st)){
        wchar_t day[64],time[32];GetDateFormatW(0x409,0,&st,L"ddd, dd MMM yyyy",day,64);
        GetTimeFormatW(0x409,0,&st,L"HH':'mm':'ss",time,32);h+=Text(L"; Expires=")+day+L" "+time+L" GMT";
    }
    if(!clean(h))return false;extra+=h+L"; HttpOnly; SameSite=Lax\r\n";return true;
}
Text Request::cookieValue(const wchar_t* name){return key(variableOf((ECB*)ctx,"HTTP_COOKIE").c_str(),name,';');}
struct Session {ULONGLONG expires;std::map<Text,Text> values;};
static std::mutex guard;
static std::map<Text,Session> sessions;
static int poll=120;
bool Request::start(int seconds){
    if(seconds<=0)return false;
    Text id=cookieValue(L"YCSESSION");
    std::lock_guard<std::mutex> lock(guard);
    auto now=GetTickCount64();static ULONGLONG next=0;
    if(now>=next){
        for(auto it=sessions.begin();it!=sessions.end();)if(it->second.expires<=now)it=sessions.erase(it);else ++it;
        next=now+1000ULL*poll;
    }
    if(!sessions.count(id)||sessions.at(id).expires<=now){
        GUID guid{};wchar_t str[40];if(FAILED(CoCreateGuid(&guid))||!StringFromGUID2(guid,str,40))return false;
        id=str;setCookie(L"YCSESSION",id,L"/",L"",variable(21)==L"on",0);
    }
    session=id;sessions[id].expires=now+1000ULL*seconds;return true;
}
void Request::end(){std::lock_guard<std::mutex> lock(guard);sessions.erase(session);session.clear();}
static Session* current(const Text& id){
    auto it=sessions.find(id);return it!=sessions.end()&&it->second.expires>GetTickCount64()?&it->second:nullptr;
}
void Request::reg(const wchar_t* k,const wchar_t* v){std::lock_guard<std::mutex> lock(guard);if(auto p=current(session))p->values[k]=v;}
bool Request::has(const wchar_t* k){std::lock_guard<std::mutex> lock(guard);auto p=current(session);return p&&p->values.count(k);}
bool Request::erase(const wchar_t* k){std::lock_guard<std::mutex> lock(guard);auto p=current(session);return p&&p->values.erase(k);}
Text Request::value(const wchar_t* k){std::lock_guard<std::mutex> lock(guard);auto p=current(session);return p&&p->values.count(k)?p->values.at(k):Text();}
Text Request::interval(int seconds){std::lock_guard<std::mutex> lock(guard);if(seconds>0)poll=seconds;return std::to_wstring(poll);}
bool Request::support(int cmd,intptr_t p,int len,int type){
    auto e=(ECB*)ctx;DWORD n=len,t=type;
    return e&&e->ServerSupportFunction&&e->ServerSupportFunction(e->ConnID,cmd,(void*)p,&n,&t);
}
bool Request::redirect(const wchar_t* url){
    auto b=narrow(url);return clean(url)&&support(HSE_REQ_SEND_URL_REDIRECT_RESP,(intptr_t)b.data(),int(b.size()),0);
}
bool Request::headers(const wchar_t* status,const wchar_t* header,bool keep){
    if(!clean(status))return false;
    auto s=narrow(status),h=narrow(extra+header);
    if(!h.empty()&&h.back()!='\n')h+="\r\n";h+="\r\n";
    HSE_SEND_HEADER_EX_INFO data{s.data(),h.data(),DWORD(s.size()),DWORD(h.size()),keep};
    return support(HSE_REQ_SEND_RESPONSE_HEADER_EX,(intptr_t)&data,sizeof data,0);
}
#include "filter.inc"
}
