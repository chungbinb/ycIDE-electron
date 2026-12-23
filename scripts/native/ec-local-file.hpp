#pragma once
#include <algorithm>
#include <set>

namespace yc_local_file {
struct File {
    HANDLE h=INVALID_HANDLE_VALUE;
    ~File(){if(h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
struct OrdinalLess {
    bool operator()(const Text& a,const Text& b)const{
        return CompareStringOrdinal(a.c_str(),-1,b.c_str(),-1,TRUE)==CSTR_LESS_THAN;
    }
};

inline bool component(const Text& s){
    if(s.empty()||s.size()>255||s.back()==L'.'||s.back()==L' '||s.find_first_of(L"<>:\"/\\|?*")!=Text::npos)return false;
    if(std::any_of(s.begin(),s.end(),[](wchar_t c){return c<32;}))return false;
    Text stem=s.substr(0,s.find(L'.'));
    while(!stem.empty()&&stem.back()==L' ')stem.pop_back();
    for(auto& c:stem)if(c>=L'a'&&c<=L'z')c-=32;
    if(stem==L"CON"||stem==L"PRN"||stem==L"AUX"||stem==L"NUL"||stem==L"CONIN$"||stem==L"CONOUT$")return false;
    return !(stem.size()==4&&(stem.compare(0,3,L"COM")==0||stem.compare(0,3,L"LPT")==0)&&
             wcschr(L"0123456789¹²³",stem.back()));
}
inline bool relative(const Text& path){
    if(path.empty()||path.size()>32760)return false;
    size_t start=0;
    while(true){
        auto end=path.find(L'\\',start);
        if(!component(path.substr(start,end-start)))return false;
        if(end==Text::npos)return true;
        start=end+1;
    }
}
inline Text localPath(const Text& path){
    if(path.empty()||path.find(L'\0')!=Text::npos)return {};
    Text full(32768,0);
    DWORD n=GetFullPathNameW(path.c_str(),DWORD(full.size()),full.data(),nullptr);
    if(n<3||n>=full.size()||full[1]!=L':'||full[2]!=L'\\')return {};
    full.resize(n);
    while(full.size()>3&&full.back()==L'\\')full.pop_back();
    if(full.size()>3&&!relative(full.substr(3)))return {};
    UINT kind=GetDriveTypeW(full.substr(0,3).c_str());
    if(kind!=DRIVE_FIXED&&kind!=DRIVE_REMOVABLE&&kind!=DRIVE_RAMDISK&&kind!=DRIVE_CDROM)return {};
    return full;
}

// Keep directory handles open without delete sharing, preventing a validated
// ancestor from being replaced by a junction before a child is opened.
struct Paths {
    struct Item { HANDLE handle; bool created; };
    std::set<Text,OrdinalLess> checked;
    std::vector<Item> items;
    bool committed=false;
    ~Paths(){
        // Roll back only the exact objects we created, never a file that
        // another process might have put at one of the same paths.
        FILE_DISPOSITION_INFO remove{TRUE};
        for(auto it=items.rbegin();it!=items.rend();++it){
            if(!committed&&it->created)
                SetFileInformationByHandle(it->handle,FileDispositionInfo,&remove,sizeof(remove));
            CloseHandle(it->handle);
        }
    }
    bool folder(const Text& full,bool create){
        for(size_t start=3;start<full.size();){
            auto end=full.find(L'\\',start);
            auto name=full.substr(0,end);
            if(!checked.count(name)){
                bool created=create&&CreateDirectoryW(name.c_str(),nullptr);
                if(create&&!created&&GetLastError()!=ERROR_ALREADY_EXISTS)return false;
                HANDLE h=CreateFileW(name.c_str(),FILE_READ_ATTRIBUTES|(created?DELETE:0),FILE_SHARE_READ,
                    nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
                if(h==INVALID_HANDLE_VALUE)return false;
                items.push_back({h,created});
                BY_HANDLE_FILE_INFORMATION info{};
                if(!GetFileInformationByHandle(h,&info)||(info.dwFileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
                   !(info.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY))return false;
                checked.insert(name);
            }
            if(end==Text::npos)break;
            start=end+1;
        }
        return true;
    }
};
}
