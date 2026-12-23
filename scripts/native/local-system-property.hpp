#pragma once
#include <wbemidl.h>

// Local, read-only projection. The caller provides a field name, never a
// namespace, machine name or WQL fragment. COM pointers stay in this frame.
namespace yc_local_property {
template<typename T> struct Ref {
    T* p=nullptr;
    ~Ref(){if(p)p->Release();}
};
struct Apartment {
    HRESULT hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    ~Apartment(){if(SUCCEEDED(hr))CoUninitialize();}
};
inline bool open(const wchar_t* statement,Ref<IEnumWbemClassObject>& rows){
    using yc_automation::Value;
    CLSID cls{};
    Ref<IWbemLocator> locator;
    if(FAILED(CLSIDFromString(L"{4590F811-1D3A-11D0-891F-00AA004B2E24}",&cls))||
       FAILED(CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IWbemLocator),(void**)&locator.p)))return {};
    Ref<IWbemServices> services;
    Value ns(L"ROOT\\CIMV2");
    if(FAILED(locator.p->ConnectServer(ns.v.bstrVal,nullptr,nullptr,nullptr,0,nullptr,nullptr,&services.p)))return {};
    if(FAILED(CoSetProxyBlanket(services.p,RPC_C_AUTHN_WINNT,RPC_C_AUTHZ_NONE,nullptr,RPC_C_AUTHN_LEVEL_CALL,
        RPC_C_IMP_LEVEL_IMPERSONATE,nullptr,EOAC_NONE)))return {};
    Value language(L"WQL"),sql(statement);
    return SUCCEEDED(services.p->ExecQuery(language.v.bstrVal,sql.v.bstrVal,WBEM_FLAG_FORWARD_ONLY|WBEM_FLAG_RETURN_IMMEDIATELY,nullptr,&rows.p));
}
inline yc_automation::Value query(const std::wstring& field,const std::wstring& disk,int cpu=0){
    using yc_automation::Value;
    if(field.empty()||field.size()>96||field.find_first_not_of(L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_")!=std::wstring::npos)return {};
    Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return {};
    Ref<IEnumWbemClassObject> rows;
    if(!open(cpu?L"SELECT * FROM Win32_Processor":disk.empty()?L"SELECT * FROM Win32_OperatingSystem":L"SELECT * FROM Win32_DiskDrive",rows))return {};
    for(;;){
        Ref<IWbemClassObject> item;
        ULONG fetched=0;
        if(rows.p->Next(3000,1,&item.p,&fetched)!=S_OK||!fetched)return {};
        if(cpu>1){--cpu;continue;}
        if(!disk.empty()){
            Value name;
            if(FAILED(item.p->Get(L"Name",0,&name.v,nullptr,nullptr))||_wcsicmp(name.text().c_str(),disk.c_str()))continue;
        }
        Value value;
        if(FAILED(item.p->Get(field.c_str(),0,&value.v,nullptr,nullptr)))return {};
        return value;
    }
}
}
