#pragma once
#include <shellapi.h>
#include <shobjidl.h>
#include <iphlpapi.h>
#include <mmsystem.h>

namespace yc_storage {
inline Text absolute(const Text& name){
    if(name.empty()||name.size()>=32767||name.find_first_of(L"*?")!=Text::npos)return {};
    Text path(32768,0);
    DWORD n=GetFullPathNameW(name.c_str(),DWORD(path.size()),path.data(),nullptr);
    if(!n||n>=path.size())return {};
    path.resize(n);
    while(path.size()>3&&path.back()==L'\\')path.pop_back();
    return path;
}
// Never rely on the 32-bit FIXED_INFO offsets embedded by the original module.
inline bool networkFlag(bool proxy){
    ULONG size=0;
    if(GetNetworkParams(nullptr,&size)!=ERROR_BUFFER_OVERFLOW||size<sizeof(FIXED_INFO))return false;
    Bytes data(size);
    auto info=reinterpret_cast<FIXED_INFO*>(data.data());
    if(GetNetworkParams(info,&size)!=ERROR_SUCCESS)return false;
    return (proxy?info->EnableProxy:info->EnableRouting)!=0;
}
inline bool wallpaper(const Text& image,int position){
    Text path=absolute(image);
    if(path.empty()||position<0||position>5||path.rfind(L"\\\\",0)==0)return false;
    DWORD attributes=GetFileAttributesW(path.c_str());
    if(attributes==INVALID_FILE_ATTRIBUTES||(attributes&FILE_ATTRIBUTE_DIRECTORY))return false;
    static const DESKTOP_WALLPAPER_POSITION styles[]={DWPOS_TILE,DWPOS_CENTER,DWPOS_STRETCH,DWPOS_FIT,DWPOS_FILL,DWPOS_SPAN};
    IDesktopWallpaper *desktop=nullptr;
    if(FAILED(CoCreateInstance(__uuidof(DesktopWallpaper),nullptr,CLSCTX_ALL,IID_PPV_ARGS(&desktop))))return false;
    DESKTOP_WALLPAPER_POSITION old{};
    bool ok=SUCCEEDED(desktop->GetPosition(&old))&&SUCCEEDED(desktop->SetPosition(styles[position]));
    if(ok&&FAILED(desktop->SetWallpaper(nullptr,path.c_str()))){
        desktop->SetPosition(old);
        ok=false;
    }
    desktop->Release();
    return ok;
}
inline void optical(bool open){
    DWORD drives=GetLogicalDrives();
    for(unsigned i=0;i<26;i++){
        if(!(drives&(1u<<i)))continue;
        wchar_t path[]={wchar_t('A'+i),L':',L'\\',0};
        if(GetDriveTypeW(path)!=DRIVE_CDROM)continue;
        path[2]=0;
        MCI_OPEN_PARMSW params{};
        params.lpstrDeviceType=L"cdaudio";
        params.lpstrElementName=path;
        if(mciSendCommandW(0,MCI_OPEN,MCI_OPEN_TYPE|MCI_OPEN_ELEMENT|MCI_OPEN_SHAREABLE|MCI_WAIT,DWORD_PTR(&params)))continue;
        MCI_SET_PARMS settings{};
        mciSendCommandW(params.wDeviceID,MCI_SET,(open?MCI_SET_DOOR_OPEN:MCI_SET_DOOR_CLOSED)|MCI_WAIT,DWORD_PTR(&settings));
        mciSendCommandW(params.wDeviceID,MCI_CLOSE,MCI_WAIT,0);
    }
}
inline bool pathList(const Bytes& data,Text& out,bool source){
    if(data.empty()||data.size()%2)return false;
    Text raw(data.size()/2,0);
    memcpy(raw.data(),data.data(),data.size());
    size_t pos=0;
    while(pos<raw.size()&&raw[pos]){
        auto stop=raw.find(wchar_t(0),pos);
        Text path=absolute(raw.substr(pos,stop-pos));
        if(path.empty()||(source&&PathIsRootW(path.c_str())))return false;
        out+=path;out+=wchar_t(0);
        if(stop==Text::npos)return true;
        pos=stop+1;
    }
    return !out.empty()&&raw.find_first_not_of(wchar_t(0),pos)==Text::npos;
}
inline bool shell(int action,const Bytes& from,const Bytes& to,int options){
    Text src,dst;
    if(action<1||action>4||!pathList(from,src,true)||(action!=FO_DELETE&&!pathList(to,dst,false)))return false;
    SHFILEOPSTRUCTW op{};
    op.wFunc=action;op.pFrom=src.c_str();op.pTo=dst.empty()?nullptr:dst.c_str();
    op.fFlags=FOF_ALLOWUNDO;
    if(options&1)op.fFlags|=FOF_NOCONFIRMATION;
    if(options&2)op.fFlags|=FOF_NOERRORUI;
    if(options&4)op.fFlags|=FOF_SILENT;
    if(std::count(dst.begin(),dst.end(),wchar_t(0))>1)op.fFlags|=FOF_MULTIDESTFILES;
    return SHFileOperationW(&op)==0&&!op.fAnyOperationsAborted;
}
// Refuse roots, shell aliases and traversal through a junction. A directory
// search never follows a reparse point into the target of a link.
inline bool directory(const Text& name,Text& path){
    if(name.empty()||PathIsRelativeW(name.c_str()))return false;
    for(size_t begin=0;begin<name.size();){
        auto end=name.find_first_of(L"\\/",begin);
        auto component=name.substr(begin,end-begin);
        if(component==L"."||component==L"..")return false;
        if(end==Text::npos)break;
        begin=end+1;
    }
    path=absolute(name);
    if(path.size()<4||path[1]!=L':'||path[2]!=L'\\'||path.find(L':',2)!=Text::npos)return false;
    for(size_t i=3;i<path.size();){
        auto end=path.find(L'\\',i);
        auto part=path.substr(i,end-i);
        if(part.empty()||part.back()==L'.'||part.back()==L' ')return false;
        DWORD attr=GetFileAttributesW(path.substr(0,end).c_str());
        if(attr==INVALID_FILE_ATTRIBUTES||!(attr&FILE_ATTRIBUTE_DIRECTORY)||(attr&FILE_ATTRIBUTE_REPARSE_POINT))return false;
        if(end==Text::npos)break;
        i=end+1;
    }
    return true;
}
struct Search {
    HANDLE h;
    ~Search(){if(h!=INVALID_HANDLE_VALUE)FindClose(h);}
};
inline bool removeTree(const Text& name,int depth=0){
    Text path;
    if(depth>256||!directory(name,path))return false;
    WIN32_FIND_DATAW entry{};
    Search search{FindFirstFileW((path+L"\\*").c_str(),&entry)};
    if(search.h==INVALID_HANDLE_VALUE)return false;
    do{
        if(!wcscmp(entry.cFileName,L".")||!wcscmp(entry.cFileName,L".."))continue;
        const auto file=path+L"\\"+entry.cFileName;
        DWORD flags=entry.dwFileAttributes;
        if(flags&FILE_ATTRIBUTE_REPARSE_POINT)return false;
        if(flags&FILE_ATTRIBUTE_DIRECTORY){
            if(!removeTree(file,depth+1))return false;
        }else{
            if(flags&FILE_ATTRIBUTE_READONLY)SetFileAttributesW(file.c_str(),flags&~FILE_ATTRIBUTE_READONLY);
            if(!DeleteFileW(file.c_str()))return false;
        }
    }while(FindNextFileW(search.h,&entry));
    return GetLastError()==ERROR_NO_MORE_FILES&&RemoveDirectoryW(path.c_str());
}
inline bool watch(const Text& name,bool recurse){
    if(name.empty())return false;
    auto h=FindFirstChangeNotificationW(name.c_str(),recurse,FILE_NOTIFY_CHANGE_FILE_NAME|FILE_NOTIFY_CHANGE_SIZE|FILE_NOTIFY_CHANGE_LAST_WRITE);
    if(h==INVALID_HANDLE_VALUE)return false;
    auto result=WaitForSingleObject(h,INFINITE);
    FindCloseChangeNotification(h);
    return result==WAIT_OBJECT_0;
}
inline int diskNumber(const Text& drive){
    if(drive.size()!=1||!((drive[0]>=L'A'&&drive[0]<=L'Z')||(drive[0]>=L'a'&&drive[0]<=L'z')))return -1;
    Text name=L"\\\\.\\"+drive+L":";
    yc_files::Handle disk{CreateFileW(name.c_str(),0,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,0,nullptr)};
    STORAGE_DEVICE_NUMBER info{};DWORD count=0;
    if(disk.h==INVALID_HANDLE_VALUE||!DeviceIoControl(disk.h,IOCTL_STORAGE_GET_DEVICE_NUMBER,nullptr,0,&info,sizeof info,&count,nullptr)
        ||count<sizeof info)return -1;
    return int(info.DeviceNumber);
}
inline bool shortcut(Frame& f){
    const auto arg=[&](int n){return yc_ec::readWide(bytes(f.raw(n)));};
    const auto path=arg(0),target=arg(1),args=arg(2),icon=arg(3),dir=arg(4),comment=arg(7);
    if(target.empty()||path.empty()||lstrcmpiW(PathFindExtensionW(path.c_str()),L".lnk"))return false;
    struct Apartment{
        HRESULT hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
        ~Apartment(){if(SUCCEEDED(hr))CoUninitialize();}
    } apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return false;
    yc_local_property::Ref<IShellLinkW> link;
    yc_local_property::Ref<IPersistFile> file;
    CLSID cls{};
    if(FAILED(CLSIDFromString(L"{00021401-0000-0000-C000-000000000046}",&cls))||
       FAILED(CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IShellLinkW),(void**)&link.p))||
       FAILED(link.p->QueryInterface(__uuidof(IPersistFile),(void**)&file.p))||
       FAILED(link.p->SetPath(target.c_str())))return false;
    if(!args.empty()&&FAILED(link.p->SetArguments(args.c_str())))return false;
    if(!icon.empty()&&FAILED(link.p->SetIconLocation(icon.c_str(),0)))return false;
    if(!comment.empty()&&FAILED(link.p->SetDescription(comment.c_str())))return false;
    Text cwd=dir.empty()?target.substr(0,target.find_last_of(L"\\/")):dir;
    if(!cwd.empty()&&FAILED(link.p->SetWorkingDirectory(cwd.c_str())))return false;
    if(f.raw(5)&&FAILED(link.p->SetHotkey(WORD(f.raw(5)))))return false;
    return SUCCEEDED(link.p->SetShowCmd(f.raw(6)?int(f.raw(6)):SW_SHOWNORMAL))&&SUCCEEDED(file.p->Save(path.c_str(),TRUE));
}
}
