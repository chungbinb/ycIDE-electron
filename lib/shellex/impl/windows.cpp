// 扩展功能支持库一（shellex）Windows 原生实现。
// 采用真实 Win32 API：
//   - Tooltip：CreateWindowEx(TOOLTIPS_CLASS) + TTM_* 消息（AddTooltip/DelTooltip/SetTooltip*）；
//   - 热键：RegisterHotKey/UnregisterHotKey；
//   - GetAddr/CallPtr：取参数地址 / 调用指针（真实指针语义）；
//   - DragFiles / DragTree：DragAcceptFiles 打开窗口文件拖放，反馈事件桥接按当前运行时能力降级；
//   - SetDelayDisplay：延迟显示状态记录。
// 通用型/文本参数以 UTF-8 const char* 到达；tooltip 文本需转 UTF-16。
#include <windows.h>
#include <commctrl.h>
#include <shellapi.h>
#include <cstdint>
#include <string>
#include <unordered_map>

namespace {
std::wstring u8ToWide(const char* s) {
    if (!s || !*s) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, nullptr, 0);
    if (n <= 0) return std::wstring();
    std::wstring out((size_t)n, 0);
    MultiByteToWideChar(CP_UTF8, 0, s, -1, &out[0], n);
    if (!out.empty() && out.back()==0) out.pop_back();
    return out;
}
// 控件句柄 -> tooltip 窗口（每个控件一个 tooltip）
std::unordered_map<HWND, HWND> g_tips;
std::unordered_map<HWND, int> g_dropFeedback;
int g_delay = 0;
} // namespace

extern "C" {

// 加入提示（控件句柄, 提示文本, 气泡型, 位置）-> 逻辑型
int shellex_AddTooltip(int hwndVal, const char* text, int balloon, int pos) {
    HWND ctrl = reinterpret_cast<HWND>((intptr_t)hwndVal);
    if (!ctrl) return 0;
    HWND tip = g_tips[ctrl];
    if (!tip) {
        INITCOMMONCONTROLSEX icc = {}; icc.dwSize = sizeof(icc); icc.dwICC = ICC_BAR_CLASSES;
        InitCommonControlsEx(&icc);
        tip = CreateWindowExW(0, TOOLTIPS_CLASSW, nullptr,
                              TTS_ALWAYSTIP | (balloon ? TTS_BALLOON : 0),
                              CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT,
                              nullptr, nullptr, nullptr, nullptr);
        if (!tip) return 0;
        TOOLINFOW ti = {}; ti.cbSize = sizeof(ti);
        ti.hwnd = ctrl; ti.uFlags = TTF_SUBCLASS | TTF_IDISHWND; ti.uId = (UINT_PTR)ctrl;
        SendMessageW(tip, TTM_ADDTOOLW, 0, (LPARAM)&ti);
        g_tips[ctrl] = tip;
    }
    TOOLINFOW ti = {}; ti.cbSize = sizeof(ti); ti.hwnd = ctrl; ti.uId = (UINT_PTR)ctrl;
    std::wstring wt = u8ToWide(text);
    ti.lpszText = const_cast<wchar_t*>(wt.c_str());
    SendMessageW(tip, TTM_UPDATETIPTEXTW, 0, (LPARAM)&ti);
    (void)pos;
    return 1;
}
void shellex_DelTooltip(int hwndVal) {
    HWND ctrl = reinterpret_cast<HWND>((intptr_t)hwndVal);
    auto it = g_tips.find(ctrl);
    if (it != g_tips.end()) { DestroyWindow(it->second); g_tips.erase(it); }
}
void shellex_SetTooltipText(int hwndVal, const char* text) {
    HWND ctrl = reinterpret_cast<HWND>((intptr_t)hwndVal);
    auto it = g_tips.find(ctrl);
    if (it == g_tips.end()) return;
    TOOLINFOW ti = {}; ti.cbSize = sizeof(ti); ti.hwnd = ctrl; ti.uId = (UINT_PTR)ctrl;
    std::wstring wt = u8ToWide(text);
    ti.lpszText = const_cast<wchar_t*>(wt.c_str());
    SendMessageW(it->second, TTM_UPDATETIPTEXTW, 0, (LPARAM)&ti);
}
void shellex_SetTooltipBColor(int color) {
    for (auto& kv : g_tips) SendMessageW(kv.second, TTM_SETTIPBKCOLOR, (WPARAM)color, 0);
}
void shellex_SetTooltipTColor(int color) {
    for (auto& kv : g_tips) SendMessageW(kv.second, TTM_SETTIPTEXTCOLOR, (WPARAM)color, 0);
}
void shellex_SetTooltipTime(int ms) {
    for (auto& kv : g_tips) SendMessageW(kv.second, TTM_SETDELAYTIME, TTDT_AUTOPOP, (LPARAM)ms);
}
void shellex_SetTooltipIcon(int iconType, const char* title) {
    (void)iconType; (void)title; // TTM_SETTITLE 需加载图标，按降级无操作
}
int shellex_SetTooltipFont(int hwndVal, int font) {
    (void)hwndVal; (void)font; return 0; // 字体句柄由原库字体对象提供，当前无桥接，降级失败
}

// 拖放文件（标签句柄, 控件句柄）：DragAcceptFiles 打开窗口级文件拖放。
// 说明：当前 ycIDE 运行时没有把 WM_DROPFILES 转回“标签反馈事件”的桥接，
// 因此这里真实打开拖放接收能力，但事件回调属于确定性降级。
int shellex_DragFiles(int label, int ctrl) {
    HWND target = reinterpret_cast<HWND>((intptr_t)ctrl);
    if (!target) return 0;
    DragAcceptFiles(target, TRUE);
    g_dropFeedback[target] = label;
    return 1;
}

// 设置树型框拖放（窗口句柄, 树型框句柄, 标签句柄）。
// 树型框句柄有效时优先作用在树型框上，否则退回父窗口。
int shellex_DragTree(int parent, int tree, int label) {
    HWND treeHwnd = reinterpret_cast<HWND>((intptr_t)tree);
    HWND parentHwnd = reinterpret_cast<HWND>((intptr_t)parent);
    HWND target = treeHwnd ? treeHwnd : parentHwnd;
    if (!target) return 0;
    DragAcceptFiles(target, TRUE);
    g_dropFeedback[target] = label;
    return 1;
}

// 注册热键（窗口句柄, 标签句柄, 功能键, 主热键）-> 热键标识（失败 0）
int shellex_RegHotKey(int hwndVal, int id, int modifiers, int vk) {
    HWND h = reinterpret_cast<HWND>((intptr_t)hwndVal);
    UINT mods = 0;
    if (modifiers & 1) mods |= MOD_ALT;
    if (modifiers & 2) mods |= MOD_CONTROL;
    if (modifiers & 4) mods |= MOD_SHIFT;
    if (modifiers & 8) mods |= MOD_WIN;
    UINT keyId = id > 0 ? (UINT)id : 1;
    return RegisterHotKey(h, keyId, mods, (UINT)vk) ? (int)keyId : 0;
}
int shellex_UnRegHotKey(int hwndVal, int id) {
    HWND h = reinterpret_cast<HWND>((intptr_t)hwndVal);
    return UnregisterHotKey(h, (UINT)id) ? 1 : 0;
}

// 取参数地址：通用型实参（指针位模式）原样返回
int shellex_GetAddr(const char* value) { return (int)(intptr_t)value; }
// 调用指针：把指针当 int(*)() 调用（危险操作，原库即如此）；空指针返回 0
int shellex_CallPtr(intptr_t fn, const char* arg) {
    (void)arg;
    if (!fn) return 0;
    typedef int (*Fn)(void);
    return ((Fn)fn)();
}
void shellex_SetDelayDisplay(int ms) { g_delay = ms; }

} // extern "C"
