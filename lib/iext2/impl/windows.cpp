#include "../include/yc_iext2.hpp"
#include <windows.h>
#include <commctrl.h>
#include <commdlg.h>
#include <richedit.h>
#include <gdiplus.h>
#include <mmsystem.h>
#include <algorithm>
#include <cmath>
#include <cstring>
namespace ycmedia {
static void init(){
    static auto mod=LoadLibraryW(L"Msftedit.dll");
    static auto token=[](){ULONG_PTR t=0;Gdiplus::GdiplusStartupInput in;Gdiplus::GdiplusStartup(&t,&in,nullptr);return t;}();
    (void)mod;(void)token;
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
