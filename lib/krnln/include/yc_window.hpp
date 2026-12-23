#pragma once
#include <windows.h>
#include <commctrl.h>
#include <commdlg.h>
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
  EnumChildWindows(h,[](HWND w,LPARAM p) CALLBACK ->BOOL{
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
  int formId=0;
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
// Keep the native BUTTON for keyboard navigation, capture and BN_CLICKED.
struct GraphButton {
  HBITMAP images[4]{};
  Bytes raw[4];
  int transparent=-1;
  Bytes serialize()const{
    Bytes data(16,0);
    for(auto& image:raw){
      DWORD size=DWORD(image.size());
      auto pos=data.size();data.resize(pos+4);
      memcpy(data.data()+pos,&size,4);
      data.insert(data.end(),image.begin(),image.end());
    }
    return data;
  }
  bool hover=false;
  ~GraphButton(){for(auto image:images)if(image)DeleteObject(image);}
  static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
    auto self=reinterpret_cast<GraphButton*>(data);
    if(msg==WM_NCDESTROY){RemoveWindowSubclass(h,proc,id);RemovePropW(h,L"ycGraphButton");delete self;}
    else if(msg==WM_MOUSEMOVE&&!self->hover){
      TRACKMOUSEEVENT event{sizeof event,TME_LEAVE,h,0};
      self->hover=TrackMouseEvent(&event)!=FALSE;
      InvalidateRect(h,nullptr,FALSE);
    }else if(msg==WM_MOUSELEAVE){self->hover=false;InvalidateRect(h,nullptr,FALSE);}
    else if(msg==WM_PAINT||msg==WM_PRINTCLIENT){
      PAINTSTRUCT ps{};
      HDC dc=msg==WM_PAINT?BeginPaint(h,&ps):reinterpret_cast<HDC>(w);
      auto state=SendMessageW(h,BM_GETSTATE,0,0);
      int i=!IsWindowEnabled(h)?3:(state&BST_PUSHED)?1:self->hover?2:0;
      auto bmp=self->images[i]?self->images[i]:self->images[0];
      RECT area{};GetClientRect(h,&area);
      BITMAP info{};GetObjectW(bmp,sizeof info,&info);
      HDC src=CreateCompatibleDC(dc);
      auto old=SelectObject(src,bmp);
      if(self->transparent!=-1)TransparentBlt(dc,0,0,area.right,area.bottom,src,0,0,info.bmWidth,info.bmHeight,self->transparent);
      else StretchBlt(dc,0,0,area.right,area.bottom,src,0,0,info.bmWidth,info.bmHeight,SRCCOPY);
      SelectObject(src,old);DeleteDC(src);
      if(msg==WM_PAINT)EndPaint(h,&ps);
      return 0;
    }
    return DefSubclassProc(h,msg,w,l);
  }
  static void attach(HWND h,const Bytes& data){
    if(!h||data.size()<20)return;
    Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
    if(Gdiplus::GdiplusStartup(&token,&options,nullptr)!=Gdiplus::Ok)return;
    auto self=new GraphButton;
    size_t pos=16;
    for(auto& image:self->images){
      if(data.size()-pos<4)break;
      DWORD length;memcpy(&length,data.data()+pos,4);pos+=4;
      if(length>data.size()-pos)break;
      if(!length)continue;
      self->raw[&image-self->images].assign(data.data()+pos,data.data()+pos+length);
      auto input=SHCreateMemStream(data.data()+pos,length);pos+=length;
      if(!input)continue;
      {
        Gdiplus::Bitmap bitmap(input);
        if(bitmap.GetLastStatus()==Gdiplus::Ok&&bitmap.GetWidth()<=4096&&bitmap.GetHeight()<=4096)
          bitmap.GetHBITMAP(Gdiplus::Color(255,255,255),&image);
      }
      input->Release();
    }
    Gdiplus::GdiplusShutdown(token);
    if(self->images[0]&&GetPropW(h,L"ycGraphButton")){
      auto old=(GraphButton*)GetPropW(h,L"ycGraphButton");
      std::swap(old->images,self->images);std::swap(old->raw,self->raw);delete self;InvalidateRect(h,nullptr,FALSE);return;
    }
    if(!self->images[0]||!SetWindowSubclass(h,proc,1,(DWORD_PTR)self))delete self;
    else {SetPropW(h,L"ycGraphButton",self);InvalidateRect(h,nullptr,FALSE);}
  }
};

struct CommonDialog {
  HWND owner=nullptr;
  int type=0,index=0,color=0,size=0;
  bool create=false,exists=true,overwrite=true,pathExists=true,keepDir=false;
  bool bold=false,italic=false,strike=false,underline=false;
  std::wstring title,file,filter,directory,extension,face;
  bool open(){
    if(type==2){
      LOGFONTW font{};
      lstrcpynW(font.lfFaceName,face.c_str(),LF_FACESIZE);
      HDC dc=GetDC(owner);
      font.lfHeight=-MulDiv(size,GetDeviceCaps(dc,LOGPIXELSY),72);
      ReleaseDC(owner,dc);
      font.lfWeight=bold?FW_BOLD:FW_NORMAL;
      font.lfItalic=italic;font.lfStrikeOut=strike;font.lfUnderline=underline;
      CHOOSEFONTW f{sizeof f};
      f.hwndOwner=owner;f.lpLogFont=&font;f.rgbColors=color;
      f.Flags=CF_SCREENFONTS|CF_EFFECTS|CF_INITTOLOGFONTSTRUCT;
      if(!ChooseFontW(&f))return false;
      face=font.lfFaceName;size=f.iPointSize/10;color=f.rgbColors;
      bold=font.lfWeight>=FW_BOLD;italic=font.lfItalic;strike=font.lfStrikeOut;underline=font.lfUnderline;
      return true;
    }
    if(type!=0&&type!=1)return false;
    std::vector<wchar_t> path(32768);
    lstrcpynW(path.data(),file.c_str(),int(path.size()));
    std::wstring pairs=filter;
    for(auto& c:pairs)if(c==L'|')c=0;
    pairs.push_back(0);
    OPENFILENAMEW ofn{sizeof ofn};
    ofn.hwndOwner=owner;ofn.lpstrFile=path.data();ofn.nMaxFile=DWORD(path.size());
    ofn.lpstrTitle=title.empty()?nullptr:title.c_str();
    ofn.lpstrFilter=filter.empty()?nullptr:pairs.c_str();
    ofn.lpstrInitialDir=directory.empty()?nullptr:directory.c_str();
    ofn.lpstrDefExt=extension.empty()?nullptr:extension.c_str();
    ofn.nFilterIndex=index>0?index:1;
    ofn.Flags=OFN_EXPLORER|OFN_HIDEREADONLY|(keepDir?OFN_NOCHANGEDIR:0)|(pathExists?OFN_PATHMUSTEXIST:0)
      |(type==1?(overwrite?OFN_OVERWRITEPROMPT:0):((exists?OFN_FILEMUSTEXIST:0)|(create?OFN_CREATEPROMPT:0)));
    if(!(type==1?GetSaveFileNameW(&ofn):GetOpenFileNameW(&ofn)))return false;
    file=path.data();index=ofn.nFilterIndex;return true;
  }
};

// Native drawing and notifications for imported shape, hyperlink and color controls.
struct Decoration {
  enum Kind { Shape=1, Link, Color };
  int kind, background=-16777216, shape=0, style=1, width=1, stroke=0, fill=-16777216;
  bool hover=false,visited=false;
  int visitedColor=0x800080,hoverColor=0xff;
  std::wstring address;
  static Decoration* find(HWND h){return (Decoration*)GetPropW(h,L"yc.decoration");}
  void paint(HWND h,HDC dc){
    RECT r{};GetClientRect(h,&r);
    auto bg=CreateSolidBrush(background==-16777216?GetSysColor(COLOR_BTNFACE):COLORREF(background));
    FillRect(dc,&r,bg);DeleteObject(bg);
    if(kind==Link){
      auto title=Unit{h}.title();
      SetBkMode(dc,TRANSPARENT);
      SetTextColor(dc,hover?hoverColor:visited?visitedColor:stroke);
      auto font=(HFONT)SendMessageW(h,WM_GETFONT,0,0);
      auto old=font?SelectObject(dc,font):nullptr;
      DrawTextW(dc,title.c_str(),-1,&r,DT_LEFT|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX);
      if(old)SelectObject(dc,old);
      return;
    }
    if(kind==Color){
      DrawEdge(dc,&r,EDGE_RAISED,BF_RECT|BF_ADJUST);
      auto color=CreateSolidBrush(COLORREF(fill));
      FillRect(dc,&r,color);DeleteObject(color);
      return;
    }
    auto pen=CreatePen(style>0&&style<=5?style-1:PS_NULL,width>0&&width<1024?width:1,stroke);
    auto brush=fill==-16777216?(HBRUSH)GetStockObject(NULL_BRUSH):CreateSolidBrush(fill);
    auto oldPen=SelectObject(dc,pen),oldBrush=SelectObject(dc,brush);
    int w=r.right,b=r.bottom;
    if(shape==1||shape==3||shape==5)w=b=w<b?w:b;
    switch(shape){
      case 2:case 3:Ellipse(dc,0,0,w,b);break;
      case 4:case 5:RoundRect(dc,0,0,w,b,16,16);break;
      case 6:MoveToEx(dc,0,b/2,nullptr);LineTo(dc,w,b/2);break;
      case 7:MoveToEx(dc,w/2,0,nullptr);LineTo(dc,w/2,b);break;
      default:Rectangle(dc,0,0,w,b);
    }
    SelectObject(dc,oldPen);SelectObject(dc,oldBrush);
    DeleteObject(pen);if(fill!=-16777216)DeleteObject(brush);
  }
  static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr){
    auto d=(Decoration*)ptr;
    if(msg==WM_NCDESTROY){
      RemovePropW(h,L"yc.decoration");RemoveWindowSubclass(h,proc,id);delete d;
      return DefSubclassProc(h,msg,w,l);
    }
    if(msg==WM_PAINT){
      PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);d->paint(h,dc);EndPaint(h,&ps);return 0;
    }
    if(msg==WM_PRINTCLIENT){d->paint(h,(HDC)w);return 0;}
    if(d->kind==Shape&&msg==WM_NCHITTEST)return HTTRANSPARENT;
    if(d->kind==Link){
      if(msg==WM_SETCURSOR){SetCursor(LoadCursorW(nullptr,MAKEINTRESOURCEW(32649)));return TRUE;}
      if(msg==WM_MOUSEMOVE&&!d->hover){
        TRACKMOUSEEVENT e{sizeof e,TME_LEAVE,h,0};d->hover=TrackMouseEvent(&e)!=FALSE;
        InvalidateRect(h,nullptr,FALSE);
      }else if(msg==WM_MOUSELEAVE){d->hover=false;InvalidateRect(h,nullptr,FALSE);}
    }
    if((msg==WM_LBUTTONUP||msg==BM_CLICK||(msg==WM_KEYUP&&w==VK_SPACE))&&d->kind!=Shape){
      if(d->kind==Color){
        static thread_local COLORREF custom[16]{};
        CHOOSECOLORW cc{sizeof cc};cc.hwndOwner=GetParent(h);cc.rgbResult=d->fill;
        cc.lpCustColors=custom;cc.Flags=CC_FULLOPEN|CC_RGBINIT;
        if(ChooseColorW(&cc)&&find(h)==d&&cc.rgbResult!=COLORREF(d->fill)){
          d->fill=cc.rgbResult;InvalidateRect(h,nullptr,FALSE);
          SendMessageW(GetParent(h),WM_COMMAND,MAKEWPARAM(GetDlgCtrlID(h),1),(LPARAM)h);
        }
      }else{
        auto url=d->address;
        if(url.rfind(L"https://",0)==0||url.rfind(L"http://",0)==0||url.rfind(L"mailto:",0)==0){
          d->visited=true;InvalidateRect(h,nullptr,FALSE);
          ShellExecuteW(h,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL);
        }
      }
      return 0;
    }
    return DefSubclassProc(h,msg,w,l);
  }
  static void attach(HWND h,Decoration* d){
    if(!h||!SetPropW(h,L"yc.decoration",d)||!SetWindowSubclass(h,proc,1,(DWORD_PTR)d)){
      if(h)RemovePropW(h,L"yc.decoration");delete d;return;
    }
    InvalidateRect(h,nullptr,FALSE);
  }
};

struct Clock {
  std::wstring note;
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
  bool sorted=false;
  int selected=-1;
  void sortItems(bool enabled){
    if(sorted==enabled)return;
    sorted=enabled;
    if(!enabled)return;
    const int current=selection(),count=size();
    std::vector<std::pair<std::wstring,int>> old;
    for(int i=0;i<count;++i)old.emplace_back(text(i),window?int(SendMessageW(window,combo?CB_GETITEMDATA:LB_GETITEMDATA,i,0)):items[i].second);
    clear();
    int next=-1;
    for(int i=0;i<count;++i){
      int pos=add(old[i].first,old[i].second);
      if(current==i)next=pos;
      else if(pos>=0&&pos<=next)++next;
    }
    select(next);
  }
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
    if(sorted){
      int lo=0,hi=size();
      while(lo<hi){
        int mid=lo+(hi-lo)/2;
        if(CompareStringW(LOCALE_USER_DEFAULT,NORM_IGNORECASE,this->text(mid).c_str(),-1,text.c_str(),-1)==CSTR_GREATER_THAN)hi=mid;
        else lo=mid+1;
      }
      if(!window){
        items.emplace(items.begin()+lo,text,data);
        if(selected>=lo)++selected;
        return lo;
      }
      int index=int(SendMessageW(window,combo?CB_INSERTSTRING:LB_INSERTSTRING,lo,(LPARAM)text.c_str()));
      if(index>=0)SendMessageW(window,combo?CB_SETITEMDATA:LB_SETITEMDATA,index,data);
      return index;
    }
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
struct Password{std::wstring value;int retries;std::wstring label,title;int mode=4;};
inline INT_PTR CALLBACK prompt(HWND h,UINT msg,WPARAM wp,LPARAM lp){
  if(msg==WM_INITDIALOG){
    auto p=(Password*)lp;
    SetWindowLongPtrW(h,DWLP_USER,lp);
    SetWindowTextW(h,p->retries>=0?L"数据库密码":p->title.c_str());
    auto add=[&](const wchar_t* cls,const wchar_t* title,int style,int x,int y,int w,int id){
      HWND item=CreateWindowExW(0,cls,title,WS_CHILD|WS_VISIBLE|style,x,y,w,26,h,(HMENU)(INT_PTR)id,GetModuleHandleW(nullptr),nullptr);
      SendMessageW(item,WM_SETFONT,(WPARAM)GetStockObject(DEFAULT_GUI_FONT),TRUE);
      return item;
    };
    auto label=L"输入密码，剩余 "+std::to_wstring(3-p->retries)+L" 次机会";
    if(p->retries<0)label=p->label;
    add(L"STATIC",label.c_str(),0,12,10,270,0);
    auto input=add(L"EDIT",p->value.c_str(),WS_TABSTOP|WS_BORDER|(p->mode==4?ES_PASSWORD:0)|ES_AUTOHSCROLL,12,38,260,10);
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
inline bool inputBox(Password& p,HWND owner){
  struct alignas(4) {DLGTEMPLATE dlg;WORD menu,cls,title;} data{};
  data.dlg.style=WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_CENTER|DS_MODALFRAME;
  data.dlg.cx=200;data.dlg.cy=80;
  return DialogBoxIndirectParamW(GetModuleHandleW(nullptr),&data.dlg,owner,prompt,(LPARAM)&p)==IDOK;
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
