#pragma once
namespace yc_windows {
inline HWND local(int handle){
    HWND h=yc_controls::owned(handle);
    return h&&GetWindowThreadProcessId(h,nullptr)==GetCurrentThreadId()?h:nullptr;
}
struct WindowList {
    Text filter;
    Bytes handles;
    static BOOL CALLBACK add(HWND h,LPARAM data){
        auto& list=*reinterpret_cast<WindowList*>(data);
        if(!local(int(INT_PTR(h)))||(!list.filter.empty()&&!yc_controls::named(h,list.filter.c_str())))return TRUE;
        DWORD id=DWORD(UINT_PTR(h));
        auto ptr=reinterpret_cast<const BYTE*>(&id);
        list.handles.insert(list.handles.end(),ptr,ptr+sizeof id);
        return TRUE;
    }
};
inline Bytes collect(int parent,const Text& filter){
    WindowList list{filter,{}};
    if(!parent)EnumThreadWindows(GetCurrentThreadId(),WindowList::add,LPARAM(&list));
    else if(HWND h=local(parent))EnumChildWindows(h,WindowList::add,LPARAM(&list));
    return std::move(list.handles);
}
inline Text className(int handle){
    wchar_t name[256]{};
    HWND h=local(handle);
    return h&&GetClassNameW(h,name,256)?Text(name):Text{};
}
inline int parentOf(int handle){
    HWND h=local(handle);
    return h?int(INT_PTR(GetAncestor(h,GA_PARENT))):0;
}
struct Limits {int minW,minH,maxW,maxH;};
inline thread_local std::map<HWND,Limits> windowLimits;
inline LRESULT CALLBACK sizeProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,sizeProc,id);
        windowLimits.erase(h);
    }
    if(msg!=WM_GETMINMAXINFO||!l)return DefSubclassProc(h,msg,w,l);
    auto limits=*reinterpret_cast<Limits*>(data);
    auto result=DefSubclassProc(h,msg,w,l);
    auto& m=*reinterpret_cast<MINMAXINFO*>(l);
    if(limits.minW>0)m.ptMinTrackSize.x=limits.minW;
    if(limits.minH>0)m.ptMinTrackSize.y=limits.minH;
    if(limits.maxW>0)m.ptMaxTrackSize.x=limits.maxW;
    if(limits.maxH>0)m.ptMaxTrackSize.y=limits.maxH;
    return result;
}
inline bool resize(int handle,Limits limits){
    HWND h=local(handle);
    if(!h||(limits.maxW>0&&limits.minW>limits.maxW)||(limits.maxH>0&&limits.minH>limits.maxH))return false;
    auto [it,added]=windowLimits.insert_or_assign(h,limits);
    if(added&&!SetWindowSubclass(h,sizeProc,1,DWORD_PTR(&it->second))){
        windowLimits.erase(it);
        return false;
    }
    return true;
}
inline LRESULT CALLBACK noMenu(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,noMenu,id);
    if(msg==WM_RBUTTONDOWN||msg==WM_RBUTTONUP||msg==WM_CONTEXTMENU)return 0;
    return DefSubclassProc(h,msg,w,l);
}
inline bool blockMenu(int handle){
    HWND h=local(handle);
    return h&&SetWindowSubclass(h,noMenu,1,0);
}
struct Cursor {
    HCURSOR h;
    bool own;
    ~Cursor(){if(own&&h)DestroyCursor(h);}
};
inline thread_local std::map<HWND,std::shared_ptr<Cursor>> windowCursors;
inline LRESULT CALLBACK cursorProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
    auto cursor=reinterpret_cast<std::shared_ptr<Cursor>*>(data);
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,cursorProc,id);
        windowCursors.erase(h);
    }else if(msg==WM_SETCURSOR&&LOWORD(l)==HTCLIENT){
        SetCursor((*cursor)->h);
        return TRUE;
    }
    return DefSubclassProc(h,msg,w,l);
}
inline bool changeCursor(int handle,const Text& file,int id){
    HWND h=local(handle);
    if(!h)return false;
    auto cur=std::make_shared<Cursor>();
    cur->own=!file.empty();
    cur->h=cur->own?LoadCursorFromFileW(file.c_str()):LoadCursorW(nullptr,MAKEINTRESOURCEW(id));
    if(!cur->h)return false;
    auto install=[&](HWND wnd){
        auto [it,added]=windowCursors.insert_or_assign(wnd,cur);
        if(added&&!SetWindowSubclass(wnd,cursorProc,1,DWORD_PTR(&it->second))){
            windowCursors.erase(it);
            return false;
        }
        return true;
    };
    if(!install(h))return false;
    const auto children=collect(handle,L"");
    for(size_t i=0;i<children.size();i+=4){
        int child=0;memcpy(&child,children.data()+i,4);
        if(HWND window=local(child))install(window);
    }
    return true;
}
inline bool write(int handle,const Text& value,const Text& face,int size,int color,int x,int y){
    HWND h=local(handle?handle:int(INT_PTR(GetForegroundWindow())));
    if(!h||size<-32767||size>32767)return false;
    HDC dc=GetDC(h);
    if(!dc)return false;
    HFONT font=CreateFontW(size,0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,GB2312_CHARSET,
        OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,DEFAULT_QUALITY,DEFAULT_PITCH,face.c_str());
    HGDIOBJ prev=font?SelectObject(dc,font):nullptr;
    int mode=SetBkMode(dc,TRANSPARENT);
    auto before=SetTextColor(dc,color);
    BOOL ok=TextOutW(dc,x,y,value.data(),int(value.size()));
    SetTextColor(dc,before);SetBkMode(dc,mode);
    if(prev)SelectObject(dc,prev);
    if(font)DeleteObject(font);
    ReleaseDC(h,dc);
    return ok!=0;
}
inline int changeMode(int bits,int width,int height,int refresh,int flags,int index){
    DISPLAY_DEVICEW device{};device.cb=sizeof device;
    DEVMODEW mode{};mode.dmSize=sizeof mode;
    if(index<0||!EnumDisplayDevicesW(nullptr,index,&device,0)||
        !EnumDisplaySettingsW(device.DeviceName,ENUM_CURRENT_SETTINGS,&mode))return DISP_CHANGE_BADMODE;
    mode.dmFields=0;
    if(bits>0){mode.dmBitsPerPel=bits;mode.dmFields|=DM_BITSPERPEL;}
    if(width>0){mode.dmPelsWidth=width;mode.dmFields|=DM_PELSWIDTH;}
    if(height>0){mode.dmPelsHeight=height;mode.dmFields|=DM_PELSHEIGHT;}
    if(refresh>0){mode.dmDisplayFrequency=refresh;mode.dmFields|=DM_DISPLAYFREQUENCY;}
    if(!mode.dmFields)return DISP_CHANGE_BADPARAM;
    auto result=ChangeDisplaySettingsExW(device.DeviceName,&mode,nullptr,CDS_TEST,nullptr);
    if(result!=DISP_CHANGE_SUCCESSFUL)return result;
    return ChangeDisplaySettingsExW(device.DeviceName,&mode,nullptr,flags==1?CDS_FULLSCREEN:CDS_GLOBAL|CDS_UPDATEREGISTRY,nullptr);
}
// SetTimer runs on the creating UI thread. Only compiler-checked callbacks
// reach this table. Keep the owner and the callback pointer at native width.
struct Timer { HWND owner; Word callback; };
inline thread_local std::map<std::pair<HWND,UINT_PTR>,Timer> timers;
inline LRESULT CALLBACK timerLifetime(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(m==WM_NCDESTROY){
        RemoveWindowSubclass(h,timerLifetime,id);
        for(auto it=timers.begin();it!=timers.end();)
            if(it->first.first==h||it->second.owner==h){
                KillTimer(it->first.first,it->first.second);
                it=timers.erase(it);
            }else ++it;
    }
    return DefSubclassProc(h,m,w,l);
}
inline void CALLBACK onTick(HWND h,UINT msg,UINT_PTR id,DWORD time){
    auto pos=timers.find({h,id});
    if(pos==timers.end())return;
    auto cb=pos->second;
    if(cb.owner&&!local(int(INT_PTR(cb.owner))))return;
    // x86 generated functions always have an implicit HWND, even in console apps.
    if(sizeof(void*)==4||cb.owner)
        reinterpret_cast<void(*)(HWND,int,int,int,int)>(cb.callback)(cb.owner,int(INT_PTR(h)),msg,int(id),time);
    else reinterpret_cast<void(*)(int,int,int,int)>(cb.callback)(int(INT_PTR(h)),msg,int(id),time);
}
inline int startTimer(int handle,int id,int ms,HWND owner,Word callback){
    HWND h=local(handle);
    if((handle&&!h)||!callback||ms<0)return 0;
    if(owner&&!SetWindowSubclass(owner,timerLifetime,1,0))return 0;
    if(h&&h!=owner&&!SetWindowSubclass(h,timerLifetime,1,0))return 0;
    // A null window gets a system-assigned ID. With a window, use the
    // caller's requested ID or allocate an application-local nonzero one.
    static thread_local unsigned next=0x40000000;
    UINT_PTR key=id?UINT_PTR(id):UINT_PTR(++next);
    auto result=SetTimer(h,h?key:0,UINT(ms),onTick);
    if(!result)return 0;
    if(!h)key=result;
    timers[{h,key}]={owner,callback};
    return int(key);
}
inline bool stopTimer(int handle,int id){
    HWND h=local(handle);
    if(handle&&!h)return false;
    auto key=std::make_pair(h,UINT_PTR(id));
    if(!timers.count(key)||!KillTimer(h,key.second))return false;
    timers.erase(key);
    return true;
}
// Per-window registrations. Messages are handled only for windows created
// on this thread; no desktop hook or background keyboard polling is involved.
struct Listener {
    HWND owner{};
    Word proc{};
    template<class... Args> void dispatch(Args... args) const {
        if(!proc||(owner&&!local(int(INT_PTR(owner)))))return;
        if(sizeof(void*)==4||owner)reinterpret_cast<void(*)(HWND,Args...)>(proc)(owner,args...);
        else reinterpret_cast<void(*)(Args...)>(proc)(args...);
    }
};
// Local enter/leave tracking, separate from hotkeys and menu subscriptions.
// TrackMouseEvent generates WM_MOUSELEAVE without capturing the pointer.
struct MouseEdges {Listener enter,leave;bool inside=false;};
inline thread_local std::map<HWND,MouseEdges> edges;
inline LRESULT CALLBACK mouseEdge(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        edges.erase(h);
        RemoveWindowSubclass(h,mouseEdge,id);
    }else if((msg==WM_MOUSEMOVE||msg==WM_MOUSELEAVE)&&InSendMessageEx(nullptr)==ISMEX_NOSEND){
        auto item=edges.find(h);
        bool entered=msg==WM_MOUSEMOVE;
        if(item!=edges.end()&&item->second.inside!=entered){
            // Take a copy as the callback may detach itself or close the form.
            Listener cb=entered?item->second.enter:item->second.leave;
            item->second.inside=entered;
            if(entered){
                TRACKMOUSEEVENT track{sizeof(track),TME_LEAVE,h,0};
                TrackMouseEvent(&track);
            }
            cb.dispatch();
            if(!local(int(INT_PTR(h))))return 0;
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline bool mouseBind(int handle,int event,Listener cb){
    HWND h=local(handle);
    if(!h||!cb.proc||(event!=1&&event!=2)||!SetWindowSubclass(h,mouseEdge,1,0))return false;
    auto& item=edges[h];
    if(event==1)item.enter=cb;
    else item.leave=cb;
    return true;
}
inline int mouseDrop(int handle,bool all){
    HWND target=all?nullptr:local(handle);
    if(!all&&!target)return 0;
    int removed=0;
    for(auto it=edges.begin();it!=edges.end();){
        HWND h=it->first;
        if(!all&&h!=target){++it;continue;}
        it=edges.erase(it);
        if(local(int(INT_PTR(h)))&&RemoveWindowSubclass(h,mouseEdge,1))++removed;
    }
    return removed;
}
struct Listeners {
    bool menu=false;
    Listener menuAction,lockAction;
    std::map<int,Listener> shortcuts;
};
inline thread_local std::map<HWND,Listeners> subscriptions;
inline bool session(HWND h,bool enable){
    static HMODULE wts=LoadLibraryExW(L"wtsapi32.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!wts)return false;
    if(enable){
        auto start=reinterpret_cast<BOOL(WINAPI*)(HWND,DWORD)>(GetProcAddress(wts,"WTSRegisterSessionNotification"));
        return start&&start(h,0);
    }
    auto stop=reinterpret_cast<BOOL(WINAPI*)(HWND)>(GetProcAddress(wts,"WTSUnRegisterSessionNotification"));
    return stop&&stop(h);
}
inline LRESULT CALLBACK events(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    auto item=subscriptions.find(h);
    if(item!=subscriptions.end()){
        auto& state=item->second;
        if(msg==WM_NCDESTROY){
            RemoveWindowSubclass(h,events,id);
            for(auto& entry:state.shortcuts)UnregisterHotKey(h,entry.first);
            if(state.lockAction.proc)session(h,false);
            subscriptions.erase(item);
        }else if(state.menu&&(msg==WM_RBUTTONDOWN||msg==WM_RBUTTONUP||msg==WM_RBUTTONDBLCLK||msg==WM_CONTEXTMENU)){
            auto cb=state.menuAction;
            if(msg!=WM_CONTEXTMENU)cb.dispatch();
            return 0;
        }else if(msg==WM_HOTKEY){
            auto key=state.shortcuts.find(int(w));
            if(key!=state.shortcuts.end()){
                auto cb=key->second;
                cb.dispatch(int(INT_PTR(h)),int(msg),int(w),int(l));
                return 0;
            }
        }else if(msg==WM_WTSSESSION_CHANGE&&(w==7||w==8)&&state.lockAction.proc){
            auto cb=state.lockAction;
            cb.dispatch(w==7?1:2);
            return 0;
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline Listeners* listen(HWND h){
    if(!h||!SetWindowSubclass(h,events,1,0))return nullptr;
    return &subscriptions[h];
}
inline bool menu(int handle,bool browser,Listener cb){
    auto h=local(handle);
    if(!h)return false;
    if(browser){
        auto children=collect(handle,L"Internet Explorer_Server");
        if(children.size()<4)return false;
        int child;memcpy(&child,children.data(),4);
        h=local(child);
    }
    auto state=listen(h);
    if(!state)return false;
    state->menu=true;
    state->menuAction=cb;
    return true;
}
inline bool lockEvent(int handle,Listener cb){
    auto h=local(handle);
    if(!h)return false;
    if(!cb.proc){
        auto state=subscriptions.find(h);
        if(state==subscriptions.end()||!state->second.lockAction.proc||!session(h,false))return false;
        state->second.lockAction={};
        return true;
    }
    auto state=listen(h);
    if(!state||(!state->lockAction.proc&&!session(h,true)))return false;
    state->lockAction=cb;
    return true;
}
inline bool dropKey(int handle,int id,bool all){
    auto h=local(handle);
    auto state=subscriptions.find(h);
    if(!h||state==subscriptions.end())return false;
    auto& keys=state->second.shortcuts;
    if(all){
        for(auto& pair:keys)UnregisterHotKey(h,pair.first);
        keys.clear();
        return true;
    }
    if(!keys.count(id)||!UnregisterHotKey(h,id))return false;
    keys.erase(id);
    return true;
}
inline bool hotKey(int handle,int modifiers,int key,int id,Listener cb){
    if(!cb.proc||key<1||key>255||id<1||id>0xbfff)return false;
    auto h=local(handle);
    auto state=listen(h);
    if(!state)return false;
    if(state->shortcuts.count(id)&&!dropKey(handle,id,false))return false;
    if(!RegisterHotKey(h,id,modifiers,key))return false;
    state->shortcuts[id]=cb;
    return true;
}
inline int boolMessage(int handle,int msg,bool flag,int value){
    HWND h=local(handle);
    if(!h)return 0;
    switch(msg){
    case WM_SETREDRAW:case WM_ENABLE:case WM_SHOWWINDOW:case WM_CLOSE:case WM_GETTEXTLENGTH:
    case BM_SETCHECK:case BM_GETCHECK:case BM_SETSTATE:case BM_GETSTATE:
    case EM_SETREADONLY:case EM_SETMODIFY:case EM_GETMODIFY:case CB_SHOWDROPDOWN:
    case LB_SETSEL:case LB_GETSEL:case LB_GETCOUNT:case CB_GETCOUNT:
        return int(SendMessageW(h,msg,flag,value));
    default:SetLastError(ERROR_NOT_SUPPORTED);return 0;
    }
}
}
