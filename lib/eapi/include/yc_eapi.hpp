#pragma once
#include <cstdint>
#include <string>
#include <utility>
#include <vector>
#include <type_traits>

namespace yceapi {
using std::wstring;
using std::vector;
using Bytes = vector<unsigned char>;
struct Rect { int 左边 = 0, 顶边 = 0, 右边 = 0, 底边 = 0; };
struct Mode { int 宽度 = 0, 高度 = 0, 颜色位数 = 0, 刷新频率 = 0; };
struct Version {
    wstring 文件版本, 文件描述, 内部名称, 公司名称, 合法版权, 合法商标, 源文件名, 产品名称, 产品版本,
            语言, 备注, 开发者构建, 特殊构建;
};
struct PrintInfo {
    wstring 打印机名称;
    int 纸张方向 = 0, 纸张类型 = 0, 纸张宽度 = 0, 纸张高度 = 0, 打印份数 = 0;
};
struct ImageInfo { int width=0, height=0; wstring format; };
inline std::nullptr_t out(std::nullptr_t) { return nullptr; }
inline int* out(int& value) { return &value; }
inline PrintInfo* out(PrintInfo& value) { return &value; }
template<class T> auto out(T& value) -> decltype(&value.s) { return &value.s; }

bool keyLight(int);
int driveCount(int);
vector<wstring> drives(int);
wstring cdrom();
bool hasDisc();
bool fileVersion(const wchar_t*, Version&);
double cpuUsage();
int memory(int);
wstring soundCard();
bool monitor(bool);
vector<wstring> fonts();
int installFont(const wchar_t*);
int installFont(const Bytes&);
bool uninstallFont(const wchar_t*);
bool uninstallFont(int);
ImageInfo image(const wchar_t*);
ImageInfo image(const Bytes&);
inline ImageInfo image(const vector<long long>& a) { return image(Bytes(a.begin(),a.end())); }
template<class T, class F> int dimension(const T& value, bool width, F byNumber) {
    if constexpr (std::is_arithmetic_v<T>) return byNumber(int(value));
    else {
        auto meta = image(value);
        return width ? meta.width : meta.height;
    }
}
struct HotKey {
    int* number=nullptr;
    wstring* text=nullptr;
    HotKey(std::nullptr_t) {}
    HotKey(int* data) : number(data) {}
    HotKey(wstring* data) : text(data) {}
};
wstring shortcut(const wchar_t*,wstring*,wstring*,wstring*,wstring*,int*,HotKey,wstring*);
void open(const wchar_t*,bool);
bool online();
bool network();
bool transparency(long long,int,int,bool);
vector<Mode> modes();
Mode mode();
double convert(double,int,int);
bool pixel(int&,int&,int&);
int capture(long long);
bool release();
wstring windowText(long long,bool);
int atCursor();
vector<wstring> printers();
wstring defaultPrinter();
bool setPrinter(const wchar_t*);
int printerDialog(int,PrintInfo*);
double dpi(long long);
void showMouse(bool);
void beep(int);
void rounded(long long,int,int);
bool onTop(long long,bool);

struct Argument {
    bool numeric = false;
    long double number = 0;
    wstring text;
    Argument(const wchar_t* value) : text(value ? value : L"") {}
    Argument(const wstring& value) : text(value) {}
    template<class T, typename std::enable_if<std::is_arithmetic<T>::value,int>::type = 0>
    Argument(T value) : numeric(true), number(value) {}
};
wstring formatList(const wchar_t*,const vector<Argument>&);
template<class... Args> wstring format(const wchar_t* pattern,const Args&... args) {
    return formatList(pattern,{Argument(args)...});
}
}

namespace yceapi {
struct System{
    wstring 操作系统,版本,最后服务包,当前用户,系统安装目录,系统目录,本地语言,国家,货币符号,日期格式,时间格式,时区,国家ISO;
    int 编译版本=0,代码=0,国家代码=0;bool 是否为x64架构=false;
};
struct Disk{wstring 型号,版本号,序列号;int 容量=0,缓存大小=0,每磁道扇区数=0,磁头数=0,柱面数=0;};
struct Cpu{wstring 制造商,名称,描述,序列号;int 时钟频率=0,一级缓存大小=0,二级缓存大小=0,三级缓存大小=0,数据宽度=0,核心数=0,线程数=0;};
struct Bios{wstring 名称,制造商,版权信息,日期,序列号,OEM信息;};
struct Adapter{wstring 网卡名称,物理地址,IP地址,子网掩码,默认网关,Wins服务器地址,DHCP服务器地址;int 序号=0;};
struct Process{int 进程标识符=0;wstring 进程名称;int 进程模块标识符=0,父进程标识符=0,线程优先权=0,线程数=0;};
template<class T>int key(const T& v){
    if constexpr(std::is_integral_v<T>)return int(v);
    else if constexpr(std::is_convertible_v<T,const wchar_t*>){const wchar_t* t=v;return *t?int(towupper(*t)):0;}
    else return 0;
}
void keys(int,int,int);void mouse(int,int,int);
bool disk(Disk&,int);wstring diskId();bool tray(bool);
bool closeChild(int,const wchar_t*);
template<class T>bool requestClose(const T& target){
    if constexpr(std::is_integral_v<T>)return closeChild(int(target),nullptr);
    else if constexpr(std::is_convertible_v<T,const wchar_t*>)return closeChild(0,(const wchar_t*)target);
    else return false;
}
vector<Process> processes();vector<wstring> modules(int);vector<wstring> hung();
void systemInfo(System&);void bios(Bios&);bool cpu(Cpu&);
int extract(const wchar_t*,int,const wchar_t*,int);wstring ieVersion();
bool menu(const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,bool);
bool cleanup(int);
bool group(const wchar_t*,int,bool);bool link(const wchar_t*,const wchar_t*,const wchar_t*,int);
vector<Adapter> adapters();wstring adapter(int,bool);wstring resolve(const wchar_t*,bool);vector<wstring> providers();
void panel(int,const wchar_t*);void shellVisible(int,bool);
bool wallpaper(const wchar_t*,int);bool resolution(int,int,int,int);
Bytes screenshot(Rect,int,const wchar_t*);vector<long long> windows();
bool networkDrive(const wchar_t*,const wchar_t*);bool message(const wchar_t*,const wchar_t*);
bool setAutoRun(const wchar_t*,const wchar_t*,int);bool cancelAutoRun(const wchar_t*);
bool clearHistory(int);bool addButtonToIE(const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,bool);
bool deleteButtonFromIE(const wchar_t*);wstring remoteMac(const wchar_t*);
vector<wstring> groups(const wchar_t*);vector<wstring> computers(const wchar_t*);
vector<wstring> shares(const wchar_t*,int);bool checkPort(int,const wchar_t*);bool upPrivilege();
}
