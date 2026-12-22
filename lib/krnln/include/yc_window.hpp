#pragma once
#include <windows.h>
#include <commctrl.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <gdiplus.h>
#include <string>
#include <vector>
#include <stdexcept>
namespace yc_window {
using Bytes=std::vector<unsigned char>;
inline void popup(HWND h,const wchar_t* name,int x=INT_MIN,int y=INT_MIN){
  auto menu=(HMENU)GetPropW(h,name);
  if(!IsMenu(menu))return;
  POINT p{};GetCursorPos(&p);
  SetForegroundWindow(h);
  TrackPopupMenu(menu,TPM_RIGHTBUTTON,x==INT_MIN?p.x:x,y==INT_MIN?p.y:y,0,h,nullptr);
  PostMessageW(h,WM_NULL,0,0);
}
inline HWND tagged(HWND h,int id){
  struct Search{int id;HWND found;} search{id,nullptr};
  EnumChildWindows(h,[](HWND w,LPARAM p)->BOOL{
    auto& s=*(Search*)p;
    if((INT_PTR)GetPropW(w,L"yc.tag")!=s.id)return TRUE;
    s.found=w;return FALSE;
  },(LPARAM)&search);
  if(!search.found)throw std::runtime_error("control tag not found");
  return search.found;
}
inline IStream* stream(const Bytes& data){return SHCreateMemStream(data.data(),(UINT)data.size());}
inline IStream* stream(const wchar_t* name){
  IStream* s=nullptr;
  SHCreateStreamOnFileEx(name,STGM_READ|STGM_SHARE_DENY_NONE,0,FALSE,nullptr,&s);
  return s;
}
inline IStream* stream(const std::wstring& name){return stream(name.c_str());}
template<class T> bool shape(HWND h,const T& source,COLORREF key=RGB(255,255,255)){
  Gdiplus::GdiplusStartupInput options;
  ULONG_PTR token;
  if(Gdiplus::GdiplusStartup(&token,&options,nullptr)!=Gdiplus::Ok)return false;
  bool ok=false;
  if(auto input=stream(source)){
    {
      Gdiplus::Bitmap bmp(input);
      int w=bmp.GetWidth(),height=bmp.GetHeight();
      if(w>0&&height>0&&w<=32767&&height<=32767){
        HRGN region=CreateRectRgn(0,0,0,0),line=CreateRectRgn(0,0,0,0);
        bool valid=region&&line;
        for(int y=0;valid&&y<height;y++){
          int start=-1;
          for(int x=0;x<=w;x++){
            Gdiplus::Color c;
            if(x<w&&bmp.GetPixel(x,y,&c)!=Gdiplus::Ok){valid=false;break;}
            if(x<w&&c.GetAlpha()&&c.ToCOLORREF()!=key){if(start<0)start=x;}
            else if(start>=0){
              SetRectRgn(line,start,y,x,y+1);
              if(CombineRgn(region,region,line,RGN_OR)==ERROR){valid=false;break;}
              start=-1;
            }
          }
        }
        DeleteObject(line);
        ok=valid&&SetWindowRgn(h,region,TRUE);
        if(!ok)DeleteObject(region);
      }
    }
    input->Release();
  }
  Gdiplus::GdiplusShutdown(token);
  return ok;
}
inline HICON icon(const wchar_t* file){
  return (HICON)LoadImageW(nullptr,file,IMAGE_ICON,0,0,LR_LOADFROMFILE|LR_DEFAULTSIZE);
}
inline HICON icon(const std::wstring& file){return icon(file.c_str());}
inline HICON icon(const Bytes& data){
  if(data.size()<22||data[0]||data[1]||data[2]!=1||data[3])return nullptr;
  DWORD offset,size;
  memcpy(&size,data.data()+14,4);memcpy(&offset,data.data()+18,4);
  if(offset>data.size()||size>data.size()-offset)return nullptr;
  return CreateIconFromResourceEx((BYTE*)data.data()+offset,size,TRUE,0x30000,0,0,LR_DEFAULTSIZE);
}
inline void remove(HWND h){
  NOTIFYICONDATAW n{};n.cbSize=sizeof(n);n.hWnd=h;n.uID=1;
  Shell_NotifyIconW(NIM_DELETE,&n);
}
inline LRESULT CALLBACK trayProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
  if(msg==WM_NCDESTROY){remove(h);RemoveWindowSubclass(h,trayProc,id);}
  return DefSubclassProc(h,msg,w,l);
}
template<class T> void tray(HWND h,const T& source,const wchar_t* tip){
  NOTIFYICONDATAW n{};n.cbSize=sizeof(n);n.hWnd=h;n.uID=1;
  n.hIcon=icon(source);if(!n.hIcon)return;
  n.uFlags=NIF_ICON|NIF_TIP|NIF_MESSAGE;n.uCallbackMessage=RegisterWindowMessageW(L"yc.tray");
  lstrcpynW(n.szTip,tip,128);
  if(!Shell_NotifyIconW(NIM_MODIFY,&n))Shell_NotifyIconW(NIM_ADD,&n);
  SetWindowSubclass(h,trayProc,1,0);
  DestroyIcon(n.hIcon);
}
struct Unit {
  HWND h=nullptr;
  int position=0;
  std::wstring title()const{
    std::wstring s(GetWindowTextLengthW(h)+1,0);
    int n=GetWindowTextW(h,s.data(),int(s.size()));
    s.resize(n);return s;
  }
  int dimension(int i)const{
    RECT r{};GetWindowRect(h,&r);
    if(i==2)return r.right-r.left;
    if(i==3)return r.bottom-r.top;
    POINT pt{r.left,r.top};
    if(GetWindowLongW(h,GWL_STYLE)&WS_CHILD)ScreenToClient(GetParent(h),&pt);
    return i==0?pt.x:pt.y;
  }
  void set(int i,int v){
    int a[4];for(int j=0;j<4;j++)a[j]=i==j?v:dimension(j);
    MoveWindow(h,a[0],a[1],a[2],a[3],TRUE);
  }
};
struct Clock {
  HWND owner = nullptr;
  UINT_PTR id = 0;
  int interval = 0;
  void set(int ms) {
    if (owner && interval) KillTimer(owner,id);
    interval = 0;
    if (owner && ms > 0 && SetTimer(owner,id,UINT(ms),nullptr)) interval = ms;
  }
  ~Clock() { set(0); }
};

struct ListBox {
  bool combo=false;
  int selected=-1;
  void clear(){
    items.clear();selected=-1;
    if(window)SendMessageW(window,combo?CB_RESETCONTENT:LB_RESETCONTENT,0,0);
  }
  int selection()const{return window?int(SendMessageW(window,combo?CB_GETCURSEL:LB_GETCURSEL,0,0)):selected;}
  void select(int index){
    selected=index>=0&&index<size()?index:-1;
    if(window)SendMessageW(window,combo?CB_SETCURSEL:LB_SETCURSEL,selected,0);
  }
  HWND window=nullptr;
  std::vector<std::pair<std::wstring,int>> items;
  int add(const std::wstring& text,int data){
    if(!window){
      items.emplace_back(text,data);
      return int(items.size()-1);
    }
    int index=int(SendMessageW(window,combo?CB_ADDSTRING:LB_ADDSTRING,0,(LPARAM)text.c_str()));
    if(index>=0)SendMessageW(window,combo?CB_SETITEMDATA:LB_SETITEMDATA,index,data);
    return index;
  }
  int size() const{return window?int(SendMessageW(window,combo?CB_GETCOUNT:LB_GETCOUNT,0,0)):int(items.size());}
  std::wstring text(int i)const{
    if(i<0||i>=size())return {};
    if(!window)return items[i].first;
    int length=int(SendMessageW(window,combo?CB_GETLBTEXTLEN:LB_GETTEXTLEN,i,0));
    if(length<0)return {};
    std::wstring s(size_t(length)+1,0);
    auto count=SendMessageW(window,combo?CB_GETLBTEXT:LB_GETTEXT,i,(LPARAM)s.data());
    s.resize(count<0?0:size_t(count));return s;
  }
};
struct Password{std::wstring value;int retries;};
inline INT_PTR CALLBACK prompt(HWND h,UINT msg,WPARAM wp,LPARAM lp){
  if(msg==WM_INITDIALOG){
    auto p=(Password*)lp;
    SetWindowLongPtrW(h,DWLP_USER,lp);
    SetWindowTextW(h,L"数据库密码");
    auto add=[&](const wchar_t* cls,const wchar_t* title,int style,int x,int y,int w,int id){
      HWND item=CreateWindowExW(0,cls,title,WS_CHILD|WS_VISIBLE|style,x,y,w,26,h,(HMENU)(INT_PTR)id,GetModuleHandleW(nullptr),nullptr);
      SendMessageW(item,WM_SETFONT,(WPARAM)GetStockObject(DEFAULT_GUI_FONT),TRUE);
      return item;
    };
    auto label=L"输入密码，剩余 "+std::to_wstring(3-p->retries)+L" 次机会";
    add(L"STATIC",label.c_str(),0,12,10,270,0);
    auto input=add(L"EDIT",L"",WS_TABSTOP|WS_BORDER|ES_PASSWORD|ES_AUTOHSCROLL,12,38,260,10);
    SendMessageW(input,EM_SETLIMITTEXT,255,0);
    add(L"BUTTON",L"确认",WS_TABSTOP|BS_DEFPUSHBUTTON,103,78,80,IDOK);
    add(L"BUTTON",L"取消",WS_TABSTOP,192,78,80,IDCANCEL);
    SetFocus(input);return FALSE;
  }
  if(msg==WM_COMMAND&&(LOWORD(wp)==IDOK||LOWORD(wp)==IDCANCEL)){
    if(LOWORD(wp)==IDOK){
      wchar_t buf[256]{};
      GetDlgItemTextW(h,10,buf,256);
      ((Password*)GetWindowLongPtrW(h,DWLP_USER))->value=buf;
      SecureZeroMemory(buf,sizeof(buf));
    }
    EndDialog(h,LOWORD(wp));return TRUE;
  }
  return FALSE;
}
template<class T> bool password(T& output,int retries=0){
  struct alignas(4) {DLGTEMPLATE dlg;WORD menu,cls,title;} data{};
  data.dlg.style=WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_CENTER|DS_MODALFRAME;
  data.dlg.cx=200;data.dlg.cy=80;
  Password p{{},retries};
  if(DialogBoxIndirectParamW(GetModuleHandleW(nullptr),&data.dlg,GetActiveWindow(),prompt,(LPARAM)&p)!=IDOK)return false;
  output=p.value.c_str();
  SecureZeroMemory(p.value.data(),p.value.size()*sizeof(wchar_t));
  return true;
}
}
