#include "../../lib/eword2000/include/yc_eword2000.hpp"
#include <windows.h>
#include <cassert>
#include <oleauto.h>
struct Fake:IDispatch{
    ULONG refs=1;bool typed=false,drawn=false;
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID,void** p)override{*p=this;AddRef();return S_OK;}
    ULONG STDMETHODCALLTYPE AddRef()override{return ++refs;}
    ULONG STDMETHODCALLTYPE Release()override{return --refs;}
    HRESULT STDMETHODCALLTYPE GetTypeInfoCount(UINT* n)override{*n=0;return S_OK;}
    HRESULT STDMETHODCALLTYPE GetTypeInfo(UINT,LCID,ITypeInfo**)override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE GetIDsOfNames(REFIID,LPOLESTR* names,UINT,LCID,DISPID* id)override{
        const wchar_t* methods[]={L"Documents",L"Add",L"Selection",L"TypeText",L"Shapes",L"AddShape"};
        for(int i=0;i<6;i++)if(!wcscmp(names[0],methods[i])){*id=i+1;return S_OK;}
        return DISP_E_UNKNOWNNAME;
    }
    HRESULT STDMETHODCALLTYPE Invoke(DISPID id,REFIID,LCID,WORD,DISPPARAMS* params,VARIANT* result,EXCEPINFO*,UINT*)override{
        auto v=params->rgvarg;
        if(id==4)typed=params->cArgs==1&&v[0].vt==VT_BSTR&&!wcscmp(v[0].bstrVal,L"示例");
        if(id==6)drawn=params->cArgs==5&&v[0].dblVal==40&&v[1].dblVal==30&&v[2].dblVal==20&&v[3].dblVal==10&&v[4].lVal==1;
        if(result){result->vt=VT_DISPATCH;result->pdispVal=this;AddRef();}
        return S_OK;
    }
};
int main(){
    Fake fake;
    {
        ycword::Word app,docs,shapes;
        assert(!docs.add()&&!shapes.shapes(docs));
        app.attach(&fake);assert(docs.bind(app,true));docs.type(0,L"示例");
        assert(shapes.shapes(docs)&&shapes.shape(1,10,20,30,40));
        assert(fake.typed&&fake.drawn);
    }
    assert(fake.refs==1);
}
