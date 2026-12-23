#pragma once
// Never call an address supplied in an integer. These COM handles are
// apartment-local and reference only interfaces obtained through COM.
#include <atomic>
namespace yc_refs {
struct Entry {
    IUnknown* p=nullptr;
    unsigned refs=1;
    ~Entry(){while(refs&&p){--refs;p->Release();}}
};
struct Context {
    yc_local_property::Apartment apartment;
    std::map<int,std::unique_ptr<Entry>> table;
    int adopt(IUnknown* p){
        if(!p)return 0;
        auto value=std::make_unique<Entry>();
        value->p=p;
        static std::atomic<unsigned> next{1};
        auto id=next.fetch_add(1);
        if(!id||id>INT_MAX||table.size()>=65536)return 0;
        table.emplace(int(id),std::move(value));
        return int(id);
    }
    int connect(const Text& ns){
        if(ns.empty()||ns.size()>256||ns.find(L'\0')!=Text::npos||
           (_wcsicmp(ns.c_str(),L"root")&&_wcsnicmp(ns.c_str(),L"root\\",5)))return 0;
        for(auto c:ns)if(!iswalnum(c)&&c!=L'_'&&c!=L'\\')return 0;
        CLSID cls{};
        yc_local_property::Ref<IWbemLocator> locator;
        if(FAILED(CLSIDFromString(L"{4590F811-1D3A-11D0-891F-00AA004B2E24}",&cls))||
           FAILED(CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IWbemLocator),(void**)&locator.p)))return 0;
        yc_automation::Value name(ns.c_str());
        IWbemServices* p=nullptr;
        if(FAILED(locator.p->ConnectServer(name.v.bstrVal,nullptr,nullptr,nullptr,WBEM_FLAG_CONNECT_USE_MAX_WAIT,nullptr,nullptr,&p)))return 0;
        return adopt(p);
    }
    int capture(const yc_automation::Value& v){
        IUnknown* p=v.v.vt==VT_UNKNOWN?v.v.punkVal:v.v.vt==VT_DISPATCH?v.v.pdispVal:nullptr;
        if(!p)return 0;
        p->AddRef();
        return adopt(p);
    }
    int change(int id,bool retain){
        auto it=table.find(id);
        if(it==table.end())return 0;
        Entry* e=it->second.get();
        if(retain){
            if(e->refs>=INT_MAX)return 0;
            ++e->refs;
            e->p->AddRef();
            return int(e->refs);
        }
        auto count=--e->refs;
        auto p=e->p;
        if(!count)table.erase(it);
        p->Release();
        return int(count);
    }
    HRESULT query(int id,int input,int& output){
        output=0;
        auto it=table.find(id);
        if(it==table.end())return E_POINTER;
        IID iid{};
        {
            std::lock_guard<std::mutex> guard(yc_buffers::arena.mutex);
            auto bytes=yc_buffers::arena.range(input);
            if(bytes.len<sizeof(iid))return E_INVALIDARG;
            memcpy(&iid,bytes.data,sizeof(iid));
        }
        IUnknown* p=nullptr;
        auto hr=it->second->p->QueryInterface(iid,(void**)&p);
        if(FAILED(hr))return hr;
        output=adopt(p);
        return output?S_OK:E_OUTOFMEMORY;
    }
    int call(int id,int slot,int iid,int address){
        if(slot==1||slot==2)return change(id,slot==1);
        if(slot!=0)return E_NOTIMPL;
        {
            std::lock_guard<std::mutex> guard(yc_buffers::arena.mutex);
            if(yc_buffers::arena.range(address).len<4)return E_POINTER;
        }
        int result=0;
        auto hr=query(id,iid,result);
        std::lock_guard<std::mutex> guard(yc_buffers::arena.mutex);
        yc_buffers::arena.integer(address,0,4,true,result);
        return hr;
    }
};
// Return the 16-byte EC representation. The BSTR is copied with its byte
// length prefix, with no pointer into the caller's VARIANT.
inline int variant(const yc_automation::Value& source){
    std::lock_guard<std::mutex> lock(yc_buffers::arena.mutex);
    auto& v=source.v;
    BYTE data[16]{};
    memcpy(data,&v.vt,2);
    switch(v.vt){
    case VT_EMPTY:case VT_NULL:break;
    case VT_UI1:case VT_I1:memcpy(data+8,&v.bVal,1);break;
    case VT_UI2:case VT_I2:case VT_BOOL:memcpy(data+8,&v.iVal,2);break;
    case VT_INT:case VT_UINT:case VT_UI4:case VT_I4:case VT_R4:case VT_ERROR:memcpy(data+8,&v.lVal,4);break;
    case VT_I8:case VT_UI8:case VT_R8:case VT_DATE:case VT_CY:memcpy(data+8,&v.dblVal,8);break;
    case VT_BSTR:{
        auto length=SysStringByteLen(v.bstrVal);
        auto id=yc_buffers::arena.make(size_t(length)+6);
        if(!id)return 0;
        auto p=yc_buffers::arena.range(id).data;
        memcpy(p,&length,4);
        if(length)memcpy(p+4,v.bstrVal,length);
        uint32_t address=uint32_t(id)+4;
        memcpy(data+8,&address,4);
        break;
    }
    default:return 0;
    }
    return yc_buffers::arena.make(16,data);
}
inline Context& context(){static thread_local Context instance;return instance;}
}
