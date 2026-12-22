#include "../include/yc_iext5.hpp"
#include <windows.h>
#include <algorithm>
#include <commctrl.h>
namespace yctip {
constexpr UINT infoSize=offsetof(TOOLINFOW,lpReserved);
Tip::~Tip(){if(popup)DestroyWindow((HWND)popup);}
void Tip::refresh(){
    if(!popup)return;
    HWND h=(HWND)popup;
    SendMessageW(h,TTM_SETTIPBKCOLOR,colors[0],0);
    SetWindowLongPtrW(h,GWL_EXSTYLE,GetWindowLongPtrW(h,GWL_EXSTYLE)|WS_EX_LAYERED);
    SetLayeredWindowAttributes(h,0,BYTE(255*(100-std::clamp(transparency,0,100))/100),LWA_ALPHA);
    InvalidateRect(h,nullptr,TRUE);
}
static LRESULT CALLBACK balloon(HWND h,UINT msg,WPARAM a,LPARAM b,UINT_PTR,DWORD_PTR ref){
    auto& t=*(Tip*)ref;
    if(msg==WM_WINDOWPOSCHANGING){
        auto wp=(WINDOWPOS*)b;
        if((wp->flags&SWP_SHOWWINDOW)&&!t.visible){
            TOOLINFOW ti{infoSize};
            if(SendMessageW(h,TTM_GETCURRENTTOOLW,0,(LPARAM)&ti)){
                auto text=t.messages[ti.uId];
                if(t.before&&!t.before((uintptr_t)ti.hwnd,wp->x,wp->y,text)){
                    wp->flags&=~SWP_SHOWWINDOW;return 0;
                }
                t.shown.clear();
                for(size_t i=0;i<text.size();i++){
                    if(text[i]==L'<'){
                        auto end=text.find(L'>',i);
                        if(end!=text.npos){
                            if(text.substr(i,3)==L"<br")t.shown+=L'\n';
                            i=end;continue;
                        }
                    }
                    t.shown+=text[i];
                }
                t.visible=true;
            }
        }
    }
    if(msg==WM_WINDOWPOSCHANGED&&(((WINDOWPOS*)b)->flags&SWP_HIDEWINDOW)&&t.visible){
        t.visible=false;if(t.hide)t.hide();
    }
    if(msg==WM_PAINT&&t.visible&&!t.shown.empty()){
        PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);RECT r{};GetClientRect(h,&r);
        bool horizontal=(t.effect&1)!=0;
        int total=std::max(1L,horizontal?r.right:r.bottom);
        for(int i=0;i<total;i++){
            int n=t.effect?i*(t.effect>=3?2:1):0;
            int j=n/total;n%=total;
            auto mix=[&](int k){return (((t.colors[j]>>k)&255)*(total-n)+((t.colors[j+1]>>k)&255)*n)/total;};
            SetDCBrushColor(dc,RGB(mix(0),mix(8),mix(16)));
            RECT strip=horizontal?RECT{i,0,i+1,r.bottom}:RECT{0,i,r.right,i+1};
            FillRect(dc,&strip,(HBRUSH)GetStockObject(DC_BRUSH));
        }
        InflateRect(&r,-5,-3);SetBkMode(dc,TRANSPARENT);
        SelectObject(dc,GetStockObject(DEFAULT_GUI_FONT));
        DrawTextW(dc,t.shown.c_str(),-1,&r,DT_WORDBREAK|DT_NOPREFIX|DT_CENTER);
        EndPaint(h,&ps);return 0;
    }
    return DefSubclassProc(h,msg,a,b);
}
static HWND ensure(Tip& t){
    if(!t.popup&&IsWindow((HWND)t.window)){
        t.popup=CreateWindowExW(WS_EX_TOPMOST,TOOLTIPS_CLASSW,nullptr,WS_POPUP|TTS_BALLOON|TTS_ALWAYSTIP|TTS_NOPREFIX,
            0,0,0,0,GetParent((HWND)t.window),nullptr,GetModuleHandle(nullptr),nullptr);
        SetWindowSubclass((HWND)t.popup,balloon,1,(DWORD_PTR)&t);t.refresh();
        SendMessageW((HWND)t.popup,TTM_SETMAXTIPWIDTH,0,480);
    }
    return (HWND)t.popup;
}
bool Tip::attach(uintptr_t target,const wchar_t* text,int icon,int x,int y,int width,int height){
    auto h=(HWND)target;if(!IsWindow(h)||!ensure(*this))return false;
    auto& region=regions[{target,uintptr_t(x),uintptr_t(y),uintptr_t(width),uintptr_t(height)}];
    if(!region)region=regions.size();
    auto& s=messages[region];wchar_t title[512]{};
    if(!text)GetWindowTextW(h,title,512);
    s=text?text:title;
    TOOLINFOW ti{infoSize};ti.hwnd=h;ti.uFlags=TTF_SUBCLASS;ti.uId=region;
    if(width>0&&height>0)ti.rect={x,y,x+width,y+height};else GetClientRect(h,&ti.rect);
    ti.lpszText=s.data();
    SendMessageW((HWND)popup,TTM_DELTOOLW,0,(LPARAM)&ti);
    if(icon>=0)SendMessageW((HWND)popup,TTM_SETTITLEW,icon%4,(LPARAM)L" ");
    return SendMessageW((HWND)popup,TTM_ADDTOOLW,0,(LPARAM)&ti)!=0;
}
bool Tip::toolbar(uintptr_t target){
    auto h=(HWND)target;if(!IsWindow(h)||!ensure(*this))return false;
    SendMessageW(h,TB_SETTOOLTIPS,(WPARAM)popup,0);
    return SendMessageW(h,TB_GETTOOLTIPS,0,0)==(LRESULT)popup;
}
bool Tip::show(int x,int y,const wchar_t* text,int icon,bool automatic){
    if(!ensure(*this))return false;
    auto h=(HWND)popup;auto& s=messages[0];s=text;
    TOOLINFOW ti{infoSize};ti.hwnd=(HWND)window;ti.uFlags=TTF_TRACK|TTF_ABSOLUTE;ti.lpszText=s.data();
    SendMessageW(h,TTM_DELTOOLW,0,(LPARAM)&ti);
    if(!SendMessageW(h,TTM_ADDTOOLW,0,(LPARAM)&ti))return false;
    SendMessageW(h,TTM_SETTITLEW,icon<0?0:icon%4,(LPARAM)L" ");
    SendMessageW(h,TTM_TRACKPOSITION,0,MAKELPARAM(x,y));
    SendMessageW(h,TTM_TRACKACTIVATE,TRUE,(LPARAM)&ti);
    KillTimer(ti.hwnd,1);if(automatic)SetTimer(ti.hwnd,1,4000,nullptr);return true;
}
Tip& get(void* w){
    static thread_local Tip empty;
    auto p=(Tip*)GetWindowLongPtrW((HWND)w,GWLP_USERDATA);return p?*p:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){auto p=new Tip;p->window=w;SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)p);}
    if(msg==WM_TIMER){
        KillTimer(w,1);TOOLINFOW ti{infoSize};ti.hwnd=w;
        SendMessageW((HWND)get(w).popup,TTM_TRACKACTIVATE,FALSE,(LPARAM)&ti);return 0;
    }
    if(msg==WM_NCDESTROY){delete (Tip*)GetWindowLongPtrW(w,GWLP_USERDATA);SetWindowLongPtrW(w,GWLP_USERDATA,0);}
    return DefWindowProcW(w,msg,a,b);
}
}
static LRESULT CALLBACK html(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_PAINT){
        PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);
        std::wstring s(GetWindowTextLengthW(w)+1,0);
        s.resize(GetWindowTextW(w,s.data(),int(s.size())));
        std::wstring plain;
        for(size_t i=0;i<s.size();i++){
            if(s[i]==L'<'){
                auto end=s.find(L'>',i);
                if(end!=s.npos){
                    if(s.substr(i,3)==L"<br"||s.substr(i,4)==L"</p>")plain+=L'\n';
                    i=end;continue;
                }
            }
            plain+=s[i];
        }
        RECT r;GetClientRect(w,&r);SetBkMode(dc,TRANSPARENT);
        DrawTextW(dc,plain.c_str(),-1,&r,DT_WORDBREAK|DT_NOPREFIX);EndPaint(w,&ps);return 0;
    }
    if(msg==WM_SETTEXT)InvalidateRect(w,nullptr,TRUE);
    return DefWindowProcW(w,msg,a,b);
}
extern "C" void iext5_register_window_units(HINSTANCE h){
    INITCOMMONCONTROLSEX init{sizeof(init),ICC_WIN95_CLASSES|ICC_LINK_CLASS};InitCommonControlsEx(&init);
    WNDCLASSW c{};c.hInstance=h;c.lpfnWndProc=yctip::proc;c.lpszClassName=L"YcBalloon";RegisterClassW(&c);
    c.lpfnWndProc=html;c.lpszClassName=L"YcSimpleHtml";c.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);RegisterClassW(&c);
}
