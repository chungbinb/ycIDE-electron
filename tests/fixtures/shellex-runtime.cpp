// shellex 原生实现探针：验证空指针调用、热键注册地址、文件拖放、延迟显示的安全路径 ABI。
#include <windows.h>
#include <cassert>
#include <cstdint>
extern "C" {
int shellex_GetAddr(const char* value);
int shellex_CallPtr(long long fn, const char* arg);
int shellex_UnRegHotKey(int hwnd, int id);
void shellex_SetDelayDisplay(int ms);
int shellex_RegHotKey(int hwnd, int id, int modifiers, int vk);
int shellex_DragFiles(int label, int ctrl);
int shellex_DragTree(int parent, int tree, int label);
}
int main(){
    // 空指针调用指针安全返回 0
    assert(shellex_CallPtr(0, nullptr) == 0);
    // 取地址：把整数当指针位模式原样返回
    assert(shellex_GetAddr((const char*)0x1234) == 0x1234);
    // 空窗口注销热键失败但安全
    assert(shellex_UnRegHotKey(0, 9999) == 0);
    shellex_SetDelayDisplay(300);
    // 注册再注销（用不常见 id 避免冲突）
    int id = shellex_RegHotKey(0, 4242, 0, 0);
    if (id) shellex_UnRegHotKey(0, id);
    // 拖放：空句柄安全失败，真实窗口句柄成功打开 DragAcceptFiles
    assert(shellex_DragFiles(1, 0) == 0);
    assert(shellex_DragTree(0, 0, 1) == 0);
    WNDCLASSW wc = {};
    wc.lpfnWndProc = DefWindowProcW;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"YcShellexRuntimeProbe";
    RegisterClassW(&wc);
    HWND window = CreateWindowExW(0, wc.lpszClassName, nullptr, 0, 0, 0, 1, 1,
                                  nullptr, nullptr, wc.hInstance, nullptr);
    assert(window != nullptr);
    int hwnd = (int)(intptr_t)window;
    assert(shellex_DragFiles(7, hwnd) == 1);
    assert(shellex_DragTree(0, hwnd, 7) == 1);
    DestroyWindow(window);
    return 0;
}
