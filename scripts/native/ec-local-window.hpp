#pragma once
namespace yc_tray {inline bool enabled(HWND h);}

namespace yc_local_window {
using yc_windows::local;
using yc_windows::Listener;

inline LRESULT CALLBACK hitTest(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,hitTest,id);
    auto result=DefSubclassProc(h,msg,w,l);
    return msg==WM_NCHITTEST&&result==HTCLIENT?HTCAPTION:result;
}
inline bool adjust(int handle,bool enable){
    HWND h=local(handle);
    return h&&(enable?SetWindowSubclass(h,hitTest,1,0):RemoveWindowSubclass(h,hitTest,1));
}
inline LRESULT CALLBACK moveAbove(HWND list,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
    if(msg==WM_NCDESTROY)RemoveWindowSubclass(list,moveAbove,id);
    if(msg==WM_WINDOWPOSCHANGING&&l){
        RECT box{},bounds{};
        auto& change=*reinterpret_cast<WINDOWPOS*>(l);
        if(change.hwnd==list&&GetWindowRect(HWND(data),&box)&&GetWindowRect(list,&bounds)){
            change.y=box.top-((change.flags&SWP_NOSIZE)?bounds.bottom-bounds.top:change.cy);
            if(change.flags&SWP_NOMOVE)change.x=bounds.left;
            change.flags&=~SWP_NOMOVE;
        }
    }
    return DefSubclassProc(list,msg,w,l);
}
inline bool comboAbove(int handle){
    HWND h=local(handle);
    COMBOBOXINFO info{sizeof info};
    if(!h||!yc_controls::named(h,L"ComboBox")||!IsWindowVisible(h)||!GetComboBoxInfo(h,&info)||
       !info.hwndList||local(int(INT_PTR(info.hwndList)))!=info.hwndList||
       !yc_controls::named(info.hwndList,L"ComboLBox"))return false;
    HWND list=info.hwndList;
    if(!SetWindowSubclass(list,moveAbove,1,DWORD_PTR(h)))return false;
    SendMessageW(h,CB_SHOWDROPDOWN,TRUE,0);
    if(IsWindow(list))RemoveWindowSubclass(list,moveAbove,1);
    return local(handle)==h&&SendMessageW(h,CB_GETDROPPEDSTATE,0,0);
}

// A window shortcut is local to messages received by that control and its
// existing children. No keyboard hook or system-wide hot key is installed.
struct Binding {
    int modifiers,type;
    bool allowChar;
    Listener listener;
    unsigned generation;
    bool application=false;
    bool match() const {
        return (!(modifiers&MOD_CONTROL)||(GetKeyState(VK_CONTROL)&0x8000))&&
               (!(modifiers&MOD_SHIFT)||(GetKeyState(VK_SHIFT)&0x8000))&&
               (!(modifiers&MOD_ALT)||(GetKeyState(VK_MENU)&0x8000))&&
               (!(modifiers&MOD_WIN)||((GetKeyState(VK_LWIN)|GetKeyState(VK_RWIN))&0x8000));
    }
};
inline thread_local std::map<HWND,std::map<int,Binding>> shortcuts;
inline thread_local Listener shortcutObserver;
inline bool observe(Listener observer){
    if(observer.proc&&shortcutObserver.proc)return false;
    shortcutObserver=observer;
    return true;
}
inline Binding* lookup(HWND h,int key){
    auto group=shortcuts.find(h);
    if(group==shortcuts.end())return nullptr;
    auto entry=group->second.find(key);
    return entry==group->second.end()?nullptr:&entry->second;
}
inline UINT notifyMessage(){
    static UINT msg=RegisterWindowMessageW(L"ycIDE.EC.WindowShortcut");
    return msg;
}
inline LRESULT CALLBACK route(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        shortcuts.erase(h);
        RemoveWindowSubclass(h,route,id);
    }else if(msg==WM_KEYDOWN||msg==WM_KEYUP||msg==WM_SYSKEYDOWN||msg==WM_SYSKEYUP||
             msg==WM_CHAR||msg==WM_SYSCHAR||msg==notifyMessage()){
        bool character=msg==WM_CHAR||msg==WM_SYSCHAR;
        int key=int(w);
        if(character&&key>='a'&&key<='z')key-=32;
        Binding* item=lookup(h,key);
        if(!item)item=lookup(GetAncestor(h,GA_ROOT),key);
        if(msg==notifyMessage()){
            // Only an existing registration can be dispatched. A queued
            // event expires when that registration is removed or replaced.
            if(item&&item->generation==unsigned(l)){
                auto callback=item->listener;
                if(item->application)callback.dispatch();
                else callback.dispatch(int(INT_PTR(h)),0,0);
            }
            return 0;
        }
        if(item&&item->match()){
            if(character){
                if(!item->allowChar)return 0;
            }else{
                int edge=(msg==WM_KEYUP||msg==WM_SYSKEYUP)?2:1;
                if(item->type==edge)
                    PostMessageW(h,notifyMessage(),w,item->generation);
                // Notify only for this application's explicitly registered
                // combinations. Unbound input is never sent to the observer.
                auto observer=shortcutObserver;
                observer.dispatch(item->modifiers,key,edge);
                return 0;
            }
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline BOOL CALLBACK subscribeChild(HWND child,LPARAM){
    if(local(int(INT_PTR(child))))SetWindowSubclass(child,route,1,0);
    return TRUE;
}
inline bool bind(int handle,int mods,int key,int type,bool allowChar,Listener callback,bool application=false){
    HWND h=local(handle);
    if(!h||!callback.proc||key<=0||key>255||(mods&~(application?15:7))||type<0||type>2||!notifyMessage())return false;
    if(!SetWindowSubclass(h,route,1,0))return false;
    EnumChildWindows(h,subscribeChild,0);
    static thread_local unsigned generation=0;
    if(generation>=INT_MAX)generation=0;
    shortcuts[h][key]={mods,type?type:1,allowChar,callback,++generation,application};
    return true;
}
inline bool unbind(int handle,int key){
    HWND h=local(handle);
    auto group=shortcuts.find(h);
    if(!h||group==shortcuts.end()||!group->second.erase(key))return false;
    if(group->second.empty())shortcuts.erase(group);
    return true;
}
inline int applicationKey(int mods,int key,Listener callback){
    // Console projects may have created a UI without a generated form. Use
    // the active window of this UI thread or an already bound local window.
    HWND h=callback.owner?callback.owner:GetActiveWindow();
    if(!h&&!shortcuts.empty())h=shortcuts.begin()->first;
    if(!h||local(int(INT_PTR(h)))!=h)return 0;
    h=GetAncestor(h,GA_ROOT);
    if(!h||lookup(h,key)||!bind(int(INT_PTR(h)),mods,key,1,false,callback,true))return 0;
    return int(lookup(h,key)->generation);
}
inline bool cancelApplication(int token){
    if(token<=0)return false;
    for(auto& [h,keys]:shortcuts)for(auto& [key,binding]:keys){
        if(binding.application&&binding.generation==unsigned(token))return unbind(int(INT_PTR(h)),key);
    }
    return false;
}

struct ShellEvents {
    Listener menu,tray,full;
    bool block=false;
};
inline thread_local std::map<HWND,ShellEvents> shellEvents;
inline bool appbar(HWND h,DWORD op){
    APPBARDATA bar{};
    bar.cbSize=sizeof bar;
    bar.hWnd=h;
    bar.uCallbackMessage=11286;
    return SHAppBarMessage(op,&bar)!=0;
}
inline UINT trayCreated(){
    static UINT message=RegisterWindowMessageW(L"TaskbarCreated");
    return message;
}
inline LRESULT CALLBACK shellProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    auto found=shellEvents.find(h);
    if(msg==WM_NCDESTROY){
        bool registered=found!=shellEvents.end()&&found->second.full.proc;
        shellEvents.erase(h);
        RemoveWindowSubclass(h,shellProc,id);
        if(registered)appbar(h,ABM_REMOVE);
    }else if(found!=shellEvents.end()){
        // Callbacks can synchronously change the subscriptions.
        auto state=found->second;
        if(state.full.proc&&msg==11286&&w==ABN_FULLSCREENAPP){
            state.full.dispatch(int(l!=0));
            return 0;
        }
        if(state.block&&(msg==WM_CONTEXTMENU||(msg==WM_NCLBUTTONDOWN&&w==HTSYSMENU))){
            state.menu.dispatch();
            return 0;
        }
        if(state.tray.proc&&yc_tray::enabled(h)){
            if(msg==11685||msg==trayCreated()){
                state.tray.dispatch(msg==11685?int(l):1120);
                return 0;
            }
            if(msg==WM_DESTROY)state.tray.dispatch(1130);
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline bool shellEvent(int handle,bool menu,bool enable,Listener action={}){
    HWND h=local(handle);
    if(!h)return false;
    if(enable){
        if(!SetWindowSubclass(h,shellProc,1,0))return false;
        auto& state=shellEvents[h];
        if(menu){state.menu=action;state.block=true;}
        else state.tray=action;
    }else{
        auto found=shellEvents.find(h);
        if(found==shellEvents.end())return false;
        auto& state=found->second;
        if(menu){state.menu={};state.block=false;}
        else state.tray={};
        if(!state.block&&!state.tray.proc&&!state.full.proc){
            RemoveWindowSubclass(h,shellProc,1);
            shellEvents.erase(found);
        }
    }
    return true;
}
inline bool fullScreen(int handle,Listener callback){
    HWND h=local(handle);
    if(!h||GetAncestor(h,GA_ROOT)!=h||!callback.proc||!SetWindowSubclass(h,shellProc,1,0))return false;
    // Only request shell notifications. Never reserve or move any desktop area.
    if(!shellEvents[h].full.proc&&!appbar(h,ABM_NEW))return false;
    if(local(handle)!=h)return false;
    shellEvents[h].full=callback;
    return true;
}
} // namespace yc_local_window
