#pragma once
#include "ec-local-app.hpp"
#include "ec-enumerate.hpp"
#include "ec-recycle.hpp"
#include "ec-self-dll.hpp"

namespace yc_local_app {
// Read-only properties of this application. Never open an incoming PID,
// switch identities or resolve a caller-supplied account on the machine.
inline Text userName(DWORD pid){
    if(pid!=GetCurrentProcessId())return {};
    wchar_t name[257]{};
    DWORD length=DWORD(std::size(name));
    if(!GetUserNameW(name,&length)||!length)return {};
    return Text(name,length-1);
}
inline Bytes tokenInfo(TOKEN_INFORMATION_CLASS kind){
    HANDLE h=nullptr;
    if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&h))return {};
    Handle token(h);
    DWORD size=0;
    GetTokenInformation(h,kind,nullptr,0,&size);
    if(!size||size>1024*1024)return {};
    Bytes data(size);
    if(!GetTokenInformation(h,kind,data.data(),size,&size))return {};
    return data;
}
inline int integrity(int pid){
    if(pid>0&&DWORD(pid)!=GetCurrentProcessId())return -1;
    auto info=tokenInfo(TokenIntegrityLevel);
    if(info.size()<sizeof(TOKEN_MANDATORY_LABEL))return -1;
    auto sid=reinterpret_cast<const TOKEN_MANDATORY_LABEL*>(info.data())->Label.Sid;
    if(!sid||!IsValidSid(sid))return -1;
    auto count=*GetSidSubAuthorityCount(sid);
    if(!count)return -1;
    auto rid=*GetSidSubAuthority(sid,count-1);
    if(rid>=SECURITY_MANDATORY_SYSTEM_RID)return 3;
    if(rid>=SECURITY_MANDATORY_HIGH_RID)return 2;
    if(rid>=SECURITY_MANDATORY_MEDIUM_RID)return 1;
    return rid==SECURITY_MANDATORY_LOW_RID?0:-1;
}
inline bool administrator(int pid){
    if(pid>0&&DWORD(pid)!=GetCurrentProcessId())return false;
    auto info=tokenInfo(TokenGroups);
    if(info.size()<offsetof(TOKEN_GROUPS,Groups))return false;
    auto groups=reinterpret_cast<const TOKEN_GROUPS*>(info.data());
    if(groups->GroupCount>(info.size()-offsetof(TOKEN_GROUPS,Groups))/sizeof(SID_AND_ATTRIBUTES))return false;
    for(DWORD i=0;i<groups->GroupCount;++i){
        auto& g=groups->Groups[i];
        if(IsWellKnownSid(g.Sid,WinBuiltinAdministratorsSid))return !(g.Attributes&SE_GROUP_USE_FOR_DENY_ONLY);
    }
    return false;
}
// start() always creates children with the application's own identity.
// User-name matching therefore needs no system-wide user or process table.
inline Bytes ownedBy(const Bytes& input){
    Text user;
    if(!utf16(input,user)||user.empty())return {};
    const auto self=GetCurrentProcessId();
    if(CompareStringOrdinal(user.c_str(),-1,userName(self).c_str(),-1,TRUE)!=CSTR_EQUAL)return {};
    Bytes ids;
    children().visit([&](const auto& rows){
        ids.resize((1+rows.size())*sizeof(DWORD));
        memcpy(ids.data(),&self,sizeof(DWORD));
        size_t offset=sizeof(DWORD);
        for(auto& row:rows){
            memcpy(ids.data()+offset,&row.id,sizeof(DWORD));
            offset+=sizeof(DWORD);
        }
    });
    return ids;
}
inline Bytes processRows(){
    Bytes data;
    auto append=[&](DWORD id,const Text& path,DWORD parent){
        auto pos=path.rfind(L'\\');
        return yc_enumerate::append(data,path.substr(pos==Text::npos?0:pos+1))&&
               yc_enumerate::append(data,std::to_wstring(id))&&
               yc_enumerate::append(data,std::to_wstring(parent));
    };
    const auto self=GetCurrentProcessId();
    if(!append(self,pathOf(self),0))return {};
    children().visit([&](const auto& rows){
        for(auto& row:rows)if(!append(row.id,row.path,self)){data.clear();break;}
    });
    return data;
}
}
