#include "../include/yc_eword2000.hpp"
#include <windows.h>
#include <oleauto.h>
#include <map>
#include <algorithm>
#include <vector>
namespace ycword {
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
    V app,docs,doc,selection,shapes;
    V selected(){selection=app.get(L"Selection");return selection;}
};
Word::Word(){init();p=std::make_shared<State>();}
Word& instance(const wchar_t* name){init();static thread_local std::map<std::wstring,Word> items;return items[name];}
void Word::release(){p=std::make_shared<State>();}
void Word::attach(void* d){release();p->app=V((IDispatch*)d);}
bool Word::create(){
    if(p->app.ptr())return true;
    CLSID id;IDispatch* app=nullptr;
    if(FAILED(CLSIDFromProgID(L"Word.Application",&id))||
       FAILED(CoCreateInstance(id,nullptr,CLSCTX_LOCAL_SERVER,IID_IDispatch,(void**)&app)))return false;
    attach(app);app->Release();return true;
}
intptr_t Word::object(int i){
    if(i==10)p->selected();
    return (intptr_t)(i==2?p->app:i==8?p->docs:i==9?p->doc:i==10?p->selection:p->shapes).ptr();
}
void Word::quit(){if(p->app.call(L"Quit").ok())release();}
void Word::activate(){visible(1);p->app.call(L"Activate");}
bool Word::bind(Word& w,bool append){
    auto docs=w.p->app.get(L"Documents");if(!docs.ptr())return false;
    auto app=w.p->app;release();p->app=app;p->docs=docs;
    if(append)return add();
    p->doc=app.get(L"ActiveDocument");return true;
}
bool Word::macro(const wchar_t* name){return name&&*name&&p->app.call(L"Run",{name}).ok();}
bool Word::add(){auto d=p->docs.call(L"Add");if(!d.ptr())return false;p->doc=d;return true;}
bool Word::open(const wchar_t* file){
    auto d=p->docs.call(L"Open",{file});if(!d.ptr())return false;p->doc=d;return true;
}
void Word::save(const wchar_t* file){if(file&&*file)p->doc.call(L"SaveAs",{file});else p->doc.call(L"Save");}
void Word::preview(bool on){p->doc.call(on?L"PrintPreview":L"ClosePrintPreview");}
void Word::print(bool bg,bool append,int range,const wchar_t* output,const wchar_t* from,const wchar_t* to,
                 int item,int copies,const wchar_t* pages,int pageType,bool printFile,bool collate,int x,int y,int width,int height){
    auto optional=[](const wchar_t* s){return s&&*s?V(s):V::missing();};
    p->doc.call(L"PrintOut",{bg,append,range,optional(output),optional(from),optional(to),item,copies,optional(pages),
        pageType,printFile,collate,V::missing(),V::missing(),x,y,width?V(width):V::missing(),height?V(height):V::missing()});
}
void Word::type(int k,const wchar_t* text){
    auto s=p->selected();if(k==0)s.call(L"TypeText",{text});else if(k==1)s.call(L"TypeParagraph");else if(k==2)s.call(L"TypeBackspace");
}
void Word::select(){p->selected().call(L"WholeStory");}
void Word::go(int what,int which,int count,const wchar_t* name){p->selected().call(L"GoTo",{what,which,count,*name?V(name):V::missing()});}
void Word::move(int k,int unit,int count,int extend){
    const wchar_t* keys[]={L"MoveLeft",L"MoveRight",L"MoveUp",L"MoveDown"};
    if(k>=0&&k<4)p->selected().call(keys[k],{unit,count,extend});
}
bool Word::shapes(Word& w){
    auto shapes=w.p->doc.get(L"Shapes");if(!shapes.ptr())return false;
    release();p->shapes=shapes;return true;
}
bool Word::picture(const wchar_t* path,bool link,bool save,double x,double y,double w,double h){
    return p->shapes.call(L"AddPicture",{path,link,save,x,y,w,h}).ptr()!=nullptr;
}
bool Word::shape(int type,double x,double y,double w,double h){
    return p->shapes.call(L"AddShape",{type,x,y,w,h}).ptr()!=nullptr;
}
bool Word::box(const wchar_t* text,int orientation,double x,double y,double w,double h){
    auto obj=p->shapes.call(L"AddTextbox",{orientation,x,y,w,h});
    return obj.get(L"TextFrame").get(L"TextRange").set(L"Text",text);
}
bool Word::art(const wchar_t* text,int preset,const wchar_t* font,double size,bool bold,bool italic,double x,double y){
    return p->shapes.call(L"AddTextEffect",{preset,text,font,size,bold?-1:0,italic?-1:0,x,y}).ptr()!=nullptr;
}
bool Word::close(){
    if(!p->doc.call(L"Close").ok())return false;
    p->doc=V();p->selection=V();return true;
}
bool Word::visible(int v){if(v>=0)return p->app.set(L"Visible",bool(v));return p->app.get(L"Visible").number(0)!=0;}
std::wstring Word::version(){return p->app.get(L"Version").text();}
int Word::count(){return p->docs.get(L"Count").number(0);}
std::wstring Word::content(const wchar_t* text){
    auto range=p->doc.get(L"Content");if(text)range.set(L"Text",text);return range.get(L"Text").text();
}
}
