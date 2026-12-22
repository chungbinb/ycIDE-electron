#include "../include/yc_htmlview.hpp"
#include <windows.h>
#include <ole2.h>
#include <exdisp.h>
#include <mshtml.h>
namespace ychtml {
using Text=std::wstring;
struct Ole {
    HRESULT hr=OleInitialize(nullptr);
    ~Ole(){if(SUCCEEDED(hr))OleUninitialize();}
};
static bool ole(){static thread_local Ole apartment;return SUCCEEDED(apartment.hr);}
struct Host:IOleClientSite,IOleInPlaceSite,IOleInPlaceFrame {
    HWND window=nullptr;
    Text status;
    ULONG refs=1;
    IOleObject* obj=nullptr;
    IWebBrowser2* web=nullptr;
    IDispatch* document=nullptr;
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** dest) override{
        if(!dest)return E_POINTER;
        *dest=nullptr;
        if(id==IID_IUnknown||id==IID_IOleClientSite)*dest=static_cast<IOleClientSite*>(this);
        else if(id==IID_IOleInPlaceSite||id==IID_IOleWindow)*dest=static_cast<IOleInPlaceSite*>(this);
        else if(id==IID_IOleInPlaceFrame||id==IID_IOleInPlaceUIWindow)*dest=static_cast<IOleInPlaceFrame*>(this);
        if(!*dest)return E_NOINTERFACE;AddRef();return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override{return ++refs;}
    ULONG STDMETHODCALLTYPE Release() override{auto n=--refs;if(!n)delete this;return n;}
    HRESULT STDMETHODCALLTYPE SaveObject() override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE GetMoniker(DWORD,DWORD,IMoniker**) override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE GetContainer(IOleContainer** c) override{*c=nullptr;return E_NOINTERFACE;}
    HRESULT STDMETHODCALLTYPE ShowObject() override{return S_OK;}
    HRESULT STDMETHODCALLTYPE OnShowWindow(BOOL) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE RequestNewObjectLayout() override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE GetWindow(HWND* h) override{*h=window;return S_OK;}
    HRESULT STDMETHODCALLTYPE ContextSensitiveHelp(BOOL) override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE CanInPlaceActivate() override{return S_OK;}
    HRESULT STDMETHODCALLTYPE OnInPlaceActivate() override{return S_OK;}
    HRESULT STDMETHODCALLTYPE OnUIActivate() override{return S_OK;}
    HRESULT STDMETHODCALLTYPE GetWindowContext(IOleInPlaceFrame** frame,IOleInPlaceUIWindow** doc,RECT* pos,RECT* clip,OLEINPLACEFRAMEINFO* info) override{
        *frame=this;AddRef();*doc=nullptr;GetClientRect(window,pos);*clip=*pos;
        *info={sizeof(*info),FALSE,window,nullptr,0};return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Scroll(SIZE) override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE OnUIDeactivate(BOOL) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE OnInPlaceDeactivate() override{return S_OK;}
    HRESULT STDMETHODCALLTYPE DiscardUndoState() override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE DeactivateAndUndo() override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE OnPosRectChange(const RECT* r) override{
        IOleInPlaceObject* target=nullptr;
        if(!obj||FAILED(obj->QueryInterface(IID_IOleInPlaceObject,(void**)&target)))return E_FAIL;
        auto hr=target->SetObjectRects(r,r);target->Release();return hr;
    }
    HRESULT STDMETHODCALLTYPE GetBorder(RECT*) override{return INPLACE_E_NOTOOLSPACE;}
    HRESULT STDMETHODCALLTYPE RequestBorderSpace(const BORDERWIDTHS*) override{return INPLACE_E_NOTOOLSPACE;}
    HRESULT STDMETHODCALLTYPE SetBorderSpace(const BORDERWIDTHS*) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE SetActiveObject(IOleInPlaceActiveObject*,LPCOLESTR) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE InsertMenus(HMENU,OLEMENUGROUPWIDTHS*) override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE SetMenu(HMENU,HOLEMENU,HWND) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE RemoveMenus(HMENU) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE SetStatusText(LPCOLESTR s) override{status=s?s:L"";return S_OK;}
    HRESULT STDMETHODCALLTYPE EnableModeless(BOOL) override{return S_OK;}
    HRESULT STDMETHODCALLTYPE TranslateAccelerator(MSG*,WORD) override{return S_FALSE;}
    void close(){
        if(document){document->Release();document=nullptr;}
        if(web){web->Stop();web->Release();web=nullptr;}
        if(obj){obj->Close(OLECLOSE_NOSAVE);obj->SetClientSite(nullptr);obj->Release();obj=nullptr;}
    }
};
void Browser::init(void* w){
    if(!ole()||!IsWindow((HWND)w))return;
    p=std::shared_ptr<Host>(new Host,[](Host* h){h->close();h->Release();});
    p->window=(HWND)w;
    if(FAILED(CoCreateInstance(CLSID_WebBrowser,nullptr,CLSCTX_INPROC_SERVER,IID_IOleObject,(void**)&p->obj)))return;
    RECT r{};GetClientRect(p->window,&r);
    if(FAILED(p->obj->SetClientSite(p.get()))||FAILED(OleSetContainedObject((IOleClientSite*)p.get(),TRUE))||
       FAILED(p->obj->DoVerb(OLEIVERB_INPLACEACTIVATE,nullptr,p.get(),0,p->window,&r))||
       FAILED(p->obj->QueryInterface(IID_IWebBrowser2,(void**)&p->web))){p->close();return;}
    p->web->put_Silent(VARIANT_TRUE);
}
void Browser::execute(int n){
    if(!p||!p->web)return;auto w=p->web;
    switch(n){
        case 0:w->GoForward();break;case 1:w->GoBack();break;case 2:w->GoHome();break;
        case 3:w->GoSearch();break;case 4:w->Refresh();break;case 5:w->Stop();break;
        default:if(n>=6&&n<=9){
            OLECMDID ids[]={OLECMDID_SAVEAS,OLECMDID_PRINT,OLECMDID_PRINTPREVIEW,OLECMDID_PAGESETUP};
            w->ExecWB(ids[n-6],OLECMDEXECOPT_PROMPTUSER,nullptr,nullptr);
        }
    }
}
void Browser::navigate(const wchar_t* url,const wchar_t* chm,const wchar_t* target){
    if(!p||!p->web)return;
    Text path=*chm?L"mk:@MSITStore:"+Text(chm)+L"::/"+url:Text(url);
    BSTR s=SysAllocString(path.c_str());VARIANT frame{};
    if(*target){frame.vt=VT_BSTR;frame.bstrVal=SysAllocString(target);}
    p->web->Navigate(s,nullptr,&frame,nullptr,nullptr);SysFreeString(s);VariantClear(&frame);
}
bool Browser::post(const wchar_t* url,const std::vector<unsigned char>& bytes,const wchar_t* headers){
    if(!p||!p->web||bytes.size()>ULONG_MAX)return false;
    VARIANT body{},head{};body.vt=VT_ARRAY|VT_UI1;body.parray=SafeArrayCreateVector(VT_UI1,0,ULONG(bytes.size()));
    if(!body.parray)return false;
    if(!bytes.empty())memcpy(body.parray->pvData,bytes.data(),bytes.size());
    BSTR s=SysAllocString(url);head.vt=VT_BSTR;head.bstrVal=SysAllocString(headers);
    auto hr=p->web->Navigate(s,nullptr,nullptr,&body,&head);
    VariantClear(&body);VariantClear(&head);SysFreeString(s);return SUCCEEDED(hr);
}
intptr_t Browser::object(bool doc){
    if(!p||!p->web)return 0;
    if(!doc)return (intptr_t)(IDispatch*)p->web;
    if(p->document)p->document->Release();p->document=nullptr;
    p->web->get_Document(&p->document);return (intptr_t)p->document;
}
static Text take(BSTR s){Text t=s?s:L"";SysFreeString(s);return t;}
Text Browser::type(){
    auto doc=(IDispatch*)object(true);IHTMLDocument2* html=nullptr;BSTR t=nullptr;
    if(doc&&SUCCEEDED(doc->QueryInterface(IID_IHTMLDocument2,(void**)&html))){html->get_mimeType(&t);html->Release();}
    return take(t);
}
Text Browser::status()const{return p?p->status:Text();}
int Browser::zoom(int value){
    if(!p||!p->web)return 0;
    VARIANT v{};v.vt=VT_I4;v.lVal=value;
    if(value>=0)p->web->ExecWB(OLECMDID_ZOOM,OLECMDEXECOPT_DONTPROMPTUSER,&v,nullptr);
    else p->web->ExecWB(OLECMDID_ZOOM,OLECMDEXECOPT_DONTPROMPTUSER,nullptr,&v);
    int result=v.vt==VT_I4?v.lVal:0;VariantClear(&v);return result;
}
Text Browser::location(bool title){
    if(!p||!p->web)return {};BSTR s=nullptr;
    if(title){
        IHTMLDocument2* doc=nullptr;IDispatch* dispatch=nullptr;
        p->web->get_Document(&dispatch);
        if(dispatch){
            if(SUCCEEDED(dispatch->QueryInterface(IID_IHTMLDocument2,(void**)&doc))){
                doc->get_title(&s);doc->Release();
            }dispatch->Release();
        }
        if(!s)p->web->get_LocationName(&s);
    }else p->web->get_LocationURL(&s);return take(s);
}
bool Browser::busy(){VARIANT_BOOL b=0;return p&&p->web&&SUCCEEDED(p->web->get_Busy(&b))&&b;}
bool Browser::ready(){READYSTATE s{};return p&&p->web&&SUCCEEDED(p->web->get_ReadyState(&s))&&s==READYSTATE_COMPLETE;}
bool Browser::flag(bool silent,int n){
    if(!p||!p->web)return false;
    VARIANT_BOOL b=n?VARIANT_TRUE:VARIANT_FALSE;
    if(n>=0)return SUCCEEDED(silent?p->web->put_Silent(b):p->web->put_Offline(b));
    return SUCCEEDED(silent?p->web->get_Silent(&b):p->web->get_Offline(&b))&&b;
}
Browser& browser(void* w){
    static thread_local Browser empty;auto b=(Browser*)GetWindowLongPtrW((HWND)w,GWLP_USERDATA);return b?*b:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){
        auto v=new Browser;SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)v);v->init(w);
    }else if(msg==WM_SIZE){
        auto& v=browser(w);RECT r;GetClientRect(w,&r);if(v.p&&v.p->obj)v.p->OnPosRectChange(&r);
    }else if(msg==WM_DESTROY){
        auto v=(Browser*)GetWindowLongPtrW(w,GWLP_USERDATA);SetWindowLongPtrW(w,GWLP_USERDATA,0);delete v;
    }
    return DefWindowProcW(w,msg,a,b);
}
}
extern "C" void htmlview_register_window_units(HINSTANCE instance){
    WNDCLASSW c{};c.hInstance=instance;c.lpszClassName=L"YcHtmlView";c.lpfnWndProc=ychtml::proc;
    c.hCursor=LoadCursor(nullptr,IDC_ARROW);RegisterClassW(&c);
}
