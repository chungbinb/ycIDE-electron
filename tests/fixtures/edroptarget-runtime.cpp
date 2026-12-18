// edroptarget 拖放原生实现探针：验证 OLE 初始化、无效/有效 HWND 的注册与撤销。
#include <cassert>
#include <windows.h>
#include "yc_edroptarget.hpp"

extern "C" int edroptarget_RegisterDropTarget(long long hwnd);
extern "C" void edroptarget_UnRegisterDropTarget(long long hwnd);

int main() {
    ycedrop::construct();

    // 无效句柄 -> 注册失败
    assert(edroptarget_RegisterDropTarget(0) == 0);
    assert(edroptarget_RegisterDropTarget(0x1234) == 0);

    // 有效窗口（桌面）-> 注册成功，重复注册幂等，撤销不崩溃
    HWND desktop = GetDesktopWindow();
    assert(desktop != nullptr);
    assert(edroptarget_RegisterDropTarget((long long)desktop) == 1);
    assert(edroptarget_RegisterDropTarget((long long)desktop) == 1); // 幂等
    edroptarget_UnRegisterDropTarget((long long)desktop);
    edroptarget_UnRegisterDropTarget((long long)desktop); // 重复撤销安全

    ycedrop::release();
    return 0;
}
