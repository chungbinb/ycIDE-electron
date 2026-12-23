#pragma once

namespace yc_resource_text {
inline Bytes read(const Text& module,int id){
    if(id<0||id>65535)return {};
    wchar_t path[32768];
    DWORD n=0;
    if(module.find_first_of(L"\\/:")==Text::npos){
        auto current=GetModuleHandleW(module.empty()?nullptr:module.c_str());
        if(current)n=GetModuleFileNameW(current,path,32768);
        else{
            n=GetSystemDirectoryW(path,32768);
            if(!n||n>=32768)return {};
            Text system=Text(path,n)+L"\\"+module;
            n=GetFullPathNameW(system.c_str(),32768,path,nullptr);
        }
    }else n=GetFullPathNameW(module.c_str(),32768,path,nullptr);
    if(n<3||n>=32768||path[1]!=L':'||path[2]!=L'\\')return {};
    wchar_t drive[]={path[0],L':',L'\\',0};
    UINT type=GetDriveTypeW(drive);
    if(type!=DRIVE_FIXED&&type!=DRIVE_REMOVABLE&&type!=DRIVE_CDROM&&type!=DRIVE_RAMDISK)return {};
    // Resource-only mapping. Never run the target's entry point or load its
    // imports. This also permits reading the other architecture's resources.
    Text text(65536,0);
    HMODULE image=LoadLibraryExW(path,nullptr,LOAD_LIBRARY_AS_DATAFILE_EXCLUSIVE|LOAD_LIBRARY_AS_IMAGE_RESOURCE);
    if(!image)return {};
    int length=LoadStringW(image,UINT(id),text.data(),int(text.size()));
    FreeLibrary(image);
    if(length<=0)return {};
    text.resize(length);
    return yc_ec::utf16(text);
}
}
