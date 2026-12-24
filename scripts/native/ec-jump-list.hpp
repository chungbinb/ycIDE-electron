#pragma once
#include <objectarray.h>

namespace yc_jump {
using yc_local_property::Ref;
inline bool localPath(const Text& path,bool directory){
    if(path.size()<3||path[1]!=L':'||path[2]!=L'\\'||!iswalpha(path[0])||
       path.find_first_of(L"/:*?\"<>|",2)!=Text::npos)return false;
    UINT drive=GetDriveTypeW(path.substr(0,3).c_str());
    if(drive!=DRIVE_FIXED&&drive!=DRIVE_REMOVABLE&&drive!=DRIVE_RAMDISK)return false;
    // Reject a junction or symlink before examining anything under it.
    size_t start=3;
    while(start<path.size()){
        size_t end=path.find(L'\\',start);
        auto part=path.substr(start,end-start);
        if(part.empty()||part.back()==L'.'||part.back()==L' ')return false;
        DWORD attr=GetFileAttributesW(path.substr(0,end).c_str());
        if(attr==INVALID_FILE_ATTRIBUTES||(attr&FILE_ATTRIBUTE_REPARSE_POINT))return false;
        if(end==Text::npos)return bool(attr&FILE_ATTRIBUTE_DIRECTORY)==directory;
        if(!(attr&FILE_ATTRIBUTE_DIRECTORY))return false;
        start=end+1;
    }
    return directory;
}
inline bool decode(Word raw,Text& field){
    auto n=ycbridge::size(reinterpret_cast<void*>(raw));
    if(n<0||n>65536||n%2)return false;
    field.resize(n/2);
    if(n)memcpy(field.data(),reinterpret_cast<void*>(raw),n);
    while(!field.empty()&&!field.back())field.pop_back();
    return field.size()<32768&&field.find(L'\0')==Text::npos;
}
inline bool append(IObjectCollection* collection,const Text& exe,const Word* fields){
    Text path,args,icon,folder,title;
    if(!decode(fields[0],path)||!decode(fields[1],args)||!decode(fields[2],icon)||
       !decode(fields[3],folder)||!decode(fields[4],title)||
       CompareStringOrdinal(path.c_str(),-1,exe.c_str(),-1,TRUE)!=CSTR_EQUAL)return false;
    if(icon.empty())icon=exe;
    if(folder.empty())folder=exe.substr(0,exe.rfind(L'\\')+1);
    if(!localPath(icon,false)||!localPath(folder,true))return false;
    if(title.empty())title=yc_files::version(exe,2);
    if(title.empty())title=exe.substr(exe.rfind(L'\\')+1);
    Ref<IShellLinkW> link;
    Ref<IPropertyStore> properties;
    if(FAILED(CoCreateInstance(__uuidof(ShellLink),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&link.p)))||
       FAILED(link.p->SetPath(exe.c_str()))||FAILED(link.p->SetArguments(args.c_str()))||
       FAILED(link.p->SetWorkingDirectory(folder.c_str()))||FAILED(link.p->SetIconLocation(icon.c_str(),0))||
       FAILED(link.p->QueryInterface(IID_PPV_ARGS(&properties.p))))return false;
    static constexpr PROPERTYKEY key={{0xf29f85e0,0x4ff9,0x1068,{0xab,0x91,0x08,0x00,0x2b,0x27,0xb3,0xd9}},2};
    PROPVARIANT value{};
    value.vt=VT_LPWSTR;
    value.pwszVal=title.data();
    if(FAILED(properties.p->SetValue(key,value))||FAILED(properties.p->Commit()))return false;
    // Verify what will be handed to the shell. Never resolve or launch a link.
    Text actual(32768,0);
    if(FAILED(link.p->GetPath(actual.data(),int(actual.size()),nullptr,SLGP_RAWPATH))||
       CompareStringOrdinal(actual.c_str(),-1,exe.c_str(),-1,TRUE)!=CSTR_EQUAL||
       FAILED(link.p->GetArguments(actual.data(),int(actual.size())))||args!=actual.c_str())return false;
    PROPVARIANT observed{};
    bool ok=SUCCEEDED(properties.p->GetValue(key,&observed))&&observed.vt==VT_LPWSTR&&
            observed.pwszVal&&title==observed.pwszVal;
    PropVariantClear(&observed);
    return ok&&SUCCEEDED(collection->AddObject(link.p));
}
inline bool publish(const Array* fields){
    if(!fields||!fields->data||fields->size<=0||fields->size%5)return false;
    Text exe(32768,0);
    DWORD length=GetModuleFileNameW(nullptr,exe.data(),DWORD(exe.size()));
    if(!length||length>=exe.size())return false;
    exe.resize(length);
    if(!localPath(exe,false))return false;
    yc_local_property::Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return false;
    Ref<IObjectCollection> collection;
    if(FAILED(CoCreateInstance(__uuidof(EnumerableObjectCollection),nullptr,CLSCTX_INPROC_SERVER,
        IID_PPV_ARGS(&collection.p))))return false;
    for(int i=0;i<fields->size;i+=5)
        if(!append(collection.p,exe,static_cast<const Word*>(fields->data)+i))return false;
    UINT count=0;
    if(FAILED(collection.p->GetCount(&count))||count!=UINT(fields->size/5))return false;
    Ref<ICustomDestinationList> destinations;
    if(FAILED(CoCreateInstance(__uuidof(DestinationList),nullptr,CLSCTX_INPROC_SERVER,
        IID_PPV_ARGS(&destinations.p))))return false;
    PWSTR app=nullptr;
    HRESULT id=GetCurrentProcessExplicitAppUserModelID(&app);
    if(SUCCEEDED(id)){
        bool set=app&&*app&&SUCCEEDED(destinations.p->SetAppID(app));
        CoTaskMemFree(app);
        if(!set)return false;
    }else if(id!=HRESULT_FROM_WIN32(ERROR_NOT_FOUND)&&id!=E_FAIL)return false;
    Ref<IObjectArray> removed;
    UINT slots=0;
    if(FAILED(destinations.p->BeginList(&slots,IID_PPV_ARGS(&removed.p))))return false;
    if(FAILED(destinations.p->AddUserTasks(collection.p))||FAILED(destinations.p->CommitList())){
        destinations.p->AbortList();
        return false;
    }
    return true;
}
}
