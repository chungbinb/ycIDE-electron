#pragma once
#include <algorithm>
#include <deque>
#include <winsvc.h>
#include <ras.h>
#include <raserror.h>

namespace yc_enumerate {
struct Search {
    HANDLE handle;
    ~Search(){if(handle!=INVALID_HANDLE_VALUE)FindClose(handle);}
};

// Records have an LE byte length and a NUL-terminated UTF-16 payload.
// No address, handle or WIN32_FIND_DATA layout crosses the runtime ABI.
inline bool append(Bytes& out,const Text& value){
    size_t size=(value.size()+1)*sizeof(wchar_t);
    if(size+4>size_t(INT_MAX)-out.size())return false;
    auto len=static_cast<unsigned>(size);
    for(unsigned shift=0;shift<32;shift+=8)out.push_back(static_cast<unsigned char>(len>>shift));
    auto data=reinterpret_cast<const unsigned char*>(value.c_str());
    out.insert(out.end(),data,data+size);
    return true;
}
// A fixed projection prevents the caller from supplying WQL, a namespace or
// another computer name. Keep COM apartment and rows alive for the visitor.
template<typename F> inline bool visit(const wchar_t* sql,F accept){
    using yc_local_property::Ref;
    yc_local_property::Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return false;
    Ref<IEnumWbemClassObject> rows;
    if(!yc_local_property::open(sql,rows))return false;
    for(;;){
        Ref<IWbemClassObject> item;
        ULONG fetched=0;
        auto hr=rows.p->Next(3000,1,&item.p,&fetched);
        if(hr==WBEM_S_FALSE)return true;
        if(hr!=S_OK||!fetched||!accept(item.p))return false;
    }
}

// Five UTF-16 fields per row, in the published 精易_显卡信息 order. WMI
// encodes the unsigned CIM_UINT32 AdapterRAM in a signed VARIANT integer.
inline Bytes videoControllers(){
    Bytes result;
    bool ok=visit(L"SELECT Name,DriverVersion,AdapterRAM,Caption,Description FROM Win32_VideoController",[&](IWbemClassObject* item){
        const wchar_t* names[]={L"Name",L"DriverVersion",L"AdapterRAM",L"Caption",L"Description"};
        for(int i=0;i<5;++i){
            yc_automation::Value value;
            item->Get(names[i],0,&value.v,nullptr,nullptr);
            auto field=i==2?std::to_wstring(uint32_t(value.integer())):value.text();
            if(!append(result,field))return false;
        }
        return true;
    });
    if(!ok)return {};
    return result;
}

inline Bytes localNames(bool updates,const Text* match){
    Bytes result;
    auto sql=updates?L"SELECT HotFixID FROM Win32_QuickFixEngineering":L"SELECT Name FROM Win32_DiskDrive";
    auto key=updates?L"HotFixID":L"Name";
    bool ok=visit(sql,[&](IWbemClassObject* item){
        yc_automation::Value value;
        if(FAILED(item->Get(key,0,&value.v,nullptr,nullptr)))return true;
        auto text=value.text();
        if(text.empty()||(match&&_wcsicmp(match->c_str(),text.c_str())))return true;
        return append(result,text);
    });
    if(!ok)return {};
    return result;
}

// Local, read-only lookup. Neither a service handle nor a pointer to
// SERVICE_DESCRIPTIONW crosses the module's 32-bit integer boundary.
inline Text serviceText(const Text& name,bool display){
    if(name.empty()||name.size()>256||name.find_first_of(L"\\/")!=Text::npos)return {};
    struct Handle {
        SC_HANDLE value;
        ~Handle(){if(value)CloseServiceHandle(value);}
    };
    Handle manager{OpenSCManagerW(nullptr,nullptr,SC_MANAGER_CONNECT)};
    if(!manager.value)return {};
    if(display){
        wchar_t label[257]{};
        DWORD length=257;
        return GetServiceDisplayNameW(manager.value,name.c_str(),label,&length)?Text(label):Text{};
    }
    Handle service{OpenServiceW(manager.value,name.c_str(),SERVICE_QUERY_CONFIG)};
    if(!service.value)return {};
    DWORD size=0;
    QueryServiceConfig2W(service.value,SERVICE_CONFIG_DESCRIPTION,nullptr,0,&size);
    if(size<sizeof(SERVICE_DESCRIPTIONW)||size>8192)return {};
    Bytes buffer(size);
    if(!QueryServiceConfig2W(service.value,SERVICE_CONFIG_DESCRIPTION,buffer.data(),size,&size))return {};
    auto detail=reinterpret_cast<const SERVICE_DESCRIPTIONW*>(buffer.data());
    return detail->lpDescription?Text(detail->lpDescription):Text{};
}

// Local default phonebook only. Return display names in the order provided
// by Windows, without passing phonebook paths or the native structures on.
inline Bytes phonebookNames(){
    struct Library {
        HMODULE handle;
        ~Library(){if(handle)FreeLibrary(handle);}
    } ras{LoadLibraryExW(L"rasapi32.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32)};
    if(!ras.handle)return {};
    auto list=reinterpret_cast<decltype(&RasEnumEntriesW)>(GetProcAddress(ras.handle,"RasEnumEntriesW"));
    if(!list)return {};
    std::vector<RASENTRYNAMEW> entries(8);
    for(int attempt=0;attempt<4;++attempt){
        for(auto& entry:entries)entry.dwSize=sizeof(entry);
        DWORD count=0,size=DWORD(entries.size()*sizeof(RASENTRYNAMEW));
        DWORD status=list(nullptr,nullptr,entries.data(),&size,&count);
        if(status==ERROR_BUFFER_TOO_SMALL){
            if(!size||size>64u*1024*1024)return {};
            entries.resize((size+sizeof(RASENTRYNAMEW)-1)/sizeof(RASENTRYNAMEW));
            continue;
        }
        if(status!=ERROR_SUCCESS||count>entries.size())return {};
        Bytes result;
        for(DWORD i=0;i<count;++i){
            auto& name=entries[i].szEntryName;
            if(!append(result,Text(name,wcsnlen(name,RAS_MaxEntryName))))return {};
        }
        return result;
    }
    return {};
}

enum Walk { Single, DepthFirst, BreadthFirst, SkipDotDirs };
inline Bytes files(const Text& path,const Text& mask,bool full,int mode,int depth=-1,bool multiple=false){
    if(path.empty()||mask.empty()||mask.find_first_of(L"\\/:")!=Text::npos)return {};
    std::vector<Text> masks;
    for(size_t start=0;start<mask.size();){
        size_t end=multiple?mask.find(L'|',start):Text::npos;
        if(end!=start)masks.push_back(mask.substr(start,end-start));
        if(end==Text::npos)break;
        start=end+1;
    }
    if(masks.empty())return {};
    wchar_t root[32768];
    Text input=path;
    if(input.back()!=L'\\'&&input.back()!=L'/')input+=L'\\';
    DWORD n=GetFullPathNameW(input.c_str(),32768,root,nullptr);
    if(!n||n>=32768||n<3||root[1]!=L':'||root[2]!=L'\\')return {};
    Text dir(root,n);
    if(dir.back()!=L'\\')dir+=L'\\';
    std::deque<Text> dirs{dir};
    Bytes out;
    while(!dirs.empty()){
        dir=std::move(dirs.front());
        dirs.pop_front();
        WIN32_FIND_DATAW item{};
        for(const auto& pattern:masks){
            Search search{FindFirstFileW((dir+pattern).c_str(),&item)};
            if(search.handle!=INVALID_HANDLE_VALUE)do{
                if(item.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)continue;
                if(!append(out,full?dir+item.cFileName:Text(item.cFileName)))return {};
            }while(FindNextFileW(search.handle,&item));
        }
        // 文件_搜索_深度 counts absolute path components including the drive.
        if(mode==Single||(depth!=-1&&std::count(dir.begin(),dir.end(),L'\\')>=depth))continue;
        Search search{FindFirstFileW((dir+L"*").c_str(),&item)};
        if(search.handle==INVALID_HANDLE_VALUE)continue;
        std::vector<Text> children;
        do{
            if(!(item.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)||(item.dwFileAttributes&FILE_ATTRIBUTE_REPARSE_POINT))continue;
            Text name(item.cFileName);
            if(name==L"."||name==L".."||(mode==SkipDotDirs&&name.front()==L'.'))continue;
            children.push_back(dir+name+L'\\');
        }while(FindNextFileW(search.handle,&item));
        if(mode==BreadthFirst){
            for(auto& child:children)dirs.push_back(std::move(child));
        }else{
            for(auto it=children.rbegin();it!=children.rend();++it)dirs.push_front(std::move(*it));
        }
    }
    return out;
}
}
