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
