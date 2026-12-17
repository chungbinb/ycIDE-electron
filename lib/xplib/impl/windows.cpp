// XP风格界面库（xplib）Windows 原生实现。
// 通过 comctl32 初始化公共控件，并用 uxtheme 的 SetThemeAppProperties 打开/关闭控件视觉样式。
// 风格 1/2/3 在易语言原库中对应不同配色；现代 Windows 不再允许程序无清单切换配色，
// 因此这里统一按“启用视觉样式”处理，0 表示关闭视觉样式。
#include <windows.h>
#include <commctrl.h>
#include <uxtheme.h>

namespace {
int g_style = 0;
}

extern "C" {

// XP风格(风格类型) -> 逻辑型
int xplib_SetXP(int style) {
    if (style < 0 || style > 3) return 0;

    INITCOMMONCONTROLSEX icc = {};
    icc.dwSize = sizeof(icc);
    // 只用 BAR 类初始化即可；部分环境对 ICC_WIN95_CLASSES 组合会返回 FALSE。
    icc.dwICC = ICC_BAR_CLASSES;
    if (!InitCommonControlsEx(&icc)) return 0;

    SetThemeAppProperties(style == 0 ? 0 : STAP_ALLOW_CONTROLS);
    g_style = style;

    DWORD_PTR result = 0;
    SendMessageTimeoutW(HWND_BROADCAST, WM_THEMECHANGED, 0, 0,
                        SMTO_ABORTIFHUNG, 1000, &result);
    return 1;
}

} // extern "C"
