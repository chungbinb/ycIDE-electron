// 易语言控制台操作支持库 2.0.1。文本为 UTF-16（const wchar_t*），直接驱动 Win32 Console API。
// 命令以成员形式提供给「控制台对象」，由 IDE 的 controlMethodBindings 映射到 yccon::* 静态函数；
// 同时保留 console_<commandId> 的 extern "C" 导出，便于全局路径与 probe 直接调用。
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../include/yc_console.hpp"
#include <windows.h>
#include <string>

namespace yccon {
namespace {

// 最近一次状态/错误文本，thread_local 与既有库 ABI 约定一致。
thread_local std::wstring status;
const std::wstring& keep(const std::wstring& text) { status = text; return status; }

// 枚举颜色值（1..16，见 yc_console.hpp）映射到 Win32 控制台属性位。
WORD attribute(int color, WORD fallback) {
    static const WORD map[] = {
        0x00, // 1 黑色
        FOREGROUND_RED, // 2 红褐
        FOREGROUND_GREEN, // 3 墨绿
        FOREGROUND_RED | FOREGROUND_GREEN, // 4 褐绿
        FOREGROUND_BLUE, // 5 藏青
        FOREGROUND_RED | FOREGROUND_BLUE, // 6 紫红
        FOREGROUND_GREEN | FOREGROUND_BLUE, // 7 深青
        FOREGROUND_RED | FOREGROUND_GREEN | FOREGROUND_BLUE, // 8 银白
        FOREGROUND_INTENSITY, // 9 灰色
        FOREGROUND_RED | FOREGROUND_INTENSITY, // A 红
        FOREGROUND_GREEN | FOREGROUND_INTENSITY, // B 绿
        FOREGROUND_RED | FOREGROUND_GREEN | FOREGROUND_INTENSITY, // C 黄
        FOREGROUND_BLUE | FOREGROUND_INTENSITY, // D 蓝
        FOREGROUND_RED | FOREGROUND_BLUE | FOREGROUND_INTENSITY, // E 品红
        FOREGROUND_GREEN | FOREGROUND_BLUE | FOREGROUND_INTENSITY, // F 艳青
        FOREGROUND_RED | FOREGROUND_GREEN | FOREGROUND_BLUE | FOREGROUND_INTENSITY, // 10 白
    };
    if (color >= 1 && color <= 16) return map[color - 1];
    return fallback;
}

HANDLE screenBuffer() {
    HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
    return (h && h != INVALID_HANDLE_VALUE) ? h : nullptr;
}

COORD cursor(HANDLE h) {
    CONSOLE_SCREEN_BUFFER_INFO info{};
    if (h && GetConsoleScreenBufferInfo(h, &info)) return info.dwCursorPosition;
    return {0, 0};
}

COORD resolve(HANDLE h, int x, int y) {
    COORD here = cursor(h);
    return {static_cast<SHORT>(x < 0 ? here.X : x), static_cast<SHORT>(y < 0 ? here.Y : y)};
}

} // namespace

void construct() { status.clear(); }
void release() {}
void clear() {
    HANDLE h = screenBuffer();
    if (!h) return;
    CONSOLE_SCREEN_BUFFER_INFO info{};
    if (!GetConsoleScreenBufferInfo(h, &info)) return;
    DWORD written = 0;
    DWORD cells = static_cast<DWORD>(info.dwSize.X) * static_cast<DWORD>(info.dwSize.Y);
    FillConsoleOutputCharacterW(h, L' ', cells, {0, 0}, &written);
    FillConsoleOutputAttribute(h, info.wAttributes, cells, {0, 0}, &written);
    SetConsoleCursorPosition(h, {0, 0});
}

const std::wstring& input(int x, int y, int saveCursor, int echo, const wchar_t* echoText, int enterEnd, int maxLength) {
    HANDLE out = screenBuffer();
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    if (!out || !in || in == INVALID_HANDLE_VALUE) return keep(L"");
    // Extended keys are returned as the legacy prefix followed by a scan code.
    static thread_local WCHAR scan = 0;
    if (!enterEnd && scan) {
        const WCHAR code = scan;
        scan = 0;
        return keep(std::wstring(1, code));
    }
    COORD origin = resolve(out, x, y);
    COORD saved = cursor(out);
    SetConsoleCursorPosition(out, origin);
    DWORD mode = 0;
    GetConsoleMode(in, &mode);
    if (enterEnd) SetConsoleMode(in, mode | ENABLE_ECHO_INPUT | ENABLE_LINE_INPUT | ENABLE_PROCESSED_INPUT);
    else SetConsoleMode(in, (mode & ~ENABLE_LINE_INPUT & ~ENABLE_ECHO_INPUT) | ENABLE_PROCESSED_INPUT);
    int limit = enterEnd ? (maxLength > 0 ? maxLength : 1024) : 1;
    std::wstring buffer;
    buffer.reserve(static_cast<size_t>(limit));
    bool done = false;
    // Windows can combine consecutive presses into one KEY_EVENT.
    static thread_local INPUT_RECORD record{};
    static thread_local WORD repeats = 0;
    while (!done && static_cast<int>(buffer.size()) < limit) {
        // The download notification window belongs to this thread.
        DWORD ready = repeats ? WAIT_OBJECT_0 : MsgWaitForMultipleObjectsEx(1, &in, INFINITE, QS_POSTMESSAGE, MWMO_INPUTAVAILABLE);
        if (ready == WAIT_OBJECT_0 + 1) {
            MSG msg{};
            while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
                if (msg.message == WM_QUIT) {
                    PostQuitMessage(static_cast<int>(msg.wParam));
                    done = true;
                    break;
                }
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            continue;
        }
        if (ready != WAIT_OBJECT_0) break;
        if (!repeats) {
            DWORD read = 0;
            if (!ReadConsoleInputW(in, &record, 1, &read) || read == 0) break;
            if (record.EventType != KEY_EVENT || !record.Event.KeyEvent.bKeyDown) continue;
            repeats = record.Event.KeyEvent.wRepeatCount;
            if (!repeats) continue;
        }
        --repeats;
        WCHAR vk = record.Event.KeyEvent.wVirtualKeyCode;
        WCHAR actual = record.Event.KeyEvent.uChar.UnicodeChar;
        if (enterEnd && (actual == L'\r' || actual == L'\n')) { done = true; break; }
        if (!enterEnd && !actual && vk >= VK_PRIOR && vk <= VK_DELETE) {
            scan = record.Event.KeyEvent.wVirtualScanCode;
            buffer.push_back(224);
            break;
        }
        if (!enterEnd && actual && actual < L' ') {
            buffer.push_back(actual);
            break;
        }
        if (vk == VK_BACK || actual == L'\b') {
            if (!buffer.empty()) buffer.pop_back();
            if (echo) {
                COORD at = cursor(out);
                if (at.X > 0) {
                    SetConsoleCursorPosition(out, {static_cast<SHORT>(at.X - 1), at.Y});
                    DWORD written = 0;
                    FillConsoleOutputCharacterW(out, L' ', 1, cursor(out), &written);
                }
            }
            continue;
        }
        if (!actual || actual < L' ') continue;
        buffer.push_back(actual);
        if (echo) {
            std::wstring shown = (echoText && *echoText) ? echoText : std::wstring(1, actual);
            DWORD written = 0;
            WriteConsoleW(out, shown.data(), static_cast<DWORD>(shown.size()), &written, nullptr);
        }
    }
    SetConsoleMode(in, mode);
    if (saveCursor) SetConsoleCursorPosition(out, saved);
    return keep(buffer);
}

int output(int x, int y, int saveCursor, int foreground, int background, const wchar_t* text) {
    HANDLE h = screenBuffer();
    if (!h) return 0;
    COORD saved = cursor(h);
    COORD at = resolve(h, x, y);
    if (!SetConsoleCursorPosition(h, at)) return 0;
    std::wstring wide = text ? text : L"";
    DWORD written = 0;
    bool ok = WriteConsoleW(h, wide.data(), static_cast<DWORD>(wide.size()), &written, nullptr) != FALSE;
    // 前景=8(银白)、背景=1(黑)为命令默认值，此时保留原配色，不覆盖。
    if (foreground != LightGray || background != Black) {
        WORD attr = attribute(foreground, FOREGROUND_RED | FOREGROUND_GREEN | FOREGROUND_BLUE)
                  | static_cast<WORD>(attribute(background, 0) << 4);
        FillConsoleOutputAttribute(h, attr, written, at, &written);
    }
    if (saveCursor) SetConsoleCursorPosition(h, saved);
    return ok ? 1 : 0;
}

int setCursorPosition(int x, int y) {
    HANDLE h = screenBuffer();
    if (!h || x < 0 || y < 0) return 0;
    return SetConsoleCursorPosition(h, {static_cast<SHORT>(x), static_cast<SHORT>(y)}) ? 1 : 0;
}

int getCursorPosition(int* x, int* y) {
    HANDLE h = screenBuffer();
    if (!h) return 0;
    CONSOLE_SCREEN_BUFFER_INFO info{};
    if (!GetConsoleScreenBufferInfo(h, &info)) return 0;
    if (x) *x = info.dwCursorPosition.X;
    if (y) *y = info.dwCursorPosition.Y;
    return 1;
}

void getScreenSize(int* width, int* height) {
    HANDLE h = screenBuffer();
    CONSOLE_SCREEN_BUFFER_INFO info{};
    int w = 0, ht = 0;
    if (h && GetConsoleScreenBufferInfo(h, &info)) {
        w = info.srWindow.Right - info.srWindow.Left + 1;
        ht = info.srWindow.Bottom - info.srWindow.Top + 1;
    }
    if (width) *width = w;
    if (height) *height = ht;
}

int showCursor() {
    HANDLE h = screenBuffer();
    if (!h) return 0;
    CONSOLE_CURSOR_INFO info{};
    if (!GetConsoleCursorInfo(h, &info)) return 0;
    info.bVisible = TRUE;
    return SetConsoleCursorInfo(h, &info) ? 1 : 0;
}

int hideCursor() {
    HANDLE h = screenBuffer();
    if (!h) return 0;
    CONSOLE_CURSOR_INFO info{};
    if (!GetConsoleCursorInfo(h, &info)) return 0;
    info.bVisible = FALSE;
    return SetConsoleCursorInfo(h, &info) ? 1 : 0;
}

int fillBackColor(int x, int y, int color, int length) {
    HANDLE h = screenBuffer();
    if (!h || x < 0 || y < 0 || length < 0) return -1;
    WORD attr = static_cast<WORD>(attribute(color, 0) << 4);
    DWORD written = 0;
    if (!FillConsoleOutputAttribute(h, attr, static_cast<DWORD>(length),
                                    {static_cast<SHORT>(x), static_cast<SHORT>(y)}, &written)) return -1;
    return static_cast<int>(written);
}

int fillChar(int x, int y, const wchar_t* ch, int length) {
    HANDLE h = screenBuffer();
    if (!h || x < 0 || y < 0 || length < 0) return -1;
    WCHAR fill = (ch && *ch) ? ch[0] : L' ';
    DWORD written = 0;
    if (!FillConsoleOutputCharacterW(h, fill, static_cast<DWORD>(length),
                                     {static_cast<SHORT>(x), static_cast<SHORT>(y)}, &written)) return -1;
    return static_cast<int>(written);
}

const std::wstring& message() { return status; }

} // namespace yccon
