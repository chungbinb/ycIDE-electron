#include "../include/yc_eapi.hpp"
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <iphlpapi.h>
#include <tlhelp32.h>
#include <lm.h>
#include <winioctl.h>
#include <filesystem>
#include <fstream>
#include <windowsx.h>
#include <gdiplus.h>
#include <commdlg.h>
#include <shlobj.h>
#include <wininet.h>
#include <mmsystem.h>
#include <winspool.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iomanip>
#include <limits>
#include <map>
#include <mutex>
#include <set>
#include <sstream>

namespace yceapi {
static HWND window(long long handle) { return (HWND)(intptr_t)handle; }
bool keyLight(int which) {
    static const int keys[]={VK_NUMLOCK,VK_CAPITAL,VK_SCROLL};
    return which>=0 && which<3 && (GetKeyState(keys[which])&1)!=0;
}
vector<wstring> drives(int type) {
    static const int kinds[]={0,DRIVE_FIXED,DRIVE_CDROM,DRIVE_REMOVABLE,DRIVE_REMOTE};
    vector<wstring> out;
    if (type<0 || type>=int(std::size(kinds))) return out;
    wchar_t buf[512]{};
    DWORD size=GetLogicalDriveStringsW(DWORD(std::size(buf)),buf);
    if (!size || size>=std::size(buf)) return out;
    for (auto* p=buf; *p; p+=std::wcslen(p)+1) {
        if (!type || GetDriveTypeW(p)==UINT(kinds[type])) out.emplace_back(p);
    }
    return out;
}
int driveCount(int type) { return int(drives(type).size()); }
wstring cdrom() {
    auto list=drives(2);
    return list.empty() ? wstring() : list.front().substr(0,2);
}
bool hasDisc() {
    DWORD previous=0;
    SetThreadErrorMode(SEM_FAILCRITICALERRORS,&previous);
    bool found=false;
    for (auto& drive : drives(2)) if (GetVolumeInformationW(drive.c_str(),nullptr,0,nullptr,nullptr,nullptr,nullptr,0)) {
        found=true; break;
    }
    SetThreadErrorMode(previous,nullptr);
    return found;
}
bool fileVersion(const wchar_t* path,Version& result) {
    if (!path || !*path) return false;
    DWORD unused=0;
    const DWORD n=GetFileVersionInfoSizeW(path,&unused);
    if (!n || n>64*1024*1024) return false;
    Bytes bytes(n);
    if (!GetFileVersionInfoW(path,0,n,bytes.data())) return false;
    struct Translation { WORD language,page; };
    Translation* table=nullptr;
    Translation language{0x0409,1200};
    UINT size=0;
    if (VerQueryValueW(bytes.data(),L"\\VarFileInfo\\Translation",(LPVOID*)&table,&size) && size>=sizeof(language))
        language=table[0];
    const auto lookup=[&](const wchar_t* key) -> wstring {
        wchar_t query[180]{};
        std::swprintf(query,std::size(query),L"\\StringFileInfo\\%04x%04x\\%ls",language.language,language.page,key);
        wchar_t* text=nullptr; UINT length=0;
        if (!VerQueryValueW(bytes.data(),query,(LPVOID*)&text,&length) || !text || !length) return {};
        return wstring(text,length-(text[length-1]==0));
    };
    Version v;
    v.文件版本=lookup(L"FileVersion"); v.文件描述=lookup(L"FileDescription");
    v.内部名称=lookup(L"InternalName"); v.公司名称=lookup(L"CompanyName");
    v.合法版权=lookup(L"LegalCopyright"); v.合法商标=lookup(L"LegalTrademarks");
    v.源文件名=lookup(L"OriginalFilename"); v.产品名称=lookup(L"ProductName");
    v.产品版本=lookup(L"ProductVersion"); v.备注=lookup(L"Comments");
    v.开发者构建=lookup(L"PrivateBuild"); v.特殊构建=lookup(L"SpecialBuild");
    wchar_t lang[256]{};
    if (VerLanguageNameW(language.language,lang,256)) v.语言=lang;
    VS_FIXEDFILEINFO* fixed=nullptr;
    if (v.文件版本.empty() && VerQueryValueW(bytes.data(),L"\\",(LPVOID*)&fixed,&size) && size>=sizeof(*fixed)) {
        wchar_t version[64];
        std::swprintf(version,64,L"%d.%d.%d.%d",HIWORD(fixed->dwFileVersionMS),LOWORD(fixed->dwFileVersionMS),
            HIWORD(fixed->dwFileVersionLS),LOWORD(fixed->dwFileVersionLS));
        v.文件版本=version;
    }
    result=std::move(v);
    return true;
}
double cpuUsage() {
    auto sample=[](unsigned long long& idle,unsigned long long& total) {
        FILETIME a{},b{},c{};
        if (!GetSystemTimes(&a,&b,&c)) return false;
        auto ticks=[](FILETIME t){ return (uint64_t(t.dwHighDateTime)<<32)|t.dwLowDateTime; };
        idle=ticks(a); total=ticks(b)+ticks(c);
        return true;
    };
    unsigned long long a=0,b=0,c=0,d=0;
    if (!sample(a,b)) return -1;
    Sleep(100);
    if (!sample(c,d) || d<=b || c<a) return -1;
    return std::clamp(100.-100.*(c-a)/(d-b),0.,100.);
}
int memory(int kind) {
    MEMORYSTATUSEX m{}; m.dwLength=sizeof(m);
    if (kind<0 || kind>5 || !GlobalMemoryStatusEx(&m)) return 0;
    unsigned long long data[]={m.ullTotalPhys,m.ullAvailPhys,m.ullTotalVirtual,m.ullAvailVirtual,m.ullTotalPageFile,m.ullAvailPageFile};
    return int(std::min<unsigned long long>(data[kind]/1048576,INT_MAX));
}
wstring soundCard() {
    WAVEOUTCAPSW caps{};
    if (waveOutGetDevCapsW(0,&caps,sizeof(caps))!=MMSYSERR_NOERROR) return {};
    return caps.szPname;
}
bool monitor(bool on) {
    DWORD_PTR result=0;
    return SendMessageTimeoutW(HWND_BROADCAST,WM_SYSCOMMAND,SC_MONITORPOWER,on?-1:2,SMTO_ABORTIFHUNG,1000,&result)!=0;
}

static int CALLBACK enumFont(const LOGFONTW* f,const TEXTMETRICW*,DWORD,LPARAM l) {
    if (f->lfFaceName[0]!=L'@') ((std::set<wstring>*)l)->insert(f->lfFaceName);
    return 1;
}
vector<wstring> fonts() {
    std::set<wstring> found;
    HDC dc=GetDC(nullptr);
    if (dc) {
        LOGFONTW f{}; f.lfCharSet=DEFAULT_CHARSET;
        EnumFontFamiliesExW(dc,&f,enumFont,(LPARAM)&found,0);
        ReleaseDC(nullptr,dc);
    }
    return {found.begin(),found.end()};
}
struct Fonts {
    std::mutex lock;
    int counter=1;
    std::map<int,HANDLE> handles;
    ~Fonts() { for (auto& item:handles) RemoveFontMemResourceEx(item.second); }
};
static Fonts& loadedFonts() { static Fonts fonts; return fonts; }
int installFont(const wchar_t* name) {
    if (!name || !*name || AddFontResourceW(name)==0) return 0;
    SendNotifyMessageW(HWND_BROADCAST,WM_FONTCHANGE,0,0); return 1;
}
int installFont(const Bytes& data) {
    if (data.empty() || data.size()>UINT_MAX) return 0;
    DWORD count=0;
    auto handle=AddFontMemResourceEx((void*)data.data(),DWORD(data.size()),nullptr,&count);
    if (!handle) return 0;
    auto& store=loadedFonts();
    std::lock_guard<std::mutex> lock(store.lock);
    store.handles.emplace(++store.counter,handle);
    return store.counter;
}
bool uninstallFont(const wchar_t* name) {
    if (!name || !*name || !RemoveFontResourceW(name)) return false;
    SendNotifyMessageW(HWND_BROADCAST,WM_FONTCHANGE,0,0); return true;
}
bool uninstallFont(int id) {
    auto& store=loadedFonts();
    std::lock_guard<std::mutex> lock(store.lock);
    auto at=store.handles.find(id);
    if (at==store.handles.end() || !RemoveFontMemResourceEx(at->second)) return false;
    store.handles.erase(at);
    return true;
}

struct GraphicsLifetime {
    ULONG_PTR token=0;
    GraphicsLifetime() {
        Gdiplus::GdiplusStartupInput in;
        Gdiplus::GdiplusStartup(&token,&in,nullptr);
    }
    ~GraphicsLifetime() { if (token) Gdiplus::GdiplusShutdown(token); }
};
static bool initGraphics() { static GraphicsLifetime life; return life.token!=0; }
static ImageInfo metadata(Gdiplus::Image& img) {
    using namespace Gdiplus;
    if (img.GetLastStatus()!=Ok) return {};
    GUID f{};
    img.GetRawFormat(&f);
    // GDI+ 各图片格式 GUID 的后 96 位相同。不同 SDK 中的常量符号拼写不一致。
    const wchar_t* format=L"";
    static const GUID family={0,0x0728,0x11d3,{0x9d,0x7b,0,0,0xf8,0x1e,0xf3,0x2e}};
    if (f.Data2==family.Data2 && f.Data3==family.Data3 && !std::memcmp(f.Data4,family.Data4,8)) {
        switch (f.Data1) {
        case 0xb96b3cab: format=L"BMP"; break;
        case 0xb96b3cac: format=L"EMF"; break;
        case 0xb96b3cad: format=L"WMF"; break;
        case 0xb96b3cae: format=L"JPG"; break;
        case 0xb96b3caf: format=L"PNG"; break;
        case 0xb96b3cb0: format=L"GIF"; break;
        case 0xb96b3cb1: format=L"TIF"; break;
        case 0xb96b3cb5: format=L"ICO"; break;
        }
    }
    return {int(img.GetWidth()),int(img.GetHeight()),format};
}
ImageInfo image(const wchar_t* path) {
    if (!path || !*path || !initGraphics()) return {};
    Gdiplus::Image img(path,FALSE);
    return metadata(img);
}
ImageInfo image(const Bytes& data) {
    if (data.empty() || !initGraphics()) return {};
    HGLOBAL mem=GlobalAlloc(GMEM_MOVEABLE,data.size());
    if (!mem) return {};
    void* p=GlobalLock(mem);
    if (!p) { GlobalFree(mem); return {}; }
    std::memcpy(p,data.data(),data.size());
    GlobalUnlock(mem);
    IStream* stream=nullptr;
    if (FAILED(CreateStreamOnHGlobal(mem,TRUE,&stream))) { GlobalFree(mem); return {}; }
    ImageInfo info;
    { Gdiplus::Image img(stream,FALSE); info=metadata(img); }
    stream->Release();
    return info;
}
wstring shortcut(const wchar_t* name,wstring* target,wstring* arguments,wstring* dir,wstring* icon,int* cmd,HotKey key,wstring* note) {
    if (!name || !*name) return {};
    HRESULT init=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    IShellLinkW* link=nullptr;
    wstring result;
    if (SUCCEEDED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_IShellLinkW,(void**)&link))) {
        IPersistFile* file=nullptr;
        if (SUCCEEDED(link->QueryInterface(IID_IPersistFile,(void**)&file))) {
            if (SUCCEEDED(file->Load(name,STGM_READ))) {
                vector<wchar_t> buf(32768);
                int n=int(buf.size()), index=0;
                WORD hotkey=0;
                if (SUCCEEDED(link->GetPath(buf.data(),n,nullptr,SLGP_RAWPATH))) result=buf.data();
                if (target) *target=result;
                if (arguments && SUCCEEDED(link->GetArguments(buf.data(),n))) *arguments=buf.data();
                if (dir && SUCCEEDED(link->GetWorkingDirectory(buf.data(),n))) *dir=buf.data();
                if (icon && SUCCEEDED(link->GetIconLocation(buf.data(),n,&index)))
                    *icon=buf[0] ? wstring(buf.data())+L","+std::to_wstring(index) : L"";
                if (cmd) link->GetShowCmd(cmd);
                if ((key.number || key.text) && SUCCEEDED(link->GetHotkey(&hotkey))) {
                    if (key.number) *key.number=hotkey;
                    else {
                        key.text->clear();
                        if (HIBYTE(hotkey)&HOTKEYF_CONTROL) *key.text+=L"Ctrl + ";
                        if (HIBYTE(hotkey)&HOTKEYF_SHIFT) *key.text+=L"Shift + ";
                        if (HIBYTE(hotkey)&HOTKEYF_ALT) *key.text+=L"Alt + ";
                        auto scan=MapVirtualKeyW(LOBYTE(hotkey),MAPVK_VK_TO_VSC);
                        if (HIBYTE(hotkey)&HOTKEYF_EXT) scan|=0x100;
                        if (scan && GetKeyNameTextW(LONG(scan<<16),buf.data(),n)) *key.text+=buf.data();
                    }
                }
                if (note && SUCCEEDED(link->GetDescription(buf.data(),n))) *note=buf.data();
            }
            file->Release();
        }
        link->Release();
    }
    if (SUCCEEDED(init)) CoUninitialize();
    return result;
}
void open(const wchar_t* value,bool email) {
    if (!value || !*value || std::wcspbrk(value,L"\r\n")) return;
    wstring url=value;
    if (email) url=L"mailto:"+url;
    else if (url.find(L"://")==wstring::npos) url=L"https://"+url;
    else if (_wcsnicmp(value,L"http://",7) && _wcsnicmp(value,L"https://",8)) return;
    ShellExecuteW(nullptr,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL);
}
bool online() { DWORD state=0; return InternetGetConnectedState(&state,0)!=FALSE; }
bool network() { return (GetSystemMetrics(SM_NETWORK)&1)!=0; }
static bool own(HWND h) {
    DWORD pid=0;
    return h && GetWindowThreadProcessId(h,&pid)!=0 && pid==GetCurrentProcessId();
}
bool transparency(long long handle,int alpha,int color,bool pass) {
    HWND h=window(handle);
    if (!own(h)) return false;
    auto style=GetWindowLongPtrW(h,GWL_EXSTYLE)|WS_EX_LAYERED;
    if (pass) style|=WS_EX_TRANSPARENT;
    else style&=~WS_EX_TRANSPARENT;
    SetWindowLongPtrW(h,GWL_EXSTYLE,style);
    return SetLayeredWindowAttributes(h,color,BYTE(std::clamp(alpha,0,255)),LWA_ALPHA|(color>=0?LWA_COLORKEY:0))!=0;
}
static Mode readMode(const DEVMODEW& m) {
    return {int(m.dmPelsWidth),int(m.dmPelsHeight),int(m.dmBitsPerPel),int(m.dmDisplayFrequency)};
}
Mode mode() {
    DEVMODEW m{}; m.dmSize=sizeof(m);
    return EnumDisplaySettingsW(nullptr,ENUM_CURRENT_SETTINGS,&m) ? readMode(m) : Mode{};
}
vector<Mode> modes() {
    vector<Mode> result;
    DEVMODEW m{}; m.dmSize=sizeof(m);
    for (DWORD i=0;EnumDisplaySettingsW(nullptr,i,&m);++i) result.push_back(readMode(m));
    return result;
}
double dpi(long long handle) {
    auto fn=(UINT(WINAPI*)(HWND))GetProcAddress(GetModuleHandleW(L"user32.dll"),"GetDpiForWindow");
    if (fn && handle) { auto n=fn(window(handle)); if (n) return n; }
    HDC dc=GetDC(nullptr);
    int n=dc ? GetDeviceCaps(dc,LOGPIXELSX) : 0;
    if (dc) ReleaseDC(nullptr,dc);
    return n>0 ? n : 96;
}
double convert(double v,int from,int to) {
    if (from<0 || from>3 || to<0 || to>3) return 0;
    if (from==to) return v;
    const double units[] = {dpi(0),1,25.4,2.54};
    return v / units[from] * units[to];
}
bool pixel(int& r,int& g,int& b) {
    POINT pt{};
    if (!GetCursorPos(&pt)) return false;
    HDC dc=GetDC(nullptr);
    COLORREF c=dc ? GetPixel(dc,pt.x,pt.y) : CLR_INVALID;
    if (dc) ReleaseDC(nullptr,dc);
    if (c==CLR_INVALID) return false;
    r=GetRValue(c); g=GetGValue(c); b=GetBValue(c);
    return true;
}
int capture(long long handle) { return own(window(handle))?int((intptr_t)SetCapture(window(handle))):0; }
bool release() { return ReleaseCapture()!=0; }
wstring windowText(long long handle,bool className) {
    HWND h=window(handle);
    if (!IsWindow(h)) return {};
    int n=className?512:GetWindowTextLengthW(h)+1;
    vector<wchar_t> s(size_t(n),0);
    if (className) GetClassNameW(h,s.data(),n);
    else GetWindowTextW(h,s.data(),n);
    return s.data();
}
int atCursor() {
    POINT p{};
    return GetCursorPos(&p)?int((intptr_t)WindowFromPoint(p)):0;
}
void rounded(long long handle,int width,int height) {
    HWND h=window(handle);
    RECT r{};
    if (!own(h) || !GetWindowRect(h,&r)) return;
    HRGN area=CreateRoundRectRgn(0,0,r.right-r.left+1,r.bottom-r.top+1,width,height);
    if (area && !SetWindowRgn(h,area,TRUE)) DeleteObject(area);
}
bool onTop(long long handle,bool flag) {
    HWND h=window(handle);
    return own(h) && SetWindowPos(h,flag?HWND_TOPMOST:HWND_NOTOPMOST,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE);
}
void showMouse(bool show) { ShowCursor(show); }
void beep(int what) {
    static const UINT sound[]={UINT(-1),MB_OK,MB_ICONHAND,MB_ICONQUESTION};
    MessageBeep(what>=0 && what<4 ? sound[what]:UINT(what));
}

vector<wstring> printers() {
    DWORD flags=PRINTER_ENUM_LOCAL|PRINTER_ENUM_CONNECTIONS, size=0,n=0;
    EnumPrintersW(flags,nullptr,4,nullptr,0,&size,&n);
    if (!size) return {};
    Bytes bytes(size);
    if (!EnumPrintersW(flags,nullptr,4,bytes.data(),size,&size,&n)) return {};
    auto info=(PRINTER_INFO_4W*)bytes.data();
    vector<wstring> result;
    for (DWORD i=0;i<n;++i) if (info[i].pPrinterName) result.emplace_back(info[i].pPrinterName);
    return result;
}
wstring defaultPrinter() {
    DWORD n=0;
    GetDefaultPrinterW(nullptr,&n);
    if (!n) return {};
    vector<wchar_t> s(n);
    return GetDefaultPrinterW(s.data(),&n)?s.data():L"";
}
bool setPrinter(const wchar_t* name) { return name && *name && SetDefaultPrinterW(name); }
int printerDialog(int type, PrintInfo* info) {
    PRINTDLGW p{}; p.lStructSize=sizeof(p); p.hwndOwner=GetActiveWindow();
    p.Flags=PD_NOPAGENUMS|PD_NOSELECTION|PD_HIDEPRINTTOFILE|PD_USEDEVMODECOPIESANDCOLLATE;
    if (type==2) p.Flags|=PD_PRINTSETUP;
    bool ok=PrintDlgW(&p)!=0;
    if (ok && p.hDevMode && info) {
        auto* m=(DEVMODEW*)GlobalLock(p.hDevMode);
        if (m) {
            info->打印机名称=m->dmDeviceName; info->纸张方向=m->dmOrientation;
            info->纸张宽度=m->dmPaperWidth; info->纸张高度=m->dmPaperLength;
            info->打印份数=m->dmCopies;
            int paper[]={0,DMPAPER_A3,DMPAPER_A4,DMPAPER_A5,DMPAPER_B4,DMPAPER_B5,
                -1,-1,-1,DMPAPER_LETTER,DMPAPER_LEGAL,DMPAPER_EXECUTIVE,DMPAPER_STATEMENT,DMPAPER_TABLOID,
                DMPAPER_NOTE,DMPAPER_LEDGER,DMPAPER_FOLIO};
            info->纸张类型=m->dmPaperSize>=DMPAPER_USER?-1:m->dmPaperSize+1000;
            for (int j=0;j<int(std::size(paper));++j) if (paper[j]==m->dmPaperSize) info->纸张类型=j;
            GlobalUnlock(p.hDevMode);
        }
    }
    if (p.hDevMode) GlobalFree(p.hDevMode);
    if (p.hDevNames) GlobalFree(p.hDevNames);
    return ok?1:2;
}

// 按实际值类型组装每个字段，避免将对象、文本或格式字符串直接传给 C 变参接口。
wstring formatList(const wchar_t* pattern,const vector<Argument>& args) {
    if (!pattern) return {};
    wstring out;
    size_t used=0;
    for (size_t i=0;pattern[i];++i) {
        if (pattern[i]!='%') { out+=pattern[i]; continue; }
        if (pattern[++i]=='%') { out+='%'; continue; }
        if (used>=args.size()) return {};
        const auto& arg=args[used++];
        bool left=false,zero=false,plus=false;
        while (pattern[i]==L'-' || pattern[i]==L'0' || pattern[i]==L'+') {
            left|=pattern[i]==L'-'; zero|=pattern[i]==L'0'; plus|=pattern[i]==L'+'; ++i;
        }
        auto readNumber=[&](int limit) {
            int n=0;
            while (pattern[i]>='0' && pattern[i]<='9') n=std::min(limit,n*10+pattern[i++]-'0');
            return n;
        };
        int width=readNumber(4096), precision=-1;
        if (pattern[i]=='.') { ++i; precision=readNumber(128); }
        wchar_t type=pattern[i];
        if (!type) return {};
        std::wostringstream s;
        s.imbue(std::locale::classic());
        if (plus) s<<std::showpos;
        long double v=arg.numeric ? arg.number : std::wcstold(arg.text.c_str(),nullptr);
        long long n=!std::isfinite(v) ? 0 : v>=static_cast<long double>(LLONG_MAX)?LLONG_MAX:
            v<=static_cast<long double>(LLONG_MIN)?LLONG_MIN:static_cast<long long>(v);
        switch (type) {
        case 'f': s<<std::fixed<<std::setprecision(precision<0?6:precision)<<double(v); break;
        case 'd': s<<n; break;
        case 'c': s<<wchar_t(n); break;
        case 's': if (arg.numeric) s<<double(v); else s<<arg.text.substr(0,precision<0?wstring::npos:size_t(precision)); break;
        case 'X': s<<std::uppercase; [[fallthrough]];
        case 'x': s<<std::hex<<static_cast<uint64_t>(n); break;
        case 'o': s<<std::oct<<static_cast<uint64_t>(n); break;
        default: return {};
        }
        wstring field=s.str();
        if (width>int(field.size())) {
            int fill=width-int(field.size());
            if (left) field.append(fill,L' ');
            else if (zero && !field.empty() && (field.front()==L'-' || field.front()==L'+')) field.insert(1,fill,L'0');
            else field.insert(0,fill,zero ? L'0': L' ');
        }
        if (out.size()+field.size()>16*1024*1024) return {};
        out+=field;
    }
    return out;
}
}

#include "system.inc"
#include "extra.inc"
