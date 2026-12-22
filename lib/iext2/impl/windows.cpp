#include "../include/yc_iext2.hpp"
#include <windows.h>
#include <commctrl.h>
#include <commdlg.h>
#include <richedit.h>
#include <gdiplus.h>
#include <mmsystem.h>
#include <digitalv.h>
#include <algorithm>
#include <cmath>
#include <cstring>
namespace ycmedia {
static void init(){
    static auto mod=LoadLibraryW(L"Msftedit.dll");
    static auto token=[](){ULONG_PTR t=0;Gdiplus::GdiplusStartupInput in;Gdiplus::GdiplusStartup(&t,&in,nullptr);return t;}();
    (void)mod;(void)token;
}
struct MediaWindow {
    HWND host=nullptr,tip=nullptr;
    Text path,hint;
    MCIDEVICEID device=0;
    bool once=false;
    void close(){
        MCI_GENERIC_PARMS request{};
        if(device)mciSendCommandW(device,MCI_CLOSE,MCI_WAIT,(DWORD_PTR)&request);
        device=0;
        path.clear();
    }
    void resize(){
        if(!device)return;
        MCI_DGV_RECT_PARMS rect{};
        GetClientRect(host,&rect.rc);
        mciSendCommandW(device,MCI_PUT,MCI_DGV_RECT|MCI_DGV_PUT_WINDOW,(DWORD_PTR)&rect);
        mciSendCommandW(device,MCI_PUT,MCI_DGV_RECT|MCI_DGV_PUT_DESTINATION,(DWORD_PTR)&rect);
    }
    DWORD status(DWORD key){
        MCI_STATUS_PARMS q{};q.dwItem=key;
        if(!device||mciSendCommandW(device,MCI_STATUS,MCI_STATUS_ITEM,(DWORD_PTR)&q))return 0;
        return DWORD(q.dwReturn);
    }
    void play(){
        MCI_PLAY_PARMS request{};
        mciSendCommandW(device,MCI_PLAY,once?0:MCI_DGV_PLAY_REPEAT,(DWORD_PTR)&request);
    }
    static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
        auto s=(MediaWindow*)data;
        if(msg==WM_SIZE)s->resize();
        if(msg==WM_NCDESTROY){
            RemoveWindowSubclass(h,proc,id);
            RemovePropW(h,L"ycMediaWindow");
            s->close();
            if(s->tip)DestroyWindow(s->tip);
            delete s;
        }
        return DefSubclassProc(h,msg,w,l);
    }
};
static MediaWindow& media(void* value){
    HWND h=(HWND)value;
    auto state=(MediaWindow*)GetPropW(h,L"ycMediaWindow");
    if(!state){
        state=new MediaWindow;state->host=h;
        if(!SetPropW(h,L"ycMediaWindow",state)||!SetWindowSubclass(h,MediaWindow::proc,1,(DWORD_PTR)state)){
            RemovePropW(h,L"ycMediaWindow");delete state;throw "invalid media window";
        }
    }
    return *state;
}
Text videoFile(void* value,const wchar_t* path){
    auto& s=media(value);
    if(!path)return s.path;
    s.close();
    if(!*path)return {};
    MCI_DGV_OPEN_PARMSW args{};
    args.hWndParent=s.host;args.dwStyle=WS_CHILD|WS_VISIBLE;
    args.lpstrElementName=const_cast<wchar_t*>(path);
    args.lpstrDeviceType=const_cast<wchar_t*>(L"avivideo");
    if(mciSendCommandW(0,MCI_OPEN,MCI_OPEN_TYPE|MCI_OPEN_ELEMENT|MCI_DGV_OPEN_PARENT|MCI_DGV_OPEN_WS|MCI_WAIT,(DWORD_PTR)&args))return {};
    s.device=args.wDeviceID;s.path=path;
    MCI_SET_PARMS fmt{};fmt.dwTimeFormat=MCI_FORMAT_FRAMES;
    mciSendCommandW(s.device,MCI_SET,MCI_SET_TIME_FORMAT,(DWORD_PTR)&fmt);
    s.resize();return s.path;
}
int videoControl(void* value,int key,bool write,int v){
    auto& s=media(value);
    if(key==3){if(write)s.once=!!v;return s.once;}
    if(!s.device)return key==0;
    bool playing=s.status(MCI_STATUS_MODE)==MCI_MODE_PLAY;
    if(key==0){
        if(!write)return !playing;
        MCI_GENERIC_PARMS request{};
        if(v==1)mciSendCommandW(s.device,MCI_STOP,MCI_WAIT,(DWORD_PTR)&request);
        else if(v==2)mciSendCommandW(s.device,MCI_PAUSE,MCI_WAIT,(DWORD_PTR)&request);
        else if(v==0||v==3)s.play();
    }else if(key==2)return s.status(MCI_STATUS_LENGTH);
    else if(!write)return 1+s.status(MCI_STATUS_POSITION);
    else{
        MCI_SEEK_PARMS seek{};
        seek.dwTo=std::clamp(v,1,std::max(1,int(s.status(MCI_STATUS_LENGTH))))-1;
        mciSendCommandW(s.device,MCI_SEEK,MCI_TO|MCI_WAIT,(DWORD_PTR)&seek);
        if(playing)s.play();
    }
    return 0;
}
Text getTip(void* value){return media(value).hint;}
void setTip(void* value,const wchar_t* text){
    auto& s=media(value);s.hint=text;
    TOOLINFOW info{sizeof(info)};
    info.uFlags=TTF_IDISHWND|TTF_SUBCLASS;
    info.hwnd=GetParent(s.host);info.uId=UINT_PTR(s.host);info.lpszText=s.hint.data();
    bool add=!s.tip;
    if(add)s.tip=CreateWindowExW(WS_EX_TOPMOST,TOOLTIPS_CLASSW,nullptr,WS_POPUP|TTS_ALWAYSTIP,0,0,0,0,info.hwnd,nullptr,nullptr,nullptr);
    SendMessageW(s.tip,add?TTM_ADDTOOLW:TTM_UPDATETIPTEXTW,0,(LPARAM)&info);
}
#include "editor.inc"
#include "image.inc"
#include "scene.inc"
#include "paint.inc"
#include "layout.inc"
}
extern "C" void iext2_register_window_units(HINSTANCE h){
    ycmedia::init();
    INITCOMMONCONTROLSEX cc{sizeof(cc),ICC_INTERNET_CLASSES|ICC_ANIMATE_CLASS};InitCommonControlsEx(&cc);
    WNDCLASSW c{};c.hInstance=h;c.lpfnWndProc=ycmedia::proc;c.hCursor=LoadCursor(nullptr,IDC_ARROW);
    for(auto name:{L"YcScene",L"YcSprite"}){c.lpszClassName=name;RegisterClassW(&c);}
}
