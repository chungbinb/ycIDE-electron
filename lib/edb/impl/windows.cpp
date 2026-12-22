#include "../include/yc_edb.hpp"
#include <windows.h>
#include <oleauto.h>
#include <map>
#include <cmath>
#include <algorithm>
namespace ycdb {
struct Apartment {
    HRESULT result=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    ~Apartment(){if(SUCCEEDED(result))CoUninitialize();}
};
static void init(){static thread_local Apartment com;}
template<class T> T& instance(const wchar_t* name){
    init();
    static thread_local std::map<std::wstring,T> items;
    return items[name?name:L""];
}
template Connection& instance<Connection>(const wchar_t*);
template Records& instance<Records>(const wchar_t*);
struct V:VARIANT {
    HRESULT status=S_OK;
    V(){VariantInit(this);}
    V(int n):V(){vt=VT_I4;lVal=n;}
    V(double n):V(){vt=VT_R8;dblVal=n;}
    V(long long n):V(){vt=VT_I8;llVal=n;}
    V(bool b):V(){vt=VT_BOOL;boolVal=b?VARIANT_TRUE:VARIANT_FALSE;}
    V(const wchar_t* s):V(){vt=VT_BSTR;bstrVal=SysAllocString(s?s:L"");}
    V(IDispatch* p):V(){vt=VT_DISPATCH;pdispVal=p;if(p)p->AddRef();}
    V(const V& other):V(){VariantCopy(this,const_cast<V*>(&other));status=other.status;}
    V& operator=(const V& other){VariantCopy(this,const_cast<V*>(&other));status=other.status;return *this;}
    ~V(){VariantClear(this);}
    static V missing(){V r;r.vt=VT_ERROR;r.scode=DISP_E_PARAMNOTFOUND;return r;}
    bool ok() const {return SUCCEEDED(status);}
    bool cast(VARTYPE type){return ok()&&vt!=VT_NULL&&vt!=VT_EMPTY&&SUCCEEDED(VariantChangeType(this,this,0,type));}
    int number(int fallback=-1){return cast(VT_I4)?lVal:fallback;}
    std::wstring text(){return cast(VT_BSTR)&&bstrVal?bstrVal:L"";}
    IDispatch* ptr() const {return vt==VT_DISPATCH?pdispVal:nullptr;}
    V invoke(const wchar_t* key,WORD flags,std::initializer_list<V> args={}) const {
        V r;r.status=E_POINTER;
        if(!ptr())return r;
        LPOLESTR s=const_cast<wchar_t*>(key);
        DISPID id,put=DISPID_PROPERTYPUT;
        r.status=ptr()->GetIDsOfNames(IID_NULL,&s,1,LOCALE_USER_DEFAULT,&id);
        if(!r.ok())return r;
        std::vector<VARIANT> params(args.begin(),args.end());
        std::reverse(params.begin(),params.end());
        DISPPARAMS dp{params.data(),nullptr,UINT(params.size()),0};
        if(flags==DISPATCH_PROPERTYPUT){dp.rgdispidNamedArgs=&put;dp.cNamedArgs=1;}
        EXCEPINFO error{};
        r.status=ptr()->Invoke(id,IID_NULL,LOCALE_USER_DEFAULT,flags,&dp,&r,&error,nullptr);
        SysFreeString(error.bstrSource);SysFreeString(error.bstrDescription);SysFreeString(error.bstrHelpFile);
        return r;
    }
    V call(const wchar_t* k,std::initializer_list<V> a={}) const{return invoke(k,DISPATCH_METHOD,a);}
    V get(const wchar_t* k) const{return invoke(k,DISPATCH_PROPERTYGET);}
    bool set(const wchar_t* k,const V& v) const{return invoke(k,DISPATCH_PROPERTYPUT,{v}).ok();}
};
struct Dispatch:V {
    explicit Dispatch(const wchar_t* name){
        init();
        CLSID id;
        status=CLSIDFromProgID(name,&id);
        if(ok())status=CoCreateInstance(id,nullptr,CLSCTX_INPROC_SERVER,IID_IDispatch,(void**)&pdispVal);
        if(ok()) vt=VT_DISPATCH;
    }
};
static V object(const std::shared_ptr<Dispatch>& p){return p?V(p->ptr()):V();}
static std::wstring quoted(const wchar_t* text){
    std::wstring r=L"\"";
    if(text)for(;*text;text++){if(*text=='"')r+='"';r+=*text;}
    return r+L"\"";
}
Connection::Connection():db(std::make_shared<Dispatch>(L"ADODB.Connection")){}
bool Connection::connect(const wchar_t* s){
    if(!s||!*s)return false;
    disk=false;
    return db->call(L"Open",{s}).ok();
}
bool Connection::access(const wchar_t* file,const wchar_t* pwd){
    if(!file||!*file)return false;
    auto tail=L";Data Source="+quoted(file)+(pwd&&*pwd?L";Jet OLEDB:Database Password="+quoted(pwd):L"");
    for(auto provider:{L"Provider=Microsoft.ACE.OLEDB.16.0",L"Provider=Microsoft.ACE.OLEDB.12.0",L"Provider=Microsoft.Jet.OLEDB.4.0"})
        if(connect((provider+tail).c_str()))return true;
    return false;
}
bool Connection::sql(const wchar_t* server,const wchar_t* database,const wchar_t* user,const wchar_t* password){
    if(!server||!*server)return false;
    auto str=L"Provider=SQLOLEDB;Data Source="+quoted(server)+L";Initial Catalog="+quoted(database)
        +L";User ID="+quoted(user)+L";Password="+quoted(password);
    return connect(str.c_str());
}
bool Connection::close(){
    if(disk){disk=false;return true;}
    return db->call(L"Close").ok();
}
bool Connection::set(const wchar_t* s,int v){return v>=0 && db->set(s,v);}
std::wstring Connection::property(const wchar_t* key) const {return db->get(key).text();}
std::wstring Connection::lastError() const {
    auto errors=db->get(L"Errors");
    int count=errors.get(L"Count").number(0);
    return count>0?errors.invoke(L"Item",DISPATCH_PROPERTYGET,{count-1}).get(L"Description").text():L"";
}
int Records::status(const wchar_t* key,int fallback) const {return rows?rows->get(key).number(fallback):fallback;}
int Records::fieldCount() const {return rows?rows->get(L"Fields").get(L"Count").number(0):0;}
int Records::count() const {return rows?rows->get(L"RecordCount").number():-1;}
int Connection::get(const wchar_t* s) const {return db->get(s).number();}
bool Connection::execute(const wchar_t* s,int timeout){
    if(!s||!*s||!get(L"State"))return false;
    int old=get(L"CommandTimeout");
    if(timeout>=0&&!set(L"CommandTimeout",timeout))return false;
    bool ok=db->call(L"Execute",{s}).ok();
    if(timeout>=0)set(L"CommandTimeout",old);
    return ok;
}
int Connection::begin(){return db->call(L"BeginTrans").number(0);}
bool Connection::transaction(bool commit){return db->call(commit?L"CommitTrans":L"RollbackTrans").ok();}
bool Connection::persistent(){
    if(get(L"State")!=0)return false;
    disk=true;return true;
}
bool Records::bind(Connection c){if(rows)return false;connection=c;return true;}
void Records::close(){if(rows)rows->call(L"Close");rows.reset();condition.clear();}
bool Records::open(const wchar_t* src,int kind,int cursor){
    if(!src||!*src||rows)return false;
    auto r=std::make_shared<Dispatch>(L"ADODB.Recordset");
    if(!r->set(L"CursorLocation",cursor))return false;
    bool persisted=kind==256;
    if(!persisted && connection.get(L"State")!=1)return false;
    if(!r->call(L"Open",{src,persisted?V::missing():object(connection.db),3,3,kind}).ok())return false;
    rows=r;return true;
}
bool Records::filtered(const wchar_t* table,const wchar_t* test,bool sort){
    if(!open(table,2))return false;
    if(rows->set(sort?L"Sort":L"Filter",test))return true;
    close();return false;
}
bool Records::action(const wchar_t* s){return rows&&rows->call(s).ok();}
bool Records::erase(int mode){
    if(!rows || (mode!=1 && mode!=3))return false;
    if(mode==1)return rows->call(L"Delete",{1}).ok();
    if(!action(L"MoveFirst"))return false;
    while(!rows->get(L"EOF").number())if(!erase(1)||!action(L"MoveNext"))return false;
    return true;
}
static V column(const Records& r,const Field& f){
    return object(r.rows).get(L"Fields").invoke(L"Item",DISPATCH_PROPERTYGET,{f.index>=0?V(f.index):V(f.name.c_str())});
}
bool Records::write(Field f,const wchar_t* s){return column(*this,f).set(L"Value",s);}
bool Records::write(Field f,double n){return column(*this,f).set(L"Value",n);}
bool Records::write(Field f,int n){return column(*this,f).set(L"Value",n);}
bool Records::write(Field f,bool b){return column(*this,f).set(L"Value",b);}
bool Records::write(Field f,long long n){return column(*this,f).set(L"Value",n);}
bool Records::date(Field f,double d,int kind){
    V v;v.vt=VT_DATE;
    v.date=kind==1?std::trunc(d):kind==2?std::abs(d-std::trunc(d)):d;
    return column(*this,f).set(L"Value",v);
}
bool Records::write(Field f,const Bytes& b){
    V v;v.vt=VT_ARRAY|VT_UI1;v.parray=SafeArrayCreateVector(VT_UI1,0,ULONG(b.size()));
    if(!v.parray)return false;
    if(!b.empty())memcpy(v.parray->pvData,b.data(),b.size());
    return column(*this,f).set(L"Value",v);
}
bool Records::read(Field f,Bytes& out) const{
    V v=column(*this,f).get(L"Value");
    if(v.vt!=(VT_ARRAY|VT_UI1)||!v.parray||v.parray->cDims!=1)return false;
    auto n=v.parray->rgsabound[0].cElements;
    out.resize(n);
    if(n)memcpy(out.data(),v.parray->pvData,n);
    return true;
}
#define YC_ADO_READ(T,kind,member) bool Records::read(Field f,T& out) const { \
    auto v=column(*this,f).get(L"Value"); if(!v.cast(kind))return false; out=v.member;return true; }
YC_ADO_READ(std::wstring,VT_BSTR,bstrVal)
YC_ADO_READ(double,VT_R8,dblVal)
YC_ADO_READ(float,VT_R4,fltVal)
YC_ADO_READ(int,VT_I4,lVal)
YC_ADO_READ(long long,VT_I8,llVal)
YC_ADO_READ(bool,VT_BOOL,boolVal)
#undef YC_ADO_READ
bool Records::save(const wchar_t* file,bool xml){return rows&&file&&*file&&rows->call(L"Save",{file,int(xml)}).ok();}
static bool positioned(const Records& r){
    return r.rows && !r.rows->get(L"EOF").number() && !r.rows->get(L"BOF").number();
}
bool Records::move(const wchar_t* s){return action(s)&&positioned(*this);}
bool Records::go(int i){return i>=0 && rows && rows->set(L"AbsolutePosition",i+1) && positioned(*this);}
std::wstring Records::name(int i) const{return column(*this,i).get(L"Name").text();}
int Records::info(Field f,const wchar_t* s) const{return column(*this,f).get(s).number();}
bool Records::empty(Field f) const{return column(*this,f).get(L"Value").vt==VT_NULL;}
bool Records::find(const wchar_t* expr,int sign){
    if(!rows || !expr || !*expr || (sign!=1 && sign!=-1))return false;
    condition=expr;direction=sign;
    return rows->call(L"Find",{expr,0,sign,sign==1?1:2}).ok()&&positioned(*this);
}
bool Records::next(){
    return rows&&!condition.empty()&&rows->call(L"Find",{condition.c_str(),1,direction}).ok()&&positioned(*this);
}
bool Records::filter(const wchar_t* test){return rows&&rows->set(L"Filter",test);}
}
