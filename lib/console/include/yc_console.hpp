#pragma once
#include <cstddef>
#include <string>

// ycIDE 控制台支持库跨单元类型。文本统一走 UTF-16（const wchar_t*），与 Win32 Console API 一致；
// IDE 侧的成员命令模板用 YC_TEXT(...) 把返回值包装成易语言文本。
namespace yccon {

// 「控制台对象」的 C++ 值类型。命令均为无状态的静态函数，此类型仅作为 IDE 侧对象变量的占位符。
struct Console {};

// 输出参数取址助手：把易语言变量转成指针传给 int* 输出命令；省略参数（nullptr）原样透传。
template<class T> inline T* out(T& value) { return &value; }
inline std::nullptr_t out(std::nullptr_t) { return nullptr; }
inline int* out(std::nullptr_t, int*) { return nullptr; }

// 控制台颜色常量（与 console.library.json 的「控制台颜色」枚举一致）。
enum Color {
    Black = 0x00000001, DarkRed = 0x00000002, DarkGreen = 0x00000003, DarkYellow = 0x00000004,
    DarkBlue = 0x00000005, DarkMagenta = 0x00000006, DarkCyan = 0x00000007, LightGray = 0x00000008,
    Gray = 0x00000009, Red = 0x0000000A, Green = 0x0000000B, Yellow = 0x0000000C,
    Blue = 0x0000000D, Magenta = 0x0000000E, Cyan = 0x0000000F, White = 0x00000010,
};

// 命令实现。坐标 <0 表示沿用当前光标。
void construct();
void release();
void clear();
// 输入：坐标 (<0 当前光标)，保存原光标，是否回显，回显文本，回车结束，最大长度。
const std::wstring& input(int x, int y, int saveCursor, int echo, const wchar_t* echoText, int enterEnd, int maxLength);
// 输出：坐标 (<0 当前光标)，保存原光标，前景色，背景色，宽文本。
int output(int x, int y, int saveCursor, int foreground, int background, const wchar_t* text);
int setCursorPosition(int x, int y);
int getCursorPosition(int* x, int* y);
void getScreenSize(int* width, int* height);
int showCursor();
int hideCursor();
int fillBackColor(int x, int y, int color, int length);
int fillChar(int x, int y, const wchar_t* ch, int length);

const std::wstring& message();

}
