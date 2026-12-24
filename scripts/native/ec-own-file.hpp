#pragma once
#include <aclapi.h>
#include "ec-app-user.hpp"

namespace yc_own_file {
using namespace ycbridge;
inline bool ordinary(const Text& path,HANDLE h){
    BY_HANDLE_FILE_INFORMATION info{};
    if(GetFileType(h)!=FILE_TYPE_DISK||!GetFileInformationByHandle(h,&info)||info.nNumberOfLinks!=1||
       (info.dwFileAttributes&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_SYSTEM|
            FILE_ATTRIBUTE_HIDDEN|FILE_ATTRIBUTE_READONLY|FILE_ATTRIBUTE_OFFLINE)))return false;

    // Reject short-name aliases, redirected volumes, and protected trees.
    Text actual(32768,0);
    auto len=GetFinalPathNameByHandleW(h,actual.data(),DWORD(actual.size()),FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);
    if(!len||len>=actual.size())return false;
    actual.resize(len);
    if(actual.compare(0,4,L"\\\\?\\")||_wcsicmp(actual.c_str()+4,path.c_str()))return false;
    auto end=path.find(L'\\',3);
    if(end==Text::npos)return false;
    auto top=path.substr(3,end-3);
    for(auto reserved:{L"Windows",L"Program Files",L"Program Files (x86)",L"ProgramData",L"Boot",L"EFI",
                       L"System Volume Information",L"Recovery",L"$Recycle.Bin"})
        if(!_wcsicmp(top.c_str(),reserved))return false;
    wchar_t windows[MAX_PATH]{};
    auto size=GetSystemWindowsDirectoryW(windows,MAX_PATH);
    return size&&size<MAX_PATH&&(_wcsnicmp(windows,path.c_str(),size)||path[size]!=L'\\');
}
struct Descriptor {
    PSECURITY_DESCRIPTOR data=nullptr;
    ~Descriptor(){if(data)LocalFree(data);}
};
inline bool update(HANDLE file,DWORD access,PSID current){
    Descriptor descriptor;
    PSID owner=nullptr;
    PACL prior=nullptr;
    if(GetSecurityInfo(file,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION|DACL_SECURITY_INFORMATION,
            &owner,nullptr,&prior,nullptr,&descriptor.data)!=ERROR_SUCCESS||
       !owner||!EqualSid(owner,current)||!prior||!IsValidAcl(prior)||!prior->AceCount)return false;

    // Preserve the original ACE sequence and all unrelated bits. Reject
    // deny, conditional and object-specific entries rather than shadowing
    // an existing restriction with a new explicit grant.
    DWORD length=prior->AclSize+offsetof(ACCESS_ALLOWED_ACE,SidStart)+GetLengthSid(current);
    if(length>MAXWORD)return false;
    Bytes storage(length);
    auto next=reinterpret_cast<PACL>(storage.data());
    if(!InitializeAcl(next,length,prior->AclRevision))return false;
    bool updated=false,inherited=false;
    for(DWORD i=0;i<prior->AceCount;++i){
        void* raw=nullptr;
        if(!GetAce(prior,i,&raw))return false;
        auto ace=static_cast<ACCESS_ALLOWED_ACE*>(raw);
        if(ace->Header.AceType!=ACCESS_ALLOWED_ACE_TYPE)return false;
        if(ace->Header.AceFlags&INHERITED_ACE){
            inherited=true;
            if(!updated){
                if(!AddAccessAllowedAce(next,prior->AclRevision,access,current))return false;
                updated=true;
            }
        }else{
            if(inherited||ace->Header.AceFlags)return false;
            if(EqualSid(&ace->SidStart,current)){
                if(updated)return false;
                auto mask=(ace->Mask&~(FILE_READ_DATA|FILE_WRITE_DATA))|access;
                if(!AddAccessAllowedAce(next,prior->AclRevision,mask,current))return false;
                updated=true;
                continue;
            }
        }
        if(!AddAce(next,prior->AclRevision,MAXDWORD,raw,ace->Header.AceSize))return false;
    }
    if(!updated&&!AddAccessAllowedAce(next,prior->AclRevision,access,current))return false;
    return SetSecurityInfo(file,SE_FILE_OBJECT,DACL_SECURITY_INFORMATION,nullptr,nullptr,next,nullptr)==ERROR_SUCCESS;
}
inline bool setDataAccess(const Bytes& filename,const Bytes& account,DWORD access,int type){
    if(type!=SET_ACCESS||!access||(access&~(FILE_READ_DATA|FILE_WRITE_DATA)))return false;
    Text name,path;
    if(!yc_local_app::utf16(account,name)||name.empty()||
       CompareStringOrdinal(name.c_str(),-1,yc_local_app::userName(GetCurrentProcessId()).c_str(),-1,TRUE)!=CSTR_EQUAL||
       !yc_local_app::utf16(filename,path)||path.empty()||path.back()==L'\\'||path.back()==L'/')return false;
    path=yc_local_app::absolute(path);
    if(path.empty()||GetDriveTypeW(path.substr(0,3).c_str())!=DRIVE_FIXED)return false;
    auto token=yc_local_app::tokenInfo(TokenUser);
    if(token.size()<sizeof(TOKEN_USER))return false;
    auto current=reinterpret_cast<const TOKEN_USER*>(token.data())->User.Sid;
    if(!current||!IsValidSid(current))return false;
    yc_local_file::Paths parents;
    if(!parents.folder(path.substr(0,path.rfind(L'\\')),false))return false;
    for(auto& dir:parents.items){
        BY_HANDLE_FILE_INFORMATION info{};
        if(!GetFileInformationByHandle(dir.handle,&info)||(info.dwFileAttributes&FILE_ATTRIBUTE_SYSTEM))return false;
    }
    // The same exclusive handle is checked and updated. No pathname-based
    // second open, recursive operation, privilege adjustment or owner change.
    yc_local_file::File file{CreateFileW(path.c_str(),READ_CONTROL|WRITE_DAC|FILE_READ_ATTRIBUTES,0,
        nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    return file.h!=INVALID_HANDLE_VALUE&&ordinary(path,file.h)&&update(file.h,access,current);
}
}
