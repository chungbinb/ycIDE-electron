#include "../include/yc_vclbase.hpp"
#include <windows.h>
#include <commctrl.h>
#include <commdlg.h>
namespace ycvcl{
struct Dialog{
    FINDREPLACEW fr{};wchar_t buffer[1024]{};HWND window=nullptr,tooltip=nullptr;
    ~Dialog(){if(IsWindow(window))DestroyWindow(window);if(IsWindow(tooltip))DestroyWindow(tooltip);}
};
Control& get(const wchar_t* name){static thread_local std::map<Text,Control> registry;return registry[name];}
static LRESULT CALLBACK cleanup(HWND w,UINT m,WPARAM a,LPARAM b,UINT_PTR,DWORD_PTR){
    if(m==WM_NCDESTROY){RemoveWindowSubclass(w,cleanup,1);delete (Control*)RemovePropW(w,L"YcVcl");}
    return DefSubclassProc(w,m,a,b);
}
Control& get(void* h){
    auto w=(HWND)h;if(!IsWindow(w))return get(L"");
    auto p=(Control*)GetPropW(w,L"YcVcl");
    if(!p){p=new Control;p->hwnd=h;SetPropW(w,L"YcVcl",p);SetWindowSubclass(w,cleanup,1,0);}
    return *p;
}
void Control::refresh(){if(hwnd)InvalidateRect((HWND)hwnd,nullptr,TRUE);}
void Control::hint(const wchar_t* s){
    tip=s;auto w=(HWND)hwnd;if(!w)return;
    dialog=std::make_shared<Dialog>();
    dialog->tooltip=CreateWindowExW(WS_EX_TOPMOST,TOOLTIPS_CLASSW,nullptr,WS_POPUP|TTS_ALWAYSTIP,CW_USEDEFAULT,CW_USEDEFAULT,CW_USEDEFAULT,CW_USEDEFAULT,w,nullptr,nullptr,nullptr);
    TOOLINFOW ti{sizeof ti};ti.uFlags=TTF_IDISHWND|TTF_SUBCLASS;ti.hwnd=GetParent(w);ti.uId=(UINT_PTR)w;ti.lpszText=tip.data();
    SendMessageW(dialog->tooltip,TTM_ADDTOOLW,0,(LPARAM)&ti);
}
bool Control::write(int i,int j,const wchar_t* text){
    if(i<0||j<0||i>100000||j>10000||row(i).locked)return false;
    Text s=text;if(row(i).limit>0&&s.size()>row(i).limit)return false;
    cell(i,j).text=s;if(j==0)row(i).key=s;
    rows=std::max(rows,i+1);cols=std::max(cols,j+1);refresh();return true;
}
bool Control::add(const wchar_t* s,int img,int sel,int indent,int value){
    auto w=(HWND)hwnd;if(w&&SendMessageW(w,CB_ADDSTRING,0,(LPARAM)s)<0)return false;
    items.push_back({s,img,sel,indent,value});return true;
}
bool Control::modify(int i,const wchar_t* s,int img,int sel,int indent,int value){
    if(i<0||i>=count())return false;auto& a=items[i];
    if(s){a.text=s;if(hwnd){SendMessageW((HWND)hwnd,CB_DELETESTRING,i,0);SendMessageW((HWND)hwnd,CB_INSERTSTRING,i,(LPARAM)s);}}
    if(img!=-2)a.image=img;if(sel!=-2)a.selected=sel;if(indent!=-2)a.indent=indent;if(value!=-2)a.value=value;return true;
}
bool Control::color(){
    static COLORREF custom[16]{};CHOOSECOLORW cc{sizeof cc};cc.hwndOwner=GetActiveWindow();cc.rgbResult=rgb;
    cc.lpCustColors=custom;cc.Flags=CC_RGBINIT|CC_FULLOPEN;if(!ChooseColorW(&cc))return false;rgb=cc.rgbResult;return true;
}
bool Control::find(){
    dismiss();dialog=std::make_shared<Dialog>();auto& d=*dialog;
    lstrcpynW(d.buffer,needle.c_str(),1024);d.fr.lStructSize=sizeof d.fr;d.fr.hwndOwner=GetActiveWindow();d.fr.lpstrFindWhat=d.buffer;
    d.fr.wFindWhatLen=1024;d.fr.Flags=FR_DOWN;d.window=FindTextW(&d.fr);return d.window!=nullptr;
}
bool Control::findFlag(unsigned flag)const{return dialog && (dialog->fr.Flags & flag);}
Text Control::findText()const{return dialog?Text(dialog->buffer):needle;}
void Control::dismiss(){if(dialog){needle=dialog->buffer;dialog.reset();}}
bool Control::file(){
    wchar_t buf[4096]{};OPENFILENAMEW f{sizeof f};f.hwndOwner=GetActiveWindow();f.lpstrFile=buf;f.nMaxFile=4096;
    f.lpstrFilter=L"图片\0*.png;*.jpg;*.gif;*.bmp;*.jpeg\0所有文件\0*.*\0";f.Flags=OFN_NOCHANGEDIR|OFN_FILEMUSTEXIST;
    if(!GetOpenFileNameW(&f))return false;path=buf;return true;
}
int Control::locate(const wchar_t* key){for(auto& [i,m]:meta)if(m.key==key)return i;return -1;}
bool Control::set(const wchar_t* k,const wchar_t* v){return write(locate(k),1,v);}
Text Control::value(const wchar_t* k){int i=locate(k);return i<0?Text{}:cell(i,1).text;}
bool Control::select(int a,int x,int c,int d){if(a<0||x<0||c<a||d<x)return false;l=a;t=x;r=c;b=d;refresh();return true;}
bool Control::erase(int i){
    if(i<0||i>=rows)return false;
    decltype(cells) next;decltype(meta) attrs;
    for(auto& [k,v]:cells)if(k.first!=i)next[{k.first-(k.first>i),k.second}]=v;
    for(auto& [j,v]:meta)if(j!=i)attrs[j-(j>i)]=v;
    cells.swap(next);meta.swap(attrs);--rows;refresh();return true;
}
int Control::insert(const wchar_t* key,const wchar_t* val,bool append){
    if(locate(key)>=0)return -1;int i=meta.empty()?0:meta.rbegin()->first+1;
    if(!append){
        i=std::min(i,t);decltype(cells) next;decltype(meta) attrs;
        for(auto& [k,v]:cells)next[{k.first+(k.first>=i),k.second}]=v;
        for(auto& [j,v]:meta)attrs[j+(j>=i)]=v;
        cells.swap(next);meta.swap(attrs);
    }
    return write(i,0,key)&&write(i,1,val)?i:-1;
}
static LRESULT CALLBACK proc(HWND w,UINT m,WPARAM a,LPARAM b){
    if(m==WM_CREATE){wchar_t cls[40];GetClassNameW(w,cls,40);if(!wcscmp(cls,L"YcVclKeys"))get(w).cols=2;}
    if(m==WM_LBUTTONDOWN){SetFocus(w);auto& c=get(w);int i=HIWORD(b)/24,j=LOWORD(b)/100;c.select(j,i,j,i);return 0;}
    if(m==WM_CHAR){auto& c=get(w);auto text=c.cell(c.t,c.l).text;if(a==8){if(!text.empty())text.pop_back();}else if(a>=32)text+=wchar_t(a);c.write(c.t,c.l,text.c_str());return 0;}
    if(m==WM_PAINT){
        PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);RECT area;GetClientRect(w,&area);auto& c=get(w);
        for(int i=0;i<c.rows&&i*24<area.bottom;i++)for(int j=0;j<c.cols&&j*100<area.right;j++){
            RECT rc{j*100,i*24,j*100+100,i*24+24};
            bool selected=i>=c.t&&i<=c.b&&j>=c.l&&j<=c.r;
            FillRect(dc,&rc,GetSysColorBrush(selected?COLOR_INFOBK:COLOR_WINDOW));FrameRect(dc,&rc,GetSysColorBrush(COLOR_3DFACE));
            auto& s=c.cell(i,j).text;SetBkMode(dc,TRANSPARENT);rc.left+=3;DrawTextW(dc,s.c_str(),-1,&rc,DT_SINGLELINE|DT_VCENTER|DT_NOPREFIX);
        }EndPaint(w,&ps);return 0;
    }return DefWindowProcW(w,m,a,b);
}
}
extern "C" void vclbase_register_window_units(HINSTANCE h){
    WNDCLASSW c{};c.hInstance=h;c.lpfnWndProc=ycvcl::proc;c.hCursor=LoadCursor(nullptr,IDC_ARROW);c.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    for(auto n:{L"YcVclGrid",L"YcVclKeys"}){c.lpszClassName=n;RegisterClassW(&c);}
}
