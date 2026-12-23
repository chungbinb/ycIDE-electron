#pragma once
#include "ec-list-view.hpp"
#include <map>

// Per-instance state for Jingyi's own-window list-view helper. No COM DOM,
// application callback address or HWND from another thread is accepted.
namespace yc_list_style {
using namespace yc_list_view;
struct Colors { COLORREF text, back; };
struct Style {
    HWND parent=nullptr,list=nullptr,head=nullptr;
    bool items=false,measuring=false;
    int height=0,rowHeight=0;
    std::map<std::pair<int,int>,Colors> cells;
    std::map<int,Colors> headers;
};
inline thread_local std::map<UINT_PTR,Style> styles;
inline bool bound(HWND parent,HWND list){
    return parent&&local(list)&&GetParent(list)==parent&&
           GetWindowThreadProcessId(parent,nullptr)==GetCurrentThreadId();
}
inline bool validHeader(HWND h,HWND list){
    return local(h,L"SysHeader32")&&GetParent(h)==list;
}
inline LRESULT CALLBACK notify(HWND,UINT,WPARAM,LPARAM,UINT_PTR,DWORD_PTR);
inline void detach(UINT_PTR key){
    auto it=styles.find(key);
    if(it==styles.end())return;
    const auto& s=it->second;
    if(GetWindowThreadProcessId(s.parent,nullptr)==GetCurrentThreadId())RemoveWindowSubclass(s.parent,notify,key);
    if(local(s.list))RemoveWindowSubclass(s.list,notify,key);
    if(validHeader(s.head,s.list))RemoveWindowSubclass(s.head,notify,key);
    styles.erase(it);
}
inline LRESULT headerItem(HWND h,NMCUSTOMDRAW* draw,Colors colors){
    wchar_t label[1024]{};
    HDITEMW item{};
    item.mask=HDI_TEXT;item.pszText=label;item.cchTextMax=1024;
    if(!SendMessageW(h,HDM_GETITEMW,draw->dwItemSpec,LPARAM(&item)))return CDRF_DODEFAULT;
    HDC dc=draw->hdc;
    int saved=SaveDC(dc);
    if(!saved)return CDRF_DODEFAULT;
    RECT rc=draw->rc;
    SetDCBrushColor(dc,colors.back);
    FillRect(dc,&rc,(HBRUSH)GetStockObject(DC_BRUSH));
    SetBkMode(dc,TRANSPARENT);
    SetTextColor(dc,colors.text);
    DrawTextW(dc,label,-1,&rc,DT_CENTER|DT_SINGLELINE|DT_VCENTER|DT_NOPREFIX|DT_END_ELLIPSIS);
    RestoreDC(dc,saved);
    return CDRF_SKIPDEFAULT;
}
inline LRESULT CALLBACK notify(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR key,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        detach(key);
        return DefSubclassProc(h,msg,w,l);
    }
    auto it=styles.find(key);
    if(it==styles.end()||!l||InSendMessageEx(nullptr)!=ISMEX_NOSEND)return DefSubclassProc(h,msg,w,l);
    const Style& s=it->second;
    if(!bound(s.parent,s.list))return DefSubclassProc(h,msg,w,l);
    if(msg==WM_NOTIFY&&(h==s.parent||h==s.list)){
        auto hdr=reinterpret_cast<NMHDR*>(l);
        if(hdr->code==NM_CUSTOMDRAW&&h==s.parent&&hdr->hwndFrom==s.list&&s.items){
            auto item=reinterpret_cast<NMLVCUSTOMDRAW*>(l);
            auto stage=item->nmcd.dwDrawStage;
            if(stage==CDDS_PREPAINT)return CDRF_NOTIFYITEMDRAW;
            if(stage==CDDS_ITEMPREPAINT)return CDRF_NOTIFYSUBITEMDRAW;
            if(stage==(CDDS_ITEMPREPAINT|CDDS_SUBITEM)){
                auto pos=s.cells.find({int(item->nmcd.dwItemSpec),item->iSubItem});
                if(pos!=s.cells.end()){
                    item->clrText=pos->second.text;
                    item->clrTextBk=pos->second.back;
                    return CDRF_NEWFONT;
                }
            }
        }
        if(hdr->code==NM_CUSTOMDRAW&&h==s.list&&hdr->hwndFrom==s.head&&validHeader(s.head,h)){
            auto draw=reinterpret_cast<NMCUSTOMDRAW*>(l);
            if(draw->dwDrawStage==CDDS_PREPAINT)return CDRF_NOTIFYITEMDRAW;
            if(draw->dwDrawStage==CDDS_ITEMPREPAINT){
                auto pos=s.headers.find(int(draw->dwItemSpec));
                return headerItem(s.head,draw,pos==s.headers.end()?Colors{0,RGB(192,192,192)}:pos->second);
            }
        }
    }else if(msg==HDM_LAYOUT&&h==s.head&&s.height>0&&validHeader(h,s.list)){
        int height=s.height;
        auto result=DefSubclassProc(h,msg,w,l);
        auto layout=reinterpret_cast<HDLAYOUT*>(l);
        if(result&&layout->pwpos&&layout->prc){
            layout->prc->top+=height-layout->pwpos->cy;
            layout->pwpos->cy=height;
        }
        return result;
    }else if(msg==WM_MEASUREITEM&&h==s.parent&&s.measuring&&s.rowHeight>0){
        auto item=reinterpret_cast<MEASUREITEMSTRUCT*>(l);
        if(item->CtlType==ODT_LISTVIEW&&item->CtlID==UINT(GetDlgCtrlID(s.list))){
            item->itemHeight=s.rowHeight;
            return TRUE;
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline void layout(HWND list){
    // No geometry changes are needed. Ask the list-view to run its normal
    // HDM_LAYOUT / WM_MEASUREITEM path even while the parent is hidden.
    RECT client{};
    if(!local(list)||!GetClientRect(list,&client))return;
    WINDOWPOS position{};
    position.hwnd=list;
    position.cx=client.right;
    position.cy=client.bottom;
    position.flags=SWP_NOMOVE|SWP_NOACTIVATE|SWP_NOZORDER;
    send(list,WM_WINDOWPOSCHANGED,0,LPARAM(&position));
}
inline int update(int key,int action,int row,int col,int text,int back){
    if(action==0){
        HWND list=view(row),parent=yc_controls::owned(col);
        if(!bound(parent,list))return 0;
        static thread_local unsigned token=0;
        do {token=(token+1)&0x7fffffff;} while(!token||styles.count(token));
        Style& s=styles[token];
        s.list=list;s.parent=parent;
        if(!SetWindowSubclass(list,notify,token,0)){styles.erase(token);return 0;}
        return int(token);
    }
    auto it=styles.find(key);
    if(it==styles.end())return 0;
    Style& s=it->second;
    HWND list=s.list;
    if(action==1||!bound(s.parent,list)){
        const bool reset=s.head!=nullptr;
        detach(key);
        if(reset)layout(list);
        if(local(list))InvalidateRect(list,nullptr,TRUE);
        return 0;
    }
    Colors colors{COLORREF(text),COLORREF(back)};
    switch(action){
    case 2:
        if(!SetWindowSubclass(s.parent,notify,key,0))return 0;
        s.items=true;s.cells.clear();break;
    case 3:s.cells[{row,col}]=colors;break;
    case 4:s.cells.erase({row,col});break;
    case 5:s.cells.clear();break;
    case 6:{
        HWND header=HWND(send(list,LVM_GETHEADER));
        if(!styles.count(key)||!validHeader(header,list)||!SetWindowSubclass(header,notify,key,0))return 0;
        s.head=header;s.headers.clear();s.height=row>0&&row<=32767?row:0;
        layout(list);
        break;
    }
    case 7:
        if(!validHeader(s.head,list))return 0;
        s.headers.emplace(col,colors);
        InvalidateRect(s.head,nullptr,TRUE);
        return 1;
    case 8:{
        if(!s.items||row<=0||row>32767)return 0;
        s.measuring=true;s.rowHeight=row;
        auto style=GetWindowLongPtrW(list,GWL_STYLE);
        SetWindowLongPtrW(list,GWL_STYLE,style|LVS_OWNERDRAWFIXED);
        layout(list);
        if(styles.count(key)&&local(list))SetWindowLongPtrW(list,GWL_STYLE,style);
        if(styles.count(key))styles.at(key).measuring=false;
        break;
    }
    default:return 0;
    }
    if(local(list))InvalidateRect(list,nullptr,TRUE);
    return 1;
}
}
