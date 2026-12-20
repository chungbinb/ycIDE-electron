#include "../../lib/evectoraframe/include/yc_evectoraframe.hpp"
#include <windows.h>
#include <cassert>
extern "C" void evectoraframe_register_window_units(HINSTANCE);
int main(){
    using namespace ycvector;
    HINSTANCE instance=GetModuleHandleW(nullptr);
    evectoraframe_register_window_units(instance);
    HWND w=CreateWindowW(L"YcVectorFrame",L"",WS_POPUP,0,0,120,70,nullptr,nullptr,instance,nullptr);
    assert(w);
    auto& player=movie(w);
    Bytes swf={70,87,83,6,85,0,0,0,104,0,18,192,0,2,188,0,0,2,2,0,159,0,1,0,104,0,4,176,0,1,44,0,1,0,25,140,224,0,16,20,39,154,88,0,28,246,162,88,231,181,45,64,0,9,1,1,0,1,0,26,12,128,200,0,64,0,2,7,1,0,9,1,1,0,1,0,26,93,192,200,0,64,0,0,0},data;
    assert(convert(swf,data).empty() && player.load(data));
    HDC dc=CreateCompatibleDC(nullptr);
    BITMAPINFO info{};
    info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth=120;
    info.bmiHeader.biHeight=-70;
    info.bmiHeader.biPlanes=1;
    info.bmiHeader.biBitCount=32;
    void* pixels=nullptr;
    auto bmp=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    auto old=SelectObject(dc,bmp);
    player.draw(dc);
    assert(GetPixel(dc,25,25)==RGB(25,140,224));
    assert(GetPixel(dc,90,25)==RGB(255,255,255));
    assert(player.root.jump(1));
    player.draw(dc);
    assert(GetPixel(dc,90,25)==RGB(25,140,224));
    assert(GetPixel(dc,25,25)==RGB(255,255,255));
    for(size_t i=0;i<data.size();i++)assert(!player.load(Bytes(data.begin(),data.begin()+i)));
    assert(player.root.get(51)==1);
    auto obj=player.lookup(1,2);
    assert(obj.valid() && obj.rename(L"三角形") && player.lookup(L"三角形",2).valid());
    int copy=player.clone(1,-1,1,0);
    assert(copy>1 && player.root.at(1).at(0).get(69)==2 && player.erase(copy,0,-1,-1));
    Bytes composite={70,87,83,6,100,0,0,0,104,0,18,192,0,2,188,0,0,2,1,0,159,0,1,0,104,0,4,176,0,1,44,0,1,0,25,140,224,0,16,20,39,154,88,0,28,246,162,88,231,181,45,64,0,207,9,2,0,1,0,5,1,1,0,1,0,0,64,0,0,0,202,1,3,0,1,1,0,1,0,0,0,0,5,1,2,0,1,0,0,5,1,3,0,2,0,0,64,0,0,0};
    assert(convert(composite,data).empty() && player.load(data));
    auto nested=player.lookup(2,1),button=player.lookup(3,4);
    assert(nested.valid() && nested.get(46)==1 && nested.at(0).at(0).get(69)==1);
    assert(button.valid() && button.member(0,0,2).valid());
    player.draw(dc);
    assert(GetPixel(dc,15,5)==RGB(25,140,224));
    SelectObject(dc,old);DeleteObject(bmp);DeleteDC(dc);DestroyWindow(w);
}
