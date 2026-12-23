#pragma once
#include <oleacc.h>
#include <unordered_map>

// A managed IDispatch view over the standard MSAA object of a window on this
// thread. Do not expose its raw IAccessible interface or escape via accParent.
namespace yc_acc {
using yc_automation::Value;
struct Node;
inline thread_local std::unordered_map<IDispatch*,Node*> nodes;

inline bool local(HWND h){
    return h&&GetWindowThreadProcessId(h,nullptr)==GetCurrentThreadId();
}
inline bool inside(HWND root,HWND h){
    return local(h)&&local(root)&&(h==root||IsChild(root,h));
}
inline bool localChildren(HWND h){
    for(HWND child=GetWindow(h,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT))
        if(!local(child))return false;
    return true;
}
struct Node final:IDispatch {
    LONG refs=1;
    HWND root,window;
    IAccessible* acc;
    Node* parent;
    LONG index;
    LONG pointChild=CHILDID_SELF;
    Node(HWND owner,HWND h,IAccessible* p,Node* up,LONG i)
        :root(owner),window(h),acc(p),parent(up),index(i){
        if(parent)parent->AddRef();
        nodes.emplace(this,this);
    }
    bool valid()const{return inside(root,window);}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid,void** out)override{
        if(!out)return E_POINTER;
        *out=nullptr;
        if(iid!=IID_IUnknown&&iid!=IID_IDispatch)return E_NOINTERFACE;
        *out=static_cast<IDispatch*>(this);AddRef();return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef()override{return InterlockedIncrement(&refs);}
    ULONG STDMETHODCALLTYPE Release()override{
        LONG n=InterlockedDecrement(&refs);
        if(!n){
            nodes.erase(this);
            acc->Release();
            if(parent)parent->Release();
            delete this;
        }
        return n;
    }
    HRESULT STDMETHODCALLTYPE GetTypeInfoCount(UINT* count)override{
        if(!count)return E_POINTER;
        *count=0;return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetTypeInfo(UINT,LCID,ITypeInfo**)override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE GetIDsOfNames(REFIID iid,LPOLESTR* names,UINT n,LCID locale,DISPID* ids)override{
        if(!valid())return E_ACCESSDENIED;
        return acc->GetIDsOfNames(iid,names,n,locale,ids);
    }
    HRESULT STDMETHODCALLTYPE Invoke(DISPID id,REFIID iid,LCID locale,WORD flags,DISPPARAMS* args,
        VARIANT* result,EXCEPINFO* error,UINT* bad)override{
        if(!valid()||!result||!args||flags!=DISPATCH_PROPERTYGET)return E_ACCESSDENIED;
        if(id==DISPID_ACC_PARENT){
            if(!parent||!parent->valid())return S_FALSE;
            result->vt=VT_DISPATCH;result->pdispVal=parent;parent->AddRef();return S_OK;
        }
        switch(id){
        case DISPID_ACC_NAME:case DISPID_ACC_VALUE:case DISPID_ACC_DESCRIPTION:
        case DISPID_ACC_ROLE:case DISPID_ACC_STATE:case DISPID_ACC_HELP:
        case DISPID_ACC_KEYBOARDSHORTCUT:case DISPID_ACC_DEFAULTACTION:case DISPID_ACC_CHILDCOUNT:break;
        default:return E_ACCESSDENIED;
        }
        if(!localChildren(window))return E_ACCESSDENIED;
        if(id==DISPID_ACC_VALUE&&yc_controls::named(window,L"Edit")&&(GetWindowLongW(window,GWL_STYLE)&ES_PASSWORD))
            return E_ACCESSDENIED;
        if(args->cArgs>1||(args->cArgs&&args->rgvarg[0].vt!=VT_I4))return DISP_E_TYPEMISMATCH;
        Value scalar;
        HRESULT hr=acc->Invoke(id,iid,locale,flags,args,&scalar.v,error,bad);
        if(FAILED(hr))return hr;
        if(scalar.v.vt!=VT_I4&&scalar.v.vt!=VT_BSTR&&scalar.v.vt!=VT_EMPTY)return E_ACCESSDENIED;
        return VariantCopy(result,&scalar.v);
    }
};
inline Node* node(const Value& v){
    const auto it=nodes.find(v.dispatch());
    return it!=nodes.end()&&it->second->valid()?it->second:nullptr;
}
inline Value wrapped(HWND root,HWND h,IAccessible* acc,Node* parent,int index){
    Value result;
    if(!acc)return result;
    if(!inside(root,h)){acc->Release();return result;}
    result.v.vt=VT_DISPATCH;
    result.v.pdispVal=new Node(root,h,acc,parent,index);
    return result;
}
inline Value standard(HWND h,LONG object){
    if(!local(h)||!localChildren(h))return {};
    yc_automation::init();
    IAccessible* p=nullptr;
    if(FAILED(CreateStdAccessibleObject(h,object,IID_IAccessible,(void**)&p)))return {};
    return wrapped(h,h,p,nullptr,0);
}
inline Value open(int handle){
    return standard(yc_controls::owned(handle),OBJID_WINDOW);
}
inline Value resolve(Node* source,const Value& input,int index){
    if(!source->valid())return {};
    IDispatch* dispatch=nullptr;
    if(input.v.vt==VT_I4){
        if(input.v.lVal<0)return {};
        if(input.v.lVal==CHILDID_SELF){
            Value result;result.v.vt=VT_DISPATCH;result.v.pdispVal=source;source->AddRef();
            return result;
        }
        if(FAILED(source->acc->get_accChild(input.v,&dispatch))||!dispatch)return input;
    }else if(input.dispatch()){
        dispatch=input.dispatch();dispatch->AddRef();
    }
    if(!dispatch)return {};
    IAccessible* p=nullptr;
    HRESULT hr=dispatch->QueryInterface(IID_IAccessible,(void**)&p);
    dispatch->Release();
    if(FAILED(hr)||!p)return {};
    HWND h=nullptr;
    if(FAILED(WindowFromAccessibleObject(p,&h))||!inside(source->root,h)){
        p->Release();return {};
    }
    return wrapped(source->root,h,p,source,index);
}
// Do not use AccessibleObjectFromPoint: the unrestricted helper can bind
// to another application before the caller can check who owns the window.
inline HWND localPoint(POINT pt){
    HWND h=WindowFromPoint(pt);
    return local(h)?h:nullptr;
}
inline Value hit(const Value& source,int x,int y){
    HWND h=localPoint({x,y});
    if(!h)return {};
    auto n=node(source);
    if(!n||!inside(n->window,h)||!localChildren(n->window)||!localChildren(h))return {};
    Value result;
    if(n->acc->accHitTest(x,y,&result.v)!=S_OK)return {};
    return resolve(n,result,0);
}
inline Value point(int x,int y){
    HWND h=localPoint({x,y});
    if(!h||!localChildren(h))return {};
    POINT pt{x,y};
    RECT rc{};
    const bool client=GetClientRect(h,&rc)&&ScreenToClient(h,&pt)&&PtInRect(&rc,pt);
    Value container=standard(h,client?OBJID_CLIENT:OBJID_WINDOW);
    if(client&&!node(container))container=standard(h,OBJID_WINDOW);
    auto parent=node(container);
    if(!parent)return {};
    Value result=hit(container,x,y);
    // A simple list item has no IDispatch of its own. Keep its parent and
    // child ID together so the EC class can reconstruct m_parent + m_id.
    if(result.v.vt==VT_I4&&result.v.lVal>0){
        parent->pointChild=result.v.lVal;
        return container;
    }
    return result;
}
inline int pointChild(const Value& source){
    auto n=node(source);
    return n?n->pointChild:0;
}
inline Value child(Node* n,int index){
    if(!n||!n->valid()||!localChildren(n->window)||index<=0)return {};
    LONG count=0;
    Value v;
    if(FAILED(AccessibleChildren(n->acc,index-1,1,&v.v,&count))||count!=1)return {};
    return resolve(n,v,index);
}
inline Value relative(const Value& source,int operation,int arg,int id){
    auto n=node(source);
    if(!n||!localChildren(n->window))return {};
    Value result;
    LONG count=0;
    switch(operation){
    case 1:return child(n,arg);
    case 2:
        if(!inside(n->window,GetFocus())||FAILED(n->acc->get_accFocus(&result.v)))return {};
        break;
    case 3:
        if(FAILED(n->acc->get_accSelection(&result.v)))return {};
        break;
    case 4:
        if(arg<NAVDIR_MIN+1||arg>=NAVDIR_MAX||id<0)return {};
        if(arg==NAVDIR_FIRSTCHILD||arg==NAVDIR_LASTCHILD){
            if(id||FAILED(n->acc->get_accChildCount(&count))||count<1)return {};
            return child(n,arg==NAVDIR_FIRSTCHILD?1:count);
        }
        // Never let a top-level node navigate into the desktop or a sibling.
        if(!id){
            if(!n->parent||n->index<=0)return {};
            if(arg==NAVDIR_NEXT||arg==NAVDIR_PREVIOUS)
                return child(n->parent,n->index+(arg==NAVDIR_NEXT?1:-1));
        }
        if(FAILED(n->acc->accNavigate(arg,Value(id).v,&result.v)))return {};
        break;
    default:return {};
    }
    return resolve(n,result,0);
}
inline int handle(const Value& v){
    auto p=node(v);
    return p?int(INT_PTR(p->window)):0;
}
inline Text label(bool state,DWORD value){
    wchar_t name[512]{};
    if(!state)return GetRoleTextW(value,name,512)?Text(name):Text{};
    if(!value)return GetStateTextW(0,name,512)?Text(name):Text{};
    Text all;
    for(DWORD flag=1;flag<=STATE_SYSTEM_ALERT_HIGH;flag<<=1){
        if((value&flag)&&GetStateTextW(flag,name,512)){all+=name;all+=L',';}
    }
    return all;
}
inline Bytes bounds(const Value& v,int id){
    auto p=node(v);
    LONG dims[4]{};
    if(!p||id<0||!localChildren(p->window)||
       FAILED(p->acc->accLocation(dims,dims+1,dims+2,dims+3,Value(id).v)))return {};
    Bytes b(sizeof dims);
    memcpy(b.data(),dims,sizeof dims);
    return b;
}
}
