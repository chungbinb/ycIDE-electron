// Bind only concrete Windows exports with a checked scalar or buffer ABI.
// Array layouts, reference arguments and variable tails need explicit adapters.
import fs from 'node:fs'
export function coreAdapter() {
  const load = name => JSON.parse(fs.readFileSync('lib/krnln/krnln.' + name + '.json','utf8'))
  const source = fs.readFileSync('lib/krnln/impl/windows.cpp','utf8')
  const signatures = new Map([...source.matchAll(/^extern "C" ([\w *]+?) (krnln_\w+)\(([^()]*?)\)\s*\{/gm)].map(m => [m[2],m]))
  const methods = [], properties=[]
  let code = `#define NOMINMAX
#include <winsock2.h>
#include "../scripts/native/bridge.hpp"
#include "../lib/krnln/impl/windows.cpp"
#include "../scripts/native/krnln-text.hpp"
#include "../lib/krnln/impl/core-session.hpp"
static thread_local std::vector<yc_core::Scan> scans;

static std::unordered_map<int,std::vector<unsigned char>> loadedPictures;
#include "../lib/krnln/include/yc_krnln.hpp"
#include "../lib/krnln/include/yc_canvas.hpp"
#include "../scripts/native/project-template.hpp"
#include "../scripts/native/spec-commands.hpp"
#include "../scripts/native/local-system-property.hpp"
#include <tlhelp32.h>
using namespace ycbridge;
#include "../scripts/native/ec-system.hpp"
#include "../scripts/native/ec-dialog.hpp"
#include "../scripts/native/ec-volume.hpp"
#include "../scripts/native/ec-database.hpp"
#include "../scripts/native/ec-shell.hpp"
#include "../scripts/native/ec-registry.hpp"
#include "../scripts/native/ec-resource-text.hpp"
#include "../scripts/native/ec-files.hpp"
#include "../scripts/native/ec-enumerate.hpp"
#include "../scripts/native/ec-local-info.hpp"
#include "../scripts/native/ec-local-adapters.hpp"
#include "../scripts/native/ec-process-stats.hpp"
#include "../scripts/native/ec-local-app.hpp"
#include "../scripts/native/ec-console.hpp"
#include "../scripts/native/ec-app-user.hpp"
#include "../scripts/native/ec-own-file.hpp"
#include "../scripts/native/ec-format.hpp"
#include "../scripts/native/ec-rar.hpp"
#include "../scripts/native/ec-transfers.hpp"
#include "../scripts/native/ec-controls.hpp"
#include "../scripts/native/ec-tabs.hpp"
#include "../scripts/native/ec-tree.hpp"
#include "../scripts/native/ec-list-view.hpp"
#include "../scripts/native/ec-list-style.hpp"
#include "../scripts/native/ec-edit.hpp"
#include "../scripts/native/ec-accessible.hpp"
#include "../scripts/native/ec-local-html.hpp"
#include "../scripts/native/ec-bitmap.hpp"
#include "../scripts/native/ec-stream.hpp"
#include "../scripts/native/ec-image.hpp"
#include "../scripts/native/ec-client-image.hpp"
#include "../scripts/native/ec-property-store.hpp"
#include "../scripts/native/ec-extra.hpp"
#include "../scripts/native/ec-windows.hpp"
#include "../scripts/native/ec-taskbar.hpp"
#include "../scripts/native/ec-local-window.hpp"
#include "../scripts/native/ec-local-drop.hpp"
#include "../scripts/native/ec-edit-menu.hpp"
#include "../scripts/native/ec-clipboard.hpp"
#include "../scripts/native/ec-events.hpp"
#include "../scripts/native/ec-storage.hpp"
#include "../scripts/native/ec-http.hpp"
#include "../scripts/native/ec-ntp.hpp"
#include "../scripts/native/ec-sapi.hpp"
#include "../scripts/native/ec-jobs.hpp"
#include "../scripts/native/ec-buffers.hpp"
#include "../scripts/native/ec-com-refs.hpp"
#include "../scripts/native/ec-local-shell.hpp"
#include "../scripts/native/ec-jump-list.hpp"
#include "../scripts/native/ec-pe-names.hpp"
#include "../scripts/native/ec-data.hpp"
// Both emitters reserve columns and depth after the public Array prefix.
// Use this extension only for new record-member calls with dynamic arrays.
#pragma pack(push,4)
struct RecordMatrix { Array array; int cols,depth; };
#pragma pack(pop)
// Object columns must retain live references; serialising their addresses
// as bytes would expose stale pointers after the source row is released.
struct ObjectColumn {
  std::vector<void*> items;
  void (*release)(void*)=nullptr;
  static void* retain(void* p){
    if(!p||size(p)==0)return nullptr;
    if(size(p)!=-1)throw "invalid object column";
    InterlockedIncrement((LONG*)p-2);return p;
  }
  void copy(Array* a,Hooks* hooks){
    release=hooks->release;
    items.reserve(a->size);
    for(int i=0;i<a->size;++i)items.push_back(retain(((void**)a->data)[i]));
  }
  void restore(Array* a,Hooks* hooks){
    if(a->capacity<0||a->borrowed){
      if(a->size!=int(items.size()))throw "object array dimension mismatch";
    }else hooks->resize(a,int(items.size()),0,8);
    for(int i=0;i<a->size;++i){
      auto& dest=((void**)a->data)[i];
      auto p=retain(items[i]);hooks->release(dest);dest=p;
    }
  }
  ~ObjectColumn(){for(auto p:items)release(p);}
};
#include <shellapi.h>
#include <shlobj.h>
static thread_local std::map<int,std::vector<HWND>> ycMatches;
// Keep the original file numbers private to the compatibility process.
static std::map<int,int> ycEncryptedFiles;
static Word encryptedCall(Frame& f,int op,int first){
  std::vector<yc_core::Value> values;
  auto args=f.args;
  int end=first?1+int(f.raw(0)):args[0].reserved;
  if(end-first>256)return 0;
  for(int i=first;i<end;++i){
    if(i==first&&op!=566){values.emplace_back(ycEncryptedFiles.at(int(f.raw(i))));continue;}
    switch(args[i].tag){
      case 0:values.emplace_back();break;
      case 1:values.emplace_back(int(f.raw(i)));break;
      case 2:values.emplace_back(bool(f.raw(i)));break;
      case 3:values.emplace_back(wide((void*)f.raw(i)).c_str());break;
      case 4:values.emplace_back(bytes(f.raw(i)));break;
      case 7:values.emplace_back(f.number<double>(f.raw(i)));break;
      default:return 0;
    }
  }
  auto result=yc_core::call(op,values);
  if(op==566){
    if(!result.integer())return 0;
    int key=0x40000000;
    while(ycEncryptedFiles.count(key))++key;
    ycEncryptedFiles[key]=result.integer();return key;
  }
  if(op==158)ycEncryptedFiles.erase(int(f.raw(first)));
  if(op==165)return f.bin(result.data);
  if(op==167||op==169)return f.text(result.text());
  return result.integer();
}
// Only the live callback can resolve its LOGFONTA. No truncation of native pointers.
// Subclass only windows on the current GUI thread. The previous procedure
// is represented by a token. Forwarding preserves pointer-sized message data.
struct YcLocalWindow {
  HWND hwnd;UINT msg;WPARAM wp;LPARAM lp;
  static inline thread_local YcLocalWindow* active=nullptr;
  struct Timer { HWND owner; Word callback; };
  static inline thread_local std::map<std::pair<HWND,UINT_PTR>,Timer> timers;
  static LRESULT CALLBACK tick(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(m==WM_NCDESTROY){
      for(auto it=timers.begin();it!=timers.end();){
        if(it->first.first==h)it=timers.erase(it);else ++it;
      }
      RemoveWindowSubclass(h,tick,id);
    }else if(m==WM_TIMER&&!l){
      auto it=timers.find({h,w});
      if(it!=timers.end()){
        auto timer=it->second;
        if(local(timer.owner))
          reinterpret_cast<void(*)(HWND,int,int,int,int)>(timer.callback)(timer.owner,int(UINT_PTR(h)),WM_TIMER,int(w),GetMessageTime());
        else{KillTimer(h,w);timers.erase(it);}
        return 0;
      }
    }
    return DefSubclassProc(h,m,w,l);
  }
  static constexpr UINT_PTR id=0x59434c57;
  static bool local(HWND h){return h&&GetWindowThreadProcessId(h,nullptr)==GetCurrentThreadId();}
  static int token(HWND h){return int(UINT_PTR(h))^0x19434127;}
  static LRESULT CALLBACK dispatch(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR ref){
    if(m==WM_NCDESTROY){
      RemoveWindowSubclass(h,dispatch,id);
      RemovePropW(h,L"ycLocalOwner");
      return DefSubclassProc(h,m,w,l);
    }
    auto owner=(HWND)GetPropW(h,L"ycLocalOwner");
    if(!local(owner))return DefSubclassProc(h,m,w,l);
    YcLocalWindow current{h,m,w,l};
    auto prev=active;active=&current;
    auto result=reinterpret_cast<int(*)(HWND,int,int,int,int)>(ref)(owner,int(UINT_PTR(h)),int(m),int(w),int(l));
    active=prev;
    return result;
  }
};
struct YcFontVisit {
  Word callback;int data;HWND form;bool window;
  const LOGFONTA* font=nullptr;
  int token=0;
  static inline thread_local YcFontVisit* active=nullptr;
  static inline thread_local unsigned serial=0;
  static int CALLBACK visit(const LOGFONTA* font,const TEXTMETRICA*,DWORD type,LPARAM param){
    auto& ctx=*(YcFontVisit*)param;
    auto prev=active;
    active=&ctx;ctx.font=font;ctx.token=0x20000000|(++serial&0x0fffffff);
    int result=ctx.window?reinterpret_cast<int(*)(HWND,int,int,int,int)>(ctx.callback)(ctx.form,ctx.token,ctx.token+0x10000000,int(type),ctx.data):
      reinterpret_cast<int(*)(int,int,int,int)>(ctx.callback)(ctx.token,ctx.token+0x10000000,int(type),ctx.data);
    active=prev;return result;
  }
};
struct YcBrowseCallback {
  HWND owner;
  Word fn;
  int data;
  static int CALLBACK call(HWND h,UINT msg,LPARAM param,LPARAM ref){
    auto& ctx=*reinterpret_cast<YcBrowseCallback*>(ref);
    return ctx.owner ? reinterpret_cast<int(*)(HWND,int,int,int,int)>(ctx.fn)(ctx.owner,int((INT_PTR)h),msg,int(param),ctx.data)
                     : reinterpret_cast<int(*)(int,int,int,int)>(ctx.fn)(int((INT_PTR)h),msg,int(param),ctx.data);
  }
};
static thread_local HWND ycEventSource=nullptr;
static LRESULT CALLBACK ycDefaultKey(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR form){
  if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,ycDefaultKey,id);
  if((msg==WM_KEYDOWN||msg==WM_CHAR)&&w==VK_RETURN){
    auto button=(HWND)GetPropW((HWND)form,L"ycDefaultButton");
    if(IsWindow(button)&&IsWindowEnabled(button)&&IsWindowVisible(button)&&
       !(SendMessageW(h,WM_GETDLGCODE,0,0)&DLGC_WANTALLKEYS)){
      if(msg==WM_KEYDOWN)SendMessageW(button,BM_CLICK,0,0);
      return 0;
    }
  }
  return DefSubclassProc(h,msg,w,l);
}
static LRESULT CALLBACK ycEventRoute(HWND form,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
  if(msg==WM_NCDESTROY)RemoveWindowSubclass(form,ycEventRoute,id);
  const bool canvas=msg>=0x8152&&msg<=0x8154;
  if((msg==WM_COMMAND&&l)||canvas){
    auto src=canvas?GetDlgItem(form,LOWORD(w)):(HWND)l;
    auto dst=(HWND)GetPropW(src,L"ycRoute");
    if(dst&&IsWindow(dst)&&GetParent(dst)==form){
      auto prev=ycEventSource;
      ycEventSource=src;
      auto result=DefSubclassProc(form,msg,MAKEWPARAM(GetDlgCtrlID(dst),HIWORD(w)),canvas?l:(LPARAM)dst);
      ycEventSource=prev;
      return result;
    }
  }
  return DefSubclassProc(form,msg,w,l);
}
struct YcLockedItems {
  std::vector<int> rows;
  static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ref){
    auto state=(YcLockedItems*)ref;
    auto& rows=state->rows;
    if(msg==WM_NCDESTROY){
      RemovePropW(h,L"ycLockedItems");
      RemoveWindowSubclass(h,proc,id);
      delete state;
      return DefSubclassProc(h,msg,w,l);
    }
    if(msg==WM_LBUTTONDOWN||msg==WM_LBUTTONDBLCLK||msg==WM_MOUSEMOVE||msg==WM_KEYDOWN||msg==WM_CHAR){
      auto result=DefSubclassProc(h,msg,w,l);
      if(GetPropW(h,L"ycLockedItems")==state)
        for(int i=0;i<(int)rows.size();i++)if(rows[i]>=0&&SendMessageW(h,LB_GETSEL,i,0)!=rows[i])
          SendMessageW(h,LB_SETSEL,rows[i],i);
      return result;
    }
    auto result=DefSubclassProc(h,msg,w,l);
    if(GetPropW(h,L"ycLockedItems")!=state)return result;
    if(msg==LB_RESETCONTENT)rows.clear();
    if(msg==LB_DELETESTRING&&result!=LB_ERR&&w<rows.size())rows.erase(rows.begin()+w);
    if((msg==LB_INSERTSTRING||msg==LB_ADDSTRING)&&result>=0&&result<(int)rows.size())rows.insert(rows.begin()+result,-1);
    if(msg==LB_SETSEL&&result!=LB_ERR)
      for(int i=0;i<(int)rows.size();i++)if(rows[i]>=0&&(int(l)==i||int(l)==-1))rows[i]=!!w;
    return result;
  }
};
struct YcAppearance {
  bool customButton=false,hot=false;
  int buttonColors[6]={-1,-1,-1,-1,-1,-1};
  std::map<UINT_PTR,std::pair<SUBCLASSPROC,DWORD_PTR>> events;
  Text note,unitName,unitType;
  Bytes picture,cursorData,backgroundMusic;
  int playCount=0;
  HCURSOR cursor=nullptr,customCursor=nullptr;
  void setCursor(Bytes data){
    cursorData=std::move(data);
    if(customCursor){DestroyCursor(customCursor);customCursor=nullptr;}
    cursor=nullptr;
    if(cursorData.size()==4){
      DWORD n;memcpy(&n,cursorData.data(),4);
      const int ids[]={0,32512,32515,32513,32641,32642,32643,32646,32644,32645,32516,32514,32648,32650,32649,32651};
      if(n>0 && n<sizeof(ids)/sizeof(*ids))cursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(ids[n]));
    }else if(cursorData.size()>=22 && cursorData[2]==2){
      DWORD pos,len;memcpy(&pos,cursorData.data()+18,4);memcpy(&len,cursorData.data()+14,4);
      if(pos<22||pos>cursorData.size()||len>cursorData.size()-pos||len>16777216)return;
      Bytes icon(cursorData.begin()+10,cursorData.begin()+14);
      icon.insert(icon.end(),cursorData.begin()+pos,cursorData.begin()+pos+len);
      cursor=customCursor=(HCURSOR)CreateIconFromResourceEx(icon.data(),DWORD(icon.size()),FALSE,0x30000,0,0,LR_DEFAULTCOLOR);
    }
  }
  bool backdrop=false;
  int backdropMode=0;
  int bg=-1,fg=-1,inputMode=0,gradient=0,colors[3]={0xffffff,0xcccccc,0};
  HBITMAP image=nullptr;
  HFONT font=nullptr;
  HBRUSH brush=nullptr;
  ~YcAppearance(){if(customCursor)DestroyCursor(customCursor);if(font)DeleteObject(font);if(image)DeleteObject(image);if(brush)DeleteObject(brush);}
  static LRESULT CALLBACK cleanup(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR p){
    auto self=(YcAppearance*)p;
    if(m==WM_NCHITTEST&&GetPropW(h,L"ycDragClient")){
      auto hit=DefSubclassProc(h,m,w,l);return hit==HTCLIENT?HTCAPTION:hit;
    }
    if(m==WM_KEYDOWN&&w==VK_ESCAPE){
      auto parent=GetAncestor(h,GA_ROOT);
      if(GetPropW(parent,L"ycCloseOnEscape")){PostMessageW(parent,WM_CLOSE,0,0);return 0;}
    }
    if(self->customButton){
      if(m==WM_MOUSEMOVE&&!self->hot){
        TRACKMOUSEEVENT track{sizeof(track),TME_LEAVE,h,0};
        self->hot=TrackMouseEvent(&track);InvalidateRect(h,nullptr,FALSE);
      }
      if(m==WM_MOUSELEAVE){self->hot=false;InvalidateRect(h,nullptr,FALSE);}
      if(m==WM_PAINT&&self->picture.empty()){
        PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);RECT rect{};GetClientRect(h,&rect);
        int state=self->hot?2:GetFocus()==h?4:0;
        auto color=[&](int k,int sys){
          int n=self->buttonColors[state+k];
          if(n<0)n=self->buttonColors[k];
          return n<0?GetSysColor(sys):COLORREF(n);
        };
        auto bg=CreateSolidBrush(color(0,COLOR_BTNFACE));FillRect(dc,&rect,bg);DeleteObject(bg);
        bool down=SendMessageW(h,BM_GETSTATE,0,0)&BST_PUSHED;
        DrawEdge(dc,&rect,down?EDGE_SUNKEN:EDGE_RAISED,BF_RECT|BF_ADJUST);
        Text label(GetWindowTextLengthW(h)+1,0);GetWindowTextW(h,label.data(),int(label.size()));
        auto font=(HFONT)SendMessageW(h,WM_GETFONT,0,0);
        auto prev=font?SelectObject(dc,font):nullptr;
        SetBkMode(dc,TRANSPARENT);SetTextColor(dc,IsWindowEnabled(h)?color(1,COLOR_BTNTEXT):GetSysColor(COLOR_GRAYTEXT));
        DrawTextW(dc,label.c_str(),-1,&rect,DT_CENTER|DT_VCENTER|DT_SINGLELINE);
        if(prev)SelectObject(dc,prev);if(GetFocus()==h)DrawFocusRect(dc,&rect);
        EndPaint(h,&ps);return 0;
      }
    }
    if(m==WM_SETCURSOR&&LOWORD(l)==HTCLIENT&&self->cursor){SetCursor(self->cursor);return TRUE;}
    if(m==WM_PAINT && self->gradient>0 && self->gradient<=8 && self->picture.empty()){
      PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);RECT r{};GetClientRect(h,&r);
      Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
      if(Gdiplus::GdiplusStartup(&token,&options,nullptr)==Gdiplus::Ok){
        {
          Gdiplus::Graphics g(dc);
          Gdiplus::Color c[3];for(int i=0;i<3;i++)c[i].SetFromCOLORREF(self->colors[i]);
          int dir=self->gradient-1;if(dir>=4)std::swap(c[0],c[2]);
          Gdiplus::LinearGradientMode modes[]={Gdiplus::LinearGradientModeVertical,Gdiplus::LinearGradientModeHorizontal,Gdiplus::LinearGradientModeForwardDiagonal,Gdiplus::LinearGradientModeBackwardDiagonal};
          Gdiplus::Rect rect(0,0,r.right,r.bottom);
          Gdiplus::LinearGradientBrush b(rect,c[0],c[2],modes[dir%4]);
          float stops[]={0,0.5f,1};b.SetInterpolationColors(c,stops,3);g.FillRectangle(&b,rect);
        }
        Gdiplus::GdiplusShutdown(token);
      }
      SendMessageW(h,WM_PRINTCLIENT,(WPARAM)dc,PRF_CLIENT);
      EndPaint(h,&ps);return 0;
    }
    if((m==WM_ERASEBKGND||m==WM_PAINT)&&self->backdrop&&!self->picture.empty()){
      wchar_t cls[32]{};GetClassNameW(h,cls,32);
      bool label=!_wcsicmp(cls,L"STATIC");
      if(m==WM_PAINT&&!label)return DefSubclassProc(h,m,w,l);
      if(m==WM_ERASEBKGND&&label)return 1;
      PAINTSTRUCT ps{};RECT rect{};GetClientRect(h,&rect);
      if(label){w=(WPARAM)BeginPaint(h,&ps);FillRect((HDC)w,&rect,GetSysColorBrush(COLOR_BTNFACE));}
      auto result=label?0:DefSubclassProc(h,m,w,l);
      Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
      if(Gdiplus::GdiplusStartup(&token,&options,nullptr)==Gdiplus::Ok){
        if(auto input=yc_window::stream(self->picture)){
          {Gdiplus::Bitmap image(input);Gdiplus::Graphics graphics((HDC)w);int iw=image.GetWidth(),ih=image.GetHeight();
            if(self->backdropMode==2)graphics.DrawImage(&image,0,0,int(rect.right),int(rect.bottom));
            else if(self->backdropMode==1&&iw>0&&ih>0){
              Gdiplus::TextureBrush brush(&image);graphics.FillRectangle(&brush,0,0,int(rect.right),int(rect.bottom));
            }else graphics.DrawImage(&image,0,0,iw,ih);
          }
          input->Release();
        }
        Gdiplus::GdiplusShutdown(token);
      }
      if(label){
        std::vector<wchar_t> caption(GetWindowTextLengthW(h)+1);
        GetWindowTextW(h,caption.data(),int(caption.size()));
        auto dc=(HDC)w;int saved=SaveDC(dc);
        SendMessageW(GetParent(h),WM_CTLCOLORSTATIC,w,(LPARAM)h);
        SelectObject(dc,(HFONT)SendMessageW(h,WM_GETFONT,0,0));SetBkMode(dc,TRANSPARENT);
        DrawTextW(dc,caption.data(),-1,&rect,DT_WORDBREAK|DT_NOPREFIX);
        RestoreDC(dc,saved);EndPaint(h,&ps);
      }
      return result;
    }
    if(m==WM_NCDESTROY){
      RemoveWindowSubclass(h,cleanup,id);RemovePropW(h,L"ycAppearance");delete (YcAppearance*)p;
    }
    return DefSubclassProc(h,m,w,l);
  }
  static LRESULT CALLBACK color(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(m==WM_NCDESTROY)RemoveWindowSubclass(h,color,id);
    auto result=DefSubclassProc(h,m,w,l);
    if(m>=WM_CTLCOLOREDIT&&m<=WM_CTLCOLORSTATIC){
      auto p=(YcAppearance*)GetPropW((HWND)l,L"ycAppearance");
      if(p){
        if(p->gradient){SetBkMode((HDC)w,TRANSPARENT);return (LRESULT)GetStockObject(NULL_BRUSH);}
        if(p->fg!=-1)SetTextColor((HDC)w,p->fg);
        if(p->brush){SetBkColor((HDC)w,p->bg);return (LRESULT)p->brush;}
      }
    }
    return result;
  }
  static YcAppearance& get(HWND h){
    if(auto p=GetPropW(h,L"ycAppearance"))return *(YcAppearance*)p;
    auto p=new YcAppearance();
    if(!SetPropW(h,L"ycAppearance",p)||!SetWindowSubclass(h,cleanup,1,(DWORD_PTR)p)){
      RemovePropW(h,L"ycAppearance");delete p;throw "invalid control";
    }
    if(GetParent(h))SetWindowSubclass(GetParent(h),color,1,0);
    return *p;
  }
};
struct YcMenuState {
  struct Item {
    HMENU parent,sub;int pos;
    UINT command=0,route=0;
    HMENU parked=nullptr;
  };
  static inline thread_local int active=0;
  void visible(HWND h,int id,bool show){
    auto it=items.find(id);if(it==items.end())return;
    auto& item=it->second;
    if(item.sub || show==!item.parked)return;
    if(!show){
      item.parked=CreatePopupMenu();if(!item.parked)return;
    }
    HMENU src=show?item.parked:item.parent,dst=show?item.parent:item.parked;
    int pos=show?0:item.pos;
    MENUITEMINFOW info{sizeof(info)};
    info.fMask=MIIM_FTYPE|MIIM_ID|MIIM_STATE|MIIM_STRING|MIIM_BITMAP|MIIM_DATA;
    GetMenuItemInfoW(src,pos,TRUE,&info);
    Text label(info.cch+1,0);info.dwTypeData=label.data();info.cch++;
    if(!GetMenuItemInfoW(src,pos,TRUE,&info)||!InsertMenuItemW(dst,show?item.pos:0,TRUE,&info)){
      if(!show){DestroyMenu(item.parked);item.parked=nullptr;}return;
    }
    RemoveMenu(src,pos,MF_BYPOSITION);
    if(show){DestroyMenu(item.parked);item.parked=nullptr;}
    for(auto& [other,x]:items)if(other>id&&x.parent==item.parent)x.pos+=show?1:-1;
    DrawMenuBar(h);
  }
  std::map<int,Item> items;
  struct Skin {
    int mark=0;
    COLORREF text=GetSysColor(COLOR_MENUTEXT),hot=GetSysColor(COLOR_HIGHLIGHT),
      separator=GetSysColor(COLOR_3DSHADOW),disabled=GetSysColor(COLOR_GRAYTEXT),
      border=GetSysColor(COLOR_HIGHLIGHT),bar1=GetSysColor(COLOR_HIGHLIGHT),bar2=GetSysColor(COLOR_HIGHLIGHT);
    HFONT font=nullptr;
    HIMAGELIST images=nullptr;
    std::map<int,int> icons;
    std::map<HMENU,std::pair<Bytes,bool>> bands;
    COLORREF bg=GetSysColor(COLOR_MENU),from=RGB(235,241,252),to=RGB(185,205,235);
    void(*hover)(HWND,int)=nullptr;
    void(*close)(HWND)=nullptr;
    ~Skin(){if(font)DeleteObject(font);if(images)ImageList_Destroy(images);}
    static HIMAGELIST decode(const Bytes& data){
      size_t off=data.size()>=10&&!memcmp(data.data(),"MITL",4)?8:0;
      if(data.size()<off+2||memcmp(data.data()+off,"IL",2))return nullptr;
      auto stream=SHCreateMemStream(data.data()+off,UINT(data.size()-off));
      if(!stream)return nullptr;
      auto result=ImageList_Read(stream);stream->Release();return result;
    }
  };
  std::unique_ptr<Skin> skin;
  Skin& customize(HWND h){
    if(!skin)skin=std::make_unique<Skin>();
    for(auto& [key,item]:items){
      if(item.parked)continue;
      MENUITEMINFOW m{sizeof(m)};m.fMask=MIIM_FTYPE|MIIM_DATA;
      if(!GetMenuItemInfoW(item.parent,item.pos,TRUE,&m))continue;
      m.fType|=MFT_OWNERDRAW;m.dwItemData=key;
      SetMenuItemInfoW(item.parent,item.pos,TRUE,&m);
    }
    return *skin;
  }
  bool paint(HWND h,int id,DRAWITEMSTRUCT* draw,MEASUREITEMSTRUCT* measure){
    auto it=items.find(id);if(it==items.end())return false;
    auto& item=it->second;
    wchar_t title[512]{};
    GetMenuStringW(item.parent,item.pos,title,512,MF_BYPOSITION);
    HDC dc=draw?draw->hDC:GetDC(h);
    int saved=SaveDC(dc);SelectObject(dc,skin->font?skin->font:GetStockObject(DEFAULT_GUI_FONT));
    bool bar=item.parent==GetMenu(h);
    bool separator=(GetMenuState(item.parent,item.pos,MF_BYPOSITION)&MF_SEPARATOR)!=0;
    if(measure){
      SIZE size{};GetTextExtentPoint32W(dc,title,lstrlenW(title),&size);
      measure->itemWidth=size.cx+(bar?12:60);measure->itemHeight=separator?7:std::max(24L,size.cy+8);
    }else{
      auto r=draw->rcItem;
      bool selected=draw->itemState&ODS_SELECTED;
      auto bg=selected?skin->hot:skin->bg;
      SetDCBrushColor(dc,bg);FillRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));
      RECT band=r;band.right=band.left+26;
      if(separator){
        r.top=(r.top+r.bottom)/2;r.bottom=r.top+1;
        SetDCBrushColor(dc,skin->separator);FillRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));
        RestoreDC(dc,saved);return true;
      }
      if(selected){
        if(bar){
          Gdiplus::Graphics g(dc);Gdiplus::Color a,b;a.SetFromCOLORREF(skin->bar1);b.SetFromCOLORREF(skin->bar2);
          Gdiplus::LinearGradientBrush brush(Gdiplus::Point(0,r.top),Gdiplus::Point(0,r.bottom),a,b);
          g.FillRectangle(&brush,int(r.left),int(r.top),int(r.right-r.left),int(r.bottom-r.top));
        }
        SetDCBrushColor(dc,skin->border);FrameRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));
      }else if(!bar){
        Gdiplus::Graphics g(dc);Gdiplus::Color a,b;a.SetFromCOLORREF(skin->from);b.SetFromCOLORREF(skin->to);
        Gdiplus::LinearGradientBrush brush(Gdiplus::Point(0,0),Gdiplus::Point(26,0),a,b);
        g.FillRectangle(&brush,int(band.left),int(band.top),26,int(band.bottom-band.top));
        auto found=skin->bands.find(item.parent);
        if(found!=skin->bands.end()){
          auto& [pic,fit]=found->second;
          if(auto stream=yc_window::stream(pic)){
            {Gdiplus::Bitmap bmp(stream);RECT last{};
             GetMenuItemRect(nullptr,item.parent,GetMenuItemCount(item.parent)-1,&last);
             RECT first{};GetMenuItemRect(nullptr,item.parent,0,&first);
             g.SetClip(Gdiplus::Rect(int(band.left),int(band.top),26,int(band.bottom-band.top)));
             g.DrawImage(&bmp,int(band.left),0,fit?26:int(bmp.GetWidth()),fit?int(last.bottom-first.top):int(bmp.GetHeight()));}
            stream->Release();
          }
        }
      }
      auto icon=skin->icons.find(id);
      if(skin->images&&icon!=skin->icons.end()&&icon->second>=0)ImageList_Draw(skin->images,icon->second,dc,r.left+4,r.top+3,ILD_TRANSPARENT);
      else if(draw->itemState&ODS_CHECKED)DrawFrameControl(dc,&band,DFC_MENU,DFCS_MENUCHECK);
      r.left+=bar?6:31;SetBkMode(dc,TRANSPARENT);
      SetTextColor(dc,draw->itemState&ODS_DISABLED?skin->disabled:selected?GetSysColor(COLOR_HIGHLIGHTTEXT):skin->text);
      DrawTextW(dc,title,-1,&r,DT_SINGLELINE|DT_VCENTER|DT_EXPANDTABS);
    }
    RestoreDC(dc,saved);if(!draw)ReleaseDC(h,dc);return true;
  }
  std::vector<HMENU> detached;
  NOTIFYICONDATAW tray{};
  void(*callback)(HWND,int)=nullptr;
  void removeIcon(){
    if(tray.hIcon){Shell_NotifyIconW(NIM_DELETE,&tray);DestroyIcon(tray.hIcon);tray.hIcon=nullptr;}
  }
  ~YcMenuState(){removeIcon();for(auto& kv:items)if(kv.second.parked)DestroyMenu(kv.second.parked);for(auto h:detached)DestroyMenu(h);}
  static LRESULT CALLBACK dispatch(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr){
    auto self=(YcMenuState*)ptr;
    if(self->skin){
      if(msg==WM_MEASUREITEM&&!w&&l){
        auto m=(MEASUREITEMSTRUCT*)l;
        if(m->CtlType==ODT_MENU&&self->paint(h,int(m->itemData),nullptr,m))return TRUE;
      }
      if(msg==WM_DRAWITEM&&!w&&l){
        auto d=(DRAWITEMSTRUCT*)l;
        if(d->CtlType==ODT_MENU&&self->paint(h,int(d->itemData),d,nullptr))return TRUE;
      }
      if(msg==WM_MENUSELECT&&self->skin->hover&&l){
        for(auto& [key,item]:self->items)if(item.parent==(HMENU)l&&
          ((HIWORD(w)&MF_POPUP)?item.pos==LOWORD(w):item.command==LOWORD(w))){
          self->skin->hover(h,key);break;
        }
      }
      if(msg==WM_EXITMENULOOP&&self->skin->close)self->skin->close(h);
    }
    if(msg==WM_COMMAND&&!l&&LOWORD(w)){
      for(auto& [key,item]:self->items)if(item.command==LOWORD(w)){
        int prev=active;active=key;
        auto result=DefSubclassProc(h,msg,item.route?MAKEWPARAM(item.route,HIWORD(w)):w,l);
        active=prev;return result;
      }
    }
    if(msg==WM_APP+0x18a&&self->callback){
      int op=l==WM_LBUTTONUP?1:l==WM_LBUTTONDBLCLK?2:l==WM_RBUTTONUP?3:l==WM_RBUTTONDBLCLK?4:0;
      if(op)self->callback(h,op);
      return 0;
    }
    if(msg==WM_NCDESTROY){RemoveWindowSubclass(h,dispatch,id);RemovePropW(h,L"ycMenuState");delete self;}
    return DefSubclassProc(h,msg,w,l);
  }
  static YcMenuState& get(HWND h){
    if(auto ptr=GetPropW(h,L"ycMenuState"))return *(YcMenuState*)ptr;
    auto state=new YcMenuState();
    if(!SetPropW(h,L"ycMenuState",state)||!SetWindowSubclass(h,dispatch,1,(DWORD_PTR)state)){RemovePropW(h,L"ycMenuState");delete state;throw "menu window unavailable";}
    return *state;
  }
};
struct FilePicker {
  HWND h=nullptr;
  int kind=0;
  Text root,pattern=L"*.*";
  Text item(int i) const {
    auto len=SendMessageW(h,kind==0?CB_GETLBTEXTLEN:LB_GETTEXTLEN,i,0);
    if(len<0)return {};
    Text s(len+1,0);
    SendMessageW(h,kind==0?CB_GETLBTEXT:LB_GETTEXT,i,(LPARAM)s.data());
    s.resize(len);return s;
  }
  Text selected() const {
    if(kind==0)return item(int(SendMessageW(h,CB_GETCURSEL,0,0)));
    if(kind==1){
      auto sub=item(int(SendMessageW(h,LB_GETCURSEL,0,0)));
      if(sub.empty())return root;
      wchar_t full[32768]{};
      auto n=GetFullPathNameW((root+L"\\\\"+sub).c_str(),32768,full,nullptr);
      return n&&n<32768?Text(full):root;
    }
    Text result;
    int n=int(SendMessageW(h,LB_GETCOUNT,0,0));
    for(int i=0;i<n;i++)if(SendMessageW(h,LB_GETSEL,i,0)>0){
      if(!result.empty())result+=L";";
      result+=item(i);
    }
    return result;
  }
  void refresh(){
    if(kind==0){
      DWORD mask=GetLogicalDrives();
      for(int i=0;i<26;i++)if(mask&(1u<<i)){
        wchar_t letter[]={wchar_t('A'+i),0};
        SendMessageW(h,CB_ADDSTRING,0,(LPARAM)letter);
      }
      SendMessageW(h,CB_SELECTSTRING,-1,(LPARAM)root.substr(0,1).c_str());
      return;
    }
    SendMessageW(h,LB_RESETCONTENT,0,0);
    if(root.size()==2&&root.back()==':')root+=L"\\\\";
    if(root.empty())return;
    auto filter=kind==1||pattern.empty()?Text(L"*.*"):pattern;
    size_t start=0;
    while(start<filter.size()){
      auto end=filter.find(';',start);
      WIN32_FIND_DATAW fd{};
      auto search=FindFirstFileW((root+L"\\\\"+filter.substr(start,end-start)).c_str(),&fd);
      if(search!=INVALID_HANDLE_VALUE){
        do{
          if(((fd.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)==(kind==1)&&wcscmp(fd.cFileName,L"."))
            SendMessageW(h,LB_ADDSTRING,0,(LPARAM)fd.cFileName);
        }while(FindNextFileW(search,&fd));
        FindClose(search);
      }
      if(end==Text::npos)break;
      start=end+1;
    }
  }
};

static std::string stringArg(Frame& f,int i) {
  auto p=(const char*)f.raw(i);
  return p?std::string(p,ycbridge::size(p)):std::string();
}
static thread_local std::shared_ptr<yc_automation::Channel::State> channelSource;
static void channelHooks(Frame& f,yc_automation::Channel& channel,int start){
  if(channel.state->cloned)return;
  std::weak_ptr<yc_automation::Channel::State> weak=channel.state;
  Word window=f.raw(start);
  auto callback=[&](int i)->std::function<void()>{
    auto fn=f.raw(start+i);
    if(!fn)return {};
    return [window,fn,weak](){
      auto state=weak.lock();
      if(!state||(window&&!IsWindow((HWND)window)))return;
      struct Restore{
        decltype(channelSource) previous=channelSource;
        ~Restore(){channelSource=previous;}
      } restore;
      channelSource=state;
      if(window)reinterpret_cast<void(*)(Word)>(fn)(window);
      else reinterpret_cast<void(*)()>(fn)();
    };
  };
  channel.state->onData=callback(1);channel.state->onEnter=callback(2);channel.state->onLeave=callback(3);
}
extern "C" __declspec(dllexport) Word yc_invoke(int op,Arg* args,Hooks* hooks) noexcept {
 // The native compiler marks calls from imported CP936 source files.
 const bool legacyText = (op & 0x10000) != 0;
 op &= ~0x10000;
 try { Frame f{args,hooks};switch(op){
`
  properties.push({owner:'端口',name:'事件字符',type:'文本型',read:10231,write:10232})
  methods.push({owner:'选择列表框',name:'取焦点项目',op:10085,params:[],ret:'整数型'},
    {owner:'列表框',name:'取焦点项目',op:10230,params:[],ret:'整数型'})
  methods.push({owner:'列表框',name:'选择',op:10325,params:[['文本型',0,0,0]],ret:'整数型'})
  code+=`case 10325:{
      auto h=f.object<yc_window::ListBox>(0).window;
      auto prefix=wide((void*)f.raw(2));
      return SendMessageW(h,LB_SELECTSTRING,-1,(LPARAM)prefix.c_str());
    }
    case 10230:return SendMessageW(f.object<yc_window::ListBox>(0).window,LB_GETCARETINDEX,0,0);
    case 10231:return f.text(f.object<yc_automation::Serial>(0).eventChar);
    case 10232:f.object<yc_automation::Serial>(0).eventChar=wide((void*)f.raw(1));return 0;
    `
  methods.push({op:10295,name:'快照',owner:'',params:Array.from({length:3},()=>['整数型',1,0,0]),ret:'字节集',array:false,table:false})
  properties.push({owner:'外部数据提供者',name:'连接文本',type:'文本型',read:10820,write:10821},
    {owner:'外部数据提供者',name:'查询SQL',type:'文本型',read:10822,write:10823})
  code+=`case 10820:case 10821:case 10822:case 10823:{
    auto& grid=f.object<yc_automation::Grid>(0);
    auto& value=op<10822?grid.connectionText:grid.querySQL;
    if(!(op&1))return f.text(value);
    value=wide((void*)f.raw(1));
    return grid.loadExternal();}
  case 10824:{
    auto dispatch=(IDispatch*)(intptr_t)f.number<long long>(f.raw(0));
    yc_automation::Value obj;
    if(dispatch){dispatch->AddRef();obj.v.vt=VT_DISPATCH;obj.v.pdispVal=dispatch;}
    return f.box(obj);}
  `
  properties.push({owner:'数据库提供者',name:'数据库密码',type:'文本型',read:10348,write:10349})
  properties.push({owner:'数据库提供者',name:'数据库文件名',type:'文本型',read:10345,write:10346})
  for(const [index,name] of ['表格线颜色','背景颜色','允许选择块','显示标尺','显示空表格线','禁止调整行高','禁止调整列宽','允许粘贴扩展'].entries()){
    const read=10400+2*index,write=read+1
    properties.push({owner:'表格',name,type:index<2?'整数型':'逻辑型',read,write})
    code+='case '+read+':case '+write+':{auto& t=f.object<yc_automation::Table>(0).active();auto& v=t.options['+index+'];if(op=='+write+'){v=int(f.raw(1));if(t.viewHandle)InvalidateRect(t.viewHandle,nullptr,TRUE);}return v;}\n'
  }
  properties.push({owner:'表格',name:'缩放比',type:'整数型',read:10343,write:10344})
  properties.push({owner:'通用提供者',name:'初始行数',type:'整数型',read:10335,write:10336},
    {owner:'通用提供者',name:'初始列数',type:'整数型',read:10337,write:10338},
    {owner:'数据源',name:'数据提供者',type:'文本型',read:10339,write:10342})
  code+=`case 10335:case 10336:case 10337:case 10338:{
    auto& s=*f.object<yc_automation::Grid>(0).state;
    if(op==10335)return s.rows();
    if(op==10337)return s.cols();
    int n=int(f.raw(1));
    if(n>0)s.reset(op==10336?n:s.rows(),op==10338?n:s.cols());
    return 0;}
  case 10345:return f.text(f.object<yc_automation::Grid>(0).state->database);
  case 10348:return f.text(f.object<yc_automation::Grid>(0).password);
  case 10346:case 10349:{
    auto& grid=f.object<yc_automation::Grid>(0);
    auto& s=*grid.state;
    if(op==10346)s.database=wide((void*)f.raw(1));
    else grid.password=wide((void*)f.raw(1));
    s.names.clear();s.reset(1,1);
    auto name=s.database;
    if(name.empty())return 0;
    using namespace yc_core;
    auto last=call(343,{});
    Value alias(L"ycide_read_grid");
    if(!call(340,{Value(name.c_str()),alias,true,{},{},grid.password.empty()?Value{}:Value(grid.password.c_str()),{}}).integer())return 0;
    struct CloseGrid {
      Value alias,last;
      ~CloseGrid(){try{call(344,{alias});if(!last.data.empty())call(342,{last});}catch(...){}}
    } close{alias,last};
    int rows=call(348,{}).integer(),cols=call(350,{}).integer();
    if(!s.reset(std::max(1,rows),cols))return 0;
    s.names.clear();s.database=name;
    s.names=fieldNames(name,cols);
    if(rows>0)call(400,{});
    for(int r=1;r<=rows;r++){
      for(int j=1;j<=cols;j++){
        auto v=call(392,{j});auto& cell=s.cell(r,j);
        if(v.type==0x80000005)cell.data=std::move(v.data);
        else if(v.type==0x80000004)cell.text=v.text();
        else if(v.type==0x80000003||v.type==0x80000601)cell.text=std::to_wstring(v.date());
        else cell.text=std::to_wstring(v.integer());
      }
      if(r<rows&&!call(402,{1}).integer())break;
    }
    return 1;}
  case 10347:{
    auto& s=*f.object<yc_automation::Grid>(0).state;
    auto name=wide((void*)f.raw(1));
    auto it=std::find(s.names.begin(),s.names.end(),name);
    if(it==s.names.end()||!s.has(s.row,int(it-s.names.begin())+1))return 0;
    auto& cell=s.cell(s.row,int(it-s.names.begin())+1);
    auto h=(HWND)f.raw(3);
    switch(f.raw(2)){
      case 0:f.object<yc_window::Canvas>(3).setPicture(cell.data);break;
      case 1:SetWindowTextW(h,cell.text.c_str());break;
      case 2:SendMessageW(h,BM_SETCHECK,_wtoi(cell.text.c_str())!=0,0);break;
      case 3:{SYSTEMTIME st{};if(VariantTimeToSystemTime(wcstod(cell.text.c_str(),nullptr),&st))SendMessageW(h,DTM_SETSYSTEMTIME,GDT_VALID,(LPARAM)&st);break;}
    }
    return 1;}
  case 10342:{
    auto& grid=f.object<yc_automation::Grid>(0);
    auto name=wide((void*)f.raw(1));
    for(int i=0;i<int(f.raw(2));i++)if(name.empty()||name==wide((void*)f.raw(3+2*i))){
      auto next=name.empty()?yc_automation::Grid{}:f.object<yc_automation::Grid>(4+2*i);
      next.provider=name;
      auto views=grid.state->views;
      grid=next;
      auto& bindings=yc_automation::Table::bindings();
      for(auto h:views)if(auto it=bindings.find(h);it!=bindings.end())it->second->bind(h,grid);
      return 1;
    }
    return 0;}
  case 10343:case 10344:{
    auto& table=f.object<yc_automation::Table>(0);
    if(op==10344){
      *table.zoom=std::clamp(int(f.raw(1)),20,1000);
      for(auto h:table.数据源.state->views)InvalidateRect(h,nullptr,TRUE);
    }
    return *table.zoom;}
  case 10341:{
    uintptr_t callbacks[6]{};
    for(int i=0;i<6;i++)if(f.has(3+i))callbacks[i]=f.raw(3+i);
    return yc_automation::attachSheet(f.object<yc_automation::Table>(0),(HWND)f.raw(1),(HWND)f.raw(2),callbacks);}
  case 10481:{
    yc_automation::Navigator nav;
    nav.grid=f.object<yc_automation::Grid>(0);nav.form=(HWND)f.raw(2);
    for(int i=0;i<3;i++)nav.callbacks[i]=f.raw(i+3);
    nav.grid.state->readOnly=nav.readOnly=f.raw(6)!=0;
    nav.allowAdd=f.raw(7)!=0;nav.allowDelete=f.raw(8)!=0;
    return nav.attach((HWND)f.raw(1));}
  case 10482:{
    auto& port=f.object<yc_automation::Serial>(0);
    port.device->owner=(HWND)f.raw(1);port.device->signal=f.raw(2);port.device->data=f.raw(3);
    port.流控制方案=int(f.raw(4));port.Rts流控制=int(f.raw(5));port.Dtr流控制=int(f.raw(6));
    return f.raw(7)?port.call(442,{}).truth():true;}
  case 10339:return f.text(f.object<yc_automation::Grid>(0).provider);
  case 10334:{
    auto proc=[](HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR cb) CALLBACK ->LRESULT{
      if(m==WM_NOTIFY&&l){
        auto note=(NMUPDOWN*)l;
        if(note->hdr.hwndFrom==(HWND)id&&note->hdr.code==UDN_DELTAPOS){
          ((void(*)(HWND,int))cb)(h,-note->iDelta);
          return TRUE;
        }
      }
      return DefSubclassProc(h,m,w,l);
    };
    return SetWindowSubclass((HWND)f.raw(0),proc,f.raw(1),f.raw(2));}
  case 10395:{
    auto x=(Array*)f.raw(1),y=(Array*)f.raw(2);int n=int(f.raw(3));
    if(!x||!y||n<=0||n>x->size||n>y->size)return 0;
    std::vector<POINT> points(n);
    for(int i=0;i<n;++i)points[i]={((int*)x->data)[i],((int*)y->data)[i]};
    auto dc=(HDC)(INT_PTR)int(f.raw(0));
    return f.raw(4)?PolyBezier(dc,points.data(),n):Polygon(dc,points.data(),n);}
  case 10392:case 10333:{
    auto parent=(HWND)(INT_PTR)int(f.raw(0));
    if(!YcLocalWindow::local(parent))return 0;
    struct Context { HWND form;Word handler;int value;bool simple; } ctx{(HWND)f.raw(1),f.raw(2),op==10392?0:int(f.raw(3)),op==10392};
    return EnumChildWindows(parent,[](HWND child,LPARAM data) CALLBACK ->BOOL{
      auto& c=*(Context*)data;
      if(!YcLocalWindow::local(c.form))return FALSE;
      if(!YcLocalWindow::local(child))return TRUE;
      if(c.simple){reinterpret_cast<void(*)(HWND,int)>(c.handler)(c.form,int(UINT_PTR(child)));return TRUE;}
      return reinterpret_cast<int(*)(HWND,int,int)>(c.handler)(c.form,int(UINT_PTR(child)),c.value)!=0;
    },LPARAM(&ctx));}
  case 10332:{
    // Only the live GUI callback owns this payload. WM_MOVING and WM_SIZING
    // carry a RECT, even when an old declaration describes a MINMAXINFO.
    auto a=YcLocalWindow::active;
    if(!a||!a->lp||int(a->lp)!=int(f.raw(0)))return 0;
    size_t n=a->msg==WM_GETMINMAXINFO?sizeof(MINMAXINFO):
      a->msg==WM_MOVING||a->msg==WM_SIZING?sizeof(RECT):0;
    if(!n)return 0;
    auto tib=reinterpret_cast<NT_TIB*>(NtCurrentTeb());
    if(UINT_PTR(a->lp)<UINT_PTR(tib->StackLimit)||UINT_PTR(a->lp)>UINT_PTR(tib->StackBase)-n)return 0;
    int fields[10]{};
    if(f.raw(1)){
      for(int i=0;i<10;i++)fields[i]=*(int*)f.raw(i+2);
      memcpy((void*)a->lp,fields,n);
    }else{
      memcpy(fields,(void*)a->lp,n);
      for(int i=0;i<10;i++)*(int*)f.raw(i+2)=fields[i];
    }
    return 1;}
  case 10331:{
    using W=YcLocalWindow;
    auto h=(HWND)(INT_PTR)int(f.raw(0)),owner=(HWND)f.raw(3);
    if(!W::local(h)||!W::local(owner)||!f.raw(4)||!SetWindowSubclass(h,W::tick,W::id,0))return 0;
    auto id=UINT_PTR(int(f.raw(1)));auto result=SetTimer(h,id,UINT(f.raw(2)),nullptr);
    if(result)W::timers[{h,id}]={owner,f.raw(4)};
    return result;}
  case 10327:case 10328:case 10329:{
    using W=YcLocalWindow;
    auto h=(HWND)(INT_PTR)int(f.raw(0));
    if(!W::local(h))return 0;
    if(op==10328){
      auto owner=(HWND)f.raw(1);
      if(!W::local(owner)||!f.raw(2)||!SetPropW(h,L"ycLocalOwner",owner))return 0;
      if(!SetWindowSubclass(h,W::dispatch,W::id,f.raw(2))){RemovePropW(h,L"ycLocalOwner");return 0;}
    }else if(op==10329){
      if(int(f.raw(1))!=W::token(h))return 0;
      RemoveWindowSubclass(h,W::dispatch,W::id);RemovePropW(h,L"ycLocalOwner");
    }
    return W::token(h);}
  case 10330:{
    auto a=YcLocalWindow::active;
    if(!a||int(f.raw(0))!=YcLocalWindow::token(a->hwnd)||int(f.raw(1))!=int(UINT_PTR(a->hwnd))||
       UINT(f.raw(2))!=a->msg||int(f.raw(3))!=int(a->wp)||int(f.raw(4))!=int(a->lp))return 0;
    return DefSubclassProc(a->hwnd,a->msg,a->wp,a->lp);}
  case 10307:{
    YcFontVisit ctx{f.raw(2),int(f.raw(3)),(HWND)f.raw(4),!!f.raw(5)};
    auto dc=f.raw(1)?GetDC((HWND)f.raw(0)):(HDC)f.raw(0);
    if(!dc)return 0;
    int result=EnumFontsA(dc,nullptr,YcFontVisit::visit,LPARAM(&ctx));
    if(f.raw(1))ReleaseDC((HWND)f.raw(0),dc);
    return result;
  }
  case 10308:{
    auto ctx=YcFontVisit::active;
    auto array=(Array*)f.raw(14);
    if(!ctx||int(f.raw(0))!=ctx->token||!array||array->size!=LF_FACESIZE)return 0;
    auto p=(const unsigned char*)ctx->font;
    for(int i=0;i<5;i++){int v;memcpy(&v,p+i*4,4);f.out(i+1,v);}
    for(int i=0;i<8;i++)f.out(6+i,int(p[20+i]));
    for(int i=0;i<LF_FACESIZE;i++)((int*)array->data)[i]=p[28+i];
    return ctx->token;
  }
  case 10306:{
    SHELLEXECUTEINFOW info{sizeof(info)};
    info.fMask=ULONG(f.raw(0));
    if(f.raw(7)||f.raw(9)||f.raw(11)||(info.fMask&(SEE_MASK_NOCLOSEPROCESS|0x10 /* legacy SEE_MASK_ICON */|SEE_MASK_HMONITOR)))return 0;
    auto strArg=[&](int i,Text& out){
      if(args[i].tag==3)out=wide((void*)f.raw(i));
      else if(args[i].tag==4){
        auto p=(const unsigned char*)f.raw(i);
        int n=size(p);
        if(n<0 || n%2)return false;
        out.resize(n/2);
        for(int j=0;j<n/2;++j)out[j]=wchar_t(p[j*2]|(p[j*2+1]<<8));
        if(n && !WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,out.data(),n/2,nullptr,0,nullptr,nullptr))return false;
      }else return false;
      while(!out.empty()&&!out.back())out.pop_back();
      return out.find(wchar_t(0))==Text::npos;
    };
    Text verb,path,params,dir,cls;
    if(!strArg(2,verb)||!strArg(3,path)||path.empty()||!strArg(4,params)||!strArg(5,dir)||!strArg(8,cls))return 0;
    info.hwnd=(HWND)f.raw(1);info.lpVerb=verb.empty()?nullptr:verb.c_str();
    info.lpFile=path.c_str();info.lpParameters=params.empty()?nullptr:params.c_str();
    info.lpDirectory=dir.empty()?nullptr:dir.c_str();info.nShow=int(f.raw(6));
    info.lpClass=cls.empty()?nullptr:cls.c_str();info.dwHotKey=DWORD(f.raw(10));
    return ShellExecuteExW(&info)!=FALSE;
  }
  case 10295:{
    HWND h=(HWND)f.raw(0);
    RECT rect{};
    if(h&&!GetWindowRect(h,&rect))return 0;
    int w=h?rect.right-rect.left:GetSystemMetrics(SM_CXSCREEN);
    int ht=h?rect.bottom-rect.top:GetSystemMetrics(SM_CYSCREEN);
    auto scale=[](int n,int arg)->long long{
      return arg>=0?(arg?arg:n):n*(arg>-10?10LL:-static_cast<long long>(arg))/100;
    };
    auto width=scale(w,int(f.raw(1))),height=scale(ht,int(f.raw(2)));
    if(width<1||height<1||width>32768||height>32768||width*height>67108864)return 0;
    BITMAPINFO info{};auto& b=info.bmiHeader;b.biSize=sizeof(b);
    b.biWidth=LONG(width);b.biHeight=LONG(height);b.biPlanes=1;b.biBitCount=32;b.biSizeImage=DWORD(width*height*4);
    BITMAPFILEHEADER file{};file.bfType=0x4d42;file.bfOffBits=sizeof(file)+sizeof(b);file.bfSize=file.bfOffBits+b.biSizeImage;
    std::vector<unsigned char> image(file.bfSize);
    auto src=GetWindowDC(h);if(!src)return 0;
    auto dc=CreateCompatibleDC(src);void* pixels=nullptr;
    auto bitmap=CreateDIBSection(src,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    bool ok=false;
    if(dc&&bitmap){
      auto old=SelectObject(dc,bitmap);
      SetStretchBltMode(dc,HALFTONE);SetBrushOrgEx(dc,0,0,nullptr);
      ok=StretchBlt(dc,0,0,int(width),int(height),src,0,0,w,ht,SRCCOPY)!=FALSE;
      if(ok){
        GdiFlush();memcpy(image.data(),&file,sizeof(file));memcpy(image.data()+sizeof(file),&b,sizeof(b));
        memcpy(image.data()+file.bfOffBits,pixels,b.biSizeImage);
      }
      SelectObject(dc,old);
    }
    if(bitmap)DeleteObject(bitmap);if(dc)DeleteDC(dc);ReleaseDC(h,src);
    return ok?f.pack(image):0;
  }\n`
  code+=`case 10294:if(IsDebuggerPresent())DebugBreak();return 0;
  case 10293:{
    auto a=(Array*)f.raw(0);int kind=int(f.raw(1));
    Text text=L"{";
    for(int i=0;i<a->size;i++){
      if(i)text+=L", ";
      if(kind<=2){
        int n=((int*)a->data)[i];
        text+=kind==1?std::to_wstring(n):(n?L"真":L"假");
      }else{
        auto value=((Word*)a->data)[i];
        if(kind==3)text+=wide((void*)value);
        else if(kind==4){
          text+=L"{";
          bool first=true;
          for(auto b:bytes(value)){if(!first)text+=L", ";first=false;text+=std::to_wstring(unsigned(b));}
          text+=L"}";
        }else if(kind==6)text+=std::to_wstring(f.number<long long>(value));
        else text+=std::to_wstring(f.number<double>(value));
      }
    }
    return f.text(text+L"}");
  }
  case 10292:{
    float value=args[0].tag==3?krnln_ToFloat(stringArg(f,0).c_str()):
      args[0].tag==7?float(f.number<double>(f.raw(0))):
      args[0].tag==6?float(f.number<long long>(f.raw(0))):float(int(f.raw(0)));
    return f.numeric(double(value));
  }
  case 10289:return f.box(yc_window::Unit{(HWND)f.raw(0),0,int(f.raw(1))});
  case 10290:return f.raw(0)?f.object<yc_window::Unit>(0).formId:0;
  case 10291:if(f.raw(0))f.object<yc_window::Unit>(0).h=(HWND)f.raw(1);return 0;
  case 10283:return (Word)f.object<yc_window::Unit>(0).h;
  case 10280:{
    HWND h=(HWND)f.raw(0);
    if(!IsWindow(h))return 0;
    if(IsIconic(h))ShowWindow(h,SW_RESTORE);
    return SetForegroundWindow(h);
  }
  case 10233:return IsWindow((HWND)f.raw(0));
    case 10234:{HWND h=(HWND)f.raw(0);HMENU menu=GetMenu(h);if(f.raw(1))menu=GetSubMenu(menu,int(f.raw(1))-1);
      if(!menu)return 0;bool ok=DeleteMenu(menu,int(f.raw(2)),MF_BYPOSITION);DrawMenuBar(h);return ok;}`
  const custom = {
    InBin: 'return yc_text::findBytes(f,false,false);',
    InBinRev: 'return yc_text::findBytes(f,true,legacyText);',
    StrComp: 'return yc_text::compare(f);',
    pstr: 'return f.text(fromUtf8(krnln_pstr(f.number<long long>(f.raw(0)))));',
    p2int: 'return Word(krnln_p2int(f.number<long long>(f.raw(0))));',
    InsText:`Bytes data;for(int i=2;i<=int(f.raw(0));i++){auto s=wideToUtf8(f.any<yc_automation::Value>(i).text().c_str());data.insert(data.end(),s.begin(),s.end());}return krnln_InsBin(int(f.raw(1)),&data);`,
    InsBin:`Bytes data;for(int i=2;i<=int(f.raw(0));i++){auto part=bytes(f.raw(i));data.insert(data.end(),part.begin(),part.end());}return krnln_InsBin((int)f.raw(1),&data);`,
    CompPY:'return ycComparePinyin(wide((void*)f.raw(0)),wide((void*)f.raw(1)),!!f.raw(2),!!f.raw(3),0);',
    CompPYCode:'return ycComparePinyin(wide((void*)f.raw(0)),wide((void*)f.raw(1)),!!f.raw(2),false,f.has(3)?int(f.raw(3)):3);',
    beep:'krnln_beep();return 0;',
    LoadPic:`auto b=args[0].tag==4?bytes(f.raw(0)):takeBytes(krnln_ReadFile(stringArg(f,0).c_str()));
      if(!yc_window::Canvas::pictureOp(b,nullptr,0))return 0;
      int id=nextImageHandleId()++;loadedPictures[id]=std::move(b);
      if(args[0].tag==3)imageHandleTable()[id]=stringArg(f,0);
      return id;`,
    UnloadPic:'loadedPictures.erase(int(f.raw(0)));krnln_UnloadPic(int(f.raw(0)));return 0;',
    SetWaitCursor:'krnln_SetWaitCursor();return 0;',
    RestroeCursor:'krnln_RestroeCursor();return 0;',
    ToByte:'return (unsigned char)int(f.any<yc_automation::Value>(0).number());',
    ToShort:'return (short)int(f.any<yc_automation::Value>(0).number());',
    feof:'return krnln_feof(int(f.raw(0)),int(f.raw(1)));',
    ReplaceText:'return f.text(fromUtf8(krnln_ReplaceText(stringArg(f,0).c_str(),int(f.raw(1)),int(f.raw(2)),stringArg(f,3).c_str())));',
    IsDebugVer:'return 0;', // Native build currently only produces release executables.
    ToTime:`if(args[0].tag==3)return f.numeric(krnln_ToTime(stringArg(f,0).c_str()));
      if(args[0].tag==7)return f.numeric(f.number<double>(f.raw(0)));
      return f.numeric(double(f.any<yc_automation::Value>(0).number()));`,
    CryptOpen:'return encryptedCall(f,566,0);',
    InsLine:`Text s;for(int i=2;i<=int(f.raw(0));i++)s+=f.any<yc_automation::Value>(i).text();
      return krnln_InsLine(int(f.raw(1)),wideToUtf8(s.c_str()).c_str());`,
    WriteBin:`for(int i=2;i<=int(f.raw(0));i++){auto b=bytes(f.raw(i));if(!krnln_WriteBin(int(f.raw(1)),&b))return 0;}return 1;`,
    WriteText:`for(int i=2;i<=int(f.raw(0));i++){auto s=f.any<yc_automation::Value>(i).text();if(!krnln_WriteText(int(f.raw(1)),wideToUtf8(s.c_str()).c_str()))return 0;}return 1;`,
    WriteLine:`Text s;for(int i=2;i<=int(f.raw(0));i++)s+=f.any<yc_automation::Value>(i).text();
      return krnln_WriteLine(int(f.raw(1)),wideToUtf8(s.c_str()).c_str());`,
    write:`auto fp=getFileById(int(f.raw(1)));if(!fp)return 0;
      auto put=[&](const void* data,size_t size){return !size||std::fwrite(data,1,size,fp)==size;};
      for(int i=2;i<=int(f.raw(0));i++){
        switch(args[i].tag){
          case 1:case 2:{int n=int(f.raw(i));if(!put(&n,4))return 0;break;}
          case -1:case -2:case -3:{
            auto a=(Array*)f.raw(i);if(!a||a->size<0)return 0;
            if(args[i].tag==-3){
              for(int j=0;j<a->size;j++){
                auto s=wideToUtf8(wide(((void**)a->data)[j]).c_str());
                if(!put(s.c_str(),s.size()+1))return 0;
              }
            }else if(!put(a->data,size_t(a->size)*4))return 0;
            break;
          }
          case 3:{auto s=stringArg(f,i);if(!put(s.c_str(),s.size()+1))return 0;break;}
          case 4:{auto b=bytes(f.raw(i));int n=int(b.size());if(!put(&n,4)||!put(b.data(),n))return 0;break;}
          case 6:case 7:{auto n=f.number<long long>(f.raw(i));if(!put(&n,8))return 0;break;}
          default:return 0;
        }
      }return 1;`,
    ...Object.fromEntries(['band','bor','bxor'].map(key=>[key,
      'int value=int(f.raw(1));for(int i=2;i<=int(f.raw(0));++i)value=krnln_'+key+'(value,int(f.raw(i)));return value;'])),
    val:`switch(args[0].tag){
      case 3:return f.numeric(yc_core::numeric(wide((void*)f.raw(0))));
      case 6:return f.numeric(double(f.number<long long>(f.raw(0))));
      case 7:return f.numeric(f.number<double>(f.raw(0)));
      default:return f.numeric(double(f.any<yc_automation::Value>(0).number()));
    }`,
    randomize:'krnln_randomize(int(f.raw(0)));return 0;',
    rnd:'return krnln_rnd(int(f.raw(0)),f.has(1)?int(f.raw(1)):INT_MAX);',
    MsgBox:`auto msg=args[0].tag==3?wide((void*)f.raw(0)):f.any<yc_automation::Value>(0).text();
      auto title=f.has(2)?wide((void*)f.raw(2)):L"信息";
      HWND parent=nullptr;
      if(args[3].tag==8||args[3].tag==1)parent=(HWND)f.raw(3);
      return yc_ec_dialog::messageBox(parent,msg.c_str(),title.c_str(),UINT(f.raw(1)))-1;`,
    SaveRegItem: `auto path=stringArg(f,1); int root=int(f.raw(0));
      if(args[2].tag==3){auto text=stringArg(f,2);return krnln_SaveRegItem(root,path.c_str(),7,text.c_str());}
      if(args[2].tag==4){auto data=bytes(f.raw(2));return krnln_SaveRegItem(root,path.c_str(),8,&data);}
      if(args[2].tag!=1)return 0;
      int num=int(f.raw(2));return krnln_SaveRegItem(root,path.c_str(),1,&num);`,
    PlayMusic: `if(args[0].tag==4){auto data=bytes(f.raw(0));return krnln_PlayMusic(nullptr,&data,int(f.raw(1)));}
      return args[0].tag==3 && krnln_PlayMusic(stringArg(f,0).c_str(),nullptr,int(f.raw(1)));`,
    SyncPlayMP3: `if(f.has(2))throw "MP3 feedback requires a window";
      krnln_SyncPlayMP3(stringArg(f,0).c_str(),f.has(1)?int(f.raw(1)):0,nullptr,nullptr);return 0;`,
    PlayMP3: `int n=int(f.raw(0));std::vector<std::string> files;std::vector<const char*> names;
      for(int i=2;i<=n;i++)files.push_back(stringArg(f,i));
      for(auto& s:files)names.push_back(s.c_str());
      krnln_PlayMP3(f.has(1)?int(f.raw(1)):1,int(names.size()),names.data());return 0;`,
    PlayMID: `int n=int(f.raw(0));std::vector<MusicTrack> tracks;
      for(int i=3;i<=n;i++){if(args[i].tag==4){auto data=bytes(f.raw(i));tracks.push_back(makeTrack(nullptr,&data));}
      else if(args[i].tag==3)tracks.push_back(makeTrack(stringArg(f,i).c_str(),nullptr));}
      music().play(std::move(tracks),f.has(1)?int(f.raw(1)):1,int(f.raw(2)));return 0;`,
  }
  const valid = {'文本型':['const char*'],'字节集':['const void*'],'逻辑型':['int','bool'],'整数型':['int'],'字节型':['int'],'短整数型':['int'],'长整数型':['long long'],'小数型':['double','float'],'双精度小数型':['double'],'日期时间型':['double']}
  for(const owner of ['客户','数据报'])properties.push({owner,name:'标记',type:'文本型',read:11993,write:11994})
  code+=`case 12001:{
      BITMAP bitmap{};
      int requested=int(f.raw(1));
      if(requested<24||GetObjectW((HBITMAP)(INT_PTR)(int)f.raw(0),sizeof bitmap,&bitmap)!=sizeof bitmap)return 0;
      f.out(2,int(bitmap.bmType));f.out(3,int(bitmap.bmWidth));f.out(4,int(bitmap.bmHeight));
      f.out(5,int(bitmap.bmWidthBytes));f.out(6,int(bitmap.bmPlanes));f.out(7,int(bitmap.bmBitsPixel));
      // The imported x86 BITMAP field cannot contain a 64-bit pointer.
      if(sizeof(void*)==4)f.out(8,int(INT_PTR(bitmap.bmBits)));
      return 24;
    }
    case 12033:return yc_bitmap::open(int(f.raw(0)),bytes(f.raw(1)));
    case 12034:return yc_bitmap::call(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)));
    case 12035:return f.bin(yc_bitmap::save(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4))));
    case 12036:return f.text(yc_ec::formatNumber(wide((void*)f.raw(0)),int(f.raw(1))));
    case 12037:return IsProcessorFeaturePresent(DWORD(f.raw(0)))!=FALSE;
    case 12038:return f.numeric((long long)GetTickCount64());
    case 12039:return f.numeric(yc_ec::bootDate());
    case 12040:return yc_ec::winVersion(2);
    case 12041:return f.bin(yc_ec::mime(bytes(f.raw(0))));
    case 12042:return f.bin(yc_ec::driveLabel(bytes(f.raw(0))));
    case 12069:return yc_controls::send(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),wide((void*)f.raw(3)));
    case 12070:return f.text(yc_controls::item(int(f.raw(0)),int(f.raw(1)),f.raw(2)!=0));
    case 12100:return yc_list_view::operation(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)));
    case 12101:return f.text(yc_list_view::title(int(f.raw(0)),f.raw(1)!=0,int(f.raw(2)),int(f.raw(3)),int(f.raw(4))));
    case 12102:return yc_list_view::setTitle(int(f.raw(0)),f.raw(1)!=0,int(f.raw(2)),int(f.raw(3)),wide((void*)f.raw(4)));
    case 12103:return yc_list_view::insert(int(f.raw(0)),int(f.raw(1)),wide((void*)f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)));
    case 12104:return yc_list_view::insertColumn(int(f.raw(0)),int(f.raw(1)),wide((void*)f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),f.raw(6)!=0);
    case 12105:return yc_list_view::find(int(f.raw(0)),int(f.raw(1)),wide((void*)f.raw(2)),f.raw(3)!=0,f.raw(4)!=0,f.raw(5)!=0,int(f.raw(6)));
    case 12106:return f.bin(yc_list_view::position(int(f.raw(0)),int(f.raw(1))));
    case 12200:return f.text(yc_list_view::background(int(f.raw(0))));
    case 12201:return yc_list_view::setBackground(int(f.raw(0)),wide((void*)f.raw(1)),f.raw(2)!=0);
    case 12204:return yc_list_style::update(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)));
    case 12290:return yc_edit::bind(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)));
    case 12428:return f.box(yc_acc::point(int(f.raw(0)),int(f.raw(1))));
    case 12429:return yc_acc::pointChild(f.object<yc_automation::Value>(0));
    case 12430:return f.box(yc_acc::hit(f.object<yc_automation::Value>(0),int(f.raw(1)),int(f.raw(2))));
    case 12310:return f.box(yc_acc::open(int(f.raw(0))));
    case 12311:return f.box(yc_acc::relative(f.object<yc_automation::Value>(0),int(f.raw(1)),int(f.raw(2)),int(f.raw(3))));
    case 12312:return yc_acc::handle(f.object<yc_automation::Value>(0));
    case 12313:return f.bin(yc_acc::bounds(f.object<yc_automation::Value>(0),int(f.raw(1))));
    case 12314:return f.text(yc_acc::label(f.raw(0)!=0,DWORD(f.raw(1))));
    case 12071:return f.bin(yc_controls::placement(int(f.raw(0))));
    case 12072:return yc_controls::restore(int(f.raw(0)),bytes(f.raw(1)),int(f.raw(2)));
    case 12080:return f.bin(yc_bitmap::scale(bytes(f.raw(0)),int(f.raw(1)),int(f.raw(2))));
    case 12081:return yc_bitmap::icon(bytes(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)));
    case 12120:return yc_tree::action(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),wide((void*)f.raw(4)));
    case 12121:return f.text(yc_tree::text(int(f.raw(0)),int(f.raw(1))));
    case 12122:return f.bin(yc_tree::encoded(yc_tree::text(int(f.raw(0)),int(f.raw(1)))));
    case 12123:return yc_tree::action(int(f.raw(0)),42,int(f.raw(1)),0,yc_tree::decoded(bytes(f.raw(2))));
    case 12124:return f.numeric((long long)INT_PTR(yc_tree::at(yc_tree::ownedTree(int(f.raw(0))),int(f.raw(1)))));
    case 12125:return yc_tree::indexOf(yc_tree::ownedTree(int(f.raw(0))),f.number<long long>(f.raw(1)));
    case 12126:return f.numeric(yc_tree::insert(int(f.raw(0)),f.number<long long>(f.raw(1)),yc_tree::decoded(bytes(f.raw(2))),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),f.raw(6)!=0));
    case 12127:return f.numeric(yc_tree::insert(int(f.raw(0)),f.number<long long>(f.raw(1)),wide((void*)f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),f.raw(6)!=0,int(f.raw(7))));
    case 12073:return f.numeric(yc_ec::length(int(f.raw(0))));
    case 12074:return f.bin(yc_ec::readFile(int(f.raw(0)),int(f.raw(1))));
    case 12075:return f.bin(yc_ec::find(bytes(f.raw(0)),DWORD(f.raw(1))));
    case 12076:return yc_tray::change(int(f.raw(0)),int(f.raw(1)),bytes(f.raw(2)),wide((void*)f.raw(3)),wide((void*)f.raw(4)),int(f.raw(5)),int(f.raw(6)));
    case 12077:return yc_ec::writeSetting(DWORD(f.raw(0)),bytes(f.raw(1)),DWORD(f.raw(2)),bytes(f.raw(3)),bytes(f.raw(4)),f.raw(5)!=0);
    case 12140:case 12141:return yc_controls::tab(f,op==12141);
    case 12142:case 12143:return yc_controls::edit(f,op==12143);
    case 12144:return f.text(yc_controls::timeZone(int(f.raw(0)),int(f.raw(1))));
    case 12107:return f.bin(yc_list_view::hit(int(f.raw(0))));
    case 12260:return f.text(yc_ec_data::digest(bytes(f.raw(0)),bytes(f.raw(1)),int(f.raw(2))));
    case 12261:return yc_ec_data::begin(wide((void*)f.raw(0)));
    case 12262:return yc_ec_data::next(int(f.raw(0)));
    case 12263:return f.text(yc_ec_data::finish(int(f.raw(0))));
    case 12264:return f.bin(yc_ec_data::transform(bytes(f.raw(0)),bytes(f.raw(1)),ALG_ID(f.raw(2)),bytes(f.raw(3)),DWORD(f.raw(4)),DWORD(f.raw(5)),f.raw(6)!=0));
    case 12265:return yc_ec_data::random(int(f.raw(0)),int(f.raw(1)),f.raw(2)!=0);
    case 12266:return yc_storage::shell(int(f.raw(0)),bytes(f.raw(1)),bytes(f.raw(2)),int(f.raw(3)));
    case 12267:return yc_storage::removeTree(yc_ec::readWide(bytes(f.raw(0))));
    case 12268:return yc_storage::watch(yc_ec::readWide(bytes(f.raw(0))),f.raw(1)!=0);
    case 12269:return yc_storage::diskNumber(wide((void*)f.raw(0)));
    case 12270:return yc_storage::shortcut(f);
    case 12271:return f.bin(yc_windows::collect(int(f.raw(0)),wide((void*)f.raw(1))));
    case 12272:return f.text(yc_windows::className(int(f.raw(0))));
    case 12273:return yc_windows::parentOf(int(f.raw(0)));
    case 12274:return yc_windows::resize(int(f.raw(0)),{int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4))});
    case 12275:return yc_windows::blockMenu(int(f.raw(0)));
    case 12276:return yc_windows::changeCursor(int(f.raw(0)),wide((void*)f.raw(1)),int(f.raw(2)));
    case 12277:return yc_windows::write(int(f.raw(0)),wide((void*)f.raw(1)),wide((void*)f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)));
    case 12278:return yc_windows::changeMode(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)));
    case 12282:{
      using namespace yc_http;
      last=request(wide((void*)f.raw(0)),int(f.raw(1)),bytes(f.raw(2)),wide((void*)f.raw(3)),
        wide((void*)f.raw(4)),f.raw(5)!=0,wide((void*)f.raw(6)),int(f.raw(7)),f.raw(8)!=0,f.raw(9)!=0);
      return f.bin(std::move(last.body));}
    case 12283:return f.text(yc_http::field(int(f.raw(0))));
    case 12284:return yc_http::download(wide((void*)f.raw(0)),wide((void*)f.raw(1)),int(f.raw(2)));
    case 12285:case 12286:return yc_windows::dropKey(int(f.raw(0)),op==12285?int(f.raw(1)):0,op==12286);
    case 12287:return yc_windows::lockEvent(int(f.raw(0)),{});
    case 12288:case 12289:return yc_windows::menu(int(f.raw(0)),op==12289,{HWND(f.raw(1)),f.raw(2)});
    case 12297:return yc_windows::hotKey(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),{HWND(f.raw(4)),f.raw(5)});
    case 12298:return yc_windows::lockEvent(int(f.raw(0)),{HWND(f.raw(1)),f.raw(2)});
    case 12350:return yc_windows::mouseBind(int(f.raw(0)),int(f.raw(1)),{HWND(f.raw(2)),f.raw(3)});
    case 12355:return yc_windows::mouseDrop(int(f.raw(0)),f.raw(1)!=0);
    case 12400:return f.bin(yc_thumbs::encode(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),wide((void*)f.raw(4)),int(f.raw(5))));
    case 12401:return yc_thumbs::submit(int(f.raw(0)),f.raw(1)!=0,bytes(f.raw(2)));
    case 12402:case 12403:return yc_thumbs::listen(int(f.raw(0)),op==12403,{HWND(f.raw(1)),f.raw(2)});
    case 12404:return yc_thumbs::images(int(f.raw(0)),bytes(f.raw(1)));
    case 12405:return yc_local_window::adjust(int(f.raw(0)),f.raw(1)!=0);
    case 12406:return yc_local_window::bind(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),f.raw(4)!=0,{HWND(f.raw(5)),f.raw(6)});
    case 12407:return yc_local_window::unbind(int(f.raw(0)),int(f.raw(1)));
    case 12408:return yc_local_drop::listen(int(f.raw(0)),f.raw(1)!=0,{HWND(f.raw(2)),f.raw(3)},*hooks);
    case 12409:return yc_local_drop::remove(int(f.raw(0)));
    case 12410:return yc_local_drop::send(int(f.raw(0)),wide((void*)f.raw(1)));
    case 12411:case 12412:return yc_local_window::shellEvent(int(f.raw(0)),op==12411,true,{HWND(f.raw(1)),f.raw(2)});
    case 12413:return yc_local_window::shellEvent(int(f.raw(0)),f.raw(1)!=0,false);
    case 12414:return yc_local_window::fullScreen(int(f.raw(0)),{HWND(f.raw(1)),f.raw(2)});
    case 12415:return f.numeric(int64_t(yc_edit_menu::remember({HWND(f.raw(0)),f.raw(1)})));
    case 12416:return yc_edit_menu::attach(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),wide((void*)f.raw(3)));
    case 12417:return yc_edit_menu::add(int(f.raw(0)),int(f.raw(1)),wide((void*)f.raw(2)),f.raw(3)!=0,int(f.raw(4)));
    case 12418:return yc_edit_menu::clear(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)));
    case 12419:return yc_local_window::comboAbove(int(f.raw(0)));
    case 12500:return yc_local_window::applicationKey(int(f.raw(0)),int(f.raw(1)),{HWND(f.raw(2)),f.raw(3)});
    case 12501:return yc_local_window::cancelApplication(int(f.raw(0)));
    case 12502:return yc_local_window::observe({HWND(f.raw(1)),f.raw(2)});
    case 12503:return yc_local_window::observe({});
    case 12504:return yc_thumbs::preventPinning(int(f.raw(0)));
    case 12540:return yc_task_ref::create();
    case 12541:case 12542:case 12543:case 12544:case 12545:return yc_task_ref::call(op,f);
    case 12546:return yc_tray::count(f.raw(0)!=0);
    case 12547:return f.text(yc_tray::title(int(f.raw(0))));
    case 12548:return yc_tray::refresh(int(f.raw(0)));
    case 12549:return yc_tray::command(int(f.raw(0)),int(f.raw(1)));
    case 12550:return f.text(yc_dialog::presetPath(bytes(f.raw(0))));
    case 12554:return yc_dialog::copyMenu(bytes(f.raw(0)),bytes(f.raw(1)));
    case 12552:return yc_ec_dialog::centerNext((HWND)f.raw(0),true);
    case 12553:return yc_ec_dialog::centerNext((HWND)f.raw(0),false);
    case 12551:return yc_jump::publish(reinterpret_cast<const Array*>(f.raw(0)));
    case 12469:return yc_events::attach(int(f.raw(0)));
    case 12470:return yc_events::subscribe(wide((void*)f.raw(0)),{HWND(f.raw(1)),f.raw(2)});
    case 12471:return yc_events::channels.erase(wide((void*)f.raw(0)));
    case 12472:return f.bin(yc_events::read(wide((void*)f.raw(0))));
    case 12473:yc_events::clear(wide((void*)f.raw(0)),f.raw(1)!=0);return 0;
    case 12474:return yc_events::send(int(f.raw(0)),wide((void*)f.raw(1)),bytes(f.raw(2)));
    case 12475:return yc_events::watch(int(f.raw(0)),{HWND(f.raw(1)),f.raw(2)});
    case 12477:case 12478:return yc_jobs::openQueue(op==12477,int(f.raw(0)),int(f.raw(1)),HWND(f.raw(2)),f.raw(3));
    case 12479:return yc_jobs::updateQueue(int(f.raw(0)),int(f.raw(1)),true);
    case 12480:return yc_jobs::updateQueue(int(f.raw(0)),int(f.raw(1)),false);
    case 12481:return yc_jobs::closeQueue(int(f.raw(0)),int(f.raw(1)));
    case 12520:return yc_refs::context().connect(wide((void*)f.raw(0)));
    case 12521:return yc_refs::context().capture(f.object<yc_automation::Value>(0));
    case 12522:return yc_refs::context().change(int(f.raw(0)),f.raw(1)!=0);
    case 12523:return yc_refs::context().query(int(f.raw(0)),int(f.raw(1)),*reinterpret_cast<int*>(f.raw(2)));
    case 12600:return f.bin(yc_buffers::view(DWORD(f.raw(0)),uint32_t(f.raw(1)),int(f.raw(2)),f.raw(3)!=0));
    case 12601:return f.bin(yc_buffers::findLocal(DWORD(f.raw(0)),bytes(f.raw(1))));
    case 12602:return f.bin(yc_client_image::area(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3))));
    case 12606:return yc_jobs::remember(f.raw(0),int(f.raw(1)));
    case 12607:case 12608:return yc_jobs::byKey(f,op==12607);
    case 12604:case 12605:return yc_console::run(f,op==12605);
    case 12612:return yc_ec_sapi::dispatch(bytes(f.raw(0)),bytes(f.raw(1)));
    case 12611:return f.text(yc_ntp::relayAddress());
    case 12609:return yc_events::chord(bytes(f.raw(0)));
    case 12610:return yc_controls::setZone(wide((void*)f.raw(0)));
    case 12603:return yc_events::displayIdle(f.raw(0)!=0);
    case 12527:return yc_events::block(f.raw(0)!=0);
    case 12528:return yc_events::acknowledge(wide((void*)f.raw(0)),wide((void*)f.raw(1)),int(f.raw(2)),int(f.raw(3)));
    case 12526:return f.text(yc_pe_names::Reader{bytes(f.raw(0))}.names(f.raw(1)!=0));
    case 12525:return yc_refs::variant(f.object<yc_automation::Value>(0));
    case 12524:return yc_refs::context().call(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)));
    case 12482:case 12483:case 12484:case 12485:case 12486:case 12487:case 12488:
    case 12489:case 12490:case 12491:case 12492:case 12493:case 12494:case 12495:
    case 12496:case 12497:case 12498:return yc_buffers::invoke(f,op);
    case 12476:return yc_events::watch(int(f.raw(0)),{});
    case 12460:return yc_jobs::start(f,1);
    case 12461:return yc_jobs::start(f,5);
    case 12462:return yc_jobs::start(f,10);
    case 12463:return GetThreadId(HANDLE(INT_PTR(int(f.raw(0)))));
    case 12464:return yc_jobs::wait(int(f.raw(0)),int(f.raw(1)));
    case 12465:return yc_jobs::create();
    case 12466:yc_jobs::remove(int(f.raw(0)),f.raw(1)!=0);return 0;
    case 12467:return yc_jobs::enter(int(f.raw(0)));
    case 12468:return yc_jobs::leave(int(f.raw(0)));
    case 12343:return f.numeric(yc_ntp::timestamp(wide((void*)f.raw(0))));
    case 12344:return yc_http::download(yc_ec::readWide(bytes(f.raw(0))),yc_ec::readWide(bytes(f.raw(1))),0,true);
    case 12345:return yc_http::downloadDialog(wide((void*)f.raw(0)));
    case 12340:return yc_storage::networkFlag(f.raw(0)!=0);
    case 12341:return yc_storage::wallpaper(wide((void*)f.raw(0)),int(f.raw(1)));
    case 12342:yc_storage::optical(f.raw(0)!=0);return 0;
    case 12330:return f.bin(yc_clip::picture(int(f.raw(0))));
    case 12331:yc_clip::state={};return 1;
    case 12332:return yc_clip::read(f.raw(0)!=0);
    case 12333:return yc_clip::state.cut;
    case 12334:{auto i=int(f.raw(0));return f.text(i>0&&size_t(i)<=yc_clip::state.files.size()?yc_clip::state.files[i-1]:Text{});}
    case 12335:return yc_clip::entry(int(f.raw(0))).format;
    case 12336:return f.text(yc_clip::entry(int(f.raw(0))).name);
    case 12337:return f.bin(yc_clip::entry(int(f.raw(0))).data);
    case 12338:return yc_clip::add(int(f.raw(0)),wide((void*)f.raw(1)),bytes(f.raw(2)),int(f.raw(3)));
    case 12339:return yc_clip::write(f.raw(0)!=0,f.raw(1)!=0);
    case 12280:return yc_windows::startTimer(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),HWND(f.raw(3)),f.raw(4));
    case 12281:return yc_windows::stopTimer(int(f.raw(0)),int(f.raw(1)));
    case 12279:return yc_windows::boolMessage(int(f.raw(0)),int(f.raw(1)),f.raw(2)!=0,int(f.raw(3)));
    case 12152:return yc_controls::blur(int(f.raw(0)));
    case 12146:return f.bin(yc_controls::fontNames());
    case 12147:return yc_controls::quickEdit(f.raw(0)!=0);
    case 12148:{int speed=0;return SystemParametersInfoW(SPI_GETMOUSESPEED,0,&speed,0)?speed:0;}
    case 12149:return yc_controls::closeMenu(int(f.raw(0)),f.raw(1)!=0);
    case 12150:case 12151:return yc_controls::status(f,op==12151);
    case 12145:{
      POINT point{int(f.raw(0)),int(f.raw(1))};
      return int(INT_PTR(WindowFromPoint(point)));
    }
    case 12060:return yc_files::makeDir(yc_ec::readWide(bytes(f.raw(0))));
    case 12240:case 12241:case 12242:case 12243:return yc_format::format(f,(op&1)!=0,op>=12242);
    case 12244:return f.text(yc_format::cachedPath(wide((void*)f.raw(0))));
    case 12245:return f.bin(yc_registry::entry(DWORD(f.raw(0)),wide((void*)f.raw(1)),wide((void*)f.raw(2)),int(f.raw(3))));
    case 12246:return f.text(yc_registry::display(wide((void*)f.raw(0)),int(f.raw(1)),wide((void*)f.raw(2))));
    case 12247:return f.bin(yc_registry::keyPath(int(f.raw(0))));
    case 12248:return f.bin(yc_resource_text::read(yc_ec::readWide(bytes(f.raw(0))),int(f.raw(1))));
    case 12440:return yc_rar::run(int(f.raw(0)),wide((void*)f.raw(1)),wide((void*)f.raw(2)));
    case 12442:return yc_transfers::bind(f.object<yc_automation::Value>(0),HWND(f.raw(1)),f.raw(2));
    case 12443:return yc_transfers::checked(InternetOpenW(L"",INTERNET_OPEN_TYPE_DIRECT,nullptr,nullptr,0));
    case 12444:return yc_transfers::connect(int(f.raw(0)),wide((void*)f.raw(1)),wide((void*)f.raw(2)),wide((void*)f.raw(3)),int(f.raw(4)),f.raw(5)!=0);
    case 12445:return yc_transfers::open(int(f.raw(0)),wide((void*)f.raw(1)));
    case 12446:return f.numeric(yc_transfers::length(int(f.raw(0))));
    case 12447:return f.bin(yc_transfers::read(int(f.raw(0))));
    case 12448:return yc_transfers::transfers.erase(int(f.raw(0)))!=0;
    case 12449:return f.bin(yc_client_image::paint(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4))));
    case 12450:return yc_client_image::color(bytes(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)));
    case 12451:return yc_client_image::locate(bytes(f.raw(0)),int(f.raw(1)),int(f.raw(2)),bytes(f.raw(3)),int(f.raw(4)),int(f.raw(5)));
    case 12510:return f.bin(yc_file_store::get(bytes(f.raw(0)),bytes(f.raw(1))));
    case 12511:return yc_file_store::set(bytes(f.raw(0)),bytes(f.raw(1)),bytes(f.raw(2)));
    case 12580:return f.box(yc_local_html::Lookup{}.find(int(f.raw(0))));
    case 12581:return f.box(yc_local_html::element(int(f.raw(0)),int(f.raw(1)),int(f.raw(2))));
    case 12582:return f.text(yc_local_html::content(f.object<yc_automation::Value>(0),f.raw(1)!=0));
    case 12584:return yc_local_html::setProxy(wide((void*)f.raw(0)));
    case 12585:return f.text(yc_local_html::proxyInfo());
    case 12583:return yc_local_html::html(f.object<yc_automation::Value>(0));
    case 12249:return yc_stream::create(bytes(f.raw(0)));
    case 12250:return yc_stream::streams.erase(int(f.raw(0)))!=0;
    case 12251:return yc_stream::streams.count(int(f.raw(0)))?int(f.raw(0)):0;
    case 12252:return yc_stream::length(int(f.raw(0)));
    case 12253:return f.bin(yc_stream::contents(int(f.raw(0))));
    case 12160:return f.bin(yc_enumerate::files(yc_ec::readWide(bytes(f.raw(0))),yc_ec::readWide(bytes(f.raw(1))),f.raw(2)!=0,f.raw(3)?yc_enumerate::DepthFirst:yc_enumerate::Single));
    case 12161:return f.bin(yc_enumerate::files(wide((void*)f.raw(0)),wide((void*)f.raw(1)),true,int(f.raw(2)),int(f.raw(3))));
    case 12162:return f.bin(yc_enumerate::files(wide((void*)f.raw(0)),wide((void*)f.raw(1)),f.raw(2)!=0,f.raw(3)?yc_enumerate::DepthFirst:yc_enumerate::Single,-1,true));
    case 12061:return yc_files::create(wide((void*)f.raw(0)),int(f.raw(1)));
    case 12062:return f.text(yc_files::measure(wide((void*)f.raw(0)),f.raw(1)!=0));
    case 12063:return yc_files::setTime(yc_ec::readWide(bytes(f.raw(0))),wide((void*)f.raw(1)),wide((void*)f.raw(2)),wide((void*)f.raw(3)));
    case 12064:return f.text(yc_files::version(wide((void*)f.raw(0)),int(f.raw(1))));
    case 12065:return yc_files::is64(yc_ec::readWide(bytes(f.raw(0))));
    case 12066:return f.bin(yc_files::symlink(yc_ec::readWide(bytes(f.raw(0)))));
    case 12067:return f.bin(yc_files::guid());
    case 12068:return f.text(yc_files::guidText(bytes(f.raw(0)),f.raw(1)!=0));
    case 12020:return yc_shell::task(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),wide((void*)f.raw(6)));
    case 12021:return yc_shell::shell(int(f.raw(0)));
    case 12022:return f.bin(yc_shell::position());
    case 12023:return yc_shell::autoHide(int(f.raw(0)));
    case 12024:case 12025:case 12026:case 12027:case 12028:return yc_shell::registry(f,op);
    case 12004:return yc_bitmap::remember(yc_bitmap::create(bytes(f.raw(0))));
    case 12170:return yc_bitmap::loadBitmap(bytes(f.raw(0)));
    case 12171:return yc_bitmap::crop(int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3)),int(f.raw(4)));
    case 12172:return f.bin(yc_bitmap::bmpFile(int(f.raw(0))));
    case 12173:return f.text(yc_bitmap::localPath(bytes(f.raw(0))));
    case 12005:return f.bin(yc_bitmap::read((HBITMAP)(INT_PTR)(int)f.raw(0),bytes(f.raw(1))));
    case 12006:return f.bin(yc_ec::folder(int(f.raw(0))));
    case 12007:return f.bin(yc_ec::directory(f.raw(0)!=0));
    case 12008:return f.bin(yc_ec::expand(bytes(f.raw(0))));
    case 12009:return f.bin(yc_ec::windowText(int(f.raw(0))));
    case 12010:{
      auto cls=wide((void*)f.raw(2)),title=wide((void*)f.raw(3));
      return int(INT_PTR(FindWindowExW(HWND(INT_PTR(int(f.raw(0)))),HWND(INT_PTR(int(f.raw(1)))),
        cls.empty()?nullptr:cls.c_str(),title.empty()?nullptr:title.c_str())));
    }
    case 12011:return f.numeric(yc_ec::fileSize(bytes(f.raw(0))));
    case 12012:return f.text(yc_ec::errorText(DWORD(f.raw(0)),wide((void*)f.raw(1))));
    case 12013:return yc_ec::winVersion(f.raw(0)!=0);
    case 12014:{
      SYSTEM_INFO sys{};GetNativeSystemInfo(&sys);
      return sys.wProcessorArchitecture==PROCESSOR_ARCHITECTURE_AMD64||sys.wProcessorArchitecture==PROCESSOR_ARCHITECTURE_ARM64||sys.wProcessorArchitecture==PROCESSOR_ARCHITECTURE_IA64;
    }
    case 12015:return f.text(yc_ec::cpuText(int(f.raw(0))));
    case 12016:return yc_ec::cacheSize(int(f.raw(0)));
    case 12017:return yc_ec::measureMHz();
    case 12018:return GetSystemMetrics(SM_CMONITORS);
    case 12019:return f.bin(yc_ec::display(int(f.raw(0))));
    case 12002:case 12003:{
      const int cpu=int(f.raw(1));
      yc_automation::Value value;
      if(cpu>0&&cpu<=10)value=yc_local_property::query(wide((void*)f.raw(0)),L"",cpu);
      if(op==12003)return f.text(value.text());
      yc_automation::Value number;
      if(value.v.vt==VT_EMPTY||value.v.vt==VT_NULL||FAILED(VariantChangeType(&number.v,&value.v,0,VT_I4)))return -1;
      return number.v.lVal;
    }
    case 12000:return f.box(yc_local_property::query(wide((void*)f.raw(0)),wide((void*)f.raw(1))));
    case 11999:{
      const auto s=wide((void*)f.raw(0));
      const int n=WideCharToMultiByte(936,0,s.data(),int(s.size()),nullptr,0,nullptr,nullptr);
      Bytes data(n);
      if(n>0)WideCharToMultiByte(936,0,s.data(),int(s.size()),(char*)data.data(),n,nullptr,nullptr);
      return f.bin(data);
    }
    case 11995:case 11996:case 11997:case 11998:{
      Bytes data=bytes(f.raw(0));
      data.insert(data.end(),2,0);
      if(op==11995)return strlen((const char*)data.data());
      if(op==11996)return wcslen((const wchar_t*)data.data());
      const UINT cp=UINT(f.raw(1));
      Bytes out;
      if(op==11997){
        auto src=(const char*)data.data();
        int n=MultiByteToWideChar(cp,0,src,-1,nullptr,0);
        if(n>0){
          out.resize(size_t(n)*2);
          if(!MultiByteToWideChar(cp,0,src,-1,(wchar_t*)out.data(),n))out.clear();
        }
      }else{
        auto src=(const wchar_t*)data.data();
        int n=WideCharToMultiByte(cp,0,src,-1,nullptr,0,nullptr,nullptr);
        if(n>0){
          out.resize(n);
          if(!WideCharToMultiByte(cp,0,src,-1,(char*)out.data(),n,nullptr,nullptr))out.clear();
        }
      }
      const int count=int(out.size()/(op==11997?2:1));
      if(args[0].reserved==4){
        if(int(f.raw(3))<count)return 0;
        f.out(2,out);
      }
      return count;
    }
    case 11991:{
      yc_automation::Channel channel;
      channelHooks(f,channel,0);
      channel.state->cloned=true;
      return f.box(channel);}
    case 11992:{
      if(!channelSource)throw "missing network event source";
      yc_automation::Channel channel;channel.state=channelSource;return f.box(channel);}
    case 11993:return f.text(f.object<yc_automation::Channel>(0).state->mark);
    case 11994:f.object<yc_automation::Channel>(0).state->mark=wide((void*)f.raw(1));return 0;
  `
  for(const [owner,read] of [['数据报',10015],['服务器',10017]]){
    properties.push({owner,name:'端口',type:'整数型',read,write:read+1})
    code+=`case ${read}:return f.object<yc_automation::Channel>(0).port();
      case ${read+1}:channelHooks(f,f.object<yc_automation::Channel>(0),2);return f.object<yc_automation::Channel>(0).bindPort(int(f.raw(1)),${owner==='数据报'});\n`
  }
  code+=`case 10020:return f.create<yc_window::Canvas>();
    case 10021:{
      auto h=(HWND)f.raw(1);
      f.object<yc_window::Canvas>(0).attach(h);
      f.object<yc_window::Canvas>(0).bindBox((HANDLE)f.raw(0));return 0;
    }
    case 10022:return f.raw(0)?f.object<yc_window::Canvas>(0).handle():0;\n`
  methods.push({op:10022,name:'取窗口句柄',owner:'画板',params:[],ret:'整数型',array:false,table:false})
  code+=`case 10023:return f.create<yc_window::ListBox>();
    case 10024:f.object<yc_window::ListBox>(0).window=(HWND)f.raw(1);return 0;
    case 10025:return f.object<yc_window::ListBox>(0).add(wide((void*)f.raw(2)),int(f.raw(3)));
    case 10026:return f.object<yc_window::ListBox>(0).size();
    case 10027:return f.text(f.object<yc_window::ListBox>(0).text(int(f.raw(2))));\n`
  methods.push(
    {op:10025,name:'加入项目',owner:'列表框',params:[['文本型',0,0,0],['整数型',1,0,0]],ret:'整数型',array:false,table:false},
    {op:10026,name:'取项目数',owner:'列表框',params:[],ret:'整数型',array:false,table:false},
    {op:10027,name:'取项目文本',owner:'列表框',params:[['整数型',0,0,0]],ret:'文本型',array:false,table:false})
  for (const owner of ['组合框','列表框']) {
    methods.push({op:10249,name:'置项目数值',owner,params:[['整数型',0,0,0],['整数型',0,0,0]],ret:'逻辑型',array:false,table:false})
    if(owner==='组合框')methods.push({op:10250,name:'选择',owner,params:[['文本型',0,0,0]],ret:'整数型',array:false,table:false})
    methods.push({op:10066,name:'取项目数值',owner,params:[['整数型',0,0,0]],ret:'整数型',array:false,table:false},
      {op:10067,name:'插入项目',owner,params:[['整数型',0,0,0],['文本型',0,0,0],['整数型',1,0,0]],ret:'整数型',array:false,table:false},
      {op:10068,name:'选择项目',owner,params:[['整数型',0,0,0],['逻辑型',1,0,0]],ret:'逻辑型',array:false,table:false})
    methods.push({op:10044,name:'删除项目',owner,params:[['整数型',0,0,0]],ret:'无返回值',array:false,table:false})
    methods.push({op:10036,name:'清空',owner,params:[],ret:'无返回值',array:false,table:false})
    properties.push({owner,name:'现行选中项',type:'整数型',read:10037,write:10038})
  }
  for(const method of methods.filter(m=>m.owner==='列表框' && m.op>=10025 && m.op<=10027)) {
    methods.push({...method,owner:'组合框'})
  }
  for(const m of methods.filter(m=>m.owner==='列表框'))methods.push({...m,owner:'选择列表框'})
  const index=['整数型',0,0,0], str=['文本型',0,0,0]
  for(const owner of ['目录框','文件框'])properties.push({owner,name:'目录',type:'文本型',read:10202,write:10203})
  properties.push({owner:'驱动器框',name:'驱动器',type:'文本型',read:10202,write:10204},
    {owner:'文件框',name:'被选择文件',type:'文本型',read:10202},
    {owner:'文件框',name:'通配符',type:'文本型',read:10205,write:10206})
  properties.find(p=>p.owner==='文件框'&&p.name==='目录').read=10207
  code+=`case 10200:return f.create<FilePicker>();
    case 10201:{auto& o=f.object<FilePicker>(0);o.h=(HWND)f.raw(1);o.kind=int(f.raw(2));wchar_t dir[32768]{};GetCurrentDirectoryW(32768,dir);o.root=dir;o.refresh();return 0;}
    case 10202:return f.text(f.object<FilePicker>(0).selected());
    case 10203:{auto& o=f.object<FilePicker>(0);o.root=wide((void*)f.raw(1));o.refresh();return 0;}
    case 10204:return SendMessageW(f.object<FilePicker>(0).h,CB_SELECTSTRING,-1,(LPARAM)wide((void*)f.raw(1)).substr(0,1).c_str());
    case 10205:return f.text(f.object<FilePicker>(0).pattern);
    case 10206:{auto& o=f.object<FilePicker>(0);o.pattern=wide((void*)f.raw(1));o.refresh();return 0;}
    case 10207:return f.text(f.object<FilePicker>(0).root);
    case 10830:return Word(f.object<FilePicker>(0).h);
    `
  for(const [op,name,n,required] of [[10211,'取图片宽度',1,1],[10212,'取图片高度',1,1],[10213,'画图片',6,3],[10214,'复制',8,0],[10215,'取点',2,2]]){
    methods.push({op,name,owner:'画板',params:Array.from({length:n},(_,i)=>[op===10214&&i===4?'画板':'整数型',Number(i>=required),0,0]),ret:op===10213||op===10214?'无返回值':'整数型'})
  }
  methods.push({op:10216,owner:'画板',name:'写出',params:[['通用型',1,0,0]],variadic:true,ret:'无返回值'})
  code+=`case 10211:case 10212:case 10213:{
    auto it=loadedPictures.find(int(f.raw(2)));if(it==loadedPictures.end())return 0;
    if(op!=10213)return yc_window::Canvas::pictureOp(it->second,nullptr,op);
    return yc_window::Canvas::pictureOp(it->second,&f.object<yc_window::Canvas>(0),op,int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)),int(f.raw(7)));}
    case 10214:{auto& src=f.object<yc_window::Canvas>(0);src.copyTo(f.has(6)?f.object<yc_window::Canvas>(6):src,int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(7)),int(f.raw(8)),int(f.raw(9)));return 0;}
    case 10215:return f.object<yc_window::Canvas>(0).pixel(int(f.raw(2)),int(f.raw(3)));
    case 10216:{auto& c=f.object<yc_window::Canvas>(0);Text s;for(int i=2;i<2+int(f.raw(1));i++)s+=f.any<yc_automation::Value>(i).text();c.write(c.cursorX,c.cursorY,s);return 0;}
    `
  code+=`case 10220:{
    HWND h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    int id=int(f.raw(1)),parent=int(f.raw(2)),pos=int(f.raw(3));
    HMENU menu=parent?state.items.at(parent).sub:GetMenu(h);
    HMENU sub=GetSubMenu(menu,pos);
    state.items[id]={menu,sub,pos,sub?0u:GetMenuItemID(menu,pos)};
    if(f.raw(4)&&!sub)state.visible(h,id,false);
    if(f.raw(4)&&sub&&RemoveMenu(menu,pos,MF_BYPOSITION)){state.detached.push_back(sub);DrawMenuBar(h);}
    return 0;}
  case 10818:case 10320:case 10321:{
    static thread_local std::vector<YcBrowseCallback> callbacks;
    if(op==10818){
      HWND h=(HWND)f.raw(0);
      for(size_t i=0;i<callbacks.size();i++)if(callbacks[i].owner==h&&callbacks[i].fn==f.raw(1))return f.numeric((long long)i+1);
      if(callbacks.size()>=4096)return 0;
      callbacks.push_back({h,f.raw(1),0});
      return f.numeric((long long)callbacks.size());
    }
    // Keep native PIDLs inside the adapter. Only a bounded, per-thread path token escapes.
    static thread_local std::map<int,Text> paths;
    static thread_local unsigned next=0;
    if(op==10321){
      auto found=paths.find(int(f.raw(0)));if(found==paths.end())return 0;
      f.out(1,found->second);return 1;
    }
    auto n=[&](int i){return *(int*)f.raw(i);};
    bool managed=args[0].reserved==9;
    if(n(1)||(!managed&&n(5)))return 0;
    wchar_t name[MAX_PATH]{},path[MAX_PATH]{};
    auto title=wide(*(void**)f.raw(3));BROWSEINFOW bi{};
    bi.hwndOwner=(HWND)(INT_PTR)n(0);bi.lpszTitle=title.c_str();bi.ulFlags=n(4);bi.pszDisplayName=name;
    YcBrowseCallback ctx{};
    if(managed&&*(Word*)f.raw(5)){
      auto id=f.number<long long>(*(Word*)f.raw(5));
      if(id<1||size_t(id)>callbacks.size())return 0;
      ctx=callbacks[id-1];ctx.data=n(6);
      bi.lpfn=YcBrowseCallback::call;bi.lParam=(LPARAM)&ctx;
    }
    auto pidl=SHBrowseForFolderW(&bi);if(!pidl)return 0;
    bool ok=SHGetPathFromIDListW(pidl,path);CoTaskMemFree(pidl);if(!ok)return 0;
    f.out(2,Text(name));f.out(7,bi.iImage);
    if(paths.size()>=1024)paths.erase(paths.begin());
    int token=int(0x51000000|(++next&0xffffff));paths[token]=path;return token;}
  case 10322:{
    auto h=(HWND)(INT_PTR)int(f.raw(0));wchar_t cls[64]{};
    if(!GetClassNameW(h,cls,64)||lstrcmpiW(cls,TOOLTIPS_CLASSW))return 0;
    auto n=[&](int i){return *(int*)f.raw(3+i);};
    TOOLINFOW ti{};ti.cbSize=offsetof(TOOLINFOW,lpReserved);ti.uFlags=n(1);ti.hwnd=(HWND)(INT_PTR)n(2);
    ti.uId=UINT(n(3));ti.rect={n(4),n(5),n(6),n(7)};ti.lParam=n(10);
    auto text=wide(*(void**)f.raw(12));ti.lpszText=text.data();
    UINT message=0;bool output=false;
    switch(int(f.raw(1))){
      case TTM_ADDTOOLA:message=TTM_ADDTOOLW;break;
      case TTM_DELTOOLA:message=TTM_DELTOOLW;break;
      case TTM_UPDATETIPTEXTA:message=TTM_UPDATETIPTEXTW;break;
      case TTM_GETTOOLINFOA:message=TTM_GETTOOLINFOW;output=true;break;
      case TTM_ENUMTOOLSA:message=TTM_ENUMTOOLSW;output=true;break;
      default:return 0;
    }
    if(output)ti.lpszText=nullptr;
    auto result=SendMessageW(h,message,WPARAM(f.raw(2)),(LPARAM)&ti);
    if(result&&output){
      f.out(4,int(ti.uFlags));f.out(5,int(INT_PTR(ti.hwnd)));f.out(6,int(ti.uId));
      f.out(7,int(ti.rect.left));f.out(8,int(ti.rect.top));f.out(9,int(ti.rect.right));f.out(10,int(ti.rect.bottom));
      if(ti.lpszText&&ti.lpszText!=LPSTR_TEXTCALLBACKW&&!IS_INTRESOURCE(ti.lpszText))f.out(12,Text(ti.lpszText));
    }
    return result;}
  case 10326:{
    if(f.raw(2)==5){
      int index=int(f.raw(1));
      if(!size((void*)f.raw(0))){
        if(index<1||index>int(f.raw(3)))throw "object index out of range";
        return 0;
      }
      auto& v=f.object<ObjectColumn>(0).items;
      if(index<1||size_t(index)>v.size())throw "object index out of range";
      return Word(ObjectColumn::retain(v[index-1]));
    }
    auto data=bytes(f.raw(0));int i=int(f.raw(1)),tag=0,n=int(f.raw(3)),result=0;
    if(!data.empty()){
      if(data.size()<8)throw "invalid array member";
      memcpy(&tag,data.data(),4);memcpy(&n,data.data()+4,4);
      if(tag!=int(f.raw(2))||n<0||size_t(n)>(data.size()-8)/4)throw "invalid member layout";
      if(tag==3||tag==4){
        if(i<1||i>n)throw "member index out of range";
        size_t pos=8;
        for(int j=1;j<=i;j++){
          if(data.size()-pos<4)throw "invalid member length";
          int len;memcpy(&len,data.data()+pos,4);pos+=4;
          if(len<0||size_t(len)>data.size()-pos)throw "invalid member data";
          if(j==i){
            if(!len)return 0;
            auto out=f.hooks->alloc(len);memcpy(out,data.data()+pos,len);return (intptr_t)out;
          }
          pos+=len;
        }
      }
      if(data.size()!=8+size_t(n)*4&&data.size()!=16+size_t(n)*4)throw "invalid member layout";
    }
    if(i<1||i>n)throw "member index out of range";
    if(!data.empty())memcpy(&result,data.data()+8+size_t(i-1)*4,4);
    return result;}
  case 12202:case 10323:{
    auto a=(Array*)f.raw(0);int tag=int(f.raw(1));Bytes data;
    auto append=[&](const void* p,int n){
      if(n<0||data.size()+size_t(n)>0x3fffffff)throw "oversized member array";
      if(n)data.insert(data.end(),(const unsigned char*)p,(const unsigned char*)p+n);
    };
    if(!a||a->size<0||a->size>0xfffffff)throw "invalid member array";
    if(tag==5){
      auto r=f.create<ObjectColumn>();
      auto p=static_cast<ObjectColumn*>(((Box*)r)->pointer);
      p->copy(a,f.hooks);return r;
    }
    append(&tag,4);append(&a->size,4);
    if(tag==1||tag==2)append(a->data,a->size*4);
    else for(int i=0;i<a->size;i++){
      void* p=((void**)a->data)[i];int n=size(p);
      append(&n,4);append(p,n);
    }
    if(op==12202&&a->capacity>=0){
      auto m=(RecordMatrix*)a;
      if(m->cols>0){append(&m->cols,4);append(&m->depth,4);}
    }
    return f.bin(data);}
  case 12203:case 10324:{
    if(f.raw(1)==5){
      auto dest=(Array*)f.raw(0);
      if(!size((void*)f.raw(2))){
        ObjectColumn empty;empty.release=f.hooks->release;empty.items.resize(f.raw(3));empty.restore(dest,f.hooks);
      }else f.object<ObjectColumn>(2).restore(dest,f.hooks);
      return 0;
    }
    auto a=(Array*)f.raw(0);int tag=int(f.raw(1));auto data=bytes(f.raw(2));size_t pos=0;
    auto take=[&](int n){
      if(n<0||size_t(n)>data.size()-pos)throw "invalid array field";
      auto p=data.data()+pos;pos+=n;return p;
    };
    auto integer=[&](){int v;memcpy(&v,take(4),4);return v;};
    const bool empty=data.empty();
    if(!empty&&integer()!=tag)throw "array field type mismatch";
    int n=empty?int(f.raw(3)):integer();
    if(!a||n<0||n>0xfffffff||(!empty&&size_t(n)>(data.size()-pos)/4))throw "invalid array field count";
    const int width=tag==1||tag==2?4:8;
    if(a->capacity<0||a->borrowed){
      if(n!=a->size)throw "fixed member array size mismatch";
    }else f.hooks->resize(a,n,0,width);
    if(width==4){
      if(n){if(empty)memset(a->data,0,n*4);else memcpy(a->data,take(n*4),n*4);}
    }else for(int i=0;i<n;i++){
      int len=empty?0:integer();void* p=nullptr;
      if(len){auto src=take(len);p=f.hooks->alloc(len);memcpy(p,src,len);}
      auto& old=((void**)a->data)[i];f.hooks->release(old);old=p;
    }
    if(op==12203&&a->capacity>=0){
      int cols=0,depth=0;
      if(data.size()-pos==8){
        cols=integer();depth=integer();
        if(cols<1||depth<0||n%cols||(depth&&(n/cols)%depth))throw "invalid member dimensions";
      }
      auto m=(RecordMatrix*)a;
      m->cols=cols;m->depth=depth;
    }
    return 0;}
  case 10319:{
    RECT r{};HWND h=(HWND)(INT_PTR)int(f.raw(0));
    auto mode=int(f.raw(1));
    if(mode>=5){
      POINT p{*(int*)f.raw(2),*(int*)f.raw(3)};
      if(!(mode==5?ClientToScreen(h,&p):ScreenToClient(h,&p)))return 0;
      *(int*)f.raw(2)=p.x;*(int*)f.raw(3)=p.y;return 1;
    }
    if(mode>=2){
      r={*(int*)f.raw(2),*(int*)f.raw(3),*(int*)f.raw(4),*(int*)f.raw(5)};
      if(mode==2)return DrawFocusRect((HDC)h,&r);
      if(mode==3)return ClipCursor(&r);
      return FillRect((HDC)h,&r,(HBRUSH)(INT_PTR)int(f.raw(6)));
    }
    if(!(mode?GetClientRect(h,&r):GetWindowRect(h,&r)))return 0;
    *(int*)f.raw(2)=r.left;*(int*)f.raw(3)=r.top;*(int*)f.raw(4)=r.right;*(int*)f.raw(5)=r.bottom;return 1;}
  case 10318:{
    auto owner=f.has(6)?std::to_string(f.raw(6)):std::string{};
    auto selected=ycSelectFiles((const char*)f.raw(1),(const char*)f.raw(2),int(f.raw(3)),(const char*)f.raw(4),int(f.raw(5)),owner.c_str());
    f.array(0,selected);return 0;}
  case 10316:{
    static thread_local HWND form;
    static thread_local int (*progress)(HWND,int,int);
    form=(HWND)f.raw(2);progress=(int(*)(HWND,int,int))f.raw(3);
    MusicFeedback notify=[](int n){if(progress&&IsWindow(form))progress(form,n,0);};
    krnln_SyncPlayMP3(stringArg(f,0).c_str(),int(f.raw(1)),progress?notify:nullptr,f.has(4)?stringArg(f,4).c_str():nullptr);
    return 0;}
  case 10960:case 10961:case 10962:case 10963:case 10964:case 10965:case 10966:case 10967:
  case 10970:case 10971:case 10972:case 10973:case 10974:return yc_spec::execute(f,op);
  case 10910:case 10911:case 10912:case 10913:case 10914:
  case 10915:case 10916:case 10917:case 10918:case 10919:return yc_template::projectCommand(f,op);
  case 10810:case 10811:case 10812:case 10813:case 10814:return yc_template::command(f,op);
  case 10815:{
    RECT r{int(f.raw(0)),int(f.raw(1)),int(f.raw(2)),int(f.raw(3))};
    return PtInRect(&r,POINT{int(f.raw(4)),int(f.raw(5))});
  }
  case 10933:case 10934:case 10935:case 10936:{
    // Version queries return a bounded copy token, never a truncated Win64 pointer.
    static thread_local Bytes block,slice;
    static thread_local unsigned token=0;
    if(op==10933||op==10934){
      Text path=wide((void*)f.raw(0));DWORD unused=0;
      auto n=GetFileVersionInfoSizeW(path.c_str(),&unused);
      if(op==10933)return n;
      if(!n||n>0x4000000||f.raw(2)<n)return 0;
      Bytes data(n);
      if(!GetFileVersionInfoW(path.c_str(),0,n,data.data()))return 0;
      block=std::move(data);f.out(3,block);return 1;
    }
    if(op==10935){
      if(block.empty()||bytes(f.raw(0))!=block)return 0;
      auto key=wide((void*)f.raw(1));void* data=nullptr;UINT len=0;
      if(!VerQueryValueW(block.data(),key.c_str(),&data,&len)||!data)return 0;
      auto p=(unsigned char*)data;
      if(p<block.data()||p>block.data()+block.size())return 0;
      size_t left=block.data()+block.size()-p;
      if(key.find(L"\\\\StringFileInfo\\\\")==0){
        if(len>left/sizeof(wchar_t))return 0;
        auto s=wideToUtf8(Text((wchar_t*)data,len).c_str());
        slice.assign(s.begin(),s.end());slice.push_back(0);
      }else{
        if(len>left)return 0;slice.assign(p,p+len);
      }
      if(++token==0)++token;
      f.out(2,int(token));f.out(3,int(slice.size()));return 1;
    }
    if(!token||unsigned(f.raw(1))!=token||f.raw(2)>slice.size())return 0;
    f.out(0,Bytes(slice.begin(),slice.begin()+f.raw(2)));return 1;
  }
  case 10931:case 10932:{
    MODULEENTRY32W entry{};entry.dwSize=sizeof(entry);
    HANDLE h=(HANDLE)(INT_PTR)int(f.raw(0));
    if(!(op==10931?Module32FirstW(h,&entry):Module32NextW(h,&entry)))return 0;
    f.out(1,entry.dwSize);f.out(2,entry.th32ModuleID);f.out(3,entry.th32ProcessID);
    f.out(4,entry.GlblcntUsage);f.out(5,entry.ProccntUsage);
    f.out(6,int(INT_PTR(entry.modBaseAddr)));f.out(7,entry.modBaseSize);f.out(8,int(INT_PTR(entry.hModule)));
    for(int i=9;i<=10;i++){
      auto dest=(Array*)f.raw(i);
      if(!dest||!dest->data||dest->size<1)return 0;
      auto s=wideToUtf8(i==9?entry.szModule:entry.szExePath);
      for(int j=0;j<dest->size;j++)((int*)dest->data)[j]=j+1<dest->size&&size_t(j)<s.size()?(unsigned char)s[j]:0;
    }
    return 1;}
  case 10816:case 10817:{
    PROCESSENTRY32W pe{};pe.dwSize=sizeof(pe);
    HANDLE h=(HANDLE)(INT_PTR)int(f.raw(0));
    auto names=(Array*)f.raw(10);
    if(!names||names->size<1||!names->data)return 0;
    if(!(op==10816?Process32FirstW(h,&pe):Process32NextW(h,&pe)))return 0;
    f.out(2,pe.cntUsage);f.out(3,pe.th32ProcessID);f.out(4,int(pe.th32DefaultHeapID));
    f.out(5,pe.th32ModuleID);f.out(6,pe.cntThreads);f.out(7,pe.th32ParentProcessID);
    f.out(8,pe.pcPriClassBase);f.out(9,pe.dwFlags);
    auto name=wideToUtf8(pe.szExeFile);auto data=(int*)names->data;
    for(int j=0;j<names->size;j++)data[j]=j<names->size-1&&size_t(j)<name.size()?(unsigned char)name[j]:0;
    return 1;
  }
  case 10317:{
    auto child=(HWND)f.raw(0),parent=(HWND)f.raw(1);
    if(!IsWindow(child)||!IsWindow(parent)||IsChild(child,parent))return false;
    return SetParent(child,parent)!=nullptr;}
  case 10315:{
    auto list=YcMenuState::Skin::decode(bytes(f.raw(0)));
    if(!list)return 0;int count=ImageList_GetImageCount(list);ImageList_Destroy(list);return count;}
  case 10310:case 10311:case 10312:case 10313:case 10314:{
    auto h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);auto& skin=state.customize(h);
    if(op==10310){skin.mark=args[0].reserved>3?int(f.raw(3)):0;skin.hover=(void(*)(HWND,int))f.raw(1);skin.close=(void(*)(HWND))f.raw(2);return 0;}
    COLORREF* colors[]={&skin.from,&skin.to,&skin.bg,&skin.text,&skin.hot,&skin.separator,&skin.disabled,&skin.border,&skin.bar1,&skin.bar2};
    if(op==10312){int k=args[0].reserved>1?int(f.raw(1)):5;return k>=3&&k<=12?*colors[k-3]:0;}
    if(op==10311&&f.raw(1)>=3&&f.raw(1)<=12){
      *colors[f.raw(1)-3]=COLORREF(f.raw(2));DrawMenuBar(h);return 0;
    }
    int key=int(f.raw(1));
    if(op==10313){skin.icons[key]=int(f.raw(2));return 1;}
    if(op==10314){
      auto item=state.items.find(key);if(item==state.items.end()||!item->second.sub)return 0;
      auto& band=skin.bands[item->second.sub];band={bytes(f.raw(2)),!!f.raw(3)};return band.first.size();
    }
    switch(key){
      case 0:{
        COLORREF hues[]={0xffe8d0,0xd0f0e0,0xc0eaff,0xeadceb,0xf0f0f0,0xe3efcb};
        int index=int(f.raw(2));if(index<1||index>6)return 0;
        skin.to=hues[index-1];skin.bg=RGB(250,250,250);skin.from=RGB(245,245,245);break;}
      case 1:if(skin.images)ImageList_Destroy(skin.images);skin.images=YcMenuState::Skin::decode(bytes(f.raw(2)));break;
      case 2:{
        const auto& r=f.object<yc_automation::Font>(2);
        auto dc=GetDC(h);int height=-MulDiv(r.字体大小,GetDeviceCaps(dc,LOGPIXELSY),72);ReleaseDC(h,dc);
        if(skin.font)DeleteObject(skin.font);
        skin.font=CreateFontW(height,0,0,0,r.加粗?FW_BOLD:FW_NORMAL,r.倾斜,r.下划线,r.删除线,DEFAULT_CHARSET,0,0,0,0,r.字体名称.c_str());break;}
      case 3:skin.from=COLORREF(f.raw(2));break;
      case 4:skin.to=COLORREF(f.raw(2));break;
      case 5:skin.bg=COLORREF(f.raw(2));break;
    }
    DrawMenuBar(h);return 1;}
  case 10267:{
    auto h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    auto a=state.items.find(int(f.raw(1))),b=state.items.find(int(f.raw(2)));
    if(a==state.items.end()||b==state.items.end())return 0;
    a->second.route=b->second.command;return 1;
  }
  case 10268:return YcMenuState::active?YcMenuState::active:int(f.raw(0));
  case 10269:{auto h=(HWND)f.raw(0);YcMenuState::get(h).visible(h,int(f.raw(1)),!!f.raw(2));return 0;}
  case 10351:{
    HWND h=(HWND)f.raw(0);
    return YcLocalWindow::local(h)&&PostMessageW(h,UINT(f.raw(1)),WPARAM(f.raw(2)),LPARAM(f.raw(3)));
  }
  case 10350:case 10257:case 10258:case 10221:case 10222:case 10223:case 10224:case 10225:{
    HWND h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    auto found=state.items.find(int(f.raw(1)));if(found==state.items.end())return 0;
    auto item=found->second;
    if(op==10350)return !item.parked;
    if(item.parked){item.parent=item.parked;item.pos=0;}
    if(op==10257){
      int n=GetMenuStringW(item.parent,item.pos,nullptr,0,MF_BYPOSITION);
      Text s(n+1,0);s.resize(GetMenuStringW(item.parent,item.pos,s.data(),n+1,MF_BYPOSITION));
      return f.text(s);
    }
    if(op==10258){
      auto s=wide((void*)f.raw(2));
      MENUITEMINFOW info{sizeof(info)};info.fMask=MIIM_STRING;info.dwTypeData=s.data();
      SetMenuItemInfoW(item.parent,item.pos,TRUE,&info);DrawMenuBar(h);return 0;
    }
    if(op==10221){POINT pt{};GetCursorPos(&pt);
      if(f.has(2))pt.x=int(f.raw(2));if(f.has(3))pt.y=int(f.raw(3));
      SetForegroundWindow(h);
      auto cmd=TrackPopupMenu(item.sub,TPM_RETURNCMD|TPM_RIGHTBUTTON,pt.x,pt.y,0,h,nullptr);
      if(cmd)SendMessageW(h,WM_COMMAND,cmd,0);if(IsWindow(h))PostMessageW(h,WM_NULL,0,0);return cmd;}
    auto flags=GetMenuState(item.parent,item.pos,MF_BYPOSITION);
    if(op==10222)return !!(flags&MF_CHECKED);
    if(op==10224)return !!(flags&(MF_DISABLED|MF_GRAYED));
    if(op==10223)CheckMenuItem(item.parent,item.pos,MF_BYPOSITION|(f.raw(2)?MF_CHECKED:MF_UNCHECKED));
    else EnableMenuItem(item.parent,item.pos,MF_BYPOSITION|(f.raw(2)?MF_GRAYED:MF_ENABLED));
    DrawMenuBar(h);return 0;}
  case 10226:{
    HWND h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    auto b=bytes(f.raw(1));state.removeIcon();if(b.empty())return 1;
    auto& t=state.tray;t.cbSize=sizeof(t);t.hWnd=h;t.uID=1;t.uFlags=NIF_ICON|NIF_MESSAGE|NIF_TIP;
    t.uCallbackMessage=WM_APP+0x18a;state.callback=(void(*)(HWND,int))f.raw(3);
    auto tip=wide((void*)f.raw(2));lstrcpynW(t.szTip,tip.c_str(),128);
    size_t off=0,len=b.size();
    if(len>=22&&b[0]==0&&b[1]==0&&b[2]==1&&b[3]==0){
      DWORD n=0,start=0;memcpy(&n,b.data()+14,4);memcpy(&start,b.data()+18,4);
      if(start>len||n>len-start)return 0;off=start;len=n;
    }
    t.hIcon=CreateIconFromResourceEx(b.data()+off,DWORD(len),TRUE,0x30000,16,16,LR_DEFAULTCOLOR);
    return t.hIcon&&Shell_NotifyIconW(NIM_ADD,&t);}
  `
  for (const owner of ['列表框','组合框']){
    methods.push({op:10227,owner,name:'置项目文本',params:[index,str],ret:'逻辑型'},
      {op:10228,owner,name:'取顶端可见项目',params:[],ret:'整数型'},
      {op:10229,owner,name:'置顶端可见项目',params:[index],ret:'逻辑型'})
  }
  code+=`case 10227:case 10228:case 10229:{
    auto& o=f.object<yc_window::ListBox>(0);auto h=o.window;bool c=o.combo;
    if(op==10228)return SendMessageW(h,c?CB_GETTOPINDEX:LB_GETTOPINDEX,0,0);
    int i=int(f.raw(2));
    if(op==10229)return SendMessageW(h,c?CB_SETTOPINDEX:LB_SETTOPINDEX,i,0)>=0;
    if(i<0||i>=o.size())return 0;
    auto text=wide((void*)f.raw(3));if(!h){o.items[i].first=text;return 1;}
    auto value=SendMessageW(h,c?CB_GETITEMDATA:LB_GETITEMDATA,i,0);int sel=o.selection();
    if(SendMessageW(h,c?CB_INSERTSTRING:LB_INSERTSTRING,i,(LPARAM)text.c_str())<0)return 0;
    SendMessageW(h,c?CB_DELETESTRING:LB_DELETESTRING,i+1,0);
    SendMessageW(h,c?CB_SETITEMDATA:LB_SETITEMDATA,i,value);o.select(sel);return 1;}
    `
  code+=`case 10235:{
    auto encrypted=ycEncryptedFiles.find(int(f.raw(0)));
    auto file=getFileById(int(f.raw(0)));if(!file&&encrypted==ycEncryptedFiles.end())return 0;
    auto read=[&](void* data,size_t size){
      if(!size)return true;
      if(file)return std::fread(data,1,size,file)==size;
      if(size>67108864)return false;
      auto b=yc_core::call(165,{encrypted->second,int(size)});
      if(b.data.size()!=size)return false;
      memcpy(data,b.data.data(),size);return true;
    };
    for(int i=1;i<args[0].reserved;i++){
      int type=args[i].tag;
      if(type==-3){
        auto a=(Array*)f.raw(i);if(!a||a->size<0)return 0;
        for(int j=0;j<a->size;j++){
          std::string s;unsigned char c;
          do{if(!read(&c,1)||s.size()>=16777216)return 0;if(c)s+=char(c);}while(c);
          auto value=f.text(fromUtf8(ycFileTextToUtf8(s).c_str()));
          auto& old=((void**)a->data)[j];f.hooks->release(old);old=(void*)value;
        }
      }else if(type==-1||type==-2){
        auto a=(Array*)f.raw(i);if(!a||a->size<0||!read(a->data,size_t(a->size)*4))return 0;
      }else if(type==1||type==2){
        int n;if(!read(&n,4))return 0;f.out(i,n);
      }else if(type==3){
        std::string s;unsigned char c;
        do{if(!read(&c,1)||s.size()>=16777216)return 0;if(c)s+=char(c);}while(c);f.out(i,fromUtf8(ycFileTextToUtf8(s).c_str()));
      }else if(type==4){
        int n;if(!read(&n,4)||n<0||n>268435456)return 0;
        Bytes b(n);if(!read(b.data(),b.size()))return 0;f.out(i,b);
      }else if(type==6||type==7){long long n;if(!read(&n,8))return 0;f.wideOut(i,n);}
      else return 0;
    }return 1;}
  case 10236:{
    auto a=(Array*)f.raw(1);std::vector<const char*> files;
    for(int i=0;i<a->size;i++)files.push_back(((const char**)a->data)[i]);
    krnln_PlayMP3(int(f.raw(0)),int(files.size()),files.data());return 0;}
  case 10237:{
    auto b=bytes(f.raw(0));int i=int(f.raw(1));if(i<1||size_t(i)>b.size())throw "byte index";
    b[i-1]=unsigned(f.raw(2))&255;return f.bin(b);}
  case 10238:{
    auto h=(HWND)f.raw(0);auto menu=GetMenu(h);
    if(f.raw(1))menu=GetSubMenu(menu,int(f.raw(1))-1);
    if(!menu)return 0;
    bool ok=InsertMenuW(menu,int(f.raw(2)),UINT(f.raw(3)),UINT_PTR(f.raw(4)),wide((void*)f.raw(5)).c_str());
    DrawMenuBar(h);return ok;}
  `
  properties.push({owner:'图片框',name:'播放动画',type:'逻辑型',read:10239,write:10240})
  code+='case 10239:return f.object<yc_window::Canvas>(0).playing();case 10240:f.object<yc_window::Canvas>(0).play(f.raw(1)!=0);return 0;\n'
  methods.push({owner:'窗口',name:'置外形图片',op:10241,params:[['字节集',1,0,0],['整数型',1,0,0]],ret:'逻辑型'},
    {owner:'',name:'调用关于窗口',op:10242,params:[['整数型',0,0,0],['文本型',0,0,0],['文本型',1,0,0],['整数型',1,0,0],['文本型',1,0,0],['整数型',1,0,0]],ret:'逻辑型'})
  code+=`case 10241:{
    auto h=f.object<yc_window::Unit>(0).h;
    auto data=bytes(f.raw(2));if(data.empty())return SetWindowRgn(h,nullptr,TRUE);
    yc_window::Canvas c;
    int width=c.pictureOp(data,nullptr,10211),height=c.pictureOp(data,nullptr,10212);
    if(width<=0||height<=0||width>16384||height>16384||width*height>16777216)return 0;
    c.resize(width,height);c.setPicture(std::move(data));
    auto key=f.has(3)?int(f.raw(3)):c.pixel(0,0);
    HRGN shape=CreateRectRgn(0,0,0,0);
    for(int y=0;y<height;y++){
      int start=-1;
      for(int x=0;x<=width;x++){
        if(x<width&&c.pixel(x,y)!=key){if(start<0)start=x;}
        else if(start>=0){
          HRGN span=CreateRectRgn(start,y,x,y+1);
          CombineRgn(shape,shape,span,RGN_OR);DeleteObject(span);start=-1;
        }
      }
    }
    if(SetWindowRgn(h,shape,TRUE))return 1;DeleteObject(shape);return 0;}
  case 10242:{
    auto path=wide((void*)f.raw(4));auto icon=path.empty()?nullptr:ExtractIconW(GetModuleHandleW(nullptr),path.c_str(),UINT(f.raw(5)));
    if((UINT_PTR)icon<=1)icon=nullptr;
    auto ok=ShellAboutW((HWND)f.raw(0),wide((void*)f.raw(1)).c_str(),wide((void*)f.raw(2)).c_str(),icon);
    if(icon)DestroyIcon(icon);return ok;}
  case 10284:YcAppearance::get((HWND)f.raw(0)).backgroundMusic=bytes(f.raw(1));return 0;
  case 10243:{
    auto a=(Array*)f.raw(2);std::vector<MusicTrack> tracks;
    for(int i=0;i<a->size;i++)tracks.push_back(makeTrack(((const char**)a->data)[i],nullptr));
    music().play(std::move(tracks),int(f.raw(0)),int(f.raw(1)));return 0;}
  case 10244:{
    auto name=wide((void*)f.raw(0));int size=int(f.raw(2));if(size<=0||size>32768)return 0;
    Text result(size,0);auto n=GetShortPathNameW(name.c_str(),result.data(),size);
    if(n&&n<DWORD(size)){result.resize(n);f.out(1,result);}return n;}
  `
  const listOwner='选择列表框'
  for(const [op,name,params,ret] of [
    [10281,'允许',[index,['逻辑型',0,0,0]],'逻辑型'],
    [10080,'选中项目',[index,['逻辑型',1,0,0]],'逻辑型'],[10081,'是否被选中',[index],'逻辑型'],
    [10082,'置项目数值',[index,index],'逻辑型'],[10083,'置项目文本',[index,str],'逻辑型'],
    [10084,'置顶端可见项目',[index],'逻辑型']
  ])methods.push({op,name,params,ret,owner:listOwner})
  properties.push({owner:listOwner,name:'现行选中项',type:'整数型',read:10085,write:10086},
    {owner:'月历',name:'首选择日',type:'日期时间型',read:10352,write:10353},
    {owner:'月历',name:'今天',type:'日期时间型',read:10245,write:10246},
    {owner:'日期框',name:'最小日期',type:'日期时间型',read:10271,write:10272},
    {owner:'日期框',name:'最大日期',type:'日期时间型',read:10273,write:10274},
    {owner:'日期框',name:'今天',type:'日期时间型',read:10088,write:10089},
    {owner:'选择夹',name:'现行子夹',type:'整数型',read:10090,write:10091})
  methods.push({op:10092,name:'取子夹数目',owner:'选择夹',params:[],ret:'整数型'},
    {op:10093,name:'取子夹名称',owner:'选择夹',params:[index],ret:'文本型'})
  code+=`case 10281:{
    HWND h=f.object<yc_window::ListBox>(0).window;
    int i=int(f.raw(2)),n=SendMessageW(h,LB_GETCOUNT,0,0);
    if(i<0||i>=n)return 0;
    DWORD_PTR ref=(DWORD_PTR)GetPropW(h,L"ycLockedItems");
    if(!ref){
      auto state=new YcLockedItems;
      ref=(DWORD_PTR)state;
      if(!SetPropW(h,L"ycLockedItems",state)||!SetWindowSubclass(h,YcLockedItems::proc,1,ref)){
        RemovePropW(h,L"ycLockedItems");delete state;return 0;
      }
    }
    auto& rows=((YcLockedItems*)ref)->rows;
    rows.resize(n,-1);rows[i]=f.raw(3)?-1:SendMessageW(h,LB_GETSEL,i,0);
    return 1;
  }
  case 10080:case 10081:case 10082:case 10083:case 10084:case 10085:case 10086:{
    auto h=f.object<yc_window::ListBox>(0).window;int i=int(f.raw(2));
    switch(op){
    case 10080:return SendMessageW(h,LB_SETSEL,!f.has(3)||f.raw(3),i)!=LB_ERR;
    case 10081:return SendMessageW(h,LB_GETSEL,i,0)>0;
    case 10082:return SendMessageW(h,LB_SETITEMDATA,i,f.raw(3))!=LB_ERR;
    case 10083:{auto data=SendMessageW(h,LB_GETITEMDATA,i,0);auto sel=SendMessageW(h,LB_GETSEL,i,0);
      if(sel==LB_ERR||SendMessageW(h,LB_INSERTSTRING,i,(LPARAM)wide((void*)f.raw(3)).c_str())<0)return 0;
      SendMessageW(h,LB_DELETESTRING,i+1,0);SendMessageW(h,LB_SETITEMDATA,i,data);SendMessageW(h,LB_SETSEL,sel,i);return 1;}
    case 10084:return SendMessageW(h,LB_SETTOPINDEX,i,0)!=LB_ERR;
    case 10085:return SendMessageW(h,LB_GETCARETINDEX,0,0);
    default:SendMessageW(h,LB_SETCARETINDEX,f.raw(1),0);return 0;}}
    case 10087:f.object<yc_window::Unit>(0).h=(HWND)f.raw(1);return 0;
    case 10352:case 10353:{
      auto h=f.object<yc_window::Unit>(0).h;
      SYSTEMTIME st[2]{};double date=0;
      bool multiple=(GetWindowLongW(h,GWL_STYLE)&MCS_MULTISELECT)!=0;
      if(op==10352){
        if(SendMessageW(h,multiple?MCM_GETSELRANGE:MCM_GETCURSEL,0,(LPARAM)st))SystemTimeToVariantTime(st,&date);
        return f.numeric(date);
      }
      if(VariantTimeToSystemTime(f.number<double>(f.raw(1)),st)){
        st[1]=st[0];SendMessageW(h,multiple?MCM_SETSELRANGE:MCM_SETCURSEL,0,(LPARAM)st);
      }
      return 0;
    }
    case 10245:{SYSTEMTIME st{};double date=0;if(SendMessageW(f.object<yc_window::Unit>(0).h,MCM_GETTODAY,0,(LPARAM)&st))SystemTimeToVariantTime(&st,&date);return f.numeric(date);}
    case 10246:{SYSTEMTIME st{};if(VariantTimeToSystemTime(f.number<double>(f.raw(1)),&st))SendMessageW(f.object<yc_window::Unit>(0).h,MCM_SETTODAY,0,(LPARAM)&st);return 0;}
    case 10380:case 10381:case 10382:case 10383:
    case 10388:case 10389:case 10390:case 10391:{
      std::vector<yc_core::Value> fields{args[1].tag==3?yc_core::Value(wide((void*)f.raw(1)).c_str()):yc_core::Value(int(f.raw(1)))};
      bool named=op>=10388;
      if(named){
        if(f.raw(0)>1&&args[2].tag==3)fields.emplace_back(wide((void*)f.raw(2)).c_str());
        else fields.emplace_back();
        op-=8;
      }
      auto r=yc_core::call(named?394:392,fields);
      if(op==10383)return f.bin(r.data);
      double n=r.type==0x80000601||r.type==0x80000003?r.date():r.type==0x80000004?wcstod(r.text().c_str(),nullptr):r.integer();
      if(op==10382)return f.numeric(n);
      return op==10380?n!=0:int(n);
    }
    case 10247:return krnln_like(stringArg(f,0).c_str(),stringArg(f,1).c_str());
    case 10271:case 10272:case 10273:case 10274:{
      auto h=f.object<yc_window::Unit>(0).h;
      SYSTEMTIME range[2]{};auto flags=SendMessageW(h,DTM_GETRANGE,0,(LPARAM)range);
      int side=op>=10273,mask=side?GDTR_MAX:GDTR_MIN;
      if(op&1){
        double date=0;if(flags&mask)SystemTimeToVariantTime(&range[side],&date);
        return f.numeric(date);
      }
      double date=f.number<double>(f.raw(1));
      if(!date)flags&=~mask;
      else if(VariantTimeToSystemTime(date,&range[side]))flags|=mask;
      else return 0;
      SendMessageW(h,DTM_SETRANGE,flags,(LPARAM)range);return 0;
    }
    case 10088:{SYSTEMTIME st{};double date=0;if(SendMessageW(f.object<yc_window::Unit>(0).h,DTM_GETSYSTEMTIME,0,(LPARAM)&st)==GDT_VALID)SystemTimeToVariantTime(&st,&date);return f.numeric(date);}
    case 10089:{SYSTEMTIME st{};if(VariantTimeToSystemTime(f.number<double>(f.raw(1)),&st))SendMessageW(f.object<yc_window::Unit>(0).h,DTM_SETSYSTEMTIME,GDT_VALID,(LPARAM)&st);return 0;}
    case 10090:return TabCtrl_GetCurSel(f.object<yc_window::Unit>(0).h);
    case 10091:TabCtrl_SetCurSel(f.object<yc_window::Unit>(0).h,int(f.raw(1)));return 0;
    case 10092:return TabCtrl_GetItemCount(f.object<yc_window::Unit>(0).h);
    case 10093:{wchar_t s[1024]{};TCITEMW t{};t.mask=TCIF_TEXT;t.pszText=s;t.cchTextMax=1024;SendMessageW(f.object<yc_window::Unit>(0).h,TCM_GETITEMW,f.raw(2),(LPARAM)&t);return f.text(std::wstring(s));}
    case 10094:{auto h=f.object<yc_window::Unit>(0).h;auto text=wide((void*)f.raw(1));TCITEMW t{};t.mask=TCIF_TEXT;t.pszText=text.data();return SendMessageW(h,TCM_INSERTITEMW,TabCtrl_GetItemCount(h),(LPARAM)&t);}
    `
  properties.push({owner:'组合框',name:'类型',type:'整数型',read:10355,write:10356})
  code+=`case 10355:case 10356:{
    auto h=f.object<yc_window::ListBox>(0).window;
    COMBOBOXINFO info{sizeof(COMBOBOXINFO)};
    if(!GetComboBoxInfo(h,&info))return 0;
    int style=GetWindowLongW(h,GWL_STYLE)&3;
    if(op==10355)return style==CBS_SIMPLE?0:style==CBS_DROPDOWNLIST||(GetWindowLongW(info.hwndItem,GWL_STYLE)&ES_READONLY)?2:1;
    if(style==CBS_DROPDOWN&&info.hwndItem){
      auto mode=int(f.raw(1));
      if(mode==1||mode==2)SendMessageW(info.hwndItem,EM_SETREADONLY,mode==2,0);
    }
    return 0;
  }\n`
  properties.push({owner:'组合框',name:'起始选择位置',type:'整数型',read:10825,write:10826})
  code+=`case 10825:{auto h=f.object<yc_window::ListBox>(0).window;DWORD start=0;SendMessageW(h,CB_GETEDITSEL,(WPARAM)&start,0);return start;}
    case 10826:{auto h=f.object<yc_window::ListBox>(0).window;int start=int(f.raw(1));SendMessageW(h,CB_SETEDITSEL,0,MAKELPARAM(start,start));return 0;}`
  properties.push({owner:'组合框',name:'被选择字符数',type:'整数型',read:10393,write:10394})
  properties.push({owner:'组合框',name:'内容',type:'文本型',read:10039,write:10040})
  for(const owner of ['组合框','列表框'])properties.push({owner,name:'自动排序',type:'逻辑型',read:10300,write:10301})
  code+=`case 10300:return f.object<yc_window::ListBox>(0).sorted;
    case 10301:f.object<yc_window::ListBox>(0).sortItems(!!f.raw(1));return 0;
    case 10035:return f.create<yc_window::ListBox>();
    case 10047:yc_window::GraphButton::attach((HWND)f.raw(0),bytes(f.raw(1)));return 0;
    case 10043:SetFocus((HWND)f.raw(0));return 0;
    case 10044:{auto& o=f.object<yc_window::ListBox>(0);int i=int(f.raw(2));
      if(i>=0 && i<o.size()){
        if(o.window)SendMessageW(o.window,o.combo?CB_DELETESTRING:LB_DELETESTRING,i,0);
        else o.items.erase(o.items.begin()+i);
      }return 0;}
    case 10036:f.object<yc_window::ListBox>(0).clear();return 0;
    case 10037:return f.object<yc_window::ListBox>(0).selection();
    case 10038:f.object<yc_window::ListBox>(0).select(int(f.raw(1)));return 0;
    case 10393:{auto h=f.object<yc_window::ListBox>(0).window;DWORD a=0,b=0;SendMessageW(h,CB_GETEDITSEL,(WPARAM)&a,(LPARAM)&b);return b-a;}
    case 10394:{auto h=f.object<yc_window::ListBox>(0).window;DWORD a=0;SendMessageW(h,CB_GETEDITSEL,(WPARAM)&a,0);
      int v=int(f.raw(1));SendMessageW(h,CB_SETEDITSEL,0,MAKELPARAM(a,v<0?-1:a+v));return 0;}
    case 10039:{auto h=f.object<yc_window::ListBox>(0).window;std::wstring s(GetWindowTextLengthW(h)+1,0);
      s.resize(GetWindowTextW(h,s.data(),int(s.size())));return f.text(s);}
    case 10040:SetWindowTextW(f.object<yc_window::ListBox>(0).window,wide((void*)f.raw(1)).c_str());return 0;
    case 10041:{auto& o=f.object<yc_window::ListBox>(0);o.window=(HWND)f.raw(1);o.combo=true;return 0;}
    case 10042:return f.object<yc_window::ListBox>(0).add(wide((void*)f.raw(1)),0);\n`
  code+=`case 10028:return f.create<yc_window::Unit>();
    case 10029:return f.box(yc_window::Unit{(HWND)f.raw(0)});\n`
  methods.push({op:10045,name:'置写出位置',owner:'画板',params:[['整数型',0,0,0],['整数型',0,0,0]],ret:'无返回值',array:false,table:false})
  methods.push({op:10046,name:'滚动写行',owner:'画板',params:[['通用型',1,0,0]],variadic:true,ret:'无返回值',array:false,table:false})
  code+=`case 10045:{auto& o=f.object<yc_window::Canvas>(0);o.cursorX=int(f.raw(2));o.cursorY=int(f.raw(3));return 0;}
    case 10046:{std::wstring s;for(int i=2;i<2+int(f.raw(1));++i)if(f.has(i))s+=f.any<yc_automation::Value>(i).text();
      f.object<yc_window::Canvas>(0).writeLine(s);return 0;}\n`
  methods.push({op:10050,name:'打开',owner:'通用对话框',params:[],ret:'逻辑型',array:false,table:false})
  code+=`case 10048:return f.create<yc_window::CommonDialog>();
    case 10049:f.object<yc_window::CommonDialog>(0).owner=(HWND)f.raw(1);return 0;
    case 10050:return f.object<yc_window::CommonDialog>(0).open();\n`
  let dialogOp=10500
  for (const [type,fields] of Object.entries({
    整数型:{类型:'type',初始过滤器:'index',字体颜色:'color',字体大小:'size'},
    逻辑型:{创建时提示:'create',文件必须存在:'exists',文件覆盖提示:'overwrite',目录必须存在:'pathExists',不改变目录:'keepDir',加粗:'bold',倾斜:'italic',删除线:'strike',下划线:'underline'},
    文本型:{标题:'title',文件名:'file',过滤器:'filter',初始目录:'directory',默认文件后缀:'extension',字体名称:'face'}
  })) for(const [name,key] of Object.entries(fields)){
    const read=dialogOp++,write=dialogOp++,field='f.object<yc_window::CommonDialog>(0).'+key
    properties.push({owner:'通用对话框',name,type,read,write})
    code+='case '+read+':return '+(type==='文本型'?'f.text('+field+')':field)+';\n'
    code+='case '+write+':'+field+'='+(type==='文本型'?'wide((void*)f.raw(1))':'int(f.raw(1))')+';return 0;\n'
  }
  for (const [op,name] of [[10051,'重画'],[10052,'允许重画'],[10053,'禁止重画']]){
    methods.push({op,name,owner:'画板',params:[],ret:'无返回值',array:false,table:false})
  }
  code+=`case 10051:case 10052:case 10053:{
    auto& o=f.object<yc_window::Canvas>(0);HWND h=o.nativeWindow();
    if(!h)return 0;
    if(op!=10051){o.redraw=op==10052;SendMessageW(h,WM_SETREDRAW,o.redraw,0);}
    if(op!=10053)RedrawWindow(h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);
    return 0;}\n`
  code+=`case 10057:{
    auto d=new yc_window::Decoration{};
    d->kind=int(f.raw(1));d->background=int(f.raw(2));d->shape=int(f.raw(3));d->style=int(f.raw(4));
    d->width=int(f.raw(5));d->stroke=int(f.raw(6));d->fill=int(f.raw(7));d->visitedColor=int(f.raw(8));
    d->hoverColor=int(f.raw(9));d->address=wide((void*)f.raw(10));
    yc_window::Decoration::attach((HWND)f.raw(0),d);return 0;}
    case 10058:{
      HWND h=(HWND)f.raw(0);
      SendMessageW(h,TBM_SETRANGEMIN,FALSE,int(f.raw(1)));
      SendMessageW(h,TBM_SETRANGEMAX,FALSE,int(f.raw(2)));
      SendMessageW(h,TBM_SETPAGESIZE,0,int(f.raw(3)));
      SendMessageW(h,TBM_SETLINESIZE,0,int(f.raw(4)));
      SendMessageW(h,TBM_SETTICFREQ,int(f.raw(5)),0);
      SendMessageW(h,TBM_SETPOS,TRUE,int(f.raw(6)));return 0;}
    case 10059:{MSG m{};while(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){
      if(m.message==WM_QUIT){PostQuitMessage(int(m.wParam));break;}
      TranslateMessage(&m);DispatchMessageW(&m);
    }return 0;}\n`
  methods.push({op:10059,name:'处理事件',owner:'',params:[],ret:'无返回值',array:false,table:false})
  methods.push({op:10060,name:'取命令行',owner:'',params:[['文本型',0,1,1]],ret:'无返回值',array:false,table:false})
  code+=`case 10060:{
    int count=0;
    auto argv=CommandLineToArgvW(GetCommandLineW(),&count);
    if(!argv)throw "CommandLineToArgvW failed";
    struct Args { LPWSTR* ptr; ~Args(){LocalFree(ptr);} } guard{argv};
    std::vector<Text> values;
    for(int i=1;i<count;++i)values.emplace_back(argv[i]);
    f.array(0,values);
    return 0;}\n`
  methods.push(
    {op:10061,name:'标准输入',owner:'',params:[['逻辑型',1,0,0]],ret:'文本型',array:false,table:false},
    {op:10062,name:'标准输出',owner:'',params:[['整数型',1,0,0],['通用型',0,0,0]],variadic:true,ret:'无返回值',array:false,table:false})
  code+=`case 10061:{
    HANDLE h=GetStdHandle(STD_INPUT_HANDLE);
    DWORD mode=0,n=0;
    Text line;
    if(GetConsoleMode(h,&mode)){
      wchar_t buf[2050];
      const bool hide=f.has(0)&&!f.raw(0);
      if(hide&&!SetConsoleMode(h,mode&~ENABLE_ECHO_INPUT))return f.text(line);
      BOOL ok=ReadConsoleW(h,buf,2050,&n,nullptr);
      if(hide)SetConsoleMode(h,mode);
      if(ok)line.assign(buf,n);
    }else{
      std::string bytes;
      char ch;
      while(ReadFile(h,&ch,1,&n,nullptr)&&n){
        if(ch==10)break;
        if(bytes.size()<8192)bytes+=ch;
      }
      line=fromUtf8(bytes.c_str());
    }
    while(!line.empty()&&(line.back()==10||line.back()==13))line.pop_back();
    if(line.size()>2048)line.resize(2048);
    return f.text(line);}
  case 10062:{
    HANDLE h=GetStdHandle(f.has(1)&&f.raw(1)==2?STD_ERROR_HANDLE:STD_OUTPUT_HANDLE);
    Text s;
    for(int i=2;i<=int(f.raw(0));++i){
      if(args[i].tag==3)s+=wide((void*)f.raw(i));
      else if(args[i].tag==2)s+=f.raw(i)?L"真":L"假";
      else if(args[i].tag==6)s+=std::to_wstring(f.number<long long>(f.raw(i)));
      else s+=f.any<yc_automation::Value>(i).text();
    }
    DWORD mode=0,n=0;
    if(GetConsoleMode(h,&mode)){
      for(size_t pos=0;pos<s.size();pos+=n)
        if(!WriteConsoleW(h,s.data()+pos,DWORD(s.size()-pos),&n,nullptr)||!n)break;
    }else{
      std::string bytes(WideCharToMultiByte(CP_UTF8,0,s.data(),int(s.size()),nullptr,0,nullptr,nullptr),0);
      WideCharToMultiByte(CP_UTF8,0,s.data(),int(s.size()),bytes.data(),int(bytes.size()),nullptr,nullptr);
      for(size_t pos=0;pos<bytes.size();pos+=n)
        if(!WriteFile(h,bytes.data()+pos,DWORD(bytes.size()-pos),&n,nullptr)||!n)break;
    }
    return 0;}
  case 10340:{
    HWND h=(HWND)f.raw(0);
    if(!IsWindow(h))return 0;
    auto& p=YcAppearance::get(h);
    p.unitName=wide((void*)f.raw(1));
    p.unitType=wide((void*)f.raw(2));
    return 0;}\n`
  methods.push({op:10270,name:'分割字节集',owner:'',params:[['字节集',0,0,0],['字节集',1,0,0],['整数型',1,0,0]],ret:'字节集',array:true,table:false})
  code+=`case 10270:{
    const auto src=bytes(f.raw(2)),sep=f.has(3)?bytes(f.raw(3)):Bytes{0};
    const int limit=int(f.raw(4));
    std::vector<Bytes> parts;
    if(!src.empty()){
      auto pos=src.begin();
      while(!sep.empty() && (limit<=0||int(parts.size())<limit-1)){
        auto next=std::search(pos,src.end(),sep.begin(),sep.end());
        if(next==src.end())break;
        parts.emplace_back(pos,next);
        pos=next+sep.size();
      }
      parts.emplace_back(pos,src.end());
    }
    f.array(0,parts);return 0;
  }\n`
  methods.push({op:10282,name:'取配置节名',owner:'',params:[['文本型',0,0,0]],ret:'文本型',array:true,table:false})
  code+=`case 10282:{
    auto file=wide((void*)f.raw(2));
    std::vector<wchar_t> buffer(512);
    for(;;){
      DWORD n=GetPrivateProfileSectionNamesW(buffer.data(),DWORD(buffer.size()),file.c_str());
      if(n<buffer.size()-2)break;
      if(buffer.size()>=1<<24)throw "INI section list too large";
      buffer.resize(buffer.size()*2);
    }
    std::vector<Text> result;
    for(auto p=buffer.data();*p;p+=wcslen(p)+1)result.emplace_back(p);
    f.array(0,result);return 0;
  }\n`
  methods.push({op:10063,name:'分割文本',owner:'',params:[['文本型',0,0,0],['文本型',1,0,0],['整数型',1,0,0]],ret:'文本型',array:true,table:false})
  code+='case 10063:return yc_text::split(f,legacyText);\n'
  // Conversion intrinsics called directly by the typed native frontend.
  code+=`case 10309:{
    float value=float(f.number<double>(f.raw(0)));
    Bytes data(sizeof(value));memcpy(data.data(),&value,sizeof(value));return f.bin(data);}
  case 10064:{
    auto a=(Array*)f.raw(0);
    const int width=int(f.raw(1));
    if(!a||a->size<0||(width!=1&&width!=2&&width!=4)||a->size>0x3fffffff/width)throw "invalid integer array";
    Bytes data(size_t(a->size)*width);
    for(int i=0;i<a->size;i++)memcpy(data.data()+size_t(i)*width,static_cast<int*>(a->data)+i,width);
    return f.bin(data);}
  case 10358:{
    // 标量到字节集：按声明宽度读取变量地址处的原始字节（小端），供到字节集(字节型/短整数型)使用。
    auto address=(void*)f.raw(0);
    const int width=int(f.raw(1));
    if(!address||(width!=1&&width!=2&&width!=4&&width!=8))throw "invalid scalar bytes";
    Bytes data;data.resize(size_t(width));memcpy(data.data(),address,size_t(width));return f.bin(data);}
  case 12153:case 10259:{
    auto parent=(HWND)f.raw(0);
    Text data=wide((void*)f.raw(1)),prefix=wide((void*)f.raw(2)),type=wide((void*)f.raw(3));
    if(op==12153){
      if(!parent)return 0;
      auto& form=f.object<yc_window::Unit>(0);
      parent=form.h;
      if(form.formId<=0||!IsWindow(parent)||GetWindowThreadProcessId(parent,nullptr)!=GetCurrentThreadId())return 0;
      size_t pos=0;
      for(int i=1;i<form.formId;i++){
        pos=data.find(12,pos);
        if(pos==Text::npos)return 0;
        ++pos;
      }
      data=data.substr(pos,data.find(12,pos)-pos);
    }
    int id=1;while(ycMatches.count(id))++id;
    auto& matches=ycMatches[id];
    for(size_t pos=0;pos<data.size();){
      size_t a=data.find(9,pos),b=data.find(9,a+1),c=data.find(10,b+1);
      if(a==Text::npos||b==Text::npos||c==Text::npos)break;
      auto h=GetDlgItem(parent,_wtoi(data.c_str()+pos));
      Text name=data.substr(a+1,b-a-1),kind=data.substr(b+1,c-b-1);
      pos=c+1;
      if(!h||(!type.empty()&&type!=kind))continue;
      if(!prefix.empty()&&(prefix[0]=='@'?name!=prefix.substr(1):name.find(prefix)!=0))continue;
      auto& p=YcAppearance::get(h);
      int mark=_wtoi(p.note.c_str());
      if(mark<int(f.raw(4))||mark>int(f.raw(5)))continue;
      p.unitName=name;p.unitType=kind;
      matches.push_back(h);
    }
    return id;
  }
  case 10260:case 10261:{
    auto it=ycMatches.find(int(f.raw(0)));
    if(op==10260)return it==ycMatches.end()?0:it->second.size();
    size_t i=size_t(f.raw(1));
    HWND h=it!=ycMatches.end()&&i<it->second.size()?it->second[i]:nullptr;
    return f.box(yc_window::Unit{IsWindow(h)?h:nullptr});
  }
  case 10262:ycMatches.erase(int(f.raw(0)));return 0;
  case 10263:case 10264:{
    auto h=f.object<yc_window::Unit>(0).h;
    if(!IsWindow(h))return f.text(Text{});
    auto& p=YcAppearance::get(h);
    return f.text(op==10263?p.unitName:p.unitType);
  }
  case 10285:case 10255:{
    HWND src=(HWND)f.raw(0), parent=GetParent(src);
    wchar_t cls[256]={};
    RECT r{};
    if(!parent||!GetClassNameW(src,cls,256)||!GetWindowRect(src,&r))
      return op==10285?f.create<yc_window::Canvas>():f.create<yc_window::Unit>();
    MapWindowPoints(nullptr,parent,(POINT*)&r,2);
    HWND h=CreateWindowExW(GetWindowLongW(src,GWL_EXSTYLE),cls,yc_window::Unit{src}.title().c_str(),
      GetWindowLongW(src,GWL_STYLE),r.left,r.top,r.right-r.left,r.bottom-r.top,parent,
      (HMENU)(INT_PTR)GetDlgCtrlID(src),GetModuleHandleW(nullptr),nullptr);
    if(h){
      auto& a=YcAppearance::get(src);auto& b=YcAppearance::get(h);
      if(auto d=yc_window::Decoration::find(src))yc_window::Decoration::attach(h,new yc_window::Decoration(*d));
      if(auto button=(yc_window::GraphButton*)GetPropW(src,L"ycGraphButton")){
        yc_window::GraphButton::attach(h,button->serialize());
        if(auto copy=(yc_window::GraphButton*)GetPropW(h,L"ycGraphButton"))copy->transparent=button->transparent;
      }
      b.events=a.events;
      for(auto& e:b.events)SetWindowSubclass(h,e.second.first,e.first,e.second.second);
      b.note=a.note;b.bg=a.bg;b.fg=a.fg;b.picture=a.picture;
      LOGFONTW lf{};
      if(GetObjectW((HFONT)SendMessageW(src,WM_GETFONT,0,0),sizeof(lf),&lf)){
        b.font=CreateFontIndirectW(&lf);
        SendMessageW(h,WM_SETFONT,(WPARAM)b.font,TRUE);
      }
      InvalidateRect(h,nullptr,TRUE);
    }
    if(op==10285){
      auto value=f.create<yc_window::Canvas>();
      if(h)static_cast<yc_window::Canvas*>(((Box*)value)->pointer)->attach(h);
      return value;
    }
    return f.box(yc_window::Unit{h});
  }
  case 10286:return IsWindowVisible(f.object<yc_window::Canvas>(0).nativeWindow());
  case 10287:ShowWindow(f.object<yc_window::Canvas>(0).nativeWindow(),f.raw(1)?SW_SHOWNA:SW_HIDE);return 0;
  case 10288:return DestroyWindow(f.object<yc_window::Canvas>(0).nativeWindow());
  case 10256:{
    Text s=L"{";
    for(auto n:bytes(f.raw(0))){if(s.size()>1)s+=L", ";s+=std::to_wstring(unsigned(n));}
    return f.text(s+L"}");
  }
  case 10254:{
    HWND parent=(HWND)f.raw(0);
    int kind=int(f.raw(2));
    if(kind==-1){
      auto state=(YcMenuState*)GetPropW(parent,L"ycMenuState");
      return f.box(yc_window::Unit{state&&state->skin&&state->skin->mark==int(f.raw(1))?parent:nullptr});
    }
    for(HWND h=GetWindow(parent,GW_CHILD);h;h=GetWindow(h,GW_HWNDNEXT)){
      auto p=(YcAppearance*)GetPropW(h,L"ycAppearance");
      if(p && !p->note.empty() && wcstol(p->note.c_str(),nullptr,10)==int(f.raw(1))){
        if(kind!=-2)return f.box(yc_window::Unit{h});
        auto box=GetPropW(h,L"ycCanvasBox");
        if(!box)continue;
        auto count=reinterpret_cast<LONG*>(box)-2;
        if(*count!=-1)InterlockedIncrement(count);
        return (Word)box;
      }
    }
    if(kind==-2)return f.create<yc_window::Canvas>();
    return f.create<yc_window::Unit>();
  }
  case 10253:SendMessageW((HWND)f.raw(0),BM_CLICK,0,0);return 0;
  case 10252:return wide((void*)f.raw(0)).compare(wide((void*)f.raw(1)));
  case 10359:{
    // 取字节集数据（字节型/短整数型/整数型）：一基索引；尾部不足定宽时高位补零，游标越过末尾置 -1。
    auto data=bytes(f.raw(0));
    int* cursor=args[1].tag==8?(int*)f.raw(1):nullptr;
    const int width=int(f.raw(2));
    const bool signedShort=int(f.raw(3))!=0;
    int pos=cursor?*cursor:int(f.raw(1));
    if(pos<1)pos=1;
    const size_t start=size_t(pos-1);
    size_t avail=start<data.size()?data.size()-start:0;
    if(avail>size_t(width))avail=size_t(width);
    // 游标模式沿用原有契约：尾部不足定宽时返回 0 并把游标标为 -1；
    // 字面量位置读取时尾部不足则高位补零（性能测试项188）。
    if(cursor&&avail<size_t(width)){*cursor=-1;return 0;}
    long long value=0;
    if(avail)memcpy(&value,data.data()+start,avail);
    if(signedShort&&avail==2&&width==2&&(data[start+1]&0x80))value|=~0LL<<16;
    if(cursor)*cursor=start+size_t(width)<data.size()?int(start+size_t(width)+1):-1;
    return int(value);
  }
  case 10357:case 10251:{
    const auto data=bytes(f.raw(0));
    int* cursor=args[1].tag==8?(int*)f.raw(1):nullptr;
    int pos=cursor?*cursor:int(f.raw(1));
    double result=0;
    int width=op==10357?4:8;
    if(pos>0 && size_t(pos)+width-1<=data.size()){
      if(width==4){float single;memcpy(&single,data.data()+pos-1,4);result=single;}
      else memcpy(&result,data.data()+pos-1,8);
      if(cursor)*cursor=size_t(pos)+width-1<data.size()?pos+width:-1;
    }else if(cursor)*cursor=-1;
    return f.numeric(result);
  }
  case 10065:{
    auto data=bytes(f.raw(0));
    int* cursor=f.raw(2)?(int*)f.raw(1):nullptr;
    int pos=cursor?*cursor:int(f.raw(1));
    if(pos<1||size_t(pos)>data.size()){if(cursor)*cursor=-1;return f.text(L"");}
    size_t start=size_t(pos-1),end=start;
    while(end<data.size()&&data[end])++end;
    if(cursor)*cursor=end+1>=data.size()?-1:int(end+2);
    const char* src=(const char*)data.data()+start;
    int size=int(end-start);
    if(size>=3&&!memcmp(src,"\\xef\\xbb\\xbf",3)){src+=3;size-=3;}
    if(!size)return f.text(L"");
    UINT page=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,src,size,nullptr,0)?CP_UTF8:936;
    Text result(MultiByteToWideChar(page,0,src,size,nullptr,0),0);
    if(!result.empty())MultiByteToWideChar(page,0,src,size,result.data(),int(result.size()));
    return f.text(result);}\n`
  code+=`case 10250:{
    auto& o=f.object<yc_window::ListBox>(0);auto text=wide((void*)f.raw(2));
    if(o.window)return SendMessageW(o.window,CB_SELECTSTRING,-1,(LPARAM)text.c_str());
    for(int i=0;i<o.size();i++)if(!o.items[i].first.find(text)){o.select(i);return i;}
    return -1;}
  case 10249:case 10066:case 10067:case 10068:{
    auto& o=f.object<yc_window::ListBox>(0);int i=int(f.raw(2));
    if(op==10067){
      if(i<0||i>o.size())i=o.size();
      Text text=wide((void*)f.raw(3));int data=int(f.raw(4));
      if(!o.window){o.items.insert(o.items.begin()+i,{text,data});if(o.selected>=i)o.selected++;return i;}
      int result=int(SendMessageW(o.window,o.combo?CB_INSERTSTRING:LB_INSERTSTRING,i,(LPARAM)text.c_str()));
      if(result>=0)SendMessageW(o.window,o.combo?CB_SETITEMDATA:LB_SETITEMDATA,result,data);
      return result;
    }
    if(i<0||i>=o.size())return 0;
    if(op==10249){
      if(o.window)return SendMessageW(o.window,o.combo?CB_SETITEMDATA:LB_SETITEMDATA,i,f.raw(3))!=-1;
      o.items[i].second=int(f.raw(3));return 1;
    }
    if(op==10066)return o.window?SendMessageW(o.window,o.combo?CB_GETITEMDATA:LB_GETITEMDATA,i,0):o.items[i].second;
    bool on=!f.has(3)||f.raw(3);
    if(!o.combo&&o.window&&(GetWindowLongW(o.window,GWL_STYLE)&(LBS_MULTIPLESEL|LBS_EXTENDEDSEL)))
      return SendMessageW(o.window,LB_SETSEL,on,i)!=LB_ERR;
    if(on||o.selection()==i)o.select(on?i:-1);
    return (o.selection()==i)==on;}
  case 10304:return f.box(yc_window::Unit{f.object<yc_window::ListBox>(0).window});
  case 10305:{
    auto hwnd=f.object<yc_window::Unit>(0).h;
    auto result=f.create<yc_window::ListBox>();
    auto& list=*static_cast<yc_window::ListBox*>(((Box*)result)->pointer);
    list.window=hwnd;list.combo=!!f.raw(1);return result;
  }
  case 10296:{
    auto src=f.object<yc_window::Unit>(0).h,dst=(HWND)f.raw(1);
    if(!IsWindow(src)||!IsWindow(dst)||GetParent(src)!=GetParent(dst))return 0;
    if(!SetWindowSubclass(GetParent(src),ycEventRoute,1,0))return 0;
    if(!SetPropW(src,L"ycRoute",dst))return 0;
    auto& a=YcAppearance::get(src);
    for(auto& e:YcAppearance::get(dst).events){
      if(!SetWindowSubclass(src,e.second.first,e.first,e.second.second))return 0;
      a.events[e.first]=e.second;
    }
    return 1;
  }
  case 10297:{
    HWND h=ycEventSource?ycEventSource:(HWND)f.raw(0);
    for(int i=1;i<args[0].reserved;i++){
      if(f.object<yc_window::Canvas>(i).nativeWindow()!=h)continue;
      auto count=reinterpret_cast<LONG*>(f.raw(i))-2;
      if(*count!=-1)InterlockedIncrement(count);
      return f.raw(i);
    }
    return f.create<yc_window::Canvas>();
  }
  case 10298:return (f.raw(0)==f.raw(1))!=!!f.raw(2);
  case 10299:return f.box(yc_window::Unit{ycEventSource?ycEventSource:(HWND)f.raw(0)});
  case 10265:return f.box(yc_window::Unit{ycEventSource});
  case 10354:{
    HWND a=f.raw(0)?f.object<yc_window::Unit>(0).h:nullptr;
    HWND b=f.raw(1)?f.object<yc_window::Unit>(1).h:nullptr;
    return (a==b)!=bool(f.raw(2));
  }
  case 10266:return IsWindow(f.object<yc_window::Unit>(0).h);
  case 10069:{
    HWND h=(HWND)f.raw(0);
    if(!h)return 0;
    auto cb=[](HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr) CALLBACK ->LRESULT{
      if(msg==id){
        HWND form=GetParent(h);
        int mods=(GetKeyState(VK_SHIFT)<0)+2*(GetKeyState(VK_CONTROL)<0)+4*(GetKeyState(VK_MENU)<0);
        int result=0;
        auto prev=ycEventSource;ycEventSource=h;
        if(msg>=WM_MOUSEMOVE&&msg<=WM_RBUTTONDBLCLK)result=((int(*)(HWND,int,int,int))ptr)(form,short(LOWORD(l)),short(HIWORD(l)),mods);
        else if(msg==WM_MOUSEWHEEL)result=((int(*)(HWND,int,int))ptr)(form,short(HIWORD(w))/WHEEL_DELTA,mods);
        else if(msg==WM_CHAR)result=((int(*)(HWND,int))ptr)(form,int(w));
        else result=((int(*)(HWND,int,int))ptr)(form,int(w),mods);
        ycEventSource=prev;
        if(!IsWindow(h))return 0;
        if(msg==WM_CHAR){if(result<0)return 0;if(result>0)w=result;}
        else if(result)return 0;
      }
      return DefSubclassProc(h,msg,w,l);
    };
    YcAppearance::get(h).events[UINT_PTR(f.raw(1))]={cb,DWORD_PTR(f.raw(2))};
    return SetWindowSubclass(h,cb,UINT_PTR(f.raw(1)),DWORD_PTR(f.raw(2)));}
  \n`
  methods.push({op:10078,name:'取所有发音',owner:'',params:[['文本型',0,0,0]],ret:'文本型',array:true,table:false})
  code+='case 10078:f.array(0,ycPinyinOf(f.raw(2)?(const char*)f.raw(2):""));return 0;\n'
  methods.push({op:10070,name:'取默认底色',owner:'',params:[],ret:'整数型'},
    {op:10071,name:'输入框',owner:'',params:[['文本型',1,0,0],['文本型',1,0,0],['文本型',1,0,0],['文本型',0,1,0],['整数型',1,0,0],['整数型',1,0,0]],ret:'逻辑型'},
    {op:10079,name:'调整层次',owner:'窗口',params:[['整数型',1,0,0]],ret:'无返回值'},
    {op:10072,name:'发送信息',owner:'窗口',params:Array.from({length:3},()=>['整数型',0,0,0]),ret:'整数型'})
  code+=`case 10070:return GetSysColor(COLOR_BTNFACE);
  case 10071:{yc_window::Password p{wide((void*)f.raw(2)),-1,wide((void*)f.raw(0)),f.has(1)?wide((void*)f.raw(1)):L"请输入：",int(f.raw(4))};
    if(!yc_window::inputBox(p,(HWND)f.raw(5)))return 0;
    switch(args[3].tag){
      case 1:f.out(3,int(wcstol(p.value.c_str(),nullptr,10)));break;
      case 6:f.wideOut(3,wcstoll(p.value.c_str(),nullptr,10));break;
      case 7:f.wideOut(3,wcstod(p.value.c_str(),nullptr));break;
      default:f.out(3,p.value);
    }return 1;}
  case 10079:{int z=int(f.raw(2));SetWindowPos(f.object<yc_window::Unit>(0).h,z==2?HWND_BOTTOM:z==3?HWND_TOPMOST:z==4?HWND_NOTOPMOST:HWND_TOP,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE);return 0;}
  case 10072:return SendMessageW(f.object<yc_window::Unit>(0).h,UINT(f.raw(2)),WPARAM(f.raw(3)),LPARAM(f.raw(4)));\n`
  for(const [i,name] of ['画矩形','画椭圆','画圆角矩形'].entries()){
    methods.push({op:10073+i,name,owner:'画板',params:Array.from({length:i===2?6:4},(_,j)=>['整数型',Number(j===5),0,0]),ret:'无返回值'})
    code+='case '+(10073+i)+':f.object<yc_window::Canvas>(0).shape('+i+',int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),'+(i===2?'int(f.raw(6)),int(f.has(7)?f.raw(7):f.raw(6))':'0,0')+');return 0;\n'
  }
  for(const [i,name] of ['取宽度','取高度'].entries()){
    methods.push({op:10076+i,name,owner:'画板',params:[['文本型',0,0,0]],ret:'整数型'})
    code+='case '+(10076+i)+':return f.object<yc_window::Canvas>(0).measure(wide((void*)f.raw(2)),'+i+');\n'
  }
  methods.push({op:10046,name:'写文本行',owner:'画板',params:[['通用型',1,0,0]],variadic:true,ret:'无返回值'})
  let standardOp=10600
  for(const [owner,name,member] of [['外形框','填充颜色','fill'],['外形框','背景颜色','background'],['外形框','线条颜色','stroke'],
      ['超级链接框','Internet地址','address'],['超级链接框','背景颜色','background'],['颜色选择器','颜色','fill'],['外形框','线宽','width']]){
    const read=standardOp++,write=standardOp++,str=member==='address'
    properties.push({owner,name,type:str?'文本型':'整数型',read,write})
    const get='auto h=f.object<yc_window::Unit>(0).h;auto d=yc_window::Decoration::find(h);'
    code+=`case ${read}:{${get}return ${str?'f.text(d?d->address:L"")':'d?d->'+member+':0'};}
      case ${write}:{${get}if(d){d->${member}=${str?'wide((void*)f.raw(1))':'int(f.raw(1))'};InvalidateRect(h,nullptr,FALSE);}return 0;}\n`
  }
  for(const [owner,name,type,get,set] of [
    ...['渐变背景方式','渐变背景颜色1','渐变背景颜色2','渐变背景颜色3'].map((name,i)=>{
      const member=i?'colors['+(i-1)+']':'gradient'
      return ['窗口',name,'整数型','return YcAppearance::get(h).'+member+';','YcAppearance::get(h).'+member+'=v;InvalidateRect(h,nullptr,TRUE);']
    }),
    ['按钮','图片','字节集','return f.bin(YcAppearance::get(h).picture);',`auto& p=YcAppearance::get(h);p.picture=bytes(f.raw(1));
      HBITMAP image=nullptr;Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
      if(Gdiplus::GdiplusStartup(&token,&options,nullptr)==Gdiplus::Ok){
        if(auto s=yc_window::stream(p.picture)){{Gdiplus::Bitmap b(s);b.GetHBITMAP(Gdiplus::Color::White,&image);}s->Release();}
        Gdiplus::GdiplusShutdown(token);
      }
      SetWindowLongW(h,GWL_STYLE,GetWindowLongW(h,GWL_STYLE)|BS_BITMAP);SendMessageW(h,BM_SETIMAGE,IMAGE_BITMAP,(LPARAM)image);
      if(p.image)DeleteObject(p.image);p.image=image;`],
    ['编辑框','被选择文本','文本型',`DWORD a=0,b=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
      Text s(GetWindowTextLengthW(h)+1,0);s.resize(GetWindowTextW(h,s.data(),int(s.size())));
      return f.text(a<b&&a<s.size()?s.substr(a,b-a):Text{});`,'SendMessageW(h,EM_REPLACESEL,TRUE,(LPARAM)wide((void*)f.raw(1)).c_str());'],
    ...[['编辑框','对齐方式'],['透明标签','横向对齐方式'],['标签','横向对齐方式']].map(([type,name])=>[type,name,'整数型',
      'return GetWindowLongW(h,GWL_STYLE)&3;',
      'if(v>=0&&v<=2){SetWindowLongW(h,GWL_STYLE,(GetWindowLongW(h,GWL_STYLE)&~3)|v);InvalidateRect(h,nullptr,TRUE);}']),
    ['编辑框','字体','字体',`LOGFONTW lf{};auto font=(HFONT)SendMessageW(h,WM_GETFONT,0,0);
      GetObjectW(font?font:GetStockObject(DEFAULT_GUI_FONT),sizeof lf,&lf);
      yc_automation::Font r;r.字体名称=lf.lfFaceName;r.角度=lf.lfEscapement;r.加粗=lf.lfWeight>=FW_BOLD;
      r.下划线=lf.lfUnderline;r.倾斜=lf.lfItalic;r.删除线=lf.lfStrikeOut;
      auto dc=GetDC(h);r.字体大小=MulDiv(abs(lf.lfHeight),72,GetDeviceCaps(dc,LOGPIXELSY));ReleaseDC(h,dc);return f.box(r);`,
      `const auto& r=f.object<yc_automation::Font>(1);
      auto dc=GetDC(h);int height=-MulDiv(r.字体大小,GetDeviceCaps(dc,LOGPIXELSY),72);ReleaseDC(h,dc);
      auto fnt=CreateFontW(height,0,r.角度,r.角度,r.加粗?FW_BOLD:FW_NORMAL,r.倾斜,r.下划线,r.删除线,DEFAULT_CHARSET,0,0,0,0,r.字体名称.c_str());
      if(fnt){auto& p=YcAppearance::get(h);SendMessageW(h,WM_SETFONT,(WPARAM)fnt,TRUE);if(p.font)DeleteObject(p.font);p.font=fnt;}`],
    ['编辑框','输入方式','整数型','return YcAppearance::get(h).inputMode;',`YcAppearance::get(h).inputMode=v;
      SendMessageW(h,EM_SETREADONLY,v==1,0);SendMessageW(h,EM_SETPASSWORDCHAR,v==2?42:0,0);
      auto style=GetWindowLongW(h,GWL_STYLE);SetWindowLongW(h,GWL_STYLE,(v==3||v==5)?style|ES_NUMBER:style&~ES_NUMBER);InvalidateRect(h,nullptr,TRUE);`],
    ['超级列表框','图标对齐方式','整数型','return !!(GetWindowLongW(h,GWL_STYLE)&LVS_ALIGNLEFT);','SetWindowLongW(h,GWL_STYLE,(GetWindowLongW(h,GWL_STYLE)&~LVS_ALIGNMASK)|(v?LVS_ALIGNLEFT:LVS_ALIGNTOP));ListView_Arrange(h,v?LVA_ALIGNLEFT:LVA_ALIGNTOP);'],
    ['工具条','起始空白','整数型','return int((INT_PTR)GetPropW(h,L"ycToolbarIndent"));','if(SendMessageW(h,TB_SETINDENT,v,0))SetPropW(h,L"ycToolbarIndent",(HANDLE)(INT_PTR)v);'],
    ['超级列表框','整行选择','逻辑型','return !!(ListView_GetExtendedListViewStyle(h)&LVS_EX_FULLROWSELECT);','ListView_SetExtendedListViewStyleEx(h,LVS_EX_FULLROWSELECT,v?LVS_EX_FULLROWSELECT:0);'],
    ['超级列表框','类型','整数型','return GetWindowLongW(h,GWL_STYLE)&LVS_TYPEMASK;','SetWindowLongW(h,GWL_STYLE,(GetWindowLongW(h,GWL_STYLE)&~LVS_TYPEMASK)|(v&LVS_TYPEMASK));'],
    ['图形按钮','选中','逻辑型','return !!(SendMessageW(h,BM_GETSTATE,0,0)&BST_PUSHED);','SendMessageW(h,BM_SETSTATE,!!v,0);'],
    ['选择框','选中','逻辑型','return SendMessageW(h,BM_GETCHECK,0,0)==BST_CHECKED;', 'SendMessageW(h,BM_SETCHECK,v?BST_CHECKED:BST_UNCHECKED,0);'],
    ['编辑框','起始选择位置','整数型','DWORD a=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,0);return a;', 'SendMessageW(h,EM_SETSEL,v,v);'],
    ['编辑框','最大允许长度','整数型','return SendMessageW(h,EM_GETLIMITTEXT,0,0);','SendMessageW(h,EM_SETLIMITTEXT,v>0?v:0,0);'],
    ['超级列表框','文本背景色','整数型','return ListView_GetTextBkColor(h);','ListView_SetTextBkColor(h,v);InvalidateRect(h,nullptr,TRUE);'],
    ['超级列表框','文本颜色','整数型','return ListView_GetTextColor(h);','ListView_SetTextColor(h,v);InvalidateRect(h,nullptr,TRUE);'],
    ['超级列表框','背景颜色','整数型','return ListView_GetBkColor(h);','ListView_SetBkColor(h,v);InvalidateRect(h,nullptr,TRUE);'],
    ['树型框','结束编辑文本','文本型','HWND edit=TreeView_GetEditControl(h);return f.text(edit?yc_window::Unit{edit}.title():Text{});','if(auto edit=TreeView_GetEditControl(h))SetWindowTextW(edit,wide((void*)f.raw(1)).c_str());'],
    ['超级列表框','结束编辑文本','文本型','HWND edit=ListView_GetEditControl(h);return f.text(edit?yc_window::Unit{edit}.title():Text{});','if(auto edit=ListView_GetEditControl(h))SetWindowTextW(edit,wide((void*)f.raw(1)).c_str());'],
    ['编辑框','被选择字符数','整数型','DWORD a=0,b=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);return b-a;', 'DWORD a=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,0);SendMessageW(h,EM_SETSEL,a,v<0?-1:a+v);'],
    ['滑块条','页改变值','整数型','return SendMessageW(h,TBM_GETPAGESIZE,0,0);','SendMessageW(h,TBM_SETPAGESIZE,0,v);'],
    ['滑块条','最小位置','整数型','return SendMessageW(h,TBM_GETRANGEMIN,0,0);','SendMessageW(h,TBM_SETRANGEMIN,TRUE,v);'],
    ['滑块条','最大位置','整数型','return SendMessageW(h,TBM_GETRANGEMAX,0,0);','SendMessageW(h,TBM_SETRANGEMAX,TRUE,v);'],
    ['滑块条','位置','整数型','return SendMessageW(h,TBM_GETPOS,0,0);','SendMessageW(h,TBM_SETPOS,TRUE,v);'],
    ['进度条','最小位置','整数型','return SendMessageW(h,PBM_GETRANGE,TRUE,0);','SendMessageW(h,PBM_SETRANGE32,v,SendMessageW(h,PBM_GETRANGE,FALSE,0));'],
    ['进度条','最大位置','整数型','return SendMessageW(h,PBM_GETRANGE,FALSE,0);','SendMessageW(h,PBM_SETRANGE32,SendMessageW(h,PBM_GETRANGE,TRUE,0),v);'],
    ['进度条','位置','整数型','return SendMessageW(h,PBM_GETPOS,0,0);','SendMessageW(h,PBM_SETPOS,v,0);'],
    ['超级列表框','现行选中项','整数型','return ListView_GetNextItem(h,-1,LVNI_SELECTED);','ListView_SetItemState(h,-1,0,LVIS_SELECTED);if(v>=0)ListView_SetItemState(h,v,LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);'],
    ['窗口','背景颜色','整数型','return YcAppearance::get(h).bg;','auto& p=YcAppearance::get(h);p.bg=v;if(p.brush)DeleteObject(p.brush);p.brush=v<0?nullptr:CreateSolidBrush(v);InvalidateRect(h,nullptr,TRUE);'],
    ['窗口','文本颜色','整数型','return YcAppearance::get(h).fg;','YcAppearance::get(h).fg=v;InvalidateRect(h,nullptr,TRUE);'],
    ['窗口','边框','整数型','auto s=GetWindowLongW(h,GWL_STYLE);return (s&WS_THICKFRAME)?2:(s&WS_CAPTION)?1:0;',`auto s=GetWindowLongW(h,GWL_STYLE)&~(WS_CAPTION|WS_THICKFRAME);
      if(v)s|=WS_CAPTION;if(v==2||v==4)s|=WS_THICKFRAME;
      SetWindowLongW(h,GWL_STYLE,s);SetWindowPos(h,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOSIZE|SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);`],
    ['窗口','随意移动','逻辑型','return !!GetPropW(h,L"ycDragClient");','if(v){YcAppearance::get(h);SetPropW(h,L"ycDragClient",(HANDLE)1);}else RemovePropW(h,L"ycDragClient");'],
    ['窗口','Esc键关闭','逻辑型','return !!GetPropW(h,L"ycCloseOnEscape");',`if(v){
      SetPropW(h,L"ycCloseOnEscape",(HANDLE)1);YcAppearance::get(h);
      EnumChildWindows(h,[](HWND child,LPARAM) CALLBACK ->BOOL{YcAppearance::get(child);return TRUE;},0);
    }else RemovePropW(h,L"ycCloseOnEscape");`],
    ['窗口','最小化按钮','逻辑型','return !!(GetWindowLongW(h,GWL_STYLE)&WS_MINIMIZEBOX);','auto style=GetWindowLongW(h,GWL_STYLE);SetWindowLongW(h,GWL_STYLE,v?style|WS_MINIMIZEBOX:style&~WS_MINIMIZEBOX);SetWindowPos(h,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOSIZE|SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);'],
    ['窗口','总在最前','逻辑型','return !!(GetWindowLongW(h,GWL_EXSTYLE)&WS_EX_TOPMOST);','SetWindowPos(h,v?HWND_TOPMOST:HWND_NOTOPMOST,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE);'],
    ['窗口','底图方式','整数型','return YcAppearance::get(h).backdropMode;','YcAppearance::get(h).backdropMode=v;InvalidateRect(h,nullptr,TRUE);'],
    ['窗口','底图','字节集','return f.bin(YcAppearance::get(h).picture);','auto& p=YcAppearance::get(h);p.picture=bytes(f.raw(1));p.backdrop=true;InvalidateRect(h,nullptr,TRUE);'],
    ...['正常图片','按下图片','点燃图片','禁止图片'].map((name,i)=>['图形按钮',name,'字节集',
      `auto p=(yc_window::GraphButton*)GetPropW(h,L"ycGraphButton");return f.bin(p?p->raw[${i}]:Bytes{});`,
      `yc_window::GraphButton temp;auto p=(yc_window::GraphButton*)GetPropW(h,L"ycGraphButton");
       if(p)std::copy(p->raw,p->raw+4,temp.raw);
       temp.raw[${i}]=bytes(f.raw(1));yc_window::GraphButton::attach(h,temp.serialize());`]),
    ['图形按钮','透明颜色','整数型','auto p=(yc_window::GraphButton*)GetPropW(h,L"ycGraphButton");return p?p->transparent:-1;',
      'if(auto p=(yc_window::GraphButton*)GetPropW(h,L"ycGraphButton")){p->transparent=v;InvalidateRect(h,nullptr,TRUE);}'],
    ['按钮','类型','整数型','return GetPropW(GetParent(h),L"ycDefaultButton")==h;',`
      auto parent=GetParent(h);
      auto previous=(HWND)GetPropW(parent,L"ycDefaultButton");
      if(v==1){
        if(previous&&previous!=h)SendMessageW(previous,BM_SETSTYLE,BS_PUSHBUTTON,TRUE);
        SetPropW(parent,L"ycDefaultButton",h);
        SetWindowSubclass(parent,ycDefaultKey,1,DWORD_PTR(parent));
        EnumChildWindows(parent,[](HWND child,LPARAM root) CALLBACK ->BOOL{
          SetWindowSubclass(child,ycDefaultKey,1,DWORD_PTR(root));return TRUE;
        },LPARAM(parent));
      }else if(previous==h)RemovePropW(parent,L"ycDefaultButton");
      SendMessageW(h,BM_SETSTYLE,v==1?BS_DEFPUSHBUTTON:BS_PUSHBUTTON,TRUE);`],
    ['窗口','鼠标指针','字节集','return f.bin(YcAppearance::get(h).cursorData);','YcAppearance::get(h).setCursor(bytes(f.raw(1)));'],
    ['窗口','标记','文本型','return f.text(YcAppearance::get(h).note);','YcAppearance::get(h).note=wide((void*)f.raw(1));'],
    ...[
      ['字体大小','整数型','MulDiv(abs(lf.lfHeight),72,dpi)','lf.lfHeight=-MulDiv(std::clamp(v,1,4096),dpi,72);'],
      ['字体名称','文本型','f.text(lf.lfFaceName)','lstrcpynW(lf.lfFaceName,wide((void*)f.raw(1)).c_str(),LF_FACESIZE);'],
      ['加粗','逻辑型','lf.lfWeight>=FW_BOLD','lf.lfWeight=v?FW_BOLD:FW_NORMAL;'],
      ['倾斜','逻辑型','lf.lfItalic','lf.lfItalic=!!v;'],
      ['删除线','逻辑型','lf.lfStrikeOut','lf.lfStrikeOut=!!v;'],
      ['下划线','逻辑型','lf.lfUnderline','lf.lfUnderline=!!v;']
    ].map(([key,type,get,set])=>{
      const init='LOGFONTW lf{};auto font=(HFONT)SendMessageW(h,WM_GETFONT,0,0);GetObjectW(font?font:GetStockObject(DEFAULT_GUI_FONT),sizeof lf,&lf);auto dc=GetDC(h);int dpi=GetDeviceCaps(dc,LOGPIXELSY);ReleaseDC(h,dc);'
      return ['窗口','字体.'+key,type,init+'return '+get+';',init+set+'if(auto next=CreateFontIndirectW(&lf)){auto& p=YcAppearance::get(h);SendMessageW(h,WM_SETFONT,(WPARAM)next,TRUE);if(p.font)DeleteObject(p.font);p.font=next;}']
    }),
    ['窗口','播放次数','整数型','return YcAppearance::get(h).playCount;',
      'auto& p=YcAppearance::get(h);p.playCount=v;if(!p.backgroundMusic.empty()){if(v)music().play({makeTrack(nullptr,&p.backgroundMusic)},v,0);else music().stop();}'],
    ['单选框','选中','逻辑型','return SendMessageW(h,BM_GETCHECK,0,0)==BST_CHECKED;', 'SendMessageW(h,BM_SETCHECK,v?BST_CHECKED:BST_UNCHECKED,0);'],
    ['超级列表框','显示表格线','逻辑型','return !!(ListView_GetExtendedListViewStyle(h)&LVS_EX_GRIDLINES);','ListView_SetExtendedListViewStyleEx(h,LVS_EX_GRIDLINES,v?LVS_EX_GRIDLINES:0);'],
    ['窗口','禁止','逻辑型','return !IsWindowEnabled(h);','EnableWindow(h,!v);'],
    ['编辑框','是否允许多行','逻辑型','return !!(GetWindowLongW(h,GWL_STYLE)&ES_MULTILINE);',
      'auto style=GetWindowLongW(h,GWL_STYLE);SetWindowLongW(h,GWL_STYLE,v?(style|ES_MULTILINE|ES_WANTRETURN)&~ES_AUTOHSCROLL:(style&~(ES_MULTILINE|ES_WANTRETURN))|ES_AUTOHSCROLL);SetWindowPos(h,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE);'],
    ['透明标签','是否自动折行','逻辑型','return (GetWindowLongW(h,GWL_STYLE)&SS_TYPEMASK)!=SS_LEFTNOWORDWRAP;',
      'auto s=GetWindowLongW(h,GWL_STYLE);auto t=s&SS_TYPEMASK;if(!v||t==SS_LEFTNOWORDWRAP){SetWindowLongW(h,GWL_STYLE,(s&~SS_TYPEMASK)|(v?SS_LEFT:SS_LEFTNOWORDWRAP));InvalidateRect(h,nullptr,TRUE);}'],
    ['滑块条','行改变值','整数型','return SendMessageW(h,TBM_GETLINESIZE,0,0);','SendMessageW(h,TBM_SETLINESIZE,0,v);']
  ]){
    const read=standardOp++,write=standardOp++
    properties.push({owner,name,type,read,write})
    code+=`case ${read}:{auto h=f.object<yc_window::Unit>(0).h;${get}}
      case ${write}:{auto h=f.object<yc_window::Unit>(0).h;int v=int(f.raw(1));${set}return 0;}\n`
  }
  for (const [op,name] of [[10054,'寻找文本'],[10055,'倒找文本']]){
    methods.push({op,name,owner:'',params:[['文本型',0,0,0],['文本型',0,0,0],['整数型',1,0,0],['逻辑型',1,0,0]],ret:'整数型',array:false,table:false})
    code+=`case ${op}:return yc_text::findText(f,${op===10055},legacyText);\n`
  }
  methods.push({op:10056,name:'画直线',owner:'画板',params:Array.from({length:4},()=>['整数型',0,0,0]),ret:'无返回值',array:false,table:false})
  code+='case 10056:f.object<yc_window::Canvas>(0).line(int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)));return 0;\n'
  methods.push({...methods.find(m=>m.op===10079),owner:'图形按钮'})
  for(const field of properties.filter(p=>p.owner==='窗口'&&['标记','背景颜色','文本颜色','禁止'].includes(p.name))){
    for(const owner of ['图形按钮','透明标签','标签','编辑框','选择框','单选框','超级按钮'])
      if(!properties.some(p=>p.owner===owner&&p.name===field.name))properties.push({...field,owner})
  }
  for(const [owner,field,name] of [['按钮','图片','通常图片'],['图形按钮','选中','选中']]){
    const source=properties.find(p=>p.owner===owner&&p.name===field)
    properties.push({...source,owner:'超级按钮',name})
  }
  const unitFont=properties.find(p=>p.owner==='编辑框'&&p.name==='字体')
  for(const owner of ['标签','透明标签','按钮','选择框','单选框'])
    if(!properties.some(p=>p.owner===owner&&p.name==='字体'))properties.push({...unitFont,owner})
  for(const [i,name] of ['通常背景色','通常前景色','点燃背景色','点燃前景色','焦点背景色','焦点前景色'].entries()){
    const read=10940+i*2,write=read+1
    properties.push({owner:'超级按钮',name,type:'整数型',read,write})
    code+='case '+read+':case '+write+':{auto h=f.object<yc_window::Unit>(0).h;auto& p=YcAppearance::get(h);auto& color=p.buttonColors['+i+'];if(op=='+read+')return color;p.customButton=true;color=int(f.raw(1));InvalidateRect(h,nullptr,FALSE);return 0;}\n'
  }
  let fieldOp=11000
  properties.push({owner:'时钟',name:'时钟周期',type:'整数型',read:10033,write:10034})
  const printer='auto& job=*f.object<yc_automation::Printer>(0).job;'
  for(const [name,op,axis,res,margins] of [
    ['打印区宽度',10396,'LOGPIXELSX','HORZRES','job.leftMargin-job.rightMargin'],
    ['打印区高度',10397,'LOGPIXELSY','VERTRES','job.topMargin-job.bottomMargin']
  ]){
    properties.push({owner:'打印机',name,type:'整数型',read:op})
    code+='case '+op+':{'+printer+'if(!job.dc)return 0;return MulDiv(GetDeviceCaps(job.dc,'+res+'),job.perInch('+axis+'),GetDeviceCaps(job.dc,'+axis+'))-'+margins+';}\n'
  }
  for(const [key,name,type] of [
    ['leftMargin','左边空','整数型'],['rightMargin','右边空','整数型'],['topMargin','顶边空','整数型'],['bottomMargin','底边空','整数型'],
    ['title','打印作业名','文本型'],['units','绘画单位','整数型'],['font','字体','字体'],
    ...['字体大小','字体名称','角度','倾斜','加粗','下划线','删除线'].map(n=>['font.'+n,'字体.'+n,n==='字体名称'?'文本型':['字体大小','角度'].includes(n)?'整数型':'逻辑型'])
  ]){
    const read=fieldOp++,write=fieldOp++,field='job.'+key
    properties.push({owner:'打印机',name,type,read,write})
    const get=type==='文本型'?'f.text('+field+')':type==='字体'?'f.box('+field+')':field
    const set=type==='文本型'?'wide((void*)f.raw(1))':type==='字体'?'f.object<yc_automation::Font>(1)':'int(f.raw(1))'
    code+='case '+read+':{'+printer+'return '+get+';}case '+write+':{'+printer+field+'='+set+';'+(key==='units'?'job.applyUnits();':'')+'return 0;}\n'
  }
  properties.push({owner:'时钟',name:'标记',type:'文本型',read:10302,write:10303})
  code+=`case 10302:return f.text(f.object<yc_window::Clock>(0).note);
    case 10303:f.object<yc_window::Clock>(0).note=wide((void*)f.raw(1));return 0;
    case 10031:return f.create<yc_window::Clock>();
    case 10032:{auto& t=f.object<yc_window::Clock>(0);t.owner=(HWND)f.raw(1);t.id=f.raw(2);return 0;}
    case 10033:return f.object<yc_window::Clock>(0).interval;
    case 10034:f.object<yc_window::Clock>(0).set(int(f.raw(1)));return 0;\n`
  methods.push({owner:'画板',name:'移动',op:10030,params:Array.from({length:4},()=>['整数型',1,0,0]),ret:'无返回值',array:false,table:false})
  code+=`case 10030:{
    auto& canvas=f.object<yc_window::Canvas>(0);
    yc_window::Unit o{canvas.nativeWindow()};
    int x=f.has(2)?int(f.raw(2)):o.dimension(0),y=f.has(3)?int(f.raw(3)):o.dimension(1);
    canvas.resize(f.has(4)?int(f.raw(4)):canvas.width,f.has(5)?int(f.raw(5)):canvas.height);
    if(o.h)SetWindowPos(o.h,nullptr,x,y,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE);
    return 0;
  }\n`

  for(const owner of ['窗口','编辑框','标签','透明标签','图形按钮','选择框']){
    for(const [name,type,get,set] of [
      [owner==='编辑框'?'内容':'标题','文本型','f.text(o.title())','SetWindowTextW(o.h,wide((void*)f.raw(1)).c_str())'],
      ['可视','逻辑型','IsWindowVisible(o.h)','ShowWindow(o.h,v?SW_SHOWNA:SW_HIDE)'],
      ['位置','整数型','o.position','o.position=v'],
      ...['左边','顶边','宽度','高度'].map((n,i)=>[n,'整数型','o.dimension('+i+')','o.set('+i+',v)'])
    ]){
      const read=fieldOp++,write=fieldOp++
      properties.push({owner,name,type,read,write})
      code+=`case ${read}:{auto& o=f.object<yc_window::Unit>(0);return ${get};}
        case ${write}:{auto& o=f.object<yc_window::Unit>(0);int v=int(f.raw(1));${set};return 0;}\n`
    }
    for(const [name,ret,action] of [
      ['销毁','无返回值','if(o.h && (GetWindowLongW(o.h,GWL_STYLE)&WS_CHILD)){DestroyWindow(o.h);o.h=nullptr;}return 0;'],
      ['取窗口句柄','整数型','return int((INT_PTR)o.h);'],
      ['取用户区宽度','整数型','RECT r{};GetClientRect(o.h,&r);return r.right;'],
      ['取用户区高度','整数型','RECT r{};GetClientRect(o.h,&r);return r.bottom;'],
      ['可有焦点','逻辑型','return GetFocus()==o.h;'],
      ['允许重画','无返回值','SendMessageW(o.h,WM_SETREDRAW,TRUE,0);return 0;'],
      ['禁止重画','无返回值','SendMessageW(o.h,WM_SETREDRAW,FALSE,0);return 0;'],
      ['重画','无返回值','RedrawWindow(o.h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);return 0;'],
      ['刷新显示','无返回值','RedrawWindow(o.h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);return 0;'],
      ['移动','无返回值','int a[4];for(int i=0;i<4;i++)a[i]=f.has(i+2)?int(f.raw(i+2)):o.dimension(i);MoveWindow(o.h,a[0],a[1],a[2],a[3],TRUE);return 0;']
    ]){
      const op=methods.length+1
      methods.push({owner,name,op,params:name==='移动'?Array.from({length:4},()=>['整数型',1,0,0]):[],ret,array:false,table:false})
      code+=`case ${op}:{auto& o=f.object<yc_window::Unit>(0);${action}}\n`
    }
  }
  for(const [name,type,get,set] of [
    ['宽度','整数型','o.width','o.resize(v,o.height)'],
    ['高度','整数型','o.height','o.resize(o.width,v)'],
    ['画板背景色','整数型','o.background','o.background=v;o.clear(0,0,o.width,o.height)'],
    ['画笔颜色','整数型','o.strokeColor','o.strokeColor=v'],
    ['画板宽度','整数型','o.width','o.resize(v,o.height)'],
    ['画板高度','整数型','o.height','o.resize(o.width,v)'],
    ['文本颜色','整数型','o.textColor','o.textColor=v'],
    ['画出方式','整数型','o.drawMode','if(v>=0&&v<=15)o.drawMode=v'],
    ['画笔类型','整数型','o.strokeStyle','o.strokeStyle=v'],
    ['刷子类型','整数型','o.brushStyle','o.brushStyle=v'],
    ['鼠标指针','字节集','f.bin(o.nativeWindow()?YcAppearance::get(o.nativeWindow()).cursorData:Bytes{})','if(o.nativeWindow())YcAppearance::get(o.nativeWindow()).setCursor(bytes(f.raw(1)))'],
    ['底图方式','整数型','o.backdropMode','o.backdropMode=v;if(!o.picture().empty())o.clear(0,0,o.width,o.height)'],
    ['画笔粗细','整数型','o.pen','o.pen=v'],
    ['刷子颜色','整数型','o.brush','o.brush=v'],
    ['可视','逻辑型','o.visible','o.show(v)'],
    ['自动重画','逻辑型','o.redraw','o.redraw=v'],
    ['底图','字节集','f.pack(o.picture())','o.setPicture(bytes(f.raw(1)))']
  ]){
    const read=fieldOp++,write=fieldOp++
    properties.push({owner:'画板',name,type,read,write})
    code+=`case ${read}:{auto& o=f.object<yc_window::Canvas>(0);return ${get};}
    case ${write}:{auto& o=f.object<yc_window::Canvas>(0);int v=int(f.raw(1));${set};return 0;}\n`
  }
  for(const field of properties.filter(p=>p.owner==='画板' && ['底图','底图方式','宽度','高度','可视','画板背景色'].includes(p.name))) {
    properties.push({...field,owner:'图片框',name:field.name==='底图方式'?'显示方式':field.name==='底图'?'图片':field.name==='画板背景色'?'背景颜色':field.name})
  }
  properties.push({owner:'画板',name:'可视',type:'逻辑型',read:10286,write:10287})
  methods.push({owner:'画板',name:'销毁',params:[],op:10288,ret:'逻辑型',array:false,table:false})
  for(const method of methods.filter(m=>m.owner==='画板' && ['移动','取窗口句柄','重画'].includes(m.name))) {
    methods.push({...method,owner:'图片框',name:method.name==='重画'?'刷新显示':method.name})
  }
  for(const [index,name] of ['左边','顶边'].entries()){
    const read=fieldOp++,write=fieldOp++
    for(const owner of ['图片框','画板'])properties.push({owner,name,type:'整数型',read,write})
    code+=`case ${read}:return yc_window::Unit{f.object<yc_window::Canvas>(0).nativeWindow()}.dimension(${index});
      case ${write}:yc_window::Unit{f.object<yc_window::Canvas>(0).nativeWindow()}.set(${index},int(f.raw(1)));return 0;\n`
  }
  for(const item of load('library').dataTypes.filter(t=>['字体','打印设置信息','端口','字段信息'].includes(t.name))){
    for(const {name,type} of item.members){
      const read=fieldOp++, write=fieldOp++, field=`f.object<${item.nativeType}>(0).${name}`
      properties.push({owner:item.name,name,type,read,write})
      code+=`case ${read}:return ${type==='文本型'?'f.text('+field+')':'Word('+field+')'};
        case ${write}:${field}=${type==='文本型'?'wide((void*)f.raw(1))':'int(f.raw(1))'};return 0;\n`
    }
  }
  for (const cmd of load('commands.ycmd').commands) {
    const {displayName:name,params=[],returnType:ret}=cmd
    if (cmd.interfaceOnly || cmd.isHidden || !cmd.supportedPlatforms?.includes('windows'))continue
    if(cmd.ownerTypeName==='画板'&&[281,291,293,299,454].includes(cmd.commandIndex)){
      const op=methods.length+1
      const action={
        281:'o.clear(x,y,f.has(4)?int(f.raw(4)):o.width,f.has(5)?int(f.raw(5)):o.height);return 0;',
        291:'o.fill(x,y,int(f.raw(4)),int(f.raw(5)),o.brush);return 0;',
        293:'o.invert(x,y,int(f.raw(4)),int(f.raw(5)));return 0;',
        299:'o.write(x,y,f.any<yc_automation::Value>(4).text());return 0;',
        454:'return f.pack(o.snapshot(x,y));'
      }[cmd.commandIndex]
      methods.push({op,name,owner:'画板',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret,array:false,table:false})
      code+=`case ${op}:{auto& o=f.object<yc_window::Canvas>(0);int x=int(f.raw(2)),y=int(f.raw(3));${action}}\n`
      continue
    }
    if(cmd.ownerTypeName==='打印机' && [322,636,637].includes(cmd.commandIndex)){
      const op=methods.length+1
      const body={
        322:'auto a=(Array*)f.raw(2); if(a&&a->size>0){auto p=(int*)a->data;f.object<yc_automation::Printer>(0).polygon(std::vector<int>(p,p+a->size),f.has(3)?int(f.raw(3)):-1);}return 0;',
        636:'std::array<int*,6> out{};for(int i=0;i<6;i++)if(f.has(i+3))out[i]=(int*)f.raw(i+3);return !yc_automation::Printer::papers(wide((void*)f.raw(2)),out).empty();',
        637:'f.array(0,yc_automation::Printer::papers());return 0;'
      }[cmd.commandIndex]
      code+='case '+op+':{'+body+'}\n'
      methods.push({op,name,owner:cmd.ownerTypeName,params:params.map(p=>[p.type,+!!p.optional,+!!p.isVariable,+!!p.isArray]),ret:cmd.commandIndex===637?'文本型':ret,array:cmd.commandIndex===637,table:false})
      continue
    }
    const structured={
      603:'f.object<yc_automation::Value>(0).createFont(f.object<yc_automation::Font>(2))',
      605:'f.box(f.object<yc_automation::Value>(0).getFont())',
      521:'f.box(f.object<yc_automation::Grid>(0).state->settings)',
      522:'f.object<yc_automation::Grid>(0).apply(f.object<yc_automation::PrintSettings>(2))'
    }[cmd.commandIndex]
    if(structured && cmd.ownerTypeName){
      const op=methods.length+1
      code+='case '+op+':return '+structured+';\n'
      methods.push({op,name,owner:cmd.ownerTypeName,params:params.map(p=>[p.type,0,0,0]),ret,array:false,table:false})
      continue
    }
    if (cmd.commandIndex===509 && cmd.ownerTypeName==='数据源') {
      const op=methods.length+1
      code+=`case ${op}:return f.object<yc_automation::Grid>(0).append(f.object<yc_automation::Grid>(2),f.has(3)?int(f.raw(3)):1,f.has(4)?int(f.raw(4)):-1);\n`
      methods.push({op,name,owner:cmd.ownerTypeName,params:[['数据源',0,0,0],['整数型',1,0,0],['整数型',1,0,0]],ret,array:false,table:false})
      continue
    }
    if (cmd.ownerTypeName && ['对象','变体型','外部数据库','数据源','打印机','表格','客户','服务器','数据报','端口'].includes(cmd.ownerTypeName)) {
      const op=methods.length+1
      const type=ret==='通用型'?'文本型':ret==='变体类型'?'整数型':ret
      const convert=type==='无返回值'?'0':type==='文本型'?'f.text(r.text())':type==='字节集'?'f.bin(r.bytes())':
        type==='整数型'?'Word(r.integer())':type==='逻辑型'?'Word(r.truth())':['日期时间型','双精度小数型'].includes(type)?'f.numeric(r.number())':'f.box(r)'
      if(cmd.commandIndex===554)code+='case 10384:case 10385:case 10386:case 10387:'
      code+=`case ${op}:{
        auto& obj=f.object<yc_automation::${cmd.ownerTypeName==='外部数据库'?'Database':cmd.ownerTypeName==='数据源'?'Grid':cmd.ownerTypeName==='打印机'?'Printer':cmd.ownerTypeName==='表格'?'Table':cmd.ownerTypeName==='端口'?'Serial':['数据报','客户','服务器'].includes(cmd.ownerTypeName)?'Channel':'Value'}>(0);
        std::vector<yc_automation::Value> a;
        for(int i=2;i<2+int(f.raw(1));i++){
          switch(args[i].tag){
            case 0:a.emplace_back();break;
            case 1:a.emplace_back(int(f.raw(i)));break;
            case 2:a.emplace_back(bool(f.raw(i)));break;
            case 3:a.emplace_back(wide((void*)f.raw(i)).c_str());break;
            case 4:a.emplace_back(bytes(f.raw(i)));break;
            case 5:a.push_back(f.object<yc_automation::Value>(i));break;
            case 6:a.emplace_back(f.number<long long>(f.raw(i)));break;
            case 7:a.emplace_back(f.number<double>(f.raw(i)));break;
            default:throw "unsupported automation argument";
          }
        }
        while(!a.empty() && !f.has(1+int(a.size())))a.pop_back();
        ${cmd.commandIndex===438?'channelHooks(f,obj,4);':''}
        ${cmd.ownerTypeName==='打印机' && [329,330,331].includes(cmd.commandIndex)?`
          if(!a.empty()){
            auto it=loadedPictures.find(a[0].integer());
            if(it!=loadedPictures.end()){
              auto stream=yc_window::stream(it->second);
              if(!stream)return 0;
              IPicture* pic=nullptr;
              auto result=OleLoadPicture(stream,0,FALSE,IID_IPicture,(void**)&pic);
              stream->Release();
              if(FAILED(result)||!pic)return 0;
              auto& job=*obj.job;
              LONG w=0,h=0;pic->get_Width(&w);pic->get_Height(&h);
              auto width=MulDiv(w,job.dc?job.perInch(LOGPIXELSX):96,2540);
              auto height=MulDiv(h,job.dc?job.perInch(LOGPIXELSY):96,2540);
              auto arg=[&](size_t i,int fallback=0){return i<a.size()&&a[i].v.vt!=VT_EMPTY?a[i].integer():fallback;};
              if(${cmd.commandIndex}==329&&job.dc)pic->Render(job.dc,arg(1),arg(2),arg(3,width),arg(4,height),0,h,w,-h,nullptr);
              pic->Release();return ${cmd.commandIndex}==330?width:${cmd.commandIndex}==331?height:0;
            }
          }` : ''}
        auto r=obj.call(${cmd.commandIndex},a);
        ${cmd.ownerTypeName==='数据源'?'for(auto h:obj.state->views)InvalidateRect(h,nullptr,FALSE);':''}
        ${cmd.commandIndex===554?'if(op==10384)return r.truth();if(op==10385)return r.integer();if(op==10386)return f.numeric(r.number());if(op==10387)return f.bin(r.bytes());':''}
        return ${convert};}
      `
      methods.push({op,name,owner:cmd.ownerTypeName,params:params.map(p=>[p.type==='变体类型'?'整数型':p.type,+!!p.optional,0,0]),ret:type,array:false,table:false,variadic:params.some(p=>p.repeatable)})
      continue
    }
    if(cmd.ownerTypeName || name.includes('.'))continue
    const key=cmd.commandId.slice(6), sym='krnln_'+key
    if([370,371,372,373,374,375,376,378,379,382,399].includes(cmd.commandIndex)){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret,array:false,table:false,variadic:[378,379,382].includes(cmd.commandIndex)})
      code+=`case ${op}:{
        auto& scan=scans.emplace_back(${cmd.commandIndex});
        if(scan.op==379||scan.op==378||scan.op==382){
          scan.path=f.any<yc_core::Value>(0);
          scan.ascending=!f.has(1)||f.raw(1);
          for(int i=2;i<args[0].reserved;i++)if(f.has(i)){
            if(args[i].tag==8){
              auto a=(Array*)f.raw(i);
              for(int j=0;a&&j<a->size;++j)scan.fields.emplace_back(Text(wide(((void**)a->data)[j])).c_str());
            }else scan.fields.push_back(f.any<yc_core::Value>(i));
          }
        }
        return scan.begin();
      }\n`
      continue
    }
    if(cmd.commandIndex===361){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:[['整数型',0,0,0]],ret:'文本型',array:true,table:false})
      code+=`case ${op}:f.array(0,yc_core::call(361,{yc_core::Value(int(f.raw(2)))}).texts());return 0;\n`
      continue
    }
    if(cmd.commandIndex===662)continue // polymorphic copy lowered by frontend
    if(cmd.commandIndex===569){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:[['文本型',0,1,0],['整数型',1,0,0]],ret,array:false,table:false})
      code+=`case ${op}:{Text text;if(!yc_window::password(text,int(f.raw(1))))return 0;f.out(0,text);return 1;}\n`
      continue
    }
    if(cmd.commandIndex===339){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:[['文本型',0,0,0],['字段信息',0,0,1]],ret,array:false,table:false})
      code+=`case ${op}:{
        auto a=(Array*)f.raw(1);
        if(!a||a->size<1||a->size>1024)return 0;
        std::vector<yc_automation::Field> fields;
        for(int i=0;i<a->size;i++){
          auto b=((Box**)a->data)[i];
          if(!b||b->destroy!=drop<yc_automation::Field>)return 0;
          fields.push_back(*(yc_automation::Field*)b->pointer);
        }
        auto schema=yc_core::Value::fields(fields);
        return schema.type&&yc_core::call(339,{yc_core::Value(wide((void*)f.raw(0)).c_str()),schema}).integer();
      }\n`
      continue
    }
    if (/^Core\d+_/.test(key)) {
      if (ret.endsWith('数组') || params.some(p=>p.isVariable || p.isArray))
        throw new Error('兼容进程未实现此参数布局 ' + name)
      const op=methods.length+1
      const result=ret==='通用型'?'文本型':ret
      methods.push({op,name,owner:'',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret:result,array:false,table:false,
        coreHost:true,variadic:params.some(p=>p.repeatable)})
      code+=`case ${op}:{
        std::vector<yc_core::Value> a;
        for(int i=1;i<=int(f.raw(0));i++){
          switch(args[i].tag){
            case 0:a.emplace_back();break;
            case 1:a.emplace_back(int(f.raw(i)));break;
            case 2:a.emplace_back(bool(f.raw(i)));break;
            case 3:a.emplace_back(wide((void*)f.raw(i)).c_str());break;
            case 4:a.emplace_back(bytes(f.raw(i)));break;
            case 7:a.emplace_back(f.number<double>(f.raw(i)));break;
            case 8:{
              auto list=(Array*)f.raw(i);
              if(!list||list->size<0||list->size>65535)throw "invalid text array";
              for(int j=0;j<list->size;j++)a.emplace_back(wide(((void**)list->data)[j]).c_str());
              break;
            }
            default:throw "unsupported core argument";
          }
        }
        auto result=yc_core::call(${cmd.commandIndex},a);
        return ${result==='文本型'?'f.text(result.text())':result==='日期时间型'?'f.numeric(result.date())':'Word(result.integer())'};}
      `
      continue
    }
    const sig=signatures.get(sym)
    if(!sig || (!custom[key] && sig[3].includes('...')))continue
    let body=custom[key]
    if(!body){
      const types=sig[3].trim()?sig[3].split(',').map(t=>t.trim().replace(/\s+\w+$/,'').trim()):[]
      if(types.length!==params.length || params.some((p,i)=>p.isVariable||p.isArray||p.repeatable||!valid[p.type]?.includes(types[i])))continue
      if(!(ret==='无返回值'?sig[1]==='void':ret==='字节集'?sig[1]==='void*':valid[ret]?.includes(sig[1])))continue
      const pre=[]
      const args=params.map((p,i)=>{
        const raw='f.raw('+i+')'
        if(p.type==='文本型')return '(f.has('+i+')?stringArg(f,'+i+').c_str():'+(key==='SetKeyText'||key==='split'?'nullptr':'""')+')'
        if(p.type==='字节集'){pre.push('auto bin'+i+'=bytes('+raw+');');return '(f.has('+i+')?&bin'+i+':nullptr)'}
        if(types[i]==='long long')return 'f.number<long long>('+raw+')'
        if(['float','double'].includes(types[i]))return 'f.number<double>('+raw+')'
        if(key==='dir'&&i===1)return '(f.has(1)?int(f.raw(1)):-1)'
        return 'int('+raw+')'
      })
      const call=sym+'('+args.join(',')+')'
      const expr=ret==='文本型'?'f.text(fromUtf8('+call+'))':ret==='字节集'?'f.bin(takeBytes('+call+'))':ret==='长整数型'?'f.numeric('+call+')':['日期时间型','小数型','双精度小数型'].includes(ret)?'f.numeric(double('+call+'))':ret==='无返回值'?'('+call+',0)':call
      body=pre.join('')+'return '+expr+';'
    }
    const op=methods.length+1
    methods.push({op,name,owner:'',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret,array:false,table:false,...(params.some(p=>p.repeatable)?{variadic:true}:{})})
    const fileOp={close:158,lock:160,Unlock:161,FSeek:162,SeekToBegin:163,SeekToEnd:164,ReadBin:165,WriteBin:166,ReadText:167,WriteText:168,ReadLine:169,WriteLine:170,write:172,feof:173,loc:174,lof:175,InsBin:418,InsText:419,InsLine:420,RemoveData:421}[key]
    if(fileOp){
      const first=Number(params.some(p=>p.repeatable))
      body=`if(ycEncryptedFiles.count(int(f.raw(${first}))))return encryptedCall(f,${fileOp},${first});`+body
    }
    if(key==='reset')body='for(auto& entry:ycEncryptedFiles)yc_core::call(158,{entry.second});ycEncryptedFiles.clear();'+body
    code+='case '+op+':{'+body+'}\n'
  }
  for(const cmd of load('commands.ycmd').commands.filter(c=>c.ownerTypeName==='画板'&&[280,283,286,287,288,290,294,624].includes(c.commandIndex))){
    const op=methods.length+1
    const action={
      280:'return o.deviceHandle();',
      283:'o.point(int(f.raw(2)),int(f.raw(3)),int(f.raw(4)));return 0;',
      286:'o.curve(0,int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)),int(f.raw(7)),int(f.raw(8)),int(f.raw(9)));return 0;',
      287:'o.curve(1,int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)),int(f.raw(7)),int(f.raw(8)),int(f.raw(9)));return 0;',
      288:'o.curve(2,int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)),int(f.raw(7)),int(f.raw(8)),int(f.raw(9)));return 0;',
      290:'{std::vector<int> colors;for(int i=7;i<2+int(f.raw(1));i++)if(f.has(i))colors.push_back(int(f.raw(i)));o.gradient(int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),f.has(6)?int(f.raw(6)):2,colors);return 0;}',
      294:'{auto a=(Array*)f.raw(2);if(a&&a->size>0){auto p=(int*)a->data;o.polygon(std::vector<int>(p,p+a->size),f.has(3)?int(f.raw(3)):-1);}return 0;}',
      624:'return o.unitConvert(int(f.raw(2)),int(f.raw(3)));'
    }[cmd.commandIndex]
    methods.push({op,name:cmd.displayName,owner:'画板',params:cmd.params.map(p=>[p.type,+!!p.optional,+!!p.isVariable,+!!p.isArray]),ret:cmd.returnType,array:false,table:false,...(cmd.params.some(p=>p.repeatable)?{variadic:true}:{})})
    code+=`case ${op}:{auto& o=f.object<yc_window::Canvas>(0);${action}}\n`
  }
  code+=`case 10011:case 10012:case 10013:return f.create<yc_automation::Channel>();
    case 10014:return f.create<yc_automation::Serial>();
    case 10008:return f.create<yc_automation::Table>();
    case 10009:return f.box(f.object<yc_automation::Table>(0).数据源);
    case 10010:{
      auto& table=f.object<yc_automation::Table>(0);
      auto& grid=f.object<yc_automation::Grid>(1);
      table.数据源=grid;
      if(table.viewHandle)table.active().bind(table.viewHandle,grid);
      return 0;
    }\n`
  code+=`case 10208:{
    auto a=(Array*)f.raw(0);if(!a||a->size<2)return 0;
    bool asc=f.raw(2)!=0;
    if(f.raw(1)==1){auto p=(int*)a->data;std::sort(p,p+a->size,[=](int x,int y){return asc?x<y:x>y;});}
    else{auto p=(Word*)a->data;std::stable_sort(p,p+a->size,[&](Word x,Word y){
      if(!asc)std::swap(x,y);
      if(f.raw(1)==6)return f.number<long long>(x)<f.number<long long>(y);
      double l=f.number<double>(x),r=f.number<double>(y);
      return l==l&&(r!=r||l<r);
    });}
    return 0;}
    `
  code+=`case 10104:{
    auto a=(Array*)f.raw(1);int n=a->size;
    if(f.raw(2)==5){ObjectColumn v;v.copy(a,f.hooks);v.restore((Array*)f.raw(0),f.hooks);}
    else if(f.raw(2)==3){std::vector<Text> v;for(int i=0;i<n;i++)v.push_back(wide(((void**)a->data)[i]));f.array(0,v);}
    else if(f.raw(2)==4){std::vector<Bytes> v;for(int i=0;i<n;i++)v.push_back(bytes(((Word*)a->data)[i]));f.array(0,v);}
    else if(f.raw(2)==6||f.raw(2)==7){std::vector<long long> v;for(int i=0;i<n;i++)v.push_back(f.number<long long>(((Word*)a->data)[i]));f.array(0,v);}
    else {std::vector<int> v;for(int i=0;i<n;i++)v.push_back(((int*)a->data)[i]);f.array(0,v);}
    return 0;
  }
  case 10101:scans.back().accept(args[0].tag==3?yc_core::numeric(wide((void*)f.raw(0))):args[0].tag==7?f.number<double>(f.raw(0)):args[0].tag==6?double(f.number<long long>(f.raw(0))):double(int(f.raw(0))));return 0;
  case 10277:{
    CHOOSECOLORW info{sizeof(info)};
    auto n=[&](int i){return *(int*)f.raw(i);};
    if(n(5)&(CC_ENABLEHOOK|CC_ENABLETEMPLATE|CC_ENABLETEMPLATEHANDLE))return 0;
    info.hwndOwner=(HWND)(INT_PTR)n(1);info.rgbResult=n(3);info.Flags=n(5);
    COLORREF colors[16]{};
    auto data=bytes(*(Word*)f.raw(4));
    if(data.size()==sizeof(colors))memcpy(colors,data.data(),sizeof(colors));
    info.lpCustColors=colors;
    if(!ChooseColorW(&info))return 0;
    f.out(3,int(info.rgbResult));return 1;
  }
  case 12351:return f.bin(yc_enumerate::phonebookNames());
  case 12420:return f.bin(yc_local_info::services(int(f.raw(0)),f.raw(1)!=0));
  case 12421:{
    auto match=wide((void*)f.raw(1));
    return f.bin(yc_local_info::services(int(f.raw(0)),true,&match));
  }
  case 12422:return f.bin(yc_local_info::disk(int(f.raw(0))));
  case 12423:return f.bin(yc_local_adapters::info(int(f.raw(0))));
  case 12431:return f.text(yc_local_adapters::localMac(wide((void*)f.raw(0))));
  case 12424:return yc_process_stats::current(int(f.raw(0)));
  case 12425:return f.bin(yc_process_stats::version(int(f.raw(0))));
  case 12426:return f.numeric(yc_process_stats::workingSet(int(f.raw(0)),f.raw(1)!=0));
  case 12427:return ycAtomicAdd64(f);
  case 12530:return f.bin(yc_local_app::start(wide((void*)f.raw(0)),wide((void*)f.raw(1)),wide((void*)f.raw(2)),
    f.raw(3)!=0,int(f.raw(4)),f.raw(5)!=0,f.raw(6)!=0).bytes());
  case 12531:return yc_local_app::startWide(bytes(f.raw(0)),bytes(f.raw(1)),bytes(f.raw(2)),f.raw(3)!=0,int(f.raw(4)));
  case 12532:return f.text(yc_local_app::pathOf(DWORD(f.raw(0))));
  case 12533:return f.bin(yc_local_app::namedIds(bytes(f.raw(0)),f.raw(1)!=0));
  case 12534:return yc_local_app::childId(DWORD(f.raw(0)),bytes(f.raw(1)));
  case 12560:return f.text(yc_local_app::userName(DWORD(f.raw(0))));
  case 12561:return yc_local_app::integrity(int(f.raw(0)));
  case 12562:return yc_local_app::administrator(int(f.raw(0)));
  case 12563:return f.bin(yc_local_app::ownedBy(bytes(f.raw(0))));
  case 12564:return f.bin(yc_local_app::processRows());
  case 12570:return f.bin(yc_self_dll::rows(DWORD(f.raw(0)),int(f.raw(1))));
  case 12571:return f.bin(yc_self_dll::ids(DWORD(f.raw(0))));
  case 12572:return yc_self_dll::lookup(DWORD(f.raw(0)),wide((void*)f.raw(1)));
  case 12566:return yc_recycle::count();
  case 12567:return f.bin(yc_recycle::rows());
  case 12565:return yc_own_file::setDataAccess(bytes(f.raw(0)),bytes(f.raw(1)),DWORD(f.raw(2)),int(f.raw(3)));
  case 12301:return f.text(yc_local_info::serviceText(wide((void*)f.raw(0)),f.raw(1)!=0));
  case 12237:return f.bin(yc_enumerate::videoControllers());
  case 12238:return f.bin(yc_enumerate::localNames(false,nullptr));
  case 12239:{
    auto match=wide((void*)f.raw(0));
    return f.bin(yc_enumerate::localNames(true,f.raw(1)?&match:nullptr));
  }
  case 12220:case 12221:case 12222:case 12223:case 12224:case 12225:case 12226:case 12227:case 12228:
  case 12229:case 12230:case 12231:case 12232:case 12233:case 12234:case 12235:case 12236:
    return yc_ec_db::call(f,op);
  case 12090:case 12091:case 12092:case 12093:case 12094:case 12095:case 12096:case 12097:
    return yc_ec_audio::volume(f,op);
  case 12051:return yc_ec_dialog::openWith(f);
  case 12052:return yc_ec_dialog::files(f);
  case 12053:return yc_ec_dialog::chooseFont(f);
  case 12054:return yc_ec_dialog::browse(f);
  case 12055:return yc_ec_dialog::locate(f);
  case 12056:return yc_ec_dialog::associatedApp(f);
  case 12057:return yc_ec_dialog::virtualFolder(f);
  case 12058:return yc_ec_dialog::readLink(f);
  case 12032:{
    // lstrcpyA in legacy file-name buffers. Preserve the original capacity,
    // including the terminator, without ever exposing a native address.
    auto dest=bytes(*(Word*)f.raw(0)),src=bytes(f.raw(1));
    if(dest.empty())return 0;
    size_t i=0;
    for(;i+1<dest.size()&&i<src.size()&&src[i];++i)dest[i]=src[i];
    dest[i]=0;f.out(0,dest);return 1;
  }
  case 12030:case 12031:case 10278:case 10279:{
    OPENFILENAMEA info{sizeof(info)};
    auto n=[&](int i){return *(int*)f.raw(i);};
    auto text=[&](int i){return wide(*(void**)f.raw(i));};
    auto ansi=[](const Text& s){
      std::string a(WideCharToMultiByte(CP_ACP,0,s.c_str(),-1,nullptr,0,nullptr,nullptr),0);
      if(!a.empty())WideCharToMultiByte(CP_ACP,0,s.c_str(),-1,a.data(),int(a.size()),nullptr,nullptr);
      return a;
    };
    bool legacy=args[0].reserved==20;
    auto ext=ansi(legacy?text(16):Text{});
    if(legacy&&!ext.empty()&&ext[0])info.lpstrDefExt=ext.c_str();
    if(n(8)<1||n(8)>1048576||n(10)<0||n(10)>1048576||n(5)||(!legacy&&n(16))||
      (n(13)&(OFN_ENABLEHOOK|OFN_ENABLETEMPLATE|OFN_ENABLETEMPLATEHANDLE)))return 0;
    auto filter=bytes(*(Word*)f.raw(3)),file=bytes(*(Word*)f.raw(7));
    filter.insert(filter.end(),2,0);file.resize(n(8));file.back()=0;
    auto dir=ansi(text(11)),title=ansi(text(12));std::vector<char> leaf(n(10)+1);
    info.hwndOwner=(HWND)(INT_PTR)n(1);info.lpstrFilter=filter[0]?(char*)filter.data():nullptr;
    info.nFilterIndex=n(6);info.lpstrFile=(char*)file.data();info.nMaxFile=n(8);
    info.lpstrFileTitle=n(10)?leaf.data():nullptr;info.nMaxFileTitle=n(10);
    info.lpstrInitialDir=dir.c_str();info.lpstrTitle=title.c_str();info.Flags=n(13);info.FlagsEx=legacy?0:n(22);
    if(op==12030||op==12031){
      auto lib=LoadLibraryExW(L"msvfw32.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
      if(!lib)return 0;
      using Preview=BOOL(WINAPI*)(LPOPENFILENAMEA);
      auto show=(Preview)GetProcAddress(lib,op==12030?"GetOpenFileNamePreviewA":"GetSaveFileNamePreviewA");
      BOOL accepted=show&&show(&info);
      FreeLibrary(lib);
      if(!accepted)return 0;
    }else if(!(op==10278?GetOpenFileNameA(&info):GetSaveFileNameA(&info)))return 0;
    Text label(leaf.size(),0);
    int len=MultiByteToWideChar(CP_ACP,0,leaf.data(),-1,label.data(),int(label.size()));
    label.resize(len>0?len-1:0);
    f.out(6,int(info.nFilterIndex));f.out(7,file);f.out(9,label);f.out(13,int(info.Flags));
    f.out(14,int(info.nFileOffset));f.out(15,int(info.nFileExtension));return 1;
  }
  case 10275:{
    auto& scan=scans.emplace_back(385);
    bool started=scan.begin();
    scan.result=started||yc_core::call(348,{}).integer();
    return started;
  }
  case 10276:if(!f.raw(0))scans.back().result=0;return 0;
  case 10102:return scans.back().next();
  case 10103:{auto& scan=scans.back();auto result=scan.finish();bool scalar=scan.op>=376;scans.pop_back();return scalar?Word(int(result)):f.numeric(result);}\n`
  code+='case 10491:return f.box(f.object<yc_automation::Field>(0));case 10019:return f.create<yc_automation::Field>();case 10006:return f.create<yc_automation::Font>();case 10007:return f.create<yc_automation::PrintSettings>();case 10005:return f.create<yc_automation::Printer>();case 10004:return f.create<yc_automation::Grid>();case 10003:return f.create<yc_automation::Database>();case 10001:case 10002:return f.create<yc_automation::Value>();\n'
  code+='default:throw "unknown core operation";}}catch(const char* reason){fprintf(stderr,"krnln op %d: %s\\n",op,reason);fflush(stderr);ExitProcess(1);}catch(const std::exception& ex){fprintf(stderr,"krnln op %d: %s\\n",op,ex.what());fflush(stderr);ExitProcess(1);}catch(...){ExitProcess(1);}}\n'
  const parity=properties.find(p=>p.owner==='端口'&&p.name==='奇偶校验')
  if(parity){
    properties.push({...parity,name:'奇偶校验方案'})
    Object.assign(parity,{type:'逻辑型',read:10209,write:10210})
    code=code.replace('case 10014:', 'case 10209:return f.object<yc_automation::Serial>(0).奇偶校验!=0;case 10210:{auto& v=f.object<yc_automation::Serial>(0).奇偶校验;v=f.raw(1)?(v?v:1):0;return 0;}case 10014:')
  }
  return {code,methods,properties,constants:load('constants').constants.map(c=>[c.name.replace(/^#/,''),c.type,c.value])}
}
