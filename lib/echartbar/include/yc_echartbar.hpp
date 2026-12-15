#pragma once
#include <windows.h>
#include <memory>
#include <string>
#include <vector>

// 两个库均可独立安装，同时启用时共享字体值类型。
#ifndef YC_WINDOW_FONT_SPEC
#define YC_WINDOW_FONT_SPEC
struct YC_WINDOW_FONT {
    int 角度 = 0;
    bool 加粗 = false, 倾斜 = false, 删除线 = false, 下划线 = false;
    int 字体大小 = 9;
    std::wstring 字体名称 = L"宋体";
};
#endif

namespace ycchart {
using FontSpec = YC_WINDOW_FONT;
using Bytes = std::vector<unsigned char>;

int number(HWND, int id);
void setNumber(HWND, int id, double v);
double value(HWND);
std::wstring text(HWND, int id);
void setText(HWND, int id, const wchar_t*);
FontSpec font(HWND, int id);
void setFont(HWND, int id, const FontSpec&);
Bytes background(HWND);
void setBackground(HWND, const Bytes&);

// 仅在调用方显式开始作业后，才向 Windows 打印设备绘图。
struct Paper {
    int id;
    std::wstring name;
    Paper(int code) : id(code) {}
    Paper(const wchar_t* s) : id(0), name(s ? s : L"") {}
};
class Printer {
    struct Job;
    std::shared_ptr<Job> job;
public:
    bool begin(bool dialog = true, bool status = true, Paper paper = 0, int orientation = 0,
               int width = 0, int height = 0);
    bool nextPage();
    void end();
    void cancel();
    long long handle() const;
};

void print(HWND, const Printer&, int x, int y, int width, int height);
void draw(HWND, HDC, int x, int y, int width, int height);
}
extern "C" void echartbar_register_window_units(HINSTANCE);
