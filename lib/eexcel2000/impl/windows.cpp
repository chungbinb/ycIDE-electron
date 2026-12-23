#include "../include/yc_eexcel2000.hpp"
#include <windows.h>
#include <oleauto.h>
#include <map>
#include <algorithm>
#include <vector>
namespace yceexcel2000 {
struct Apartment {
    HRESULT result=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    ~Apartment(){if(SUCCEEDED(result))CoUninitialize();}
};
static void init(){static thread_local Apartment com;}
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

struct State {
    std::wstring first=L"A1",last;
    V app,books,book,sheets,sheet,shapes,shape,settings,view,window;
};
Office::Office(){init();release();}
Office& instance(const wchar_t* name){init();static thread_local std::map<std::wstring,Office> data;return data[name];}
void Office::release(){p=std::make_shared<State>();}
void Office::attach(void* d){release();p->app=V((IDispatch*)d);}
bool Office::create(){
    if(p->app.ptr())return true;
    CLSID id;IDispatch* app=nullptr;
    if(FAILED(CLSIDFromProgID(L"Excel.Application",&id))||
       FAILED(CoCreateInstance(id,nullptr,CLSCTX_LOCAL_SERVER,IID_IDispatch,(void**)&app)))return false;
    attach(app);app->Release();return true;
}
bool Office::visible(int v){
    return v<0?p->app.get(L"Visible").number(0)!=0:p->app.set(L"Visible",V(bool(v)));
}
static V item(V obj,V index){return obj.invoke(L"Item",DISPATCH_PROPERTYGET|DISPATCH_METHOD,{index});}
static V convert(const Arg& a){
    switch(a.type){case 1:return a.n;case 2:return a.d;case 3:return bool(a.n);case 4:return a.t.c_str();default:return V::missing();}
}
bool Office::bind(Office& w,int mode){
    if(mode==2){if(!w.p->sheet.ptr())return false;p=w.p;return true;}
    auto books=w.p->app.get(L"Workbooks");if(!books.ptr())return false;
    auto app=w.p->app;release();p->app=app;p->books=books;
    p->book=app.get(L"ActiveWorkbook");if(!p->book.ptr())p->book=books.call(L"Add");
    p->sheets=p->book.get(L"Worksheets");p->sheet=p->book.get(L"ActiveSheet");return p->book.ptr();
}
int Office::sheetIndex()const{return p->sheet.get(L"Index").number(0);}
void Office::selectSheet(int index){
    auto sheet=item(p->sheets,index);
    if(sheet.ptr())p->sheet=sheet;
}
std::wstring Office::cellAddress(bool last)const{return last?p->last:p->first;}
void Office::cellAddress(bool last,const std::wstring& address){(last?p->last:p->first)=address;}
static V selectedRange(State& s){
    auto address=s.first;
    if(!s.last.empty() && s.last!=s.first)address+=L":"+s.last;
    return s.sheet.invoke(L"Range",DISPATCH_PROPERTYGET,{address.c_str()});
}
std::wstring Office::content() const{return selectedRange(*p).get(L"Text").text();}
void Office::content(const std::wstring& value){selectedRange(*p).set(L"Value",value.c_str());}
intptr_t Office::object(int k){
    if(k==13)p->shapes=p->app.get(L"Selection");
    return (intptr_t)(k==2?p->app:k==9?p->books:k==10?p->book:k==11?p->sheets:k==12?p->sheet:k==13?p->shapes:p->shape).ptr();
}
bool Office::run(int k,std::initializer_list<Arg> args){
    V a[10];int i=0;for(auto& v:args)a[i++]=convert(v);
    auto& s=*p;auto range=s.app.get(L"Selection");
    switch(k){
    case 3:return s.app.call(L"Quit").ok();
    case 4:visible(1);return s.app.get(L"ActiveWindow").call(L"Activate").ok();
    case 5:return s.app.call(L"SendKeys",{a[0],a[1]}).ok();
    case 8:return s.app.call(L"Run",{a[0]}).ok();
    case 14:{
        auto book=s.books.call(L"Open",{a[0]});if(!book.ptr())return false;
        s.book=book;s.sheets=book.get(L"Worksheets");s.sheet=book.get(L"ActiveSheet");return true;
    }
    case 15:if(!s.book.call(L"Close").ok())return false;s.book=s.sheets=s.sheet=V();return true;
    case 16:return a[0].text().empty()?s.book.call(L"Save").ok():s.book.call(L"SaveAs",{a[0]}).ok();
    case 17:return s.book.call(L"PrintPreview").ok();
    case 18:
        for(int j:{0,1})if(a[j].number()<=0)a[j]=V::missing();
        for(int j:{4,7})if(a[j].text().empty())a[j]=V::missing();
        return s.book.call(L"PrintOut",{a[0],a[1],a[2],a[3],a[4],a[5],a[6],a[7]}).ok();
    case 19:return s.sheet.call(L"Activate").ok();
    case 20:return s.book.call(L"Activate").ok();
    case 21:s.sheet=s.sheets.call(L"Add");return s.sheet.ptr();
    case 22:if(!s.sheet.call(L"Delete").ok())return false;s.sheet=s.book.get(L"ActiveSheet");return true;
    case 23:return s.sheet.call(L"Move",{item(s.sheets,a[0])}).ok();
    case 24:return s.sheet.get(L"Shapes").call(L"AddPicture",{a[0],a[1],a[2],a[3],a[4],a[5],a[6]}).ok();
    case 25:return range.call(L"Clear").ok();
    case 26:return range.call(L"Merge").ok();
    case 27:return range.call(L"UnMerge").ok();
    case 28:return range.call(L"Select").ok();
    case 29:return range.get(L"EntireColumn").call(L"AutoFit").ok();
    case 30:{
        auto b=range.get(L"Borders");return b.set(L"LineStyle",a[0])&&b.set(L"Weight",a[1])&&b.set(L"Color",a[2]);
    }
    case 34:{
        auto series=s.shape.call(L"SeriesCollection",{a[0]});
        return series.set(L"Name",a[1])&&series.call(L"ApplyDataLabels",{a[2]}).ok();
    }
    case 35:{
        auto chart=s.sheet.call(L"ChartObjects").call(L"Add",{10,10,380,220}).get(L"Chart");
        if(!chart.ptr())return false;s.shape=chart;return chart.call(L"SetSourceData",{range}).ok();
    }
    }return false;
}
}
