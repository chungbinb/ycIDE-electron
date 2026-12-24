#pragma once

namespace yc_dialog {
inline Text presetPath(const Bytes& data){
    if(data.empty()||data.size()%2||data.size()>65536)return {};
    Text path(data.size()/2,0);
    memcpy(path.data(),data.data(),data.size());
    while(!path.empty()&&!path.back())path.pop_back();
    return path.size()<=32767&&path.find(L'\0')==Text::npos?path:Text{};
}

// Build the default shell menu without association keys, callbacks or
// extension verbs. Only an enabled canonical "copy" command may be used.
inline bool hasCopy(const Text& path,const Text& requested){
    yc_local_property::Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return false;
    struct Items {
        PIDLIST_ABSOLUTE file=nullptr,parent=nullptr;
        ~Items(){ILFree(parent);ILFree(file);}
    } items;
    if(FAILED(SHParseDisplayName(path.c_str(),nullptr,&items.file,0,nullptr)))return false;
    yc_local_property::Ref<IShellFolder> folder;
    PCUITEMID_CHILD child=nullptr;
    if(FAILED(SHBindToParent(items.file,IID_PPV_ARGS(&folder.p),&child)))return false;
    items.parent=ILCloneFull(items.file);
    if(!items.parent||!ILRemoveLastID(items.parent))return false;
    DEFCONTEXTMENU options{};
    options.pidlFolder=items.parent;
    options.psf=folder.p;
    options.cidl=1;
    options.apidl=&child;
    yc_local_property::Ref<IContextMenu> shell;
    if(FAILED(SHCreateDefaultContextMenu(&options,IID_PPV_ARGS(&shell.p))))return false;
    struct Menu {
        HMENU h=CreatePopupMenu();
        ~Menu(){if(h)DestroyMenu(h);}
    } menu;
    if(!menu.h||FAILED(shell.p->QueryContextMenu(menu.h,0,1,0x7fff,CMF_NOVERBS)))return false;
    for(int i=0;i<GetMenuItemCount(menu.h);++i){
        UINT id=GetMenuItemID(menu.h,i);
        if(!id||id>0x7fff||(GetMenuState(menu.h,i,MF_BYPOSITION)&(MF_DISABLED|MF_GRAYED)))continue;
        char verb[64]{};
        if(shell.p->GetCommandString(id-1,GCS_VERBA,nullptr,verb,sizeof(verb))!=S_OK||strcmp(verb,"copy"))continue;
        wchar_t label[256]{};
        if(!GetMenuStringW(menu.h,i,label,256,MF_BYPOSITION))return false;
        return requested==label||requested==L"复制"||!_wcsicmp(requested.c_str(),L"copy");
    }
    return false;
}
inline bool copyMenu(const Bytes& filename,const Bytes& item){
    Text path,requested;
    if(!yc_local_app::utf16(filename,path)||path.empty()||path.back()==L'\\'||path.back()==L'/'||
       !yc_local_app::utf16(item,requested)||requested.empty())return false;
    path=yc_local_app::absolute(path);
    if(path.empty()||GetDriveTypeW(path.substr(0,3).c_str())!=DRIVE_FIXED)return false;
    yc_local_file::Paths parents;
    if(!parents.folder(path.substr(0,path.rfind(L'\\')),false))return false;
    yc_local_file::File file{CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,
        OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    if(file.h==INVALID_HANDLE_VALUE||!yc_own_file::ordinary(path,file.h))return false;
    auto token=yc_local_app::tokenInfo(TokenUser);
    if(token.size()<sizeof(TOKEN_USER))return false;
    auto user=reinterpret_cast<const TOKEN_USER*>(token.data())->User.Sid;
    PSID owner=nullptr;
    yc_own_file::Descriptor descriptor;
    if(!user||!IsValidSid(user)||GetSecurityInfo(file.h,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION,
        &owner,nullptr,nullptr,nullptr,&descriptor.data)!=ERROR_SUCCESS||!owner||!EqualSid(user,owner)||
        !hasCopy(path,requested))return false;
    // Use the native CF_HDROP and Preferred DropEffect payload. Do not
    // invoke any shell handler or disturb in-progress clipboard marshalling.
    struct Saved {
        yc_clip::Contents prior=std::move(yc_clip::state);
        ~Saved(){yc_clip::state=std::move(prior);}
    } saved;
    yc_clip::state={};
    yc_clip::state.files.push_back(path);
    return yc_clip::write(true,false);
}
}

// The EC interface calls the integer a pointer. It is a borrowed reference
// number in the same COM context used by COM_AddRef and COM_Release.
namespace yc_task_ref {
inline int create(){
    auto& context=yc_refs::context();
    yc_thumbs::Task task;
    if(!task.init())return 0;
    auto ptr=task.task.p;
    task.task.p=nullptr;
    return context.adopt(ptr);
}
inline Word call(int op,Frame& f){
    auto& context=yc_refs::context();
    int id=int(f.raw(0));
    auto entry=context.table.find(id);
    yc_shell::Ref<ITaskbarList3> task;
    if(entry==context.table.end()||FAILED(entry->second->p->QueryInterface(IID_PPV_ARGS(&task.p))))return 0;
    if(op==12541)return id;
    if(op==12542)return context.change(id,false);
    if(op==12543)return yc_thumbs::submit(int(f.raw(1)),f.raw(2)!=0,bytes(f.raw(3)),task.p);
    if(op==12544)return yc_thumbs::images(int(f.raw(1)),bytes(f.raw(2)),task.p);
    int method=int(f.raw(1)),handle=int(f.raw(2)),other=int(f.raw(3));
    if(!yc_windows::local(handle))return 0;
    if((method==7||method==9||method==10)&&other&&!yc_windows::local(other))return 0;
    return yc_shell::task(method,handle,other,int(f.raw(4)),int(f.raw(5)),int(f.raw(6)),wide((void*)f.raw(7)),task.p);
}
}

// Metadata belongs only to icons this thread has successfully added. Retain
// neither the application HICON nor any reference to an Explorer toolbar.
namespace yc_tray {
using yc_windows::local;
struct Icon {
    HWND window;
    Text title;
    bool hidden,enabled;
};
inline thread_local std::vector<Icon> icons;
inline auto find(HWND h){
    return std::find_if(icons.begin(),icons.end(),[=](const Icon& item){return item.window==h;});
}
inline bool enabled(HWND h){
    auto item=find(h);
    return item==icons.end()||item->enabled;
}
inline LRESULT CALLBACK lifetime(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,lifetime,id);
        auto item=find(h);
        if(item!=icons.end()){
            icons.erase(item);
            yc_ec::tray(1,int(INT_PTR(h)),{},{},{},0,0);
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline Text clipped(const Text& tip){
    Text result=tip.substr(0,127);
    if(!result.empty()&&IS_HIGH_SURROGATE(result.back()))result.pop_back();
    return result;
}
inline bool change(int op,int handle,const Bytes& image,const Text& tip,const Text& description,int flags,int delay){
    HWND h=local(handle);
    if(!h)return false;
    if(op==0){
        if(find(h)!=icons.end()||!SetWindowSubclass(h,lifetime,1,0))return false;
    }else if(find(h)==icons.end())return false;
    if(!yc_ec::tray(op,handle,image,tip,description,flags,delay)){
        if(!op)RemoveWindowSubclass(h,lifetime,1);
        return false;
    }
    if(local(handle)!=h)return false;
    if(op==0){
        icons.push_back({h,clipped(tip),(flags&NIS_HIDDEN)!=0,true});
        return true;
    }
    auto item=find(h);
    if(item==icons.end())return false;
    if(op==1){
        icons.erase(item);
        RemoveWindowSubclass(h,lifetime,1);
        yc_local_window::shellEvent(handle,false,false);
    }else if(op==2)item->title=clipped(tip);
    else if(op==5)item->hidden=(flags&NIS_HIDDEN)!=0;
    return true;
}
inline void prune(){
    icons.erase(std::remove_if(icons.begin(),icons.end(),[](const Icon& item){
        return local(int(INT_PTR(item.window)))!=item.window;
    }),icons.end());
}
inline int count(bool hidden){
    prune();
    return int(std::count_if(icons.begin(),icons.end(),[=](const Icon& icon){return icon.hidden==hidden;}));
}
inline Text title(int index){
    prune();
    return size_t(index)<icons.size()?icons[index].title:Text{};
}
inline int command(int op,int index){
    prune();
    if(size_t(index)>=icons.size())return 0;
    int handle=int(INT_PTR(icons[index].window));
    switch(op){
        case 0:return 1; // The published identifier is (window, 1).
        case 1:return change(1,handle,{},{},{},0,0);
        case 2:case 3:return change(5,handle,{},{},{},op==2?NIS_HIDDEN:0,0);
        case 4:case 5:icons[index].enabled=op==5;return 1;
    }
    return 0;
}
inline int refresh(int area){
    prune();
    auto snapshot=icons;
    int updated=0;
    for(auto& item:snapshot){
        if(area>=0&&item.hidden!=bool(area))continue;
        int handle=int(INT_PTR(item.window));
        // Updating the tooltip validates a registration without changing its
        // visibility, sending synthetic clicks or reading another process.
        if(change(2,handle,{},item.title,{},0,0))++updated;
        else if(auto it=find(item.window);it!=icons.end()){
            RemoveWindowSubclass(item.window,lifetime,1);
            icons.erase(it);
        }
    }
    return updated;
}
}
