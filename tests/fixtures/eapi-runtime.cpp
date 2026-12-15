#include "../../lib/eapi/include/yc_eapi.hpp"
#include <windows.h>
#include <cassert>
#include <cmath>
#include <fstream>
using namespace yceapi;
int main() {
    HWND h = CreateWindowExW(0,L"STATIC",L"应用接口测试",WS_POPUP,10,10,160,80,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    assert(h);
    auto id = (intptr_t)h;
    assert(windowText(id,false)==L"应用接口测试" && _wcsicmp(windowText(id,true).c_str(),L"Static")==0);
    assert(dpi(id)>0 && convert(1,1,0)==dpi(0));
    assert(std::abs(convert(25.4,2,3)-2.54)<1e-10);
    assert(transparency(id,192,-1,false));
    BYTE alpha=0;
    assert(GetLayeredWindowAttributes(h,nullptr,&alpha,nullptr) && alpha==192);
    rounded(id,12,12);
    HRGN area=CreateRectRgn(0,0,0,0);
    assert(GetWindowRgn(h,area)!=ERROR && PtInRegion(area,50,30) && !PtInRegion(area,0,0));
    DeleteObject(area);
    assert(!onTop(0,true) && !transparency(0,255,-1,false));
    DestroyWindow(h);
    Bytes data{66, 77, 62, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0};
    auto img=image(data);
    assert(img.format==L"BMP" && img.width==2 && img.height==1);
    std::ofstream("demo.bmp",std::ios::binary).write((const char*)data.data(),data.size());
    assert(image(L"demo.bmp").width==2 && image(Bytes{1,2,3}).height==0);
    assert(!fonts().empty() && mode().宽度>0 && !modes().empty());
    Version version;
    assert(fileVersion(L"kernel32.dll",version) && !version.文件版本.empty());
    assert(!fileVersion(L"absent.dll",version));
    assert(format(L"%+05d|%o|%X|%-3s|%c|%%|%.2f",-2,8,255,L"图",65,3.25)==L"-0002|10|FF|图  |A|%|3.25");
    assert(format(L"%d %s",1).empty() && format(L"%n",0).empty());
}
