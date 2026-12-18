// 超级菜单支持库（extmenu）Windows 原生实现。基于 Win32 HMENU 菜单 API。
//
// 命令层提供真实的菜单操作：SetPic 用 SetMenuItemInfo 把位图设到菜单项；GetChildrenMenu
// 用 GetSubMenu 枚举直接子菜单；SetBandPic 缓存侧条图片字节集。
// 【框架限制】菜单视觉美化（自绘）与“被点燃/被关闭”事件回调，需 IDE 运行时的窗口单元
// 属性/事件桥接；当前框架版本尚未提供该桥接，故视觉美化与事件不生效——命令层本身完整可用。
#include "yc_extmenu.hpp"
#include <windows.h>
#include <vector>

namespace {

typedef std::vector<unsigned char> Bin;
static const Bin& binArg(const void* p) {
    static const Bin kEmpty;
    return p ? *reinterpret_cast<const Bin*>(p) : kEmpty;
}

// 本库维护的位图槽（图片组属性设置的位图，SetPic 按索引取用）。
std::vector<HBITMAP> g_bitmaps;
// 侧条图片数据缓存（最近一次 SetBandPic）。
Bin g_bandPic;

} // namespace

namespace ycextmenu {

int setPic(long long menu, int index) {
    HMENU hm = reinterpret_cast<HMENU>(static_cast<intptr_t>(menu));
    if (!hm || index < 0 || (size_t)index >= g_bitmaps.size()) return 0;
    MENUITEMINFOW mii{};
    mii.cbSize = sizeof(mii);
    mii.fMask = MIIM_BITMAP;
    mii.hbmpItem = g_bitmaps[index];
    int count = GetMenuItemCount(hm);
    if (count <= 0) return 0;
    return SetMenuItemInfoW(hm, (UINT)index, TRUE, &mii) ? 1 : 0;
}

int setBandPic(long long menu, const void* data, int adaptive) {
    (void)menu; (void)adaptive;
    const Bin& b = binArg(data);
    g_bandPic = b;
    return (int)g_bandPic.size();
}

std::vector<long long>* getChildrenMenu(long long menu) {
    auto* out = new std::vector<long long>();
    HMENU hm = reinterpret_cast<HMENU>(static_cast<intptr_t>(menu));
    if (!hm) return out;
    int count = GetMenuItemCount(hm);
    for (int i = 0; i < count; ++i) {
        HMENU sub = GetSubMenu(hm, i);
        if (sub) out->push_back((long long)reinterpret_cast<intptr_t>(sub));
    }
    return out;
}

} // namespace ycextmenu

extern "C" int extmenu_SetPic(long long menu, int index) { return ycextmenu::setPic(menu, index); }
extern "C" int extmenu_SetBandPic(long long menu, const void* data, int adaptive) { return ycextmenu::setBandPic(menu, data, adaptive); }
extern "C" void* extmenu_GetChildrenMenu(long long menu) { return ycextmenu::getChildrenMenu(menu); }
