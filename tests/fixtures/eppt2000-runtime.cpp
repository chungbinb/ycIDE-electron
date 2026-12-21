#include "../../lib/eppt2000/include/yc_eppt2000.hpp"
#include <windows.h>
#include <cassert>
#include <oleauto.h>
struct Mock:IDispatch{
    ULONG refs=1;bool changed=false;
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID,void** p)override{*p=this;AddRef();return S_OK;}
    ULONG STDMETHODCALLTYPE AddRef()override{return ++refs;}
    ULONG STDMETHODCALLTYPE Release()override{return --refs;}
    HRESULT STDMETHODCALLTYPE GetTypeInfoCount(UINT* n)override{*n=0;return S_OK;}
    HRESULT STDMETHODCALLTYPE GetTypeInfo(UINT,LCID,ITypeInfo**)override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE GetIDsOfNames(REFIID,LPOLESTR* s,UINT,LCID,DISPID* id)override{
        *id=!wcscmp(s[0],L"AddShape")?2:!wcscmp(s[0],L"Presentations")?1:3;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Invoke(DISPID id,REFIID,LCID,WORD flags,DISPPARAMS* args,VARIANT* ret,EXCEPINFO*,UINT*)override{
        if(id==1)assert(flags==DISPATCH_PROPERTYGET);
        if(id==2){
            auto v=args->rgvarg;
            assert(flags==DISPATCH_METHOD&&args->cArgs==5);
            assert(v[0].lVal==40&&v[4].lVal==1);
            changed=true;
        }
        if(ret){ret->vt=VT_DISPATCH;ret->pdispVal=this;AddRef();}return S_OK;
    }
};
int main(){
    Mock fake;
    {
        yceppt2000::Office app,doc;
        app.attach(&fake);assert(doc.bind(app,1));
        assert(doc.run(19,{1,12}));assert(doc.run(24,{1,10,20,30,40}));
        assert(fake.changed);
    }
    assert(fake.refs==1);
}
