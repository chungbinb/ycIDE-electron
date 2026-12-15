#include "../../lib/echartbar/include/yc_echartbar.hpp"
#include <commctrl.h>
#include <gdiplus.h>
#include <cstdio>
#include <cmath>
#include <limits>

#define check(expr) do { if (!(expr)) { std::fprintf(stderr,"line %d: %s\n",__LINE__,#expr); return 1; } } while(0)
using namespace ycchart;

int main(int argc, char**) {
    auto instance = GetModuleHandleW(nullptr);
    echartbar_register_window_units(instance);
    HWND parent = CreateWindowExW(0,L"STATIC",nullptr,WS_POPUP,0,0,480,300,nullptr,nullptr,instance,nullptr);
    check(parent);
    HDC dc = CreateCompatibleDC(nullptr);
    BITMAPINFO info{};
    info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth = 480;
    info.bmiHeader.biHeight = -320;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    void* bits = nullptr;
    auto bitmap = CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,nullptr,0);
    check(bitmap && bits);
    auto prev = SelectObject(dc,bitmap);
    int i = 0;
    for (auto name : {L"YcBarChart",L"YcPieChart",L"YcLineChart"}) {
        HWND h = CreateWindowExW(0,name,nullptr,WS_CHILD|WS_VISIBLE,0,0,440,280,parent,nullptr,instance,nullptr);
        check(h);
        check(number(h,20)==1 && number(h,24)==1);
        setNumber(h,20,999); setNumber(h,24,108); setNumber(h,21,122); setNumber(h,25,170);
        check(number(h,20)==100 && number(h,21)==99);
        check(number(h,24)==(i==1?1:100) && number(h,25)==(i==1?0:99));
        setNumber(h,27,10000123); check(value(h)==10000000);
        setNumber(h,27,-2); check(value(h)==0);
        setNumber(h,28,11); check(number(h,28)==10);
        setNumber(h,20,0); setNumber(h,24,-8); check(number(h,20)==1 && number(h,24)==1);
        check(number(h,21)==0 && number(h,25)==0);
        double test = 1.125;
        SendMessageW(h,WM_APP+1,27,(LPARAM)&test);
        setNumber(h,27,std::numeric_limits<double>::infinity());
        check(value(h)==1.125);
        setNumber(h,20,2);
        setNumber(h,24,4);
        check(value(h)==1.125);
        setNumber(h,28,1);
        setNumber(h,1,1); setNumber(h,2,RGB(194,208,222));
        setNumber(h,6,i!=2);
        setNumber(h,15,100);
        setNumber(h,31,1); setNumber(h,33,260); setNumber(h,34,2);
        setText(h,32,L"%");
        setText(h,12,L"万元");
        setText(h,8,i==1 ? L"本季销售占比" : i==0 ? L"季度销售额" : L"季度销售趋势");
        setText(h,30,L"成交额 ${v} 万元");
        check(text(h,30)==L"成交额 ${v} 万元");
        auto f = font(h,9);
        f.字体大小 = 15;
        setFont(h,9,f);
        check(font(h,9).字体大小==15);
        const double data[2][4] = {{62.5,78.1,49.5,83.4},{37.5,48.6,76.1,50.4}};
        for (int row=0; row<2; ++row) {
            setNumber(h,21,row);
            setText(h,22,row ? L"门店" : L"线上");
            setNumber(h,23,row ? RGB(24,158,106) : RGB(43,125,197));
            for (int col=0; col<number(h,24); ++col) {
                setNumber(h,25,col);
                setText(h,26,(std::to_wstring(col+1)+L"季度").c_str());
                setNumber(h,27,data[row][col]);
            }
        }
        setNumber(h,21,0); setNumber(h,25,0);
        check(text(h,22)==L"线上" && text(h,26)==L"1季度" && value(h)==62.5);
        PatBlt(dc,0,0,480,320,BLACKNESS);
        SendMessageW(h,WM_PRINTCLIENT,(WPARAM)dc,PRF_CLIENT);
        check(GetPixel(dc,4,4)==RGB(255,255,255));
        int blue = 0, green = 0;
        for (int x=25; x<430; ++x) for (int y=56; y<222; ++y) {
            COLORREF px = GetPixel(dc,x,y);
            blue += px==RGB(43,125,197);
            green += px==RGB(24,158,106);
        }
        check(blue > 100 && green > 100);
        if (argc>1) {
            Gdiplus::Bitmap shot(bitmap,nullptr);
            CLSID png{0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0,0,0xf8,0x1e,0xf3,0x2e}};
            check(shot.Save((std::wstring(name)+L".png").c_str(),&png,nullptr)==Gdiplus::Ok);
        }
        PatBlt(dc,0,0,480,320,BLACKNESS);
        draw(h,dc,10,15,220,140);
        check(GetPixel(dc,5,10)==0 && GetPixel(dc,232,115)==0 && GetPixel(dc,55,157)==0);
        check(GetPixel(dc,13,18)==RGB(255,255,255));
        Printer printer;
        check(!printer.handle() && !printer.nextPage());
        print(h,printer,0,0,-1,-1);
        printer.cancel();
        printer.end();
        setNumber(h,7,0); setNumber(h,17,0); setNumber(h,1,0); setNumber(h,3,RGB(254,250,244));
        setNumber(h,20,1); setNumber(h,24,1); setNumber(h,27,0);
        setBackground(h,{1,2,3});
        check(background(h)==Bytes({1,2,3}));
        draw(h,dc,0,0,-1,-1);
        check(GetPixel(dc,4,4)==RGB(254,250,244));
        // 一像素 24 位 BMP，蓝色通道值为 170。
        Bytes bmp(58,0);
        bmp[0]='B';bmp[1]='M';bmp[2]=58;bmp[10]=54;bmp[14]=40;bmp[18]=1;
        bmp[22]=1;bmp[26]=1;bmp[28]=24;bmp[34]=4;bmp[54]=170;
        setBackground(h,bmp);
        draw(h,dc,0,0,-1,-1);
        check(GetBValue(GetPixel(dc,200,120))==170);
        setNumber(h,5,0); draw(h,dc,0,0,-1,-1);
        check(GetPixel(dc,4,4)==RGB(254,250,244));
        MoveWindow(h,0,0,2,2,FALSE);
        draw(h,dc,0,0,-1,-1);
        DestroyWindow(h);
        check(value(h)==0 && text(h,8).empty());
        ++i;
    }
    SelectObject(dc,prev); DeleteObject(bitmap); DeleteDC(dc);
    DestroyWindow(parent);
    return 0;
}
