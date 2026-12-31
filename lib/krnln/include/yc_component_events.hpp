#pragma once
#include <commctrl.h>
namespace yc_automation {
// A navigator operates on the shared data state. Programmatic edits deliberately
// bypass the operator permissions and do not synthesize button clicks.
struct Navigator {
  Grid grid;
  HWND form=nullptr;
  uintptr_t callbacks[3]{};
  bool readOnly=false,allowAdd=true,allowDelete=true;
  static constexpr int count=6;
  static bool permission(HWND h,int index,int value=-1){
    auto nav=(Navigator*)GetPropW(h,L"yc.navigator");
    if(!nav)return false;
    auto& flag=index==0?nav->readOnly:index==1?nav->allowAdd:nav->allowDelete;
    if(value>=0){
      flag=value!=0;
      nav->grid.state->readOnly=nav->readOnly;
      EnableWindow(GetDlgItem(h,5),!nav->readOnly&&nav->allowAdd);
      EnableWindow(GetDlgItem(h,6),!nav->readOnly&&nav->allowDelete);
    }
    return flag;
  }
  void command(int action) {
    auto state=grid.state;
    const int before=state->row;
    int event=0;
    switch(action) {
      case 0:state->row=1;break;
      case 1:state->row=(std::max)(1,before-1);break;
      case 2:state->row=(std::min)(state->rows(),before+1);break;
      case 3:state->row=state->rows();break;
      case 4:
        if(readOnly||!allowAdd||!state->change(true,state->rows()+1,1,true))return;
        state->row=state->rows();event=1;break;
      case 5:
        if(readOnly||!allowDelete||!state->change(true,before,1,false))return;
        state->row=(std::min)(state->rows(),before);event=2;break;
      default:return;
    }
    if(!event&&state->row==before)return;
    for(auto h:state->views) {
      auto it=Table::bindings().find(h);
      if(it==Table::bindings().end())continue;
      auto t=it->second;
      t->row=state->row;t->rows=1;t->topRow=state->row;
      InvalidateRect(h,nullptr,TRUE);
    }
    const auto fn=callbacks[event];
    if(fn&&(!form||IsWindow(form)))((void(*)(HWND))fn)(form);
  }
  static LRESULT CALLBACK proc(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ref) {
    auto self=(Navigator*)ref;
    if(m==WM_NCDESTROY){RemovePropW(h,L"yc.navigator");RemoveWindowSubclass(h,proc,id);delete self;}
    else if(m==WM_COMMAND&&HIWORD(w)==BN_CLICKED&&l&&LOWORD(w)>=1&&LOWORD(w)<=count) {
      self->command(LOWORD(w)-1);return 0;
    }else if(m==WM_SIZE) {
      for(int i=0;i<count;i++)MoveWindow(GetDlgItem(h,i+1),i*LOWORD(l)/count,0,(i+1)*LOWORD(l)/count-i*LOWORD(l)/count,HIWORD(l),TRUE);
    }
    return DefSubclassProc(h,m,w,l);
  }
  bool attach(HWND h)const{
    if(!h)return false;
    auto p=new Navigator(*this);
    if(!SetWindowSubclass(h,proc,10481,(DWORD_PTR)p)){delete p;return false;}
    SetPropW(h,L"yc.navigator",p);
    const wchar_t* labels[]={L"|<",L"<",L">",L">|",L"+",L"-"};
    RECT r{};GetClientRect(h,&r);
    for(int i=0;i<count;i++){
      auto b=CreateWindowExW(0,L"BUTTON",labels[i],WS_CHILD|WS_VISIBLE|WS_TABSTOP,
        i*r.right/count,0,(i+1)*r.right/count-i*r.right/count,r.bottom,h,(HMENU)(INT_PTR)(i+1),GetModuleHandleW(nullptr),nullptr);
      if((i==4&&(readOnly||!allowAdd))||(i==5&&(readOnly||!allowDelete)))EnableWindow(b,FALSE);
    }
    return true;
  }
};

inline LRESULT CALLBACK sheetProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ref){
  auto t=(Table*)ref;
  if(msg==WM_NCDESTROY){
    auto& views=t->数据源.state->views;
    views.erase(std::remove(views.begin(),views.end(),h),views.end());
    Table::bindings().erase(h);RemoveWindowSubclass(h,sheetProc,id);delete t;
  }else if(msg==WM_MOUSEWHEEL){
    t->topRow=std::clamp(t->topRow+(short(HIWORD(w))<0?3:-3),1,(std::max)(1,t->数据源.state->rows()));
    InvalidateRect(h,nullptr,TRUE);return 0;
  }else if(msg==WM_PAINT){
    PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);RECT rect{};GetClientRect(h,&rect);
    t->drawSheet(dc,rect);EndPaint(h,&ps);return 0;
  }else if(msg==WM_PASTE||(msg==WM_KEYDOWN&&w=='V'&&(GetKeyState(VK_CONTROL)&0x8000))){
    if(!t->数据源.state->readOnly)t->paste(t->row,t->col);
    return 0;
  }else if(msg==WM_LBUTTONDOWN||((msg==WM_MOUSEMOVE||msg==WM_LBUTTONUP)&&GetCapture()==h)){
    t->mouse(h,msg,short(LOWORD(l)),short(HIWORD(l)));return 0;
  }
  return DefSubclassProc(h,msg,w,l);
}
inline bool attachSheet(Table& source,HWND h,HWND form,const uintptr_t* callbacks){
  if(!h||Table::bindings().count(h))return false;
  auto view=new Table(source);
  if(!SetWindowSubclass(h,sheetProc,10341,(DWORD_PTR)view)){delete view;return false;}
  view->form=form;
  std::copy_n(callbacks,6,view->events);
  source.viewHandle=view->viewHandle=h;
  Table::bindings()[h]=view;view->数据源.state->views.push_back(h);
  InvalidateRect(h,nullptr,TRUE);return true;
}
}
