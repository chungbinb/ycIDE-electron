#pragma once
#include <memory>
#include <unordered_map>
namespace ycbridge {
struct TooltipFont {
    int 字体大小=9;
    std::wstring 字体名称=L"微软雅黑";
    bool 加粗=false,倾斜=false,下划线=false,删除线=false;
};
struct DeleteFont {
    void operator()(HFONT f) const { DeleteObject(f); }
};
using FontHandle = std::unique_ptr<std::remove_pointer_t<HFONT>, DeleteFont>;
inline thread_local std::unordered_map<HWND, FontHandle> tipFonts;
inline bool setTipFont(int id, const TooltipFont& spec) {
    auto hwnd=reinterpret_cast<HWND>(intptr_t(id));
    auto it=g_tips.find(hwnd);
    if(it==g_tips.end()||!IsWindow(it->second)||spec.字体大小<1||spec.字体大小>512)return false;
    auto dc=GetDC(it->second);
    if(!dc)return false;
    int height=-MulDiv(spec.字体大小,GetDeviceCaps(dc,LOGPIXELSY),72);
    ReleaseDC(it->second,dc);
    FontHandle font(CreateFontW(height,0,0,0,spec.加粗?FW_BOLD:FW_NORMAL,spec.倾斜,spec.下划线,spec.删除线,
      DEFAULT_CHARSET,0,0,0,0,spec.字体名称.c_str()));
    if(!font)return false;
    SendMessageW(it->second,WM_SETFONT,reinterpret_cast<WPARAM>(font.get()),TRUE);
    tipFonts[hwnd]=std::move(font);
    return true;
}
}
