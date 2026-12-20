#include "../include/yc_iext6.hpp"
#include <windows.h>
#include <algorithm>
namespace ycbar {
void Bar::set(int i,int n){
    v[i]=n;
    if(i==5)v[6]=std::max(v[6],n);
    if(i==6)v[5]=std::min(v[5],n);
    v[7]=std::clamp(v[7],v[5],v[6]);
    if(window)InvalidateRect((HWND)window,nullptr,FALSE);
}
Bar& get(void* w){
    static thread_local Bar empty;
    auto p=(Bar*)GetWindowLongPtrW((HWND)w,GWLP_USERDATA);
    return p?*p:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){
        auto p=new Bar;p->window=w;SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)p);
    }
    auto p=(Bar*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(!p)return DefWindowProcW(w,msg,a,b);
    auto v=p->v;RECT r{};GetClientRect(w,&r);
    int length=std::max(1L,v[1]?r.bottom:r.right);
    double range=double(v[6])-v[5];
    auto move=[&](double value){
        int old=v[7];p->set(7,int(std::clamp(value,double(v[5]),double(v[6]))));
        if(old!=v[7])PostMessageW(GetParent(w),WM_COMMAND,MAKEWPARAM(GetDlgCtrlID(w),0),(LPARAM)w);
    };
    if(msg==WM_NCDESTROY){SetWindowLongPtrW(w,GWLP_USERDATA,0);delete p;}
    else if(msg==WM_PAINT){
        PAINTSTRUCT ps;HDC dc=BeginPaint(w,&ps);
        int pos=range?int((double(v[7])-v[5])*length/range):0;
        FillRect(dc,&r,GetSysColorBrush(COLOR_BTNFACE));
        RECT fill=r;(v[1]?fill.bottom:fill.right)=pos;
        auto brush=CreateSolidBrush(v[2]==1?RGB(22,150,98):v[2]==2?RGB(222,137,33):RGB(35,125,213));
        FillRect(dc,&fill,brush);DeleteObject(brush);
        if(v[0]!=2){
            RECT thumb=r;
            (v[1]?thumb.top:thumb.left)=std::max(0,pos-6);
            (v[1]?thumb.bottom:thumb.right)=std::min(length,pos+6);
            FillRect(dc,&thumb,GetSysColorBrush(COLOR_BTNSHADOW));
        }
        EndPaint(w,&ps);return 0;
    }else if(msg==WM_LBUTTONUP&&GetCapture()==w)ReleaseCapture();
    else if(v[8]&&v[0]!=2){
        if(msg==WM_GETDLGCODE)return DLGC_WANTARROWS;
        if(msg==WM_LBUTTONDOWN){SetFocus(w);SetCapture(w);}
        if(msg==WM_LBUTTONDOWN||(msg==WM_MOUSEMOVE&&GetCapture()==w))
            move(v[5]+range*short(v[1]?HIWORD(b):LOWORD(b))/length+.5);
        if(msg==WM_KEYDOWN){
            if(a==VK_LEFT||a==VK_UP)move(double(v[7])-v[4]);
            if(a==VK_RIGHT||a==VK_DOWN)move(double(v[7])+v[4]);
            if(a==VK_PRIOR||a==VK_NEXT)move(double(v[7])+(a==VK_PRIOR?-1.:1.)*v[3]);
        }
    }
    return DefWindowProcW(w,msg,a,b);
}
}
extern "C" void iext6_register_window_units(HINSTANCE h){
    WNDCLASSW c{};c.hInstance=h;c.lpfnWndProc=ycbar::proc;c.lpszClassName=L"YcSuperBar";c.hCursor=LoadCursor(nullptr,IDC_ARROW);RegisterClassW(&c);
}
