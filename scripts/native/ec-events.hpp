#pragma once
// Explicit ycIDE-to-ycIDE channels use the documented WM_COPYDATA transfer.
// Wire format v1: little-endian UTF-16 code-unit count, tag, byte payload.
// Do not share addresses or handles to process memory.
namespace yc_events {
using yc_windows::Listener;
constexpr ULONG_PTR format=0x59434D31;
constexpr DWORD limit=16u*1024*1024;
struct Channel {Listener callback;Bytes payload;};
inline thread_local std::map<Text,Channel> channels;
inline thread_local HWND receiver=nullptr;
inline LRESULT CALLBACK onPacket(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,onPacket,id);
        if(receiver==h){channels.clear();receiver=nullptr;}
    }else if(msg==WM_COPYDATA&&h==receiver&&l){
        auto packet=reinterpret_cast<const COPYDATASTRUCT*>(l);
        if(packet->dwData==format){
            if(!packet->lpData||packet->cbData<4||packet->cbData>limit)return FALSE;
            auto p=static_cast<const BYTE*>(packet->lpData);
            DWORD length;
            memcpy(&length,p,sizeof length);
            if(!length||length>255||length>(packet->cbData-4)/2)return FALSE;
            Text key(length,0);
            memcpy(key.data(),p+4,length*2);
            auto entry=channels.find(key);
            if(entry==channels.end())return FALSE;
            entry->second.payload.assign(p+4+length*2,p+packet->cbData);
            // The callback can remove the channel or destroy the window.
            auto callback=entry->second.callback;
            callback.dispatch();
            return TRUE;
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline bool attach(int handle){
    if(receiver)RemoveWindowSubclass(receiver,onPacket,1);
    receiver=nullptr;
    channels.clear();
    if(!handle)return true;
    HWND h=yc_windows::local(handle);
    if(!h||!SetWindowSubclass(h,onPacket,1,0))return false;
    receiver=h;
    return true;
}
inline bool subscribe(const Text& name,Listener callback){
    if(!receiver||name.empty()||name.size()>255||channels.count(name))return false;
    if(callback.proc)for(auto& [key,item]:channels)
        if(item.callback.proc==callback.proc&&item.callback.owner==callback.owner)return false;
    channels.emplace(name,Channel{callback,{}});
    return true;
}
inline Bytes read(const Text& name){
    auto it=channels.find(name);
    return it==channels.end()?Bytes{}:it->second.payload;
}
inline void clear(const Text& name,bool all){
    for(auto& [key,item]:channels)if(all||name==key)Bytes{}.swap(item.payload);
}
inline bool send(int target,const Text& name,const Bytes& data){
    auto h=HWND(INT_PTR(target));
    if(!IsWindow(h)||name.empty()||name.size()>255||data.size()>limit-4-name.size()*2)return false;
    DWORD length=DWORD(name.size());
    Bytes message(4+length*2+data.size());
    memcpy(message.data(),&length,4);
    memcpy(message.data()+4,name.data(),length*2);
    if(!data.empty())memcpy(message.data()+4+length*2,data.data(),data.size());
    COPYDATASTRUCT packet{format,DWORD(message.size()),message.data()};
    DWORD_PTR result=0;
    return SendMessageTimeoutW(h,WM_COPYDATA,0,LPARAM(&packet),SMTO_ABORTIFHUNG|SMTO_BLOCK,5000,&result)&&result==TRUE;
}

// Use a clipboard-change notification, never inspect clipboard contents here.
inline thread_local std::map<HWND,Listener> watchers;
inline LRESULT CALLBACK onUpdate(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        RemoveClipboardFormatListener(h);
        watchers.erase(h);
        RemoveWindowSubclass(h,onUpdate,id);
    }else if(msg==WM_CLIPBOARDUPDATE){
        auto it=watchers.find(h);
        if(it==watchers.end())return 0;
        auto cb=it->second;
        if(cb.owner&&!yc_windows::local(int(INT_PTR(cb.owner))))return 0;
        auto result=sizeof(void*)==4||cb.owner
            ?reinterpret_cast<int(*)(HWND,int,int,int,int)>(cb.proc)(cb.owner,int(INT_PTR(h)),WM_DRAWCLIPBOARD,0,0)
            :reinterpret_cast<int(*)(int,int,int,int)>(cb.proc)(int(INT_PTR(h)),WM_DRAWCLIPBOARD,0,0);
        if(result==1||!IsWindow(h))return 0;
    }
    return DefSubclassProc(h,msg,w,l);
}
// Only dialog boxes belonging to the calling UI thread are eligible. Do not
// enumerate other programs or run a background clicker.
inline bool dialog(HWND window){
    wchar_t cls[32]{};
    return GetWindowThreadProcessId(window,nullptr)==GetCurrentThreadId()&&
        GetClassNameW(window,cls,32)>0&&!wcscmp(cls,L"#32770");
}
inline thread_local UINT_PTR filter=0;
inline BOOL CALLBACK dismiss(HWND h,LPARAM){
    if(!dialog(h))return TRUE;
    wchar_t title[80]{};
    GetWindowTextW(h,title,80);
    if(!wcscmp(title,L"来自网页的消息")||!wcscmp(title,L"Microsoft Internet Explorer"))
        PostMessageW(h,WM_CLOSE,0,0);
    return TRUE;
}
inline void CALLBACK tick(HWND,UINT,UINT_PTR id,DWORD){
    if(id==filter)EnumThreadWindows(GetCurrentThreadId(),dismiss,0);
}
inline bool block(bool enable){
    if(!enable){
        if(filter)KillTimer(nullptr,filter);
        filter=0;
        return true;
    }
    if(filter)return false;
    filter=SetTimer(nullptr,0,500,tick);
    return filter!=0;
}
struct Prompt {Text title,button;HWND target=nullptr;};
inline BOOL CALLBACK locate(HWND h,LPARAM data){
    if(!dialog(h))return TRUE;
    auto& prompt=*reinterpret_cast<Prompt*>(data);
    wchar_t title[512]{};
    if(GetWindowTextW(h,title,512)>0&&prompt.title==title){
        auto button=FindWindowExW(h,nullptr,L"Button",prompt.button.c_str());
        if(button&&GetWindowThreadProcessId(button,nullptr)==GetCurrentThreadId()&&IsWindowEnabled(button)){
            prompt.target=button;
            return FALSE;
        }
    }
    return TRUE;
}
inline bool acknowledge(const Text& title,const Text& caption,int timeout,int interval){
    Prompt p{title.empty()?L"Microsoft Internet Explorer":title,caption.empty()?L"确定":caption};
    auto limit=GetTickCount64()+(timeout<1000?5000:timeout);
    for(;;){
        EnumThreadWindows(GetCurrentThreadId(),locate,LPARAM(&p));
        if(p.target){
            SendMessageW(p.target,BM_CLICK,0,0);
            return true;
        }
        auto now=GetTickCount64();
        if(now>=limit)return false;
        MsgWaitForMultipleObjects(0,nullptr,FALSE,DWORD(std::min<ULONGLONG>(limit-now,interval<50?300:interval)),QS_ALLINPUT);
        MSG msg{};
        for(int i=0;i<32&&PeekMessageW(&msg,nullptr,0,0,PM_REMOVE);i++){
            if(msg.message==WM_QUIT){PostQuitMessage(int(msg.wParam));return false;}
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}
// Suppress only the calling application's foreground window's screen saver
// request. Leave the user's system preference and power settings unchanged.
inline thread_local HWND idleWindow=nullptr;
inline LRESULT CALLBACK onIdle(HWND window,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        if(window==idleWindow)idleWindow=nullptr;
        RemoveWindowSubclass(window,onIdle,id);
    }else if(window==idleWindow&&msg==WM_SYSCOMMAND&&(w&0xfff0)==SC_SCREENSAVE)return 0;
    return DefSubclassProc(window,msg,w,l);
}
// Synchronous, thread-local delivery. Never redirect focus or queue input
// to the foreground desktop. Restore modifier state even after re-entry.
inline int chord(const Bytes& keys){
    HWND h=GetFocus();
    auto focused=[&]{return h&&h==GetFocus()&&GetWindowThreadProcessId(h,nullptr)==GetCurrentThreadId();};
    if(keys.empty()||keys.size()>32||!focused())return 0;
    BYTE state[256]{};
    if(!GetKeyboardState(state))return 0;
    struct Restore {
        BYTE saved[256];
        ~Restore(){SetKeyboardState(saved);}
    } restore;
    memcpy(restore.saved,state,sizeof state);
    int sent=0;
    for(size_t i=0;i<2*keys.size()&&focused();++i){
        const bool up=i>=keys.size();
        BYTE key=keys[up?keys.size()*2-1-i:i];
        if(key<8||key==255)break;
        BYTE mask=up?0:0x80;
        state[key]=(state[key]&1)|mask;
        if(key>=VK_LSHIFT&&key<=VK_RMENU){
            BYTE left=BYTE(key&0xfe);
            int modifier=key<=VK_RSHIFT?VK_SHIFT:(key<=VK_RCONTROL?VK_CONTROL:VK_MENU);
            state[modifier]=(state[modifier]&1)|((state[left]|state[left+1])&0x80);
        }
        if(!SetKeyboardState(state))break;
        UINT scan=MapVirtualKeyW(key,MAPVK_VK_TO_VSC_EX);
        LPARAM bits=1|((scan&255)<<16)|((scan&0xff00)==0xe000?1u<<24:0)|(up?0xc0000000u:0);
        SendMessageW(h,up?WM_KEYUP:WM_KEYDOWN,key,bits);
        ++sent;
    }
    return sent;
}
inline bool displayIdle(bool enable){
    if(enable){
        if(!idleWindow)return true;
        if(!RemoveWindowSubclass(idleWindow,onIdle,1))return false;
        idleWindow=nullptr;
        return true;
    }
    auto window=GetActiveWindow();
    if(!window||GetWindowThreadProcessId(window,nullptr)!=GetCurrentThreadId())return false;
    if(window==idleWindow)return true;
    if(!SetWindowSubclass(window,onIdle,1,0))return false;
    if(idleWindow)RemoveWindowSubclass(idleWindow,onIdle,1);
    idleWindow=window;
    return true;
}
inline bool watch(int handle,Listener cb){
    auto h=yc_windows::local(handle);
    if(!h)return false;
    if(!cb.proc){
        if(!watchers.erase(h))return false;
        RemoveWindowSubclass(h,onUpdate,1);
        return RemoveClipboardFormatListener(h)!=FALSE;
    }
    if(!watchers.count(h)){
        if(!SetWindowSubclass(h,onUpdate,1,0))return false;
        if(!AddClipboardFormatListener(h)){RemoveWindowSubclass(h,onUpdate,1);return false;}
    }
    watchers[h]=cb;
    return true;
}
}
