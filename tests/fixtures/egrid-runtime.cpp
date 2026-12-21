#include "../../lib/egrid/include/yc_egrid.hpp"
#include <windows.h>
#include <cassert>
extern "C" void egrid_register_window_units(HINSTANCE);
int main(){
    auto h=GetModuleHandleW(nullptr);egrid_register_window_units(h);
    HWND w=CreateWindowW(L"YcGrid",L"",WS_POPUP,0,0,400,260,nullptr,nullptr,h,nullptr);
    assert(w);auto& g=ycgrid::get(w);
    g.configure(0,5);g.configure(1,5);
    g.cursor(1,2);SendMessageW(w,WM_CHAR,'A',0);assert(g.cell(1,2).text==L"A");
    g.style(8,1,2,-1,-1,1);SendMessageW(w,WM_CHAR,'B',0);assert(g.cell(1,2).text==L"A");
    assert(g.merge(1,2,2,3)&&!g.merge(1,2,2,4)&&g.extent(true,2,2)==50);
    assert(g.shift(true,1,true,L"title")&&g.cell(2,2).text==L"A");
    assert(g.save(L"test.ycg"));g.split(2,2);assert(g.extent(true,2,2)==25);
    assert(g.load(L"test.ycg")&&g.extent(true,2,2)==50);
    auto b=g.preview();assert(b.size()>54&&b[0]=='B'&&b[1]=='M');
    assert(!g.load(L"missing.ycg")&&g.cell(2,2).text==L"A");
    DestroyWindow(w);
}
