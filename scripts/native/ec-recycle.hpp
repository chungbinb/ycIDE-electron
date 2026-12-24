#pragma once
#include "bridge.hpp"
#include <shlobj.h>
#include <shlguid.h>
#include <shellapi.h>

namespace yc_recycle {
using namespace ycbridge;
inline int count(){
    SHQUERYRBINFO info{};
    info.cbSize=sizeof(info);
    if(FAILED(SHQueryRecycleBinW(nullptr,&info))||info.i64NumItems<=0)return 0;
    return info.i64NumItems>INT_MAX?INT_MAX:int(info.i64NumItems);
}
template<typename T> struct Interface {
    T* ptr=nullptr;
    ~Interface(){if(ptr)ptr->Release();}
};
template<typename T> struct Allocated {
    T* ptr=nullptr;
    ~Allocated(){CoTaskMemFree(ptr);}
};

// No deleted file is opened. Both paths and the deletion time come from
// the Shell namespace. Send two length-prefixed UTF-16 fields and an OLE date.
inline bool append(Bytes& out,const Text& current,const Text& directory,const Text& display,FILETIME utc){
    Text original=directory;
    if(!display.empty()){
        if(!original.empty()&&original.back()!=L'\\')original+=L'\\';
        original+=display;
    }
    FILETIME local{};
    SYSTEMTIME time{};
    double date=0;
    if((utc.dwHighDateTime||utc.dwLowDateTime)&&FileTimeToLocalFileTime(&utc,&local)&&FileTimeToSystemTime(&local,&time))
        SystemTimeToVariantTime(&time,&date);
    if(current.size()>32768||original.size()>32768)return false;
    size_t length=(current.size()+original.size()+2)*sizeof(wchar_t)+2*sizeof(DWORD)+sizeof(date);
    size_t pos=out.size();
    if(pos>size_t(INT_MAX)-length)return false;
    out.resize(pos+length);
    for(const Text* field:{&current,static_cast<const Text*>(&original)}){
        DWORD size=DWORD((field->size()+1)*sizeof(wchar_t));
        memcpy(out.data()+pos,&size,sizeof(size));pos+=sizeof(size);
        memcpy(out.data()+pos,field->c_str(),size);pos+=size;
    }
    memcpy(out.data()+pos,&date,sizeof(date));
    return true;
}
inline Bytes rows(){
    struct Apartment{
        HRESULT status=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
        ~Apartment(){if(SUCCEEDED(status))CoUninitialize();}
    } apartment;
    if(FAILED(apartment.status)&&apartment.status!=RPC_E_CHANGED_MODE)return {};
    Interface<IShellFolder> desktop,folder;
    Allocated<ITEMIDLIST> root;
    if(FAILED(SHGetDesktopFolder(&desktop.ptr))||
       FAILED(SHGetSpecialFolderLocation(nullptr,CSIDL_BITBUCKET,&root.ptr))||
       FAILED(desktop.ptr->BindToObject(root.ptr,nullptr,IID_PPV_ARGS(&folder.ptr))))return {};
    Interface<IEnumIDList> items;
    if(folder.ptr->EnumObjects(nullptr,SHCONTF_FOLDERS|SHCONTF_NONFOLDERS|SHCONTF_INCLUDEHIDDEN,&items.ptr)!=S_OK||!items.ptr)return {};
    constexpr PROPERTYKEY from{PSGUID_DISPLACED,PID_DISPLACED_FROM};
    constexpr PROPERTYKEY deleted{PSGUID_DISPLACED,PID_DISPLACED_DATE};
    Bytes result;
    for(;;){
        Allocated<ITEMIDLIST> child;
        ULONG fetched=0;
        auto hr=items.ptr->Next(1,&child.ptr,&fetched);
        if(hr==S_FALSE)break;
        if(FAILED(hr)||!fetched||!child.ptr)return {};
        Interface<IShellItem2> item;
        if(FAILED(SHCreateItemWithParent(root.ptr,folder.ptr,child.ptr,IID_PPV_ARGS(&item.ptr))))return {};
        Allocated<wchar_t> current,display,original;
        FILETIME time{};
        item.ptr->GetDisplayName(SIGDN_FILESYSPATH,&current.ptr);
        item.ptr->GetDisplayName(SIGDN_NORMALDISPLAY,&display.ptr);
        item.ptr->GetString(from,&original.ptr);
        item.ptr->GetFileTime(deleted,&time);
        if(!append(result,current.ptr?current.ptr:L"",original.ptr?original.ptr:L"",display.ptr?display.ptr:L"",time))return {};
    }
    return result;
}
}
