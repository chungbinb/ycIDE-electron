#include "../include/yc_javalib.hpp"
#include <windows.h>
#include <map>
#include <mutex>
#include <algorithm>
namespace ycjava{
// JNI 在 Windows x64 使用统一调用约定。函数表索引与本机 JDK jni.h 一致。
using P=void*;
using S=std::string;
static thread_local P env=nullptr;
static P vm=nullptr;
static std::mutex mutex;
template<class R,class... A>static R j(int slot,A... a){
    auto fn=reinterpret_cast<R(*)(P,A...)>((*static_cast<P**>(env))[slot]);return fn(env,a...);
}
struct Entry{P ptr;int kind;S signature;};
static thread_local std::map<int,Entry> handles;
static thread_local int next=1;
static P ptr(int n){auto it=handles.find(n);return it==handles.end()?nullptr:it->second.ptr;}
static int keep(P p,int kind=0,S sig={}){
    if(!p)return 0;int i=next++;handles.emplace(i,Entry{p,kind,sig});return i;
}
static S utf(const wchar_t* s){
    S r;for(;*s;s++){
        unsigned c=*s;if(c<128)r+=char(c);
        else{if(c>=2048){r+=char(224|(c>>12));r+=char(128|((c>>6)&63));}else r+=char(192|(c>>6));r+=char(128|(c&63));}
    }return r;
}
static S cls(const wchar_t* s){auto t=utf(s);std::replace(t.begin(),t.end(),'.','/');return t;}
bool Java::create(const wchar_t* path,const wchar_t* libs){
    std::lock_guard<std::mutex> lock(mutex);if(env)return true;
    if(vm){auto attach=(int(*)(P,P*,P))(*(P**)vm)[4];return !attach(vm,&env,nullptr);}
    static HMODULE dll=nullptr;
    for(auto key:{L"JAVA_HOME",L"JDK_HOME"}){
        wchar_t home[4096];auto n=GetEnvironmentVariableW(key,home,4096);if(!n||n>=4096)continue;
        for(auto file:{L"\\bin\\server\\jvm.dll",L"\\jre\\bin\\server\\jvm.dll"}){
            if(!dll)dll=LoadLibraryExW((Text(home)+file).c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
        }
    }
    if(!dll)return false;
    auto create=(int(*)(P*,P*,P))GetProcAddress(dll,"JNI_CreateJavaVM");if(!create)return false;
    struct Option{char* value;P extra;};struct Params{int version,n;Option* opts;unsigned char ignore;};
    S cp="-Djava.class.path="+utf(path),lp="-Djava.library.path="+utf(libs);
    Option opts[2]{};Params p{0x10008,0,opts,0};
    if(*path)opts[p.n++].value=cp.data();if(*libs)opts[p.n++].value=lp.data();
    return create(&vm,&env,&p)==0;
}
Text Java::version(){if(!env)return {};int v=j<int>(4);return std::to_wstring(v>>16)+L"."+std::to_wstring(v&65535);}
int Java::find(const wchar_t* name){return env?keep(j<P>(6,cls(name).c_str())):0;}
int Java::define(const wchar_t* name,int loader,const Bytes& b){return env?keep(j<P>(5,cls(name).c_str(),ptr(loader),b.data(),int(b.size()))):0;}
int Java::ref(int k,int n){
    if(!ptr(n))return 0;return keep(j<P>(k,ptr(n)),k==21?21:0,k==21?handles.at(n).signature:S{});
}
bool Java::drop(int k,int n){
    if(!ptr(n)||handles.at(n).kind!=(k==22?21:0))return false;
    j<void>(k,ptr(n));handles.erase(n);return true;
}
bool Java::test(int k,int a,int b){return env&&(k==24||ptr(b))&&(k!=11||ptr(a))&&j<unsigned char>(k,ptr(a),ptr(b));}
int Java::id(int k,int c,const wchar_t* n,const wchar_t* s){return ptr(c)?keep(j<P>(k,ptr(c),utf(n).c_str(),utf(s).c_str()),k,utf(s)):0;}
int Java::string(const wchar_t* s){return env?keep(j<P>(163,s,int(wcslen(s))),0,"Ljava/lang/String;"):0;}
int Java::length(int i,int k){return ptr(i)?j<int>(k,ptr(i)):0;}
Text Java::text(int n,Status status){
    status.set(false);if(!ptr(n))return {};
    auto chars=j<const wchar_t*>(165,ptr(n),P{});if(!chars)return {};
    Text s(chars,length(n,164));j<void>(166,ptr(n),chars);status.set(true);return s;
}
bool Java::pending(){return env&&j<unsigned char>(228);}
int Java::exception(){return env?keep(j<P>(15)):0;}
bool Java::clear(bool describe){if(!env)return false;j<void>(describe?16:17);return true;}
bool Java::action(int k,int n){return ptr(n)&&!j<int>(k,ptr(n));}
bool Java::raise(int c,const wchar_t* msg){
    if(!c)c=find(L"java/lang/RuntimeException");return ptr(c)&&!j<int>(14,ptr(c),utf(msg).c_str());
}
bool Java::fatal(const wchar_t* s){if(!env)return false;j<void>(18,utf(s).c_str());return false;}
Text Java::message(){
    int ex=exception();if(!ex)return {};clear(false);
    auto c=j<P>(31,ptr(ex));auto method=j<P>(33,c,"toString","()Ljava/lang/String;");
    int s=keep(j<P>(36,ptr(ex),method,P{}));auto value=text(s);
    drop(23,s);j<void>(23,c);action(13,ex);drop(23,ex);return value;
}
static const S types="LZBCSIJFDV";
union J{P obj;long long i;float f;double d;};
static J pack(int type,const Value& v){
    J r{};if(!type)r.obj=ptr(int(v.i));else if(type==7)r.f=float(v.d);else if(type==8)r.d=v.d;else r.i=v.i;return r;
}
static Value unpack(int type,J x,S sig={}){
    switch(type){
    case 0:return keep(x.obj,0,sig);case 1:return bool(x.i&255);case 2:return (signed char)x.i;
    case 3:return (unsigned short)x.i;case 4:return (short)x.i;case 5:return int(x.i);
    case 6:return x.i;case 7:return x.f;case 8:return x.d;
    }return {};
}
template<class... A>static Value result(int slot,int t,S sig,A... args){
    J v{};
    switch(t){
    case 0:v.obj=j<P>(slot,args...);break;case 1:v.i=j<unsigned char>(slot,args...);break;
    case 2:v.i=j<signed char>(slot,args...);break;case 3:v.i=j<unsigned short>(slot,args...);break;
    case 4:v.i=j<short>(slot,args...);break;case 5:v.i=j<int>(slot,args...);break;
    case 6:v.i=j<long long>(slot,args...);break;case 7:v.f=j<float>(slot,args...);break;
    case 8:v.d=j<double>(slot,args...);break;case 9:j<void>(slot,args...);break;
    }return unpack(t,v,sig);
}
static int typeOf(char c){return c=='['?0:int(types.find(c));}
bool Java::field(int o,int f,Value& v,bool write){
    if(!ptr(o)||!ptr(f))return false;auto& e=handles.at(f);
    if((e.kind!=94&&e.kind!=144)||e.signature.empty())return false;
    int t=typeOf(e.signature[0]);if(t<0||t>=9)return false;
    int slot=e.kind+1+t;
    if(!write)v=result(slot,t,e.signature,ptr(o),ptr(f));
    else{
        slot+=9;auto a=pack(t,v);
        if(t==7)j<void>(slot,ptr(o),ptr(f),a.f);
        else if(t==8)j<void>(slot,ptr(o),ptr(f),a.d);
        else if(!t)j<void>(slot,ptr(o),ptr(f),a.obj);
        else j<void>(slot,ptr(o),ptr(f),a.i);
    }return !pending();
}
static bool arguments(const S& sig,const Args& values,std::vector<J>& a){
    size_t p=1;if(sig.empty()||sig[0]!='(')return false;
    for(auto& v:values){
        if(p>=sig.size())return false;int t=typeOf(sig[p]);if(t<0||t==9)return false;
        while(p<sig.size()&&sig[p]=='[')p++;
        if(p>=sig.size())return false;
        if(sig[p]=='L'){p=sig.find(';',p);if(p==S::npos)return false;}
        ++p;a.push_back(pack(t,v));
    }return p+1<sig.size()&&sig[p]==')';
}
int Java::construct(int c,int m,const Args& args){
    std::vector<J> a;if(!ptr(c)||!ptr(m)||handles.at(m).kind!=33||!arguments(handles.at(m).signature,args,a))return 0;
    return keep(j<P>(30,ptr(c),ptr(m),a.data()));
}
bool Java::call(int o,int c,int m,Value& v,const Args& args){
    if(!ptr(o)||!ptr(m)||c&&!ptr(c))return false;
    auto& e=handles.at(m);std::vector<J> a;
    if((e.kind!=33&&e.kind!=113)||!arguments(e.signature,args,a))return false;
    auto ret=e.signature.substr(e.signature.find(')')+1);int t=typeOf(ret.front());if(t<0)return false;
    if(c)v=result(66+3*t,t,ret,ptr(o),ptr(c),ptr(m),a.data());
    else v=result((e.kind==113?116:36)+3*t,t,ret,ptr(o),ptr(m),a.data());
    return !pending();
}
int Java::array(int n,int type){
    if(!env||n<0||type<1||type>8)return 0;
    return keep(j<P>(174+type,n),0,S("[")+types[type]);
}
bool Java::region(int a,int i,Value& v,bool write){
    if(!ptr(a)||i<0)return false;auto& sig=handles.at(a).signature;
    if(sig.size()!=2||sig[0]!='['||i>=length(a,171))return false;
    int t=typeOf(sig[1]);if(t<1||t>8)return false;J x=pack(t,v);
    j<void>((write?206:198)+t,ptr(a),i,1,&x);if(!write)v=unpack(t,x);return !pending();
}
int Java::objects(int n,int c,int init){return ptr(c)?keep(j<P>(172,n,ptr(c),ptr(init))):0;}
int Java::at(int a,int i){return ptr(a)?keep(j<P>(173,ptr(a),i)):0;}
bool Java::assign(int a,int i,int n){if(!ptr(a))return false;j<void>(174,ptr(a),i,ptr(n));return !pending();}
}
