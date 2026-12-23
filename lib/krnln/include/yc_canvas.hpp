#pragma once
#include "yc_window.hpp"
namespace yc_window {
class Canvas {
  HWND hwnd=nullptr;
  HANDLE box=nullptr;
  void unbindBox(){
    if(hwnd && box && GetPropW(hwnd,L"ycCanvasBox")==box)RemovePropW(hwnd,L"ycCanvasBox");
    box=nullptr;
  }
  HDC dc=CreateCompatibleDC(nullptr);
  HBITMAP bitmap=nullptr;
  HGDIOBJ previous=nullptr;
  Bytes backdrop;
  unsigned frame=0;
  bool animated=false;
  bool notifying=false;
  static LRESULT CALLBACK paint(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr){
    auto& self=*(Canvas*)ptr;
    if(msg==WM_LBUTTONDOWN||msg==WM_MOUSEMOVE||msg==WM_LBUTTONUP){
      auto event=msg==WM_LBUTTONDOWN?0x152:msg==WM_MOUSEMOVE?0x153:0x154;
      auto handled=SendMessageW(GetParent(h),WM_APP+event,MAKEWPARAM(GetDlgCtrlID(h),w),l);
      if(handled||!IsWindow(h))return 0;
    }
    if(msg==WM_TIMER&&w==id&&self.animated){
      ++self.frame;
      self.clear(0,0,self.width,self.height);
      return 0;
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
    if(msg==WM_NCDESTROY){self.unbindBox();RemoveWindowSubclass(h,paint,id);self.hwnd=nullptr;}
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
  void bindBox(HANDLE value){
    unbindBox();
    if(hwnd && SetPropW(hwnd,L"ycCanvasBox",value))box=value;
  }
  ~Canvas(){
    unbindBox();
    if(hwnd){KillTimer(hwnd,(UINT_PTR)this);RemoveWindowSubclass(hwnd,paint,(UINT_PTR)this);}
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
        auto count=image.GetFrameCount(&Gdiplus::FrameDimensionTime);
        if(count>1)image.SelectActiveFrame(&Gdiplus::FrameDimensionTime,frame%count);
        Gdiplus::Graphics graphics(dc);
        graphics.SetClip(Gdiplus::Rect(x,y,r-x,b-y));
        int iw=int(image.GetWidth()),ih=int(image.GetHeight());
        if(backdropMode==2)graphics.DrawImage(&image,0,0,width,height);
        else if(backdropMode==1 && iw>0 && ih>0){
          Gdiplus::TextureBrush tile(&image);
          graphics.FillRectangle(&tile,x,y,r-x,b-y);
        }else graphics.DrawImage(&image,0,0,iw,ih);
      }
      streamData->Release();
    }
    Gdiplus::GdiplusShutdown(token);
    changed();
  }
  int pixel(int x,int y) const {return int(GetPixel(dc,x,y));}
  void copyTo(Canvas& dest,int x,int y,int w,int h,int dx,int dy,int mode){
    w=w>0?w:width-x; h=h>0?h:height-y;
    if(mode<0)TransparentBlt(dest.dc,dx,dy,w,h,dc,x,y,w,h,COLORREF(0u-unsigned(mode)));
    else BitBlt(dest.dc,dx,dy,w,h,dc,x,y,mode?DWORD(mode):SRCCOPY);
    dest.changed();
  }
  static int pictureOp(const Bytes& data, Canvas* canvas,int op,int x=0,int y=0,int w=0,int h=0,int mode=0){
    Gdiplus::GdiplusStartupInput options;
    ULONG_PTR token;
    if(Gdiplus::GdiplusStartup(&token,&options,nullptr)!=Gdiplus::Ok)return 0;
    int result=0;
    if(auto source=stream(data)){
      {
        Gdiplus::Bitmap image(source);
        int iw=int(image.GetWidth()),ih=int(image.GetHeight());
        if(iw>0&&ih>0){
          result=op==10212?ih:iw;
          if(canvas){
            if(w<=0)w=iw;
            if(h<=0)h=ih;
            if(mode>0){
              HBITMAP b=nullptr;
              if(image.GetHBITMAP(Gdiplus::Color::White,&b)==Gdiplus::Ok){
                auto src=CreateCompatibleDC(canvas->dc);auto old=SelectObject(src,b);
                StretchBlt(canvas->dc,x,y,w,h,src,0,0,iw,ih,mode);
                SelectObject(src,old);DeleteDC(src);DeleteObject(b);
              }
            }else{
              Gdiplus::Graphics graphics(canvas->dc);
              Gdiplus::ImageAttributes attr;
              if(mode<0){
                COLORREF c=0u-unsigned(mode);
                Gdiplus::Color key(GetRValue(c),GetGValue(c),GetBValue(c));
                attr.SetColorKey(key,key);
              }
              graphics.DrawImage(&image,Gdiplus::Rect(x,y,w,h),0,0,iw,ih,Gdiplus::UnitPixel,&attr);
            }
            canvas->changed();
          }
        }
      }
      source->Release();
    }
    Gdiplus::GdiplusShutdown(token);
    return result;
  }
  bool playing()const{return animated;}
  void play(bool on){
    animated=on;
    if(!hwnd)return;
    if(on)SetTimer(hwnd,(UINT_PTR)this,100,nullptr);else KillTimer(hwnd,(UINT_PTR)this);
  }
  int backdropMode=0;
  void setPicture(Bytes data){frame=0;backdrop=std::move(data);clear(0,0,width,height);}
  const Bytes& picture()const{return backdrop;}
  void line(int x,int y,int right,int bottom){
    int oldMode=SetROP2(dc,drawMode+1);
    HPEN stroke=CreatePen(strokeStyle>=0&&strokeStyle<=5?strokeStyle:PS_SOLID,pen,strokeColor);
    auto old=SelectObject(dc,stroke);
    MoveToEx(dc,x,y,nullptr);LineTo(dc,right,bottom);
    SelectObject(dc,old);DeleteObject(stroke);SetROP2(dc,oldMode);changed();
  }
  void invert(int x,int y,int right,int bottom){
    RECT region{x,y,right,bottom};
    if(InvertRect(dc,&region))changed();
  }
  int drawMode=12;
  int strokeColor=0,strokeStyle=0,brushStyle=0,textColor=0;
  int measure(const std::wstring& s,bool height){
    CanvasFont font(dc,hwnd);
    SIZE sz{};GetTextExtentPoint32W(dc,s.c_str(),int(s.size()),&sz);
    return height?sz.cy:sz.cx;
  }
  void shape(int kind,int x,int y,int r,int b,int rx,int ry){
    auto p=CreatePen(strokeStyle>=0&&strokeStyle<=5?strokeStyle:PS_SOLID,pen,strokeColor);
    HBRUSH br=brushStyle==1?(HBRUSH)GetStockObject(NULL_BRUSH):
      (brushStyle>=2&&brushStyle<=7?CreateHatchBrush(brushStyle-2,brush):CreateSolidBrush(brush));
    int oldMode=SetROP2(dc,drawMode+1);
    auto prevP=SelectObject(dc,p),prevB=SelectObject(dc,br);
    if(kind==0)Rectangle(dc,x,y,r,b);
    else if(kind==1)Ellipse(dc,x,y,r,b);
    else RoundRect(dc,x,y,r,b,rx,ry);
    SelectObject(dc,prevP);SelectObject(dc,prevB);
    DeleteObject(p);if(brushStyle!=1)DeleteObject(br);
    SetROP2(dc,oldMode);
    changed();
  }
  struct CanvasFont {
    HDC dc;
    HGDIOBJ previous=nullptr;
    CanvasFont(HDC dc,HWND window):dc(dc){
      if(window)if(auto font=SendMessageW(window,WM_GETFONT,0,0))
        previous=SelectObject(dc,(HFONT)font);
    }
    ~CanvasFont(){if(previous)SelectObject(dc,previous);}
  };
  void write(int x,int y,const std::wstring& s){
    CanvasFont font(dc,hwnd);
    SetTextColor(dc,textColor);SetBkMode(dc,TRANSPARENT);TextOutW(dc,x,y,s.c_str(),int(s.size()));changed();
  }
  void writeLine(const std::wstring& text){
    CanvasFont font(dc,hwnd);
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
