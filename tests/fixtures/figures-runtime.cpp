// Exercise the packaged window class on a hidden Win32 parent, without desktop input.
#include "../../lib/figures/include/yc_figures.hpp"
#include <commctrl.h>
#include <cstdio>
#include <utility>

extern "C" void figures_register_window_units(HINSTANCE);
using namespace ycfig;
using Events = std::vector<std::pair<int, int>>;
static Events events;
static LRESULT CALLBACK parentProc(HWND h, UINT message, WPARAM w, LPARAM l) {
    if (message == WM_NOTIFY) {
        auto* event = reinterpret_cast<NMITEMACTIVATE*>(l);
        if (event->hdr.idFrom == 87)
            events.emplace_back(event->hdr.code - 0x5700, event->iItem);
        return 0;
    }
    return DefWindowProcW(h, message, w, l);
}

#define check(expr) do { if (!(expr)) { std::fprintf(stderr, "line %d: %s\n", __LINE__, #expr); return 1; } } while (0)
int main() {
    HINSTANCE instance = GetModuleHandle(nullptr);
    figures_register_window_units(instance);
    WNDCLASSW wc = {};
    wc.lpfnWndProc = parentProc;
    wc.hInstance = instance;
    wc.lpszClassName = L"FigureTestParent";
    check(RegisterClassW(&wc));
    auto parent = CreateWindowW(wc.lpszClassName, L"", WS_POPUP, 0,0,400,320,nullptr,nullptr,instance,nullptr);
    auto h = CreateWindowW(L"YcFigureWindow", L"", WS_CHILD|WS_VISIBLE, 0,0,400,320,parent,(HMENU)87,instance,nullptr);
    check(h && get(h,2) == 1 && add(h,3) == 0);
    HDC screen = GetDC(h);
    HDC dc = CreateCompatibleDC(screen);
    HBITMAP bitmap = CreateCompatibleBitmap(screen,400,320);
    auto old = SelectObject(dc,bitmap);
    ReleaseDC(h,screen);
    auto paint = [&] { SendMessageW(h,WM_PRINTCLIENT,(WPARAM)dc,PRF_CLIENT); };
    auto color = [&](int x,int y) { return GetPixel(dc,x,y); };
    auto a = select(h,0);
    const auto red = RGB(250,30,20);
    const auto blue = RGB(20,30,250);
    const auto white = RGB(255,255,255);
    check(a.SetFillType(1) && a.SetFillColor(red,white) && a.SetRectPixel(30,60,100,40));
    paint();
    check(color(40,80) == red && color(10,80) == white);
    check(a.SetAngle(900));
    paint();
    check(color(40,80) == white && color(80,45) == red);
    auto mouse = [&](UINT m,int x,int y) { SendMessageW(h,m,0,MAKELPARAM(x,y)); };
    mouse(WM_MOUSEMOVE,40,80);
    check(events.empty());
    mouse(WM_MOUSEMOVE,80,45);
    mouse(WM_LBUTTONDOWN,80,45);
    mouse(WM_LBUTTONUP,80,45);
    mouse(WM_MOUSELEAVE,0,0);
    check((events == Events{{1,0},{0,0},{3,0},{2,0}}));
    check(a.IsPicked());
    select(h,88).Pick();
    check(a.IsPicked());
    check(a.SetAngle(0));
    set(h,7,200);
    paint();
    check(color(80,140) == red && color(80,80) == white);
    mouse(WM_LBUTTONDOWN,80,140);
    mouse(WM_MOUSEMOVE,100,160);
    mouse(WM_LBUTTONUP,100,160);
    int x=0, y=0;
    check(a.GetRectPixel(&x,&y,nullptr,nullptr) && x==40 && y==70);
    set(h,8,1);
    mouse(WM_LBUTTONDBLCLK,100,160);
    auto editor = FindWindowExW(h,nullptr,L"EDIT",nullptr);
    check(editor && SetWindowTextW(editor,L"图形"));
    SendMessageW(editor,WM_KEYDOWN,VK_RETURN,0);
    check(a.GetText() == L"图形");
    a.SetText(L"");
    set(h,7,100);
    set(h,6,1);
    a.SetRectPixel(510,80,100,40);
    SendMessageW(h,WM_HSCROLL,SB_BOTTOM,0);
    paint();
    check(GetScrollPos(h,SB_HORZ)==210 && color(350,100)==red);
    set(h,6,0);
    a.SetRectPixel(30,80,40,40);
    check(add(h,3)==1);
    auto b = select(h,1);
    b.SetRectPixel(130,80,40,40);
    b.SetFillColor(blue,white);
    auto both = select(h,Indices{0,1});
    both.Group();
    check(!both.SetFigureType(5));
    both.Overturn(1);
    both.SetAngle(900);
    paint();
    check(color(100,50) == blue && color(100,150) == red);
    both.UnGroup();
    paint();
    check(color(100,50) == blue && color(100,150) == red);
    auto data = save(h);
    check(!data.empty());
    auto invalid = data;
    invalid.pop_back();
    check(!load(h,invalid) && save(h)==data);
    check(load(h,data) && save(h)==data && !a.SetText(L"旧对象"));
    select(h,indices(h,false)).Delete();
    check(add(h,0)==0);
    auto shape = select(h,0);
    check(!shape.SetDrawData(Bytes{0,1}));
    check(shape.SetDrawData(Bytes{'Y','C','P','1',0,0,255,0,0,255}));
    shape.SetRectPixel(40,40,100,100);
    shape.SetLine(1,blue,2);
    shape.SetFillColor(red,white);
    for (int kind=0;kind<=110;++kind) {
        if (kind) check(shape.SetFigureType(kind));
        check(shape.GetFigureType()==kind);
        paint();
        bool painted = false;
        for (int j=36;j<146 && !painted;j+=2)
            for (int i=36;i<146;i+=2) if (color(i,j)!=white) { painted = true; break; }
        if (!painted) std::fprintf(stderr,"No pixels for type %d\n",kind);
        check(painted);
    }
    check(!shape.SetFigureType(111));
    shape.SetFigureType(3);
    shape.SetFillType(3);
    const Bytes greenBmp = {
        'B','M',58,0,0,0, 0,0,0,0, 54,0,0,0, 40,0,0,0,
        1,0,0,0, 1,0,0,0, 1,0,24,0, 0,0,0,0, 4,0,0,0,
        0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0, 0,255,0,0 };
    check(shape.SetFillPic(10,greenBmp));
    check(!shape.SetFillPic(10,Bytes{0,1}));
    paint();
    check(color(90,90)==RGB(0,255,0));
    check(deleteDocument(h,0) && !shape.SetText(L"旧对象"));
    check(addDocument(h,nullptr,-1)==0 && add(h,3)==0);
    auto last = select(h,0);
    SelectObject(dc,old);
    DeleteObject(bitmap);
    DeleteDC(dc);
    DestroyWindow(parent);
    check(!last.SetText(L"旧对象"));
    return 0;
}
