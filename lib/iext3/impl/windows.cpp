#include "../include/yc_iext3.hpp"
#include <windows.h>
#include <algorithm>
namespace ycpages {
Item* Pages::find(int i,int j){
    if(i==-1)i=selected;
    if(i<0||i>=size())return nullptr;
    auto& p=pages[i];
    if(j==-1)return &p;
    return j>=0&&j<int(p.rows.size())?&p.rows[j]:nullptr;
}
void Pages::refresh(){
    if(!hwnd)return;
    HWND h=(HWND)hwnd;
    RECT r{};GetClientRect(h,&r);
    int top=0;
    for(int i=0;i<size();i++){
        auto& p=pages[i];
        if(!p.hidden)top+=28;
        if(p.child&&IsWindow((HWND)p.child)){
            bool show=i==selected&&!p.hidden;
            if(show){
                POINT pt{0,top};MapWindowPoints(h,GetParent((HWND)p.child),&pt,1);
                MoveWindow((HWND)p.child,pt.x,pt.y,r.right,std::max(0L,r.bottom-top),TRUE);
            }
            ShowWindow((HWND)p.child,show?SW_SHOWNA:SW_HIDE);
        }
    }
    InvalidateRect(h,nullptr,TRUE);
}
int Pages::add(Text s,int i,int value,int icon,int hover,int active,void* child){
    if(i<0||i>size())i=size();
    Item p;p.title=s;p.child=child;p.fields[1][0]=value;
    auto f=p.fields[0];f[0]=icon;f[1]=hover;f[2]=active;
    pages.insert(pages.begin()+i,p);refresh();return i;
}
bool Pages::row(Text s,int i,int j,int icon,int value){
    auto p=find(i);if(!p)return false;
    auto& a=p->rows;if(j<0||j>int(a.size()))j=int(a.size());
    Item item;item.title=s;item.fields[0][0]=icon;item.fields[1][0]=value;
    a.insert(a.begin()+j,item);refresh();return true;
}
int Pages::count(int i){auto p=find(i);return p?int(p->rows.size()):0;}
bool Pages::remove(int i,int j){
    if(!find(i,j))return false;
    if(i==-1)i=selected;
    if(j==-1){
        if(pages[i].child)ShowWindow((HWND)pages[i].child,SW_HIDE);
        pages.erase(pages.begin()+i);selected=std::max(0,std::min(selected,size()-1));
    }else pages[i].rows.erase(pages[i].rows.begin()+j);
    refresh();return true;
}
int Pages::clear(){int n=size();while(size())remove(size()-1);return n;}
bool Pages::rename(int i,int j,Text s,bool tip){
    auto p=find(i,j);if(!p)return false;
    (tip?p->tip:p->title)=s;refresh();return true;
}
Text Pages::name(int i,int j,bool tip){
    auto p=find(i,j);return p?(tip?p->tip:p->title):Text();
}
int Pages::field(int i,int j,int k,int* a,int* b,int* c,int* d){
    auto p=find(i,j);if(!p)return -1;
    auto f=p->fields[k==4?0:k];int rect[4]{};
    if(k==4){
        if(i==-1){RECT r{};GetClientRect((HWND)hwnd,&r);rect[2]=r.right;}
        else{
            if(p->hidden)return -1;
            for(int n=0;n<i;n++)if(!pages[n].hidden)rect[0]+=104;
            rect[2]=104;
        }
        rect[3]=28;f=rect;
    }
    if(a)*a=f[0];if(b)*b=f[1];if(c)*c=f[2];if(d)*d=f[3];return f[0];
}
int Pages::set(int i,int j,int k,int a,int b,int c,int d){
    auto p=find(i,j);if(!p)return -1;
    auto f=p->fields[k];int old=f[0];f[0]=a;f[1]=b;f[2]=c;f[3]=d;refresh();return old;
}
bool Pages::flag(int i,int j,bool hidden,int value){
    auto p=find(i,j);if(!p)return false;
    auto& f=hidden?p->hidden:p->disabled;
    if(value<0)return f;
    f=value;
    if(j==-1&&value&&i==selected)for(int n=0;n<size();n++)if(!pages[n].hidden&&!pages[n].disabled){selected=n;break;}
    refresh();return true;
}
Pages& get(void* h){
    static thread_local Pages empty;
    auto p=(Pages*)GetWindowLongPtrW((HWND)h,GWLP_USERDATA);
    return p?*p:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){
        auto p=new Pages;p->hwnd=w;
        wchar_t name[64];GetClassNameW(w,name,64);p->tabs=wcscmp(name,L"YcTabs")==0;
        SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)p);
    }
    auto p=(Pages*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(msg==WM_NCDESTROY){delete p;SetWindowLongPtrW(w,GWLP_USERDATA,0);}
    else if(p&&msg==WM_SIZE)p->refresh();
    else if(p&&(msg==WM_PAINT||msg==WM_LBUTTONDOWN)){
        PAINTSTRUCT ps{};auto dc=msg==WM_PAINT?BeginPaint(w,&ps):nullptr;
        RECT client{};GetClientRect(w,&client);
        int x=0,y=0;
        auto display=[&](Item& item,int i,bool row){
            if(item.hidden)return;
            RECT r{x,y,p->tabs?x+104:client.right,y+28};
            if(dc){
                bool active=!row&&p->selected==i;
                int color=item.fields[2][active?2:0];
                auto brush=CreateSolidBrush(color==-1?(active?RGB(199,225,250):GetSysColor(row?COLOR_WINDOW:COLOR_BTNFACE)):color);
                FillRect(dc,&r,brush);DeleteObject(brush);
                SetBkMode(dc,TRANSPARENT);SetTextColor(dc,GetSysColor(item.disabled?COLOR_GRAYTEXT:COLOR_WINDOWTEXT));
                DrawTextW(dc,item.title.c_str(),-1,&r,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS);
            }else if(!item.disabled&&PtInRect(&r,{LOWORD(b),HIWORD(b)})){
                p->selected=i;p->refresh();
                PostMessageW(GetParent(w),WM_COMMAND,MAKEWPARAM(GetDlgCtrlID(w),BN_CLICKED),(LPARAM)w);
            }
            if(p->tabs)x+=104;else y+=28;
        };
        for(int i=0;i<p->size();i++){
            auto& item=p->pages[i];display(item,i,false);
            if(!item.hidden&&!p->tabs&&p->selected==i)for(auto& row:item.rows)display(row,i,true);
        }
        if(dc)EndPaint(w,&ps);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
}
extern "C" void iext3_register_window_units(HINSTANCE h){
    WNDCLASSW wc{};wc.hInstance=h;wc.lpfnWndProc=ycpages::proc;wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    wc.hCursor=LoadCursor(nullptr,IDC_ARROW);
    for(auto n:{L"YcTabs",L"YcAccordion"}){wc.lpszClassName=n;RegisterClassW(&wc);}
}
