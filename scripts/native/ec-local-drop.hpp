#pragma once
#include <shellapi.h>
#include <shlobj.h>

namespace yc_local_drop {
using yc_windows::local;
using yc_windows::Listener;
struct Target {
    Listener callback;
    Hooks hooks;
    bool wide,alreadyAccepted;
    unsigned generation;
};
inline thread_local std::map<HWND,Target> targets;
struct Drop {
    HDROP data;
    ~Drop(){DragFinish(data);}
    Text file(UINT i,bool unicode) const {
        UINT length=unicode?DragQueryFileW(data,i,nullptr,0):DragQueryFileA(data,i,nullptr,0);
        if(!length||length>65535)return {};
        Text result(length+1,0);
        if(unicode){
            result.resize(DragQueryFileW(data,i,result.data(),length+1));
        }else{
            std::string ansi(length+1,0);
            UINT n=DragQueryFileA(data,i,ansi.data(),length+1);
            result.resize(MultiByteToWideChar(CP_ACP,0,ansi.data(),int(n),result.data(),int(result.size())));
        }
        return result;
    }
};
inline LRESULT CALLBACK receive(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,receive,id);
        targets.erase(h);
    }else if(msg==WM_DROPFILES&&w){
        auto it=targets.find(h);
        if(it!=targets.end()){
            Drop drop{HDROP(w)};
            auto target=it->second;
            Frame frame{nullptr,&target.hooks};
            UINT count=DragQueryFileW(drop.data,0xffffffff,nullptr,0);
            for(UINT i=0;i<count;++i){
                auto active=targets.find(h);
                if(active==targets.end()||active->second.generation!=target.generation)break;
                if(target.callback.owner&&!local(int(INT_PTR(target.callback.owner))))break;
                Text path=drop.file(i,target.wide);
                // The generated function owns and releases its text parameter.
                if(!path.empty())target.callback.dispatch(frame.text(path));
            }
            return 0;
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline bool listen(int handle,bool unicode,Listener cb,Hooks hooks){
    HWND h=local(handle);
    if(!h||!cb.proc||targets.count(h)||!SetWindowSubclass(h,receive,1,0))return false;
    bool accepted=(GetWindowLongW(h,GWL_EXSTYLE)&WS_EX_ACCEPTFILES)!=0;
    static thread_local unsigned next=0;
    targets.emplace(h,Target{cb,hooks,unicode,accepted,++next});
    if(!accepted)DragAcceptFiles(h,TRUE);
    return true;
}
inline bool remove(int handle){
    HWND h=local(handle);
    auto it=targets.find(h);
    if(!h||it==targets.end())return false;
    bool accepted=it->second.alreadyAccepted;
    targets.erase(it);
    RemoveWindowSubclass(h,receive,1);
    if(!accepted)DragAcceptFiles(h,FALSE);
    return true;
}
inline bool send(int handle,const Text& path){
    HWND h=local(handle);
    if(!h||!(GetWindowLongW(h,GWL_EXSTYLE)&WS_EX_ACCEPTFILES)||
       path.empty()||path.size()>32767||path.find(L'\0')!=Text::npos)return false;
    HGLOBAL block=GlobalAlloc(GHND,sizeof(DROPFILES)+(path.size()+2)*sizeof(wchar_t));
    if(!block)return false;
    auto header=static_cast<DROPFILES*>(GlobalLock(block));
    if(!header){GlobalFree(block);return false;}
    header->pFiles=sizeof(DROPFILES);
    header->fWide=TRUE;
    memcpy(header+1,path.data(),path.size()*sizeof(wchar_t));
    GlobalUnlock(block);
    // A WM_DROPFILES receiver owns the HDROP and calls DragFinish once.
    SendMessageW(h,WM_DROPFILES,WPARAM(block),0);
    return true;
}
} // namespace yc_local_drop
