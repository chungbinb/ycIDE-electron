#pragma once
namespace yc_ec {
inline long long length(int id){
    FILE* file=getFileById(id);
    if(!file)return -1;
    const auto offset=_ftelli64(file);
    if(offset<0||_fseeki64(file,0,SEEK_END))return -1;
    auto size=_ftelli64(file);
    if(_fseeki64(file,offset,SEEK_SET))return -1;
    return size;
}
inline Bytes readFile(int id,int wanted){
    FILE* file=getFileById(id);
    if(!file||wanted<0)return {};
    long long offset=_ftelli64(file),size=length(id);
    if(offset<0||size<=offset)return {};
    auto count=wanted&&wanted<size-offset?wanted:size-offset;
    if(count>0x7fffffff)return {};
    Bytes result;
    unsigned char block[65536];
    while(count>0){
        auto n=fread(block,1,size_t(count>65536?65536:count),file);
        if(!n)break;
        result.insert(result.end(),block,block+n);
        count-=n;
    }
    return result;
}
struct Search {
    HANDLE h=INVALID_HANDLE_VALUE;
    DWORD mask=0;
    ~Search(){reset();}
    void reset(){if(h!=INVALID_HANDLE_VALUE)FindClose(h);h=INVALID_HANDLE_VALUE;}
};
inline Bytes find(const Bytes& pattern,DWORD mask){
    static thread_local Search scan;
    WIN32_FIND_DATAW data{};
    bool found=false;
    if(!pattern.empty()){
        scan.reset();
        scan.mask=mask;
        scan.h=FindFirstFileW(readWide(pattern).c_str(),&data);
        found=scan.h!=INVALID_HANDLE_VALUE;
    }else if(scan.h!=INVALID_HANDLE_VALUE)found=!!FindNextFileW(scan.h,&data);
    while(found){
        auto attr=data.dwFileAttributes;
        if(wcscmp(data.cFileName,L".")&&wcscmp(data.cFileName,L"..")&&
           (scan.mask?(scan.mask&attr)!=0:!(attr&FILE_ATTRIBUTE_DIRECTORY)))return utf16(data.cFileName);
        found=!!FindNextFileW(scan.h,&data);
    }
    scan.reset();return {};
}
inline bool tray(int op,int handle,const Bytes& image,const Text& tip,const Text& description,int flags,int delay){
    NOTIFYICONDATAW d{};d.cbSize=sizeof d;
    d.hWnd=yc_controls::owned(handle);
    if(!d.hWnd)return false;
    d.uID=1;
    if(op==0&&(flags&NIS_HIDDEN)){
        d.uFlags|=NIF_STATE;
        d.dwState=d.dwStateMask=NIS_HIDDEN;
    }
    if(op==5){
        d.uFlags=NIF_STATE;d.dwStateMask=NIS_HIDDEN;d.dwState=flags&NIS_HIDDEN;
        return !!Shell_NotifyIconW(NIM_MODIFY,&d);
    }
    if(op==1)return !!Shell_NotifyIconW(NIM_DELETE,&d);
    if(op==0||op==2){
        d.uFlags|=NIF_TIP;lstrcpynW(d.szTip,tip.c_str(),128);
    }
    HICON icon=nullptr;
    if(op==0||op==3){
        if(!image.empty()){
            icon=HICON(INT_PTR(yc_bitmap::icon(image,0,16,16)));
            if(!icon)return false;
            d.hIcon=icon;
        }else{
            d.hIcon=HICON(SendMessageW(d.hWnd,WM_GETICON,ICON_SMALL,0));
            if(!d.hIcon)d.hIcon=HICON(GetClassLongPtrW(d.hWnd,GCLP_HICON));
            if(!d.hIcon)d.hIcon=LoadIconW(nullptr,MAKEINTRESOURCEW(32512));
        }
        d.uFlags|=NIF_ICON|NIF_MESSAGE;d.uCallbackMessage=11685;
    }
    if(op==4){
        d.uFlags|=NIF_INFO;d.dwInfoFlags=flags&3;d.uTimeout=delay>0?delay:3000;
        lstrcpynW(d.szInfoTitle,tip.c_str(),64);lstrcpynW(d.szInfo,description.c_str(),256);
    }
    BOOL ok=Shell_NotifyIconW(op==0?NIM_ADD:NIM_MODIFY,&d);
    if(icon)DestroyIcon(icon);
    return !!ok;
}
inline bool writeSetting(DWORD root,const Bytes& path,DWORD type,const Bytes& name,Bytes data,bool use64){
    if(root<0x80000000u||root>0x80000005u||root==0x80000004u||data.size()>16*1024*1024)return false;
    auto subkey=readWide(path),keyName=readWide(name);
    if(subkey.empty())return false;
    switch(type){
    case REG_SZ:case REG_EXPAND_SZ:
        if(data.size()%2)return false;
        if(data.size()<2||data[data.size()-1]||data[data.size()-2])data.resize(data.size()+2);
        break;
    case REG_DWORD:if(data.size()!=4)return false;break;
    case REG_BINARY:break;
    default:return false;
    }
    yc_shell::Key key;
    if(RegCreateKeyExW(HKEY(INT_PTR(int(root))),subkey.c_str(),0,nullptr,0,KEY_SET_VALUE|
        (use64?KEY_WOW64_64KEY:KEY_WOW64_32KEY),nullptr,&key.h,nullptr)!=ERROR_SUCCESS)return false;
    return RegSetValueExW(key.h,keyName.c_str(),0,type,data.data(),DWORD(data.size()))==ERROR_SUCCESS;
}
}
