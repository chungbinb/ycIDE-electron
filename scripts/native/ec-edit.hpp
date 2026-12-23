#pragma once
#include <commctrl.h>
#include <map>

namespace yc_edit {
struct Binding { HWND parent,edit; COLORREF color; };
inline thread_local std::map<UINT_PTR,Binding> edits;
inline bool own(HWND h){
    return h&&GetWindowThreadProcessId(h,nullptr)==GetCurrentThreadId();
}
inline bool matches(const Binding& b){
    wchar_t name[32]{};
    return own(b.parent)&&own(b.edit)&&GetParent(b.edit)==b.parent&&
           RealGetWindowClassW(b.edit,name,32)&&!_wcsicmp(name,L"Edit");
}
inline LRESULT CALLBACK paint(HWND,UINT,WPARAM,LPARAM,UINT_PTR,DWORD_PTR);
inline void detach(UINT_PTR id){
    auto it=edits.find(id);
    if(it==edits.end())return;
    Binding b=it->second;
    edits.erase(it);
    if(own(b.parent))RemoveWindowSubclass(b.parent,paint,id);
    if(own(b.edit)){
        RemoveWindowSubclass(b.edit,paint,id);
        InvalidateRect(b.edit,nullptr,TRUE);
    }
}
inline LRESULT CALLBACK paint(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(m==WM_NCDESTROY){
        detach(id);
        return DefSubclassProc(h,m,w,l);
    }
    auto it=edits.find(id);
    if(it==edits.end()||InSendMessageEx(nullptr)!=ISMEX_NOSEND)return DefSubclassProc(h,m,w,l);
    const Binding b=it->second;
    if(!matches(b))return DefSubclassProc(h,m,w,l);
    if(h==b.parent&&HWND(l)==b.edit){
        if((m==WM_CTLCOLOREDIT||m==WM_CTLCOLORSTATIC)&&w){
            SetBkMode(HDC(w),TRANSPARENT);
            SetTextColor(HDC(w),b.color);
            return LRESULT(GetStockObject(HOLLOW_BRUSH));
        }
        if(m==WM_COMMAND&&(HIWORD(w)==EN_CHANGE||HIWORD(w)==EN_HSCROLL||HIWORD(w)==EN_VSCROLL))
            InvalidateRect(b.edit,nullptr,TRUE);
    }
    if(h==b.edit&&m==WM_ERASEBKGND&&w){
        // Let the parent paint directly into the edit's clipped DC. Never
        // hide the control, read desktop pixels or cache a screen snapshot.
        HDC dc=HDC(w);
        int saved=SaveDC(dc);
        if(saved){
            POINT origin{};
            MapWindowPoints(b.edit,b.parent,&origin,1);
            OffsetViewportOrgEx(dc,-origin.x,-origin.y,nullptr);
            LRESULT done=SendMessageW(b.parent,WM_ERASEBKGND,w,0);
            RestoreDC(dc,saved);
            if(done||!edits.count(id))return TRUE;
        }
    }
    return DefSubclassProc(h,m,w,l);
}
inline int bind(int previous,int parent,int edit,int color){
    if(previous)detach(previous);
    Binding b{yc_controls::owned(parent),yc_controls::owned(edit),COLORREF(color)};
    if(!matches(b))return 0;
    static thread_local unsigned id=0;
    do {id=(id+1)&0x7fffffff;} while(!id||edits.count(id));
    edits.emplace(id,b);
    if(!SetWindowSubclass(b.parent,paint,id,0)||!SetWindowSubclass(b.edit,paint,id,0)){
        detach(id);
        return 0;
    }
    InvalidateRect(b.edit,nullptr,TRUE);
    return int(id);
}
}
