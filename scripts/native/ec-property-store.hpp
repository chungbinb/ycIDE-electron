#pragma once
#include "ec-local-file.hpp"
#include <shobjidl.h>
#include <propsys.h>

namespace yc_file_store {
// The module's serialized variant is 16 bytes. Win64 PROPVARIANT is larger.
// Copy only the meaningful bytes of documented fixed-width scalar types.
inline unsigned width(VARTYPE type){
    switch(type){
    case VT_I1:case VT_UI1:return 1;
    case VT_I2:case VT_UI2:case VT_BOOL:return 2;
    case VT_I4:case VT_UI4:case VT_INT:case VT_UINT:case VT_R4:case VT_ERROR:return 4;
    case VT_I8:case VT_UI8:case VT_R8:case VT_FILETIME:case VT_CY:case VT_DATE:return 8;
    default:return 0;
    }
}
struct Store {
    yc_local_property::Apartment apartment;
    yc_local_file::Paths parents;
    yc_local_file::File file;
    yc_local_property::Ref<IPropertyStore> object;
    PROPERTYKEY key{};
    bool open(const Bytes& name,const Bytes& bytes,bool write){
        static_assert(sizeof(key)==20&&offsetof(PROPVARIANT,uhVal)==8);
        if(bytes.size()!=sizeof(key)||(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE))return false;
        memcpy(&key,bytes.data(),sizeof(key));
        const auto path=yc_local_file::localPath(yc_bitmap::localPath(name));
        if(path.size()<=3||!parents.folder(path.substr(0,path.rfind(wchar_t(92))),false))return false;
        const auto suffix=path.rfind(L'.');
        if(suffix!=Text::npos){
            for(auto blocked:{L".lnk",L".url",L".library-ms",L".search-ms",L".website"})
                if(!_wcsicmp(path.c_str()+suffix,blocked))return false;
        }
        file.h=CreateFileW(path.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE,
                           nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
        BY_HANDLE_FILE_INFORMATION info{};
        if(file.h==INVALID_HANDLE_VALUE||GetFileType(file.h)!=FILE_TYPE_DISK||
           !GetFileInformationByHandle(file.h,&info)||info.nNumberOfLinks!=1||
           (info.dwFileAttributes&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_OFFLINE)))return false;
        return SUCCEEDED(SHGetPropertyStoreFromParsingName(path.c_str(),nullptr,write?GPS_READWRITE:GPS_DEFAULT,
                                                          IID_PPV_ARGS(&object.p)))&&object.p;
    }
};
inline Bytes get(const Bytes& name,const Bytes& key){
    Store store;
    if(!store.open(name,key,false))return {};
    PROPVARIANT value{};
    Bytes result;
    if(SUCCEEDED(store.object.p->GetValue(store.key,&value))){
        const unsigned count=width(value.vt);
        if(count||value.vt==VT_EMPTY||value.vt==VT_NULL){
            result.resize(16);
            memcpy(result.data(),&value.vt,2);
            memcpy(result.data()+8,&value.uhVal,count);
        }
    }
    PropVariantClear(&value);
    return result;
}
inline bool set(const Bytes& name,const Bytes& key,const Bytes& input){
    if(input.size()!=16||std::any_of(input.begin()+2,input.begin()+8,[](auto byte){return byte!=0;}))return false;
    PROPVARIANT value{};
    memcpy(&value.vt,input.data(),2);
    unsigned count=width(value.vt);
    if(!count)return false;
    memcpy(&value.uhVal,input.data()+8,count);
    if(value.vt==VT_BOOL&&value.boolVal!=VARIANT_FALSE&&value.boolVal!=VARIANT_TRUE)return false;
    Store store;
    return store.open(name,key,true)&&SUCCEEDED(store.object.p->SetValue(store.key,value))&&
           SUCCEEDED(store.object.p->Commit());
}
}
