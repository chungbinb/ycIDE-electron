#include "../include/yc_jedi.hpp"
#include <windows.h>
#include <commdlg.h>
#include <commctrl.h>
#include <shlobj.h>
#include <fstream>
#include <filesystem>
#include <map>
namespace ycjedi{
namespace {
struct FontOptions {
    int value[8]={int(GetSysColor(COLOR_HIGHLIGHT)),int(GetSysColor(COLOR_HIGHLIGHTTEXT)),0,0,0,0,0,0};
    HWND combo=nullptr;
    static int CALLBACK list(const LOGFONTW* font,const TEXTMETRICW* metrics,DWORD type,LPARAM data){
        auto& options=*reinterpret_cast<FontOptions*>(data);
        const auto v=options.value;
        if(font->lfFaceName[0]=='@'||(v[3]&&font->lfCharSet!=ANSI_CHARSET)||
           (v[4]&&!(type&TRUETYPE_FONTTYPE))||(v[5]&&(metrics->tmPitchAndFamily&TMPF_FIXED_PITCH))||
           (v[6]&&font->lfCharSet==OEM_CHARSET)||(v[7]&&font->lfCharSet!=OEM_CHARSET))return 1;
        if(SendMessageW(options.combo,CB_FINDSTRINGEXACT,-1,(LPARAM)font->lfFaceName)==CB_ERR)
            SendMessageW(options.combo,CB_ADDSTRING,0,(LPARAM)font->lfFaceName);
        return 1;
    }
    void reload(){
        Text selected(GetWindowTextLengthW(combo)+1,0);
        GetWindowTextW(combo,selected.data(),int(selected.size()));
        SendMessageW(combo,CB_RESETCONTENT,0,0);
        LOGFONTW font{};font.lfCharSet=DEFAULT_CHARSET;
        HDC dc=GetDC(combo);
        EnumFontFamiliesExW(dc,&font,list,(LPARAM)this,0);
        ReleaseDC(combo,dc);
        auto i=SendMessageW(combo,CB_FINDSTRINGEXACT,-1,(LPARAM)selected.c_str());
        SendMessageW(combo,CB_SETCURSEL,i,0);
    }
    static LRESULT CALLBACK draw(HWND parent,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR data){
        auto self=(FontOptions*)data;
        if(msg==WM_NCDESTROY){
            RemoveWindowSubclass(parent,draw,id);
            delete self;
        }else if(msg==WM_DRAWITEM&&l){
            auto& item=*(DRAWITEMSTRUCT*)l;
            if(item.hwndItem==self->combo&&item.itemID!=UINT(-1)){
                auto len=SendMessageW(item.hwndItem,CB_GETLBTEXTLEN,item.itemID,0);
                if(len<0)return FALSE;
                Text label(len+1,0);
                SendMessageW(item.hwndItem,CB_GETLBTEXT,item.itemID,(LPARAM)label.data());
                HDC dc=item.hDC;
                int saved=SaveDC(dc);
                bool selected=item.itemState&ODS_SELECTED;
                SetBkColor(dc,selected?self->value[0]:GetSysColor(COLOR_WINDOW));
                SetTextColor(dc,selected?self->value[1]:GetSysColor(COLOR_WINDOWTEXT));
                HFONT font=nullptr;
                if(self->value[2]){
                    font=CreateFontW(-16,0,0,0,FW_NORMAL,0,0,0,DEFAULT_CHARSET,0,0,0,0,label.c_str());
                    if(font)SelectObject(dc,font);
                }
                ExtTextOutW(dc,item.rcItem.left+3,item.rcItem.top,ETO_OPAQUE|ETO_CLIPPED,&item.rcItem,label.c_str(),UINT(len),nullptr);
                RestoreDC(dc,saved);
                if(font)DeleteObject(font);
                return TRUE;
            }
        }
        return DefSubclassProc(parent,msg,w,l);
    }
};
}
int fontOption(void* window,int key,bool write,int value){
    HWND h=(HWND)window,parent=GetParent(h);
    if(!parent||key<0||key>=8)return 0;
    auto id=UINT_PTR(h);
    auto state=(FontOptions*)GetPropW(h,L"ycFontOptions");
    if(!state){
        state=new FontOptions;
        state->combo=h;
        if(!SetPropW(h,L"ycFontOptions",state)||!SetWindowSubclass(parent,FontOptions::draw,id,(DWORD_PTR)state)){
            RemovePropW(h,L"ycFontOptions");delete state;return 0;
        }
        SendMessageW(h,CB_SETITEMHEIGHT,0,20);
        state->reload();
    }
    if(write&&state->value[key]!=value){
        state->value[key]=value;
        if(key>=3)state->reload();
        InvalidateRect(h,nullptr,TRUE);
    }
    return state->value[key];
}
Control& get(const wchar_t* n){static thread_local std::map<Text,Control> registry;return registry[n];}
Control& get(void* w){auto p=(Control*)GetPropW((HWND)w,L"YcJedi");return p?*p:get(L"");}
void Control::start(int a,int b){gesture.clear();tracking=true;x=a;y=b;}
void Control::finish(){tracking=false;if(hwnd)InvalidateRect((HWND)hwnd,nullptr,TRUE);}
void Control::track(int a,int b){
    if(!tracking)return;int dx=a-x,dy=b-y;
    if(std::max(abs(dx),abs(dy))<std::max(unit,1))return;
    wchar_t ch=abs(dx)>abs(dy)?(dx>0?L'右':L'左'):(dy>0?L'下':L'上');
    if(gesture.empty()||gesture.back()!=ch)gesture+=ch;x=a;y=b;
    if(hwnd)InvalidateRect((HWND)hwnd,nullptr,TRUE);
}
bool Control::load(const wchar_t* path){
    std::ifstream file(std::filesystem::path(path),std::ios::binary|std::ios::ate);
    if(!file||file.tellg()<0||file.tellg()>16777216)return false;std::string bytes((size_t)file.tellg(),0);file.seekg(0);
    if(!file.read(bytes.data(),bytes.size()))return false;
    int cp=CP_UTF8;int n=MultiByteToWideChar(cp,MB_ERR_INVALID_CHARS,bytes.data(),bytes.size(),nullptr,0);
    if(!n&&!bytes.empty()){cp=936;n=MultiByteToWideChar(cp,0,bytes.data(),bytes.size(),nullptr,0);}
    tips.resize(n);MultiByteToWideChar(cp,0,bytes.data(),bytes.size(),tips.data(),n);
    if(!tips.empty()&&tips.front()==0xfeff)tips.erase(0,1);return true;
}
bool Control::save(const wchar_t* path){
    std::ofstream file(std::filesystem::path(path),std::ios::binary);
    std::string s(WideCharToMultiByte(CP_UTF8,0,tips.data(),tips.size(),nullptr,0,nullptr,nullptr),0);
    WideCharToMultiByte(CP_UTF8,0,tips.data(),tips.size(),s.data(),s.size(),nullptr,nullptr);
    file.write(s.data(),s.size());file.close();return bool(file);
}
bool Control::show(){return MessageBoxW(GetActiveWindow(),tips.c_str(),title.c_str(),MB_OKCANCEL|MB_ICONINFORMATION)==IDOK;}
void Control::press(int type){
    HWND w=(HWND)hwnd;if(!w)return;
    wchar_t path[4096]{};
    if(type==0){
        OPENFILENAMEW f{sizeof f};f.hwndOwner=w;f.lpstrFile=path;f.nMaxFile=4096;f.Flags=OFN_FILEMUSTEXIST|OFN_NOCHANGEDIR;
        if(!GetOpenFileNameW(&f))return;
    }else if(type==1){
        BROWSEINFOW info{};info.hwndOwner=w;info.ulFlags=BIF_RETURNONLYFSDIRS;
        auto p=SHBrowseForFolderW(&info);if(!p)return;
        bool ok=SHGetPathFromIDListW(p,path);CoTaskMemFree(p);if(!ok)return;
    }else{SendMessageW(GetParent(w),WM_COMMAND,MAKEWPARAM(GetDlgCtrlID(w),BN_CLICKED),(LPARAM)w);return;}
    SetWindowTextW(w,path);
}
static LRESULT CALLBACK proc(HWND w,UINT m,WPARAM a,LPARAM b){
    if(m==WM_CREATE){
        auto p=new Control;p->hwnd=w;SetPropW(w,L"YcJedi",p);
        wchar_t cls[50];GetClassNameW(w,cls,50);if(!wcscmp(cls,L"YcJediGesture"))return 0;
        CreateWindowW(L"EDIT",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|ES_AUTOHSCROLL,0,0,1,1,w,(HMENU)1,nullptr,nullptr);
        CreateWindowW(L"BUTTON",L"…",WS_CHILD|WS_VISIBLE,0,0,1,1,w,(HMENU)2,nullptr,nullptr);
        SetPropW(w,L"YcKind",(HANDLE)(INT_PTR)(!wcscmp(cls,L"YcJediFile")?1:!wcscmp(cls,L"YcJediDir")?2:3));
    }else if(m==WM_NCDESTROY){delete (Control*)RemovePropW(w,L"YcJedi");RemovePropW(w,L"YcKind");}
    else if(auto edit=GetDlgItem(w,1)){
        if(m==WM_SIZE){int width=std::max(0,int(LOWORD(b))-25);MoveWindow(edit,0,0,width,HIWORD(b),TRUE);MoveWindow(GetDlgItem(w,2),width,0,25,HIWORD(b),TRUE);}
        if(m==WM_COMMAND&&LOWORD(a)==1&&HIWORD(a)==EN_CHANGE)
            return SendMessageW(GetParent(w),WM_COMMAND,MAKEWPARAM(GetDlgCtrlID(w),EN_CHANGE),(LPARAM)w);
        if(m==WM_COMMAND&&LOWORD(a)==2&&HIWORD(a)==BN_CLICKED){
            int type=int((INT_PTR)GetPropW(w,L"YcKind"))-1;
            if(type!=2)SendMessageW(GetParent(w),WM_COMMAND,MAKEWPARAM(GetDlgCtrlID(w),BN_CLICKED),(LPARAM)w);
            if(IsWindow(w))get(w).press(type);
            return 0;
        }
        if(m==WM_GETTEXT||m==WM_SETTEXT||m==WM_GETTEXTLENGTH)return SendMessageW(edit,m,a,b);
    }else if(m==WM_LBUTTONDOWN){SetCapture(w);get(w).start((short)LOWORD(b),(short)HIWORD(b));}
    else if(m==WM_MOUSEMOVE)get(w).track((short)LOWORD(b),(short)HIWORD(b));
    else if(m==WM_LBUTTONUP){ReleaseCapture();get(w).finish();}
    else if(m==WM_PAINT){PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);TextOutW(dc,4,4,get(w).gesture.c_str(),get(w).gesture.size());EndPaint(w,&ps);return 0;}
    return DefWindowProcW(w,m,a,b);
}
}
extern "C" void jedi_register_window_units(HINSTANCE h){
    WNDCLASSW c{};c.hInstance=h;c.lpfnWndProc=ycjedi::proc;c.hCursor=LoadCursor(nullptr,IDC_ARROW);c.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    for(auto n:{L"YcJediGesture",L"YcJediFile",L"YcJediDir",L"YcJediEdit"}){c.lpszClassName=n;RegisterClassW(&c);}
}
