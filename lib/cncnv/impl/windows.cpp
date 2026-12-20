#include <windows.h>
#include <string>

namespace {
std::wstring decode(UINT page, const std::string& bytes) {
    int size = MultiByteToWideChar(page, MB_ERR_INVALID_CHARS, bytes.data(), (int)bytes.size(), nullptr, 0);
    if (!size) return {};
    std::wstring result(size, L'\0');
    if (!MultiByteToWideChar(page, MB_ERR_INVALID_CHARS, bytes.data(), (int)bytes.size(), &result[0], size)) return {};
    return result;
}

std::string encode(UINT page, const std::wstring& text) {
    BOOL replaced = FALSE;
    BOOL* lost = page == CP_UTF8 ? nullptr : &replaced;
    DWORD flags = page == CP_UTF8 ? WC_ERR_INVALID_CHARS : WC_NO_BEST_FIT_CHARS;
    int size = WideCharToMultiByte(page, flags, text.data(), (int)text.size(), nullptr, 0, nullptr, lost);
    if (!size || replaced) return {};
    std::string result(size, '\0');
    if (!WideCharToMultiByte(page, flags, text.data(), (int)text.size(), &result[0], size, nullptr, lost) || replaced) return {};
    return result;
}
}

// ycIDE 的文本 ABI 为 UTF-8。通过源和目标代码页检查可表示性，返回 Unicode 文本。
extern "C" const char* cncnv_CNCnv(const char* input, int mode) {
    static thread_local std::string output;
    if (!input || !*input || mode < 1 || mode > 7) return "";
    constexpr UINT gbk = 936, big5 = 950, sjis = 932;
    const UINT from = (mode == 2 || mode == 5) ? big5 : mode == 7 ? sjis : gbk;
    const UINT to = mode == 1 ? big5 : mode == 6 ? sjis : gbk;
    auto text = decode(CP_UTF8, input);
    // 仅转换简繁时没有跨代码页传输，保留 Unicode 原文中的表情、外文及符号。
    const bool mapOnly = mode == 3 || mode == 4;
    if (text.empty() || (!mapOnly && encode(from, text).empty())) return "";
    DWORD flags = 0;
    if (mode == 1 || mode == 4) flags = LCMAP_TRADITIONAL_CHINESE;
    if (mode == 3 || mode == 5) flags = LCMAP_SIMPLIFIED_CHINESE;
    if (flags) {
        int size = LCMapStringW(0x0804, flags, text.data(), (int)text.size(), nullptr, 0);
        if (!size) return "";
        std::wstring mapped(size, L'\0');
        if (!LCMapStringW(0x0804, flags, text.data(), (int)text.size(), &mapped[0], size)) return "";
        text.swap(mapped);
    }
    output = encode(CP_UTF8, mapOnly ? text : decode(to, encode(to, text)));
    return output.c_str();
}
