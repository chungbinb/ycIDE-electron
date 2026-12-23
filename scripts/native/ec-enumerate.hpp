#pragma once
#include <algorithm>
#include <deque>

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
