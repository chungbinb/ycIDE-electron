#pragma once
#include "yc_window.hpp"
namespace yc_window {
class Canvas {
  HWND hwnd=nullptr;
  HDC dc=CreateCompatibleDC(nullptr);
  HBITMAP bitmap=nullptr;
  HGDIOBJ previous=nullptr;
  Bytes backdrop;
  bool notifying=false;
  static LRESULT CALLBACK paint(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr){
    auto& self=*(Canvas*)ptr;
    if(msg==WM_LBUTTONDOWN||msg==WM_MOUSEMOVE||msg==WM_LBUTTONUP){
      auto event=msg==WM_LBUTTONDOWN?0x152:msg==WM_MOUSEMOVE?0x153:0x154;
      auto handled=SendMessageW(GetParent(h),WM_APP+event,MAKEWPARAM(GetDlgCtrlID(h),w),l);
      if(handled||!IsWindow(h))return 0;
    }
    if(msg==WM_PAINT){
      PAINTSTRUCT ps{};
      HDC surface=BeginPaint(h,&ps);
      BitBlt(surface,0,0,self.width,self.height,self.dc,0,0,SRCCOPY);
      EndPaint(h,&ps);
      if(!self.notifying){
        self.notifying=true;
        const auto& r=ps.rcPaint;
        auto coords=WPARAM(WORD(GetDlgCtrlID(h)))|(WPARAM(WORD(r.left))<<16);
#ifdef _WIN64
        coords|=WPARAM(WORD(r.top))<<32;
#endif
        SendMessageW(GetParent(h),WM_APP+0x155,coords,MAKELPARAM(r.right,r.bottom));
        self.notifying=false;
      }
      return 0;
    }
    if(msg==WM_NCDESTROY){RemoveWindowSubclass(h,paint,id);self.hwnd=nullptr;}
    return DefSubclassProc(h,msg,w,l);
  }
  void changed(){
    if(hwnd){InvalidateRect(hwnd,nullptr,FALSE);if(redraw)UpdateWindow(hwnd);}
  }
public:
  int cursorX=0,cursorY=0;
  int width=0,height=0,background=-16777216,brush=0,pen=1;
  bool visible=true,redraw=true;
  Canvas(){resize(80,24);}
  Canvas(const Canvas&)=delete;
  ~Canvas(){
    if(hwnd)RemoveWindowSubclass(hwnd,paint,(UINT_PTR)this);
    if(previous)SelectObject(dc,previous);
    DeleteObject(bitmap);
    DeleteDC(dc);
  }
  HWND nativeWindow()const{return hwnd;}
  int handle()const{return int((INT_PTR)hwnd);}
  void attach(HWND h){
    RECT bounds{};
    if(!GetClientRect(h,&bounds))return;
    hwnd=h;
    visible=(GetWindowLongW(h,GWL_STYLE)&WS_VISIBLE)!=0;
    SetWindowSubclass(h,paint,(UINT_PTR)this,(DWORD_PTR)this);
    resize(bounds.right,bounds.bottom);
  }
  void resize(int w,int h){
    if(w<1||h<1||w>16384||h>16384||w*h>16777216)return;
    BITMAPINFO bi{};
    auto& b=bi.bmiHeader;
    b.biSize=sizeof(b);b.biWidth=w;b.biHeight=-h;b.biPlanes=1;b.biBitCount=32;
    void* bits;
    auto next=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&bits,nullptr,0);
    if(!next)return;
    auto old=SelectObject(dc,next);
    if(bitmap)DeleteObject(bitmap);else previous=old;
    bitmap=next;width=w;height=h;
    if(hwnd)SetWindowPos(hwnd,nullptr,0,0,w,h,SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);
    clear(0,0,w,h);
  }
  void show(bool v){visible=v;if(hwnd)ShowWindow(hwnd,v?SW_SHOWNA:SW_HIDE);}
  void fill(int x,int y,int r,int b,int color){
    RECT area{x,y,r,b};
    auto br=CreateSolidBrush(color==-16777216?GetSysColor(COLOR_BTNFACE):COLORREF(color));
    FillRect(dc,&area,br);DeleteObject(br);changed();
  }
  void clear(int x,int y,int r,int b){
    fill(x,y,r,b,background);
    if(backdrop.empty())return;
    Gdiplus::GdiplusStartupInput options;
    ULONG_PTR token;
    if(Gdiplus::GdiplusStartup(&token,&options,nullptr)!=Gdiplus::Ok)return;
    if(auto streamData=stream(backdrop)){
      {
        Gdiplus::Bitmap image(streamData);
        Gdiplus::Graphics graphics(dc);
        graphics.SetClip(Gdiplus::Rect(x,y,r-x,b-y));
        graphics.DrawImage(&image,0,0,(int)image.GetWidth(),(int)image.GetHeight());
      }
      streamData->Release();
    }
    Gdiplus::GdiplusShutdown(token);
    changed();
  }
  void setPicture(Bytes data){backdrop=std::move(data);clear(0,0,width,height);}
  const Bytes& picture()const{return backdrop;}
  void line(int x,int y,int right,int bottom){
    HPEN stroke=CreatePen(PS_SOLID,pen,strokeColor);
    auto old=SelectObject(dc,stroke);
    MoveToEx(dc,x,y,nullptr);LineTo(dc,right,bottom);
    SelectObject(dc,old);DeleteObject(stroke);changed();
  }
  int strokeColor=0;
  void write(int x,int y,const std::wstring& s){
    SetBkMode(dc,TRANSPARENT);TextOutW(dc,x,y,s.c_str(),int(s.size()));changed();
  }
  void writeLine(const std::wstring& text){
    TEXTMETRICW metrics{};GetTextMetricsW(dc,&metrics);
    int step=metrics.tmHeight+metrics.tmExternalLeading;
    if(cursorY+step>height){
      int delta=cursorY+step-height;
      if(delta<height)BitBlt(dc,0,0,width,height-delta,dc,0,delta,SRCCOPY);
      cursorY=height>step?height-step:0;
      fill(0,cursorY,width,height,background);
    }
    write(cursorX,cursorY,text);cursorY+=step;
  }
  Bytes snapshot(int w,int h){
    if(!w)w=width;
    if(!h)h=height;
    if(w<1||h<1||w>16384||h>16384||w*h>16777216)return {};
    BITMAPINFO bi{};
    auto& b=bi.bmiHeader;b.biSize=sizeof(b);b.biWidth=w;b.biHeight=h;
    b.biPlanes=1;b.biBitCount=24;b.biSizeImage=((w*3+3)&~3)*h;
    BITMAPFILEHEADER file{};
    file.bfType=0x4d42;file.bfOffBits=sizeof(file)+sizeof(b);file.bfSize=file.bfOffBits+b.biSizeImage;
    void* pixels=nullptr;
    auto capture=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&pixels,nullptr,0);
    if(!capture)return {};
    auto target=CreateCompatibleDC(dc);
    auto old=SelectObject(target,capture);
    Bytes result;
    if(StretchBlt(target,0,0,w,h,dc,0,0,width,height,SRCCOPY)){
      GdiFlush();
      result.resize(file.bfSize);
      memcpy(result.data(),&file,sizeof(file));
      memcpy(result.data()+sizeof(file),&b,sizeof(b));
      memcpy(result.data()+file.bfOffBits,pixels,b.biSizeImage);
    }
    SelectObject(target,old);DeleteDC(target);DeleteObject(capture);
    return result;
  }
};
}
