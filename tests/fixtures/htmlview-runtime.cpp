#include "../../lib/htmlview/include/yc_htmlview.hpp"
#include <windows.h>
#include <cassert>
#include <fstream>
extern "C" void htmlview_register_window_units(HINSTANCE);
int main(){
    auto h=GetModuleHandleW(nullptr);htmlview_register_window_units(h);
    HWND w=CreateWindowW(L"YcHtmlView",L"",WS_POPUP,0,0,400,300,nullptr,nullptr,h,nullptr);
    assert(w);auto& b=ychtml::browser(w);assert(b.object(false));
    std::ofstream("probe.html")<<"<html><title>LocalTest</title><body>OK</body></html>";
    wchar_t path[MAX_PATH];GetFullPathNameW(L"probe.html",MAX_PATH,path,nullptr);
    b.flag(true,1);b.navigate(path,L"",L"");
    for(int i=0;i<600;i++){
        MSG m;while(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){TranslateMessage(&m);DispatchMessageW(&m);}
        if(b.ready()&&b.location(true)==L"LocalTest")break;Sleep(10);
    }
    assert(b.ready()&&b.object(true)&&b.location(true)==L"LocalTest");
    DestroyWindow(w);
}
