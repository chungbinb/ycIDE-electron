#pragma once
#include <windows.h>
#include <commctrl.h>
#include <commdlg.h>
#include <string>
#include <shlwapi.h>

namespace yc_controls {
inline int number(HWND h, const wchar_t* key) {
    return (int)(INT_PTR)GetPropW(h, key);
}
inline void put(HWND h, const wchar_t* key, int value) {
    if (value) SetPropW(h, key, (HANDLE)(INT_PTR)value);
    else RemovePropW(h, key);
}
inline int progress(HWND h, int prop) {
    const LONG_PTR style = GetWindowLongPtrW(h, GWL_STYLE);
    if (prop == 1) return !!(style & PBS_VERTICAL);
    if (prop == 2) return !!(style & PBS_SMOOTH);
    const LONG_PTR ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
    if (style & WS_BORDER) return 5;
    if (ex & WS_EX_CLIENTEDGE) return 1;
    if (ex & WS_EX_STATICEDGE) return 3;
    if (ex & WS_EX_DLGMODALFRAME) return 4;
    return (ex & WS_EX_WINDOWEDGE) ? 2 : 0;
}
inline void setProgress(HWND h, int prop, int value) {
    if (!h) return;
    LONG_PTR style = GetWindowLongPtrW(h, GWL_STYLE);
    if (prop == 0) {
        const LONG_PTR edges[] = {0, WS_EX_CLIENTEDGE, WS_EX_WINDOWEDGE, WS_EX_STATICEDGE, WS_EX_DLGMODALFRAME, 0};
        if (value < 0 || value > 5) return;
        LONG_PTR ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        ex &= ~(WS_EX_CLIENTEDGE | WS_EX_WINDOWEDGE | WS_EX_STATICEDGE | WS_EX_DLGMODALFRAME);
        SetWindowLongPtrW(h, GWL_EXSTYLE, ex | edges[value]);
        style = (style & ~WS_BORDER) | (value == 5 ? WS_BORDER : 0);
    } else {
        const LONG_PTR mask = prop == 1 ? PBS_VERTICAL : PBS_SMOOTH;
        style = value ? style | mask : style & ~mask;
    }
    SetWindowLongPtrW(h, GWL_STYLE, style);
    SetWindowPos(h, nullptr, 0,0,0,0, SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_FRAMECHANGED);
    InvalidateRect(h, nullptr, TRUE);
}
inline void drives(HWND h, const wchar_t* preferred, int kind=0) {
    put(h,L"yc.driveKind",kind);
    const UINT kinds[]={0,DRIVE_REMOVABLE,DRIVE_FIXED,DRIVE_CDROM,DRIVE_REMOTE,DRIVE_RAMDISK};
    SendMessageW(h, CB_RESETCONTENT, 0, 0);
    wchar_t cwd[MAX_PATH] = {};
    GetCurrentDirectoryW(MAX_PATH, cwd);
    DWORD mask = GetLogicalDrives();
    wchar_t drive[] = L"A:";
    for (int i=0; i<26; ++i) {
        if (!(mask & (1u << i))) continue;
        drive[0] = wchar_t('A' + i);
        if (kind>0 && kind<6 && GetDriveTypeW((std::wstring(drive)+L"\\").c_str())!=kinds[kind]) continue;
        LRESULT item = SendMessageW(h, CB_ADDSTRING, 0, (LPARAM)drive);
        if (drive[0] == towupper(*preferred ? *preferred : cwd[0])) SendMessageW(h, CB_SETCURSEL, item, 0);
    }
}
inline std::wstring drive(HWND h){
    wchar_t name[4]{};
    GetWindowTextW(h,name,4);
    return std::wstring(name, *name?1:0);
}
inline void selectFiles(HWND h, const std::wstring& names) {
    bool multi=GetWindowLongW(h,GWL_STYLE)&(LBS_EXTENDEDSEL|LBS_MULTIPLESEL);
    if(multi) SendMessageW(h,LB_SETSEL,FALSE,-1);
    else SendMessageW(h,LB_SETCURSEL,-1,0);
    size_t pos=0;
    while(pos<names.size()){
        size_t end=names.find(L';',pos);
        auto name=names.substr(pos,end-pos);
        auto i=SendMessageW(h,LB_FINDSTRINGEXACT,-1,(LPARAM)name.c_str());
        if(i!=LB_ERR){
            if(!multi){SendMessageW(h,LB_SETCURSEL,i,0);break;}
            SendMessageW(h,LB_SETSEL,TRUE,i);
        }
        if(end==std::wstring::npos)break;
        pos=end+1;
    }
}
inline std::wstring selected(HWND h){
    std::wstring result;
    bool multi=GetWindowLongW(h,GWL_STYLE)&(LBS_EXTENDEDSEL|LBS_MULTIPLESEL);
    int n=(int)SendMessageW(h,LB_GETCOUNT,0,0);
    for(int i=0;i<n;i++){
        if(multi?SendMessageW(h,LB_GETSEL,i,0)!=1:SendMessageW(h,LB_GETCURSEL,0,0)!=i)continue;
        int len=(int)SendMessageW(h,LB_GETTEXTLEN,i,0);
        if(len<0)continue;
        std::wstring name(len+1,0);
        SendMessageW(h,LB_GETTEXT,i,(LPARAM)name.data());
        if(!result.empty())result+=L";";
        result+=name.c_str();
    }
    return result;
}
inline void files(HWND h,const wchar_t* dir,const wchar_t* pattern,bool folders,
                  int flags=7,int since=0,int until=0,const wchar_t* names=L""){
    SendMessageW(h,LB_RESETCONTENT,0,0);
    std::wstring path=*dir?dir:L".";
    if(path.back()!=L'\\'&&path.back()!=L'/')path+=L'\\';
    WIN32_FIND_DATAW data{};
    HANDLE search=FindFirstFileW((path+L"*").c_str(),&data);
    if(search==INVALID_HANDLE_VALUE)return;
    do {
        DWORD a=data.dwFileAttributes;
        if(bool(a&FILE_ATTRIBUTE_DIRECTORY)!=folders||!wcscmp(data.cFileName,L".")||!wcscmp(data.cFileName,L".."))continue;
        if(!folders){
            int bits=(a&FILE_ATTRIBUTE_ARCHIVE?2:0)|(a&FILE_ATTRIBUTE_READONLY?4:0)|
                     (a&FILE_ATTRIBUTE_SYSTEM?8:0)|(a&FILE_ATTRIBUTE_HIDDEN?16:0);
            if(((bits?bits:1)&~flags)||(*pattern&&!PathMatchSpecW(data.cFileName,pattern)))continue;
            if(since||until){
                FILETIME local{}; SYSTEMTIME dt{};
                if(!FileTimeToLocalFileTime(&data.ftLastWriteTime,&local)||!FileTimeToSystemTime(&local,&dt))continue;
                int day=dt.wYear*10000+dt.wMonth*100+dt.wDay;
                if(day<since||(until&&day>until))continue;
            }
        }
        SendMessageW(h,LB_ADDSTRING,0,(LPARAM)data.cFileName);
    } while(FindNextFileW(search,&data));
    FindClose(search);
    if(*names)selectFiles(h,names);
}
struct FileList {
    std::wstring dir, pattern;
    bool folders;
    int flags,since,until;
    static LRESULT CALLBACK proc(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ref){
        if(m==WM_NCDESTROY){
            RemovePropW(h,L"yc.fileList");
            RemoveWindowSubclass(h,proc,id);
            delete (FileList*)ref;
        }
        return DefSubclassProc(h,m,w,l);
    }
    void refresh(HWND h,const wchar_t* names)const{
        files(h,dir.c_str(),pattern.c_str(),folders,flags,since,until,names);
    }
};
inline void initFiles(HWND h,const wchar_t* dir,const wchar_t* pattern,bool folders,int flags,int since,int until,const wchar_t* names){
    auto list=new FileList{dir,pattern,folders,flags,since,until};
    if(!SetWindowSubclass(h,FileList::proc,1,(DWORD_PTR)list)){delete list;return;}
    SetPropW(h,L"yc.fileList",list);
    list->refresh(h,names);
}
inline std::wstring fileText(HWND h,bool pattern,const wchar_t* value=nullptr){
    auto list=(FileList*)GetPropW(h,L"yc.fileList");
    if(!list)return {};
    auto& text=pattern?list->pattern:list->dir;
    if(value&&text!=value){
        text=value;
        list->refresh(h,pattern?selected(h).c_str():L"");
    }
    return text;
}
inline bool fileFlag(HWND h,int bit,int value=-1){
    auto list=(FileList*)GetPropW(h,L"yc.fileList");
    if(!list)return false;
    if(value>=0){
        list->flags=value?list->flags|bit:list->flags&~bit;
        list->refresh(h,selected(h).c_str());
    }
    return (list->flags&bit)!=0;
}
inline void color(HWND h, int rgb) {
    put(h, L"yc.color", rgb);
    if(rgb==-16777216){SetWindowTextW(h,L"透明");return;}
    wchar_t text[24];
    wsprintfW(text,L"#%02X%02X%02X",GetRValue(rgb),GetGValue(rgb),GetBValue(rgb));
    SetWindowTextW(h,text);
}
inline bool choose(HWND h) {
    if(number(h,L"yc.transparent") && (GetKeyState(VK_SHIFT)&0x8000)){
        if(number(h,L"yc.color")==-16777216)return false;
        color(h,-16777216);return true;
    }
    static COLORREF custom[16] = {};
    CHOOSECOLORW cc = {};
    cc.lStructSize = sizeof(cc);
    cc.hwndOwner = GetParent(h);
    cc.rgbResult = number(h, L"yc.color");
    cc.lpCustColors = custom;
    cc.Flags = CC_RGBINIT | CC_FULLOPEN;
    if (!ChooseColorW(&cc) || !IsWindow(h) || cc.rgbResult == (COLORREF)number(h,L"yc.color")) return false;
    color(h, cc.rgbResult);
    return true;
}
}
