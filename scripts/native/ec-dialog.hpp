#pragma once
#include <shobjidl.h>
#include <commdlg.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shlwapi.h>

namespace yc_ec_dialog {
using namespace ycbridge;
// The module consumes this option on the first message box for the owner.
// A window property cannot survive destruction or leak to a reused HWND.
inline bool thisThread(HWND h){
    DWORD pid=0;
    return h&&GetWindowThreadProcessId(h,&pid)==GetCurrentThreadId()&&pid==GetCurrentProcessId();
}
inline bool centerNext(HWND h,bool enable){
    if(!thisThread(h))return false;
    constexpr auto key=L"ycIDE.Jingyi.CenterNextMessage.1";
    if(enable)return !!SetPropW(h,key,(HANDLE)1);
    return RemovePropW(h,key)!=nullptr;
}
// Run only inside this thread's synchronous MessageBoxW call. Its modal
// loop dispatches the timer once the dialog exists. Never enumerate windows.
struct MessagePlacement {
    HWND owner;
    HWND previous;
    LPCWSTR title;
    UINT_PTR timer=0;
    static MessagePlacement*& current(){
        static thread_local MessagePlacement* pending=nullptr;
        return pending;
    }
    void stop(){
        if(timer)KillTimer(nullptr,timer);
        timer=0;
    }
    static void CALLBACK place(HWND,UINT,UINT_PTR id,DWORD){
        auto p=current();
        if(!p||!id||p->timer!=id)return;
        HWND dialog=GetActiveWindow();
        if(dialog==p->previous||!thisThread(dialog)||!thisThread(p->owner)
           ||GetWindow(dialog,GW_OWNER)!=p->owner)return;
        wchar_t type[16]{};
        if(!GetClassNameW(dialog,type,16)||wcscmp(type,L"#32770")!=0)return;
        std::wstring caption(size_t(GetWindowTextLengthW(dialog))+1,L'\0');
        GetWindowTextW(dialog,caption.data(),int(caption.size()));
        if(wcscmp(caption.c_str(),p->title)!=0)return;
        RECT a{},b{};
        if(!GetWindowRect(p->owner,&a)||!GetWindowRect(dialog,&b))return;
        p->stop();
        SetWindowPos(dialog,nullptr,a.left+(a.right-a.left-b.right+b.left)/2,
            a.top+(a.bottom-a.top-b.bottom+b.top)/2,0,0,SWP_NOZORDER|SWP_NOACTIVATE|SWP_NOSIZE);
    }
};
inline int messageBox(HWND parent,LPCWSTR message,LPCWSTR title,UINT flags){
    HWND owner=parent?parent:GetActiveWindow();
    if(!centerNext(owner,false))return MessageBoxW(parent,message,title,flags);
    auto previous=MessagePlacement::current();
    MessagePlacement pending{owner,GetActiveWindow(),title?title:L""};
    MessagePlacement::current()=&pending;
    pending.timer=SetTimer(nullptr,0,USER_TIMER_MINIMUM,MessagePlacement::place);
    int result=MessageBoxW(owner,message,title,flags);
    pending.stop();
    MessagePlacement::current()=previous;
    return result;
}
inline Word chooseFont(Frame& f){
    LOGFONTW font{};
    auto name=wide((void*)f.raw(0));
    lstrcpynW(font.lfFaceName,name.c_str(),LF_FACESIZE);
    HDC dc=GetDC(nullptr);
    font.lfHeight=-MulDiv(int(f.raw(1)),dc?GetDeviceCaps(dc,LOGPIXELSY):96,72);
    if(dc)ReleaseDC(nullptr,dc);
    font.lfWeight=f.raw(3)?FW_BOLD:FW_NORMAL;
    font.lfItalic=!!f.raw(4);font.lfStrikeOut=!!f.raw(5);font.lfUnderline=!!f.raw(6);
    font.lfCharSet=DEFAULT_CHARSET;
    CHOOSEFONTW cf{sizeof(cf)};
    cf.hwndOwner=GetActiveWindow();cf.lpLogFont=&font;
    cf.Flags=CF_BOTH|CF_EFFECTS|CF_INITTOLOGFONTSTRUCT|CF_LIMITSIZE|CF_FORCEFONTEXIST;
    cf.rgbColors=COLORREF(f.raw(2));cf.nSizeMin=8;cf.nSizeMax=72;
    yc_automation::Font out;
    if(ChooseFontW(&cf)){
        out.字体名称=font.lfFaceName;out.字体大小=cf.iPointSize/10;
        out.加粗=font.lfWeight==FW_BOLD;out.倾斜=font.lfItalic!=0;
        out.删除线=font.lfStrikeOut!=0;out.下划线=font.lfUnderline!=0;
        out.角度=font.lfEscapement;
    }
    return f.box(out);
}
inline Word openWith(Frame& f){
    auto file=yc_ec::readWide(bytes(f.raw(1)));
    if(file.empty())return 0;
    auto lib=LoadLibraryExW(L"shell32.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!lib)return 0;
    using Open=HRESULT(WINAPI*)(HWND,const OPENASINFO*);
    auto open=(Open)GetProcAddress(lib,"SHOpenWithDialog");
    OPENASINFO info{file.c_str(),nullptr,decltype(OPENASINFO{}.oaifInFlags)(OAIF_ALLOW_REGISTRATION|OAIF_EXEC)};
    auto success=open&&open((HWND)(INT_PTR)int(f.raw(0)),&info)==S_OK;
    FreeLibrary(lib);return success;
}
inline int CALLBACK initialFolder(HWND window,UINT message,LPARAM,LPARAM path){
    if(message==BFFM_INITIALIZED&&path)SendMessageW(window,BFFM_SETSELECTIONW,TRUE,path);
    return 0;
}
inline Word browse(Frame& f){
    yc_local_property::Apartment apartment;
    auto title=yc_ec::readWide(bytes(f.raw(0))),initial=yc_ec::readWide(bytes(f.raw(2)));
    if(title.empty())title=L"请选择一个文件夹";
    wchar_t display[MAX_PATH]{},path[MAX_PATH]{};
    BROWSEINFOW info{};
    info.hwndOwner=(HWND)(INT_PTR)int(f.raw(5));info.pszDisplayName=display;info.lpszTitle=title.c_str();
    info.ulFlags=(f.raw(1)?BIF_BROWSEINCLUDEFILES:0)|(f.raw(3)?BIF_EDITBOX:0)|(f.raw(4)?BIF_NEWDIALOGSTYLE:0);
    if(!initial.empty()){info.lpfn=initialFolder;info.lParam=LPARAM(initial.c_str());}
    auto id=SHBrowseForFolderW(&info);
    bool selected=id&&SHGetPathFromIDListW(id,path);
    CoTaskMemFree(id);
    return f.bin(selected&&*path?yc_ec::utf16(path):Bytes{});
}
inline Word locate(Frame& f){
    auto folder=yc_ec::readWide(bytes(f.raw(0)));
    auto list=(Array*)f.raw(1);
    if(!list||folder.empty()||!PathIsDirectoryW(folder.c_str()))return 0;
    yc_local_property::Apartment apartment;
    auto parent=ILCreateFromPathW(folder.c_str());
    if(!parent)return 0;
    std::vector<PIDLIST_ABSOLUTE> paths;
    std::vector<PCUITEMID_CHILD> children;
    for(int i=0;i<list->size;++i){
        auto path=yc_ec::readWide(bytes(((Word*)list->data)[i]));
        if(path.empty())continue;
        auto id=ILCreateFromPathW(path.c_str());
        if(!id)continue;
        paths.push_back(id);
        if(ILIsParent(parent,id,TRUE))children.push_back(ILFindLastID(id));
    }
    auto ok=SUCCEEDED(SHOpenFolderAndSelectItems(parent,UINT(children.size()),children.data(),0));
    for(auto id:paths)CoTaskMemFree(id);
    CoTaskMemFree(parent);
    return ok;
}
inline Word associatedApp(Frame& f){
    auto ext=yc_ec::readWide(bytes(f.raw(0)));
    if(ext.empty())return f.bin({});
    if(f.raw(1)){
        HKEY key=nullptr;
        if(SUCCEEDED(AssocQueryKeyW(ASSOCF_NOFIXUPS,ASSOCKEY_CLASS,ext.c_str(),nullptr,&key))){
            int handle=int(INT_PTR(key));
            if(HKEY(INT_PTR(handle))==key)f.out(2,handle);
            else RegCloseKey(key);
        }
    }
    DWORD size=0;
    auto query=[&](wchar_t* path){
        return AssocQueryStringW(ASSOCF_NOFIXUPS|ASSOCF_VERIFY,ASSOCSTR_EXECUTABLE,ext.c_str(),nullptr,path,&size);
    };
    if(query(nullptr)!=S_FALSE||!size||size>32768)return f.bin({});
    std::vector<wchar_t> path(size);
    if(query(path.data())!=S_OK||!lstrcmpiW(PathFindFileNameW(path.data()),L"OpenWith.exe"))return f.bin({});
    return f.bin(yc_ec::utf16(path.data()));
}
inline Word virtualFolder(Frame& f){
    int id=int(f.raw(0));
    if(id<0||id>0xff)return 0;
    yc_local_property::Apartment apartment;
    PIDLIST_ABSOLUTE folder=nullptr;
    if(FAILED(SHGetSpecialFolderLocation(nullptr,id,&folder))||!folder)return 0;
    bool ok=SUCCEEDED(SHOpenFolderAndSelectItems(folder,0,nullptr,0));
    CoTaskMemFree(folder);
    return ok;
}
// Read only. Never resolve the target, run it, or write back a changed link.
inline Word readLink(Frame& f){
    auto path=yc_ec::readWide(bytes(f.raw(0)));
    if(path.empty()||lstrcmpiW(PathFindExtensionW(path.c_str()),L".lnk"))return 0;
    yc_local_property::Apartment apartment;
    yc_local_property::Ref<IShellLinkW> link;
    yc_local_property::Ref<IPersistFile> file;
    CLSID cls{};
    if(FAILED(CLSIDFromString(L"{00021401-0000-0000-C000-000000000046}",&cls))||
       FAILED(CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IShellLinkW),(void**)&link.p))||
       FAILED(link.p->QueryInterface(__uuidof(IPersistFile),(void**)&file.p))||
       FAILED(file.p->Load(path.c_str(),STGM_READ)))return 0;
    std::vector<Bytes> fields;
    std::vector<wchar_t> buffer(32768);
    auto add=[&](HRESULT hr){
        fields.push_back(SUCCEEDED(hr)&&buffer[0]?yc_ec::utf16(buffer.data()):Bytes{});
        buffer[0]=0;
    };
    WIN32_FIND_DATAW data{};
    static_assert(sizeof(data)==592);
    int icon=0,show=0;
    WORD hotkey=0;
    add(link.p->GetPath(buffer.data(),int(buffer.size()),&data,0));
    add(link.p->GetArguments(buffer.data(),int(buffer.size())));
    add(link.p->GetIconLocation(buffer.data(),int(buffer.size()),&icon));
    add(link.p->GetWorkingDirectory(buffer.data(),int(buffer.size())));
    add(link.p->GetDescription(buffer.data(),int(buffer.size())));
    auto begin=reinterpret_cast<unsigned char*>(&data);
    fields.emplace_back(begin,begin+sizeof(data));
    link.p->GetHotkey(&hotkey);
    link.p->GetShowCmd(&show);
    f.array(1,fields);
    f.out(2,int(short(hotkey)));
    f.out(3,show);
    return 1;
}
inline Word files(Frame& f){
    using yc_local_property::Apartment;
    using yc_local_property::Ref;
    std::vector<Bytes> paths;
    f.array(7,paths);
    Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return 0;
    const bool save=!!f.raw(1),multi=!save&&f.raw(0),folder=!!f.raw(2);
    CLSID cls{};
    Ref<IFileDialog> dlg;
    if(FAILED(CLSIDFromString(save?L"{C0B4E2F3-BA21-4773-8DBA-335EC946EB8B}":L"{DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7}",&cls))||
       FAILED(CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IFileDialog),(void**)&dlg.p)))return 0;
    FILEOPENDIALOGOPTIONS opts;
    if(FAILED(dlg.p->GetOptions(&opts)))return 0;
    opts|=FOS_FORCEFILESYSTEM;
    if(folder)opts|=FOS_PICKFOLDERS;
    if(multi)opts|=FOS_ALLOWMULTISELECT;
    if(FAILED(dlg.p->SetOptions(opts)))return 0;
    std::vector<COMDLG_FILTERSPEC> filters;
    auto filter=bytes(f.raw(3));
    if(filter.size()%2)return 0;
    std::wstring spec(filter.size()/2,0);
    if(!filter.empty())memcpy(spec.data(),filter.data(),filter.size());
    if(!folder){
        for(size_t pos=0;pos<spec.size()&&spec[pos];){
            auto title=spec.c_str()+pos;
            pos+=wcslen(title)+1;
            if(pos>=spec.size()||!spec[pos])return 0;
            auto mask=spec.c_str()+pos;
            pos+=wcslen(mask)+1;
            filters.push_back({title,mask});
        }
        if(filters.empty())filters.push_back({L"所有文件",L"*.*"});
        if(FAILED(dlg.p->SetFileTypes(UINT(filters.size()),filters.data())))return 0;
        dlg.p->SetFileTypeIndex(UINT(f.raw(4))+1);
    }
    auto title=yc_ec::readWide(bytes(f.raw(5)));
    if(!title.empty())dlg.p->SetTitle(title.c_str());
    auto initial=yc_ec::readWide(bytes(f.raw(8)));
    Ref<IShellItem> start;
    if(!initial.empty()&&SUCCEEDED(SHCreateItemFromParsingName(initial.c_str(),nullptr,__uuidof(IShellItem),(void**)&start.p)))dlg.p->SetFolder(start.p);
    Ref<IFileDialogCustomize> custom;
    if(LOWORD(f.raw(9))==1&&SUCCEEDED(dlg.p->QueryInterface(__uuidof(IFileDialogCustomize),(void**)&custom.p))){
        custom.p->StartVisualGroup(2,L"编码(&E):");custom.p->AddComboBox(1);
        DWORD id=0;
        for(auto text:{L"自动检测",L"ANSI",L"UTF-16 LE",L"UTF-16 BE",L"带有 BOM 的 UTF-8",L"UTF-8"})custom.p->AddControlItem(1,id++,text);
        custom.p->EndVisualGroup();custom.p->SetSelectedControlItem(1,HIWORD(f.raw(9)));
    }
    if(dlg.p->Show((HWND)(INT_PTR)int(f.raw(6)))!=S_OK)return 0;
    auto add=[&](IShellItem* item){
        PWSTR path=nullptr;
        if(SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH,&path))&&path){
            paths.push_back(yc_ec::utf16(path));CoTaskMemFree(path);
        }
    };
    if(multi){
        Ref<IFileOpenDialog> open;Ref<IShellItemArray> items;DWORD count=0;
        if(FAILED(dlg.p->QueryInterface(__uuidof(IFileOpenDialog),(void**)&open.p))||
          FAILED(open.p->GetResults(&items.p))||FAILED(items.p->GetCount(&count)))return 0;
        for(DWORD i=0;i<count;i++){
            Ref<IShellItem> item;
            if(SUCCEEDED(items.p->GetItemAt(i,&item.p)))add(item.p);
        }
    }else{
        Ref<IShellItem> item;
        if(SUCCEEDED(dlg.p->GetResult(&item.p)))add(item.p);
    }
    DWORD value=0;
    if(custom.p&&SUCCEEDED(custom.p->GetSelectedControlItem(1,&value)))f.out(10,int(value));
    f.array(7,paths);
    return Word(paths.size());
}
}
