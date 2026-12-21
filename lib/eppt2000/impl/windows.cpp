#include "../include/yc_eppt2000.hpp"
#include <windows.h>
#include <oleauto.h>
#include <map>
#include <algorithm>
#include <vector>
namespace yceppt2000 {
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
    V app,books,book,sheets,sheet,shapes,shape,settings,view,window;
};
Office::Office(){init();release();}
Office& instance(const wchar_t* name){init();static thread_local std::map<std::wstring,Office> data;return data[name];}
void Office::release(){p=std::make_shared<State>();}
void Office::attach(void* d){release();p->app=V((IDispatch*)d);}
bool Office::create(){
    if(p->app.ptr())return true;
    CLSID id;IDispatch* app=nullptr;
    if(FAILED(CLSIDFromProgID(L"PowerPoint.Application",&id))||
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
    if(mode==2){if(!w.p->book.ptr())return false;p=w.p;p->settings=p->book.get(L"SlideShowSettings");return p->settings.ptr();}
    auto app=w.p->app;auto docs=app.get(L"Presentations");if(!docs.ptr())return false;
    release();p->app=app;p->books=docs;
    p->book=mode?docs.call(L"Add"):app.get(L"ActivePresentation");p->sheets=p->book.get(L"Slides");
    if(p->sheets.get(L"Count").number(0)>0)p->sheet=item(p->sheets,1);
    p->shapes=p->sheet.get(L"Shapes");return !mode||p->book.ptr();
}
intptr_t Office::object(int k){
    return (intptr_t)(k==2?p->app:k==8?p->books:k==9?p->book:k==10?p->sheets:k==11?p->sheet:k==12?p->shapes:k==13?p->shape:k==35?p->settings:k==36?p->view:p->window).ptr();
}
bool Office::run(int k,std::initializer_list<Arg> args){
    V a[16];int i=0;for(auto& v:args)a[i++]=convert(v);
    auto& s=*p;
    if(k>=27&&k<=32){
        if(!s.sheet.set(L"FollowMasterBackground",0))return false;
        auto fill=s.sheet.get(L"Background").get(L"Fill");
        if(k==27)return fill.get(L"ForeColor").set(L"RGB",a[0])&&fill.call(L"OneColorGradient",{a[1],a[2],a[3]}).ok();
        if(k==28)return fill.get(L"ForeColor").set(L"RGB",a[1])&&fill.get(L"BackColor").set(L"RGB",a[2])&&fill.call(L"TwoColorGradient",{a[0],a[3]}).ok();
        if(k==29)return fill.call(L"PresetGradient",{a[0],a[2],a[1]}).ok();
        return fill.call(k==30?L"Patterned":k==31?L"PresetTextured":L"UserPicture",{a[0]}).ok();
    }
    switch(k){
    case 3:return s.app.call(L"Quit").ok();
    case 4:visible(1);return s.app.call(L"Activate").ok();
    case 7:return s.app.call(L"Run",{a[0]}).ok();
    case 14:{
        auto book=s.books.call(L"Open",{a[0],a[1],a[2],a[3]});if(!book.ptr())return false;
        s.book=book;s.sheets=book.get(L"Slides");s.sheet=item(s.sheets,1);s.shapes=s.sheet.get(L"Shapes");return true;
    }
    case 15:return s.book.call(L"SaveAs",{a[0],a[1],a[2]}).ok();
    case 16:if(!s.book.call(L"Close").ok())return false;release();return true;
    case 17:return s.book.call(L"PrintOut",{a[0],a[1],a[2],a[3],a[4]}).ok();
    case 18:return s.book.call(L"ApplyTemplate",{a[0]}).ok();
    case 19:{
        if(a[0].number()<1)a[0]=s.sheets.get(L"Count").number(0)+1;
        if(a[1].number()<1)a[1]=12;
        auto slide=s.sheets.call(L"Add",{a[0],a[1]});if(!slide.ptr())return false;
        s.sheet=slide;s.shapes=slide.get(L"Shapes");return true;
    }
    case 20:case 21:{
        int n=s.sheets.get(L"Count").number();if(n<0)return false;
        if(k==20){if(!item(s.sheets,a[0]).call(L"Delete").ok())return false;}
        else for(int j=n;j>0;--j)if(!item(s.sheets,j).call(L"Delete").ok())return false;
        s.sheet=item(s.sheets,1);s.shapes=s.sheet.get(L"Shapes");s.shape=V();return true;
    }
    case 22:s.shape=s.shapes.call(L"AddMediaObject",{a[0],a[1],a[2],a[3],a[4]});break;
    case 23:s.shape=s.shapes.call(L"AddPicture",{a[0],a[1],a[2],a[3],a[4],a[5],a[6]});break;
    case 24:s.shape=s.shapes.call(L"AddShape",{a[0],a[1],a[2],a[3],a[4]});break;
    case 25:s.shape=s.shapes.call(L"AddTextEffect",{a[0],a[1],a[2],a[3],a[4],a[5],a[6],a[7]});break;
    case 26:{
        s.shape=s.shapes.call(L"AddTextbox",{a[1],a[2],a[3],a[4],a[5]});
        auto frame=s.shape.get(L"TextFrame");
        const wchar_t* props[]={L"AutoSize",L"MarginLeft",L"MarginRight",L"MarginTop",L"MarginBottom",L"WordWrap",L"HorizontalAnchor",L"VerticalAnchor"};
        for(int j=0;j<8;j++)frame.set(props[j],a[j+6]);
        return frame.get(L"TextRange").set(L"Text",a[0]);
    }
    case 38:s.window=s.settings.call(L"Run");s.view=s.window.get(L"View");return s.view.ptr();
    case 39:return s.view.call(L"Exit").ok();
    case 40:return s.view.call(L"GotoSlide",{a[0]}).ok();
    case 41:case 42:case 43:case 44:return s.view.call(k==41?L"First":k==42?L"Last":k==43?L"Next":L"Previous").ok();
    case 45:return s.view.set(L"PointerType",a[0])&&s.view.get(L"PointerColor").set(L"RGB",a[1]);
    case 46:return s.view.call(L"EraseDrawing").ok();
    case 47:return s.view.call(L"DrawLine",{a[0],a[1],a[2],a[3],a[4]}).ok();
    default:return false;
    }
    return s.shape.ptr();
}
}
