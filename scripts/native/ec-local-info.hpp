#pragma once
#include "ec-enumerate.hpp"

namespace yc_local_info {
using namespace ycbridge;
struct Handle {
    SC_HANDLE value;
    ~Handle(){if(value)CloseServiceHandle(value);}
};

// The Win32 service buffers contain native pointers. Copy only the requested
// fields into length-prefixed text before the OS buffers leave this function.
inline Text description(SC_HANDLE service){
    DWORD size=0;
    QueryServiceConfig2W(service,SERVICE_CONFIG_DESCRIPTION,nullptr,0,&size);
    if(size<sizeof(SERVICE_DESCRIPTIONW)||size>8192)return {};
    Bytes buffer(size);
    if(!QueryServiceConfig2W(service,SERVICE_CONFIG_DESCRIPTION,buffer.data(),size,&size))return {};
    auto detail=reinterpret_cast<const SERVICE_DESCRIPTIONW*>(buffer.data());
    return detail->lpDescription?Text(detail->lpDescription):Text{};
}
inline Text serviceText(const Text& name,bool display){
    if(name.empty()||name.size()>256||name.find_first_of(L"\\/")!=Text::npos)return {};
    Handle manager{OpenSCManagerW(nullptr,nullptr,SC_MANAGER_CONNECT)};
    if(!manager.value)return {};
    if(display){
        wchar_t label[257]{};
        DWORD length=257;
        return GetServiceDisplayNameW(manager.value,name.c_str(),label,&length)?Text(label):Text{};
    }
    Handle service{OpenServiceW(manager.value,name.c_str(),SERVICE_QUERY_CONFIG)};
    return service.value?description(service.value):Text{};
}

inline Text accountLabel(const wchar_t* account){
    if(!account)return {};
    Text upper(account);
    CharUpperBuffW(upper.data(),DWORD(upper.size()));
    if(upper.find(L"LOCALSERVICE")!=Text::npos)return L"本地服务";
    if(upper.find(L"NETWORKSERVICE")!=Text::npos)return L"网络服务";
    if(upper.find(L"LOCALSYSTEM")!=Text::npos)return L"本地系统";
    return upper;
}
inline Text startupLabel(SC_HANDLE service,DWORD start){
    // Process isolation and delayed auto-start are independent settings.
    if(start==SERVICE_AUTO_START){
        SERVICE_DELAYED_AUTO_START_INFO delay{};
        DWORD needed=0;
        auto ok=QueryServiceConfig2W(service,SERVICE_CONFIG_DELAYED_AUTO_START_INFO,
            reinterpret_cast<BYTE*>(&delay),sizeof(delay),&needed);
        return ok&&delay.fDelayedAutostart?L"自动(延迟启动)":L"自动";
    }
    if(start==SERVICE_DEMAND_START)return L"手动";
    if(start==SERVICE_DISABLED)return L"禁用";
    return {};
}
inline bool appendService(Bytes& out,SC_HANDLE manager,const ENUM_SERVICE_STATUS_PROCESSW& row,bool extended){
    using yc_enumerate::append;
    auto& status=row.ServiceStatusProcess;
    Text details,path,start,account;
    Handle service{OpenServiceW(manager,row.lpServiceName,SERVICE_QUERY_CONFIG)};
    if(service.value){
        DWORD length=0;
        QueryServiceConfigW(service.value,nullptr,0,&length);
        if(length>=sizeof(QUERY_SERVICE_CONFIGW)&&length<=8192){
            Bytes buffer(length);
            auto config=reinterpret_cast<QUERY_SERVICE_CONFIGW*>(buffer.data());
            if(QueryServiceConfigW(service.value,config,length,&length)){
                if(config->lpBinaryPathName)path=config->lpBinaryPathName;
                start=startupLabel(service.value,config->dwStartType);
                account=accountLabel(config->lpServiceStartName);
                details=description(service.value);
            }
        }
    }
    return append(out,row.lpServiceName)&&append(out,row.lpDisplayName?row.lpDisplayName:L"")&&
        append(out,details)&&append(out,path)&&append(out,start)&&append(out,std::to_wstring(status.dwCurrentState))&&
        append(out,account)&&(!extended||append(out,std::to_wstring(status.dwProcessId)));
}
inline Bytes services(int state,bool extended,const Text* match=nullptr){
    if(state!=SERVICE_ACTIVE&&state!=SERVICE_INACTIVE&&state!=SERVICE_STATE_ALL)return {};
    if(match&&(match->empty()||match->size()>256))return {};
    Handle manager{OpenSCManagerW(nullptr,nullptr,SC_MANAGER_ENUMERATE_SERVICE|SC_MANAGER_CONNECT)};
    if(!manager.value)return {};
    Bytes result,buffer(256*1024);
    DWORD resume=0;
    for(;;){
        DWORD needed=0,count=0,previous=resume;
        auto done=EnumServicesStatusExW(manager.value,SC_ENUM_PROCESS_INFO,SERVICE_WIN32,DWORD(state),
            buffer.data(),DWORD(buffer.size()),&needed,&count,&resume,nullptr);
        if(!done&&(GetLastError()!=ERROR_MORE_DATA||!count||previous==resume))return {};
        if(count>buffer.size()/sizeof(ENUM_SERVICE_STATUS_PROCESSW))return {};
        auto rows=reinterpret_cast<const ENUM_SERVICE_STATUS_PROCESSW*>(buffer.data());
        for(DWORD i=0;i<count;++i){
            if(match&&*match!=rows[i].lpServiceName)continue;
            if(!appendService(result,manager.value,rows[i],extended))return {};
            if(match)return result;
        }
        if(done)return result;
    }
}

// The caller provides only an integer index. WMI performs the read-only
// projection locally, with no raw device handle or privileged I/O controls.
inline Bytes disk(int index){
    if(index<0)return {};
    auto sql=L"SELECT Model,SerialNumber,FirmwareRevision FROM Win32_DiskDrive WHERE Index="+std::to_wstring(index);
    Bytes result;
    bool ok=yc_enumerate::visit(sql.c_str(),[&](IWbemClassObject* item){
        for(auto key:{L"Model",L"SerialNumber",L"FirmwareRevision"}){
            yc_automation::Value value;
            item->Get(key,0,&value.v,nullptr,nullptr);
            if(!yc_enumerate::append(result,value.text()))return false;
        }
        return true;
    });
    if(!ok)return {};
    return result;
}
}
