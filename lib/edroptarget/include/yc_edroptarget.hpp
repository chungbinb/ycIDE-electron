#pragma once
#include <string>

// 拖放支持库（edroptarget）跨单元类型。
namespace ycedrop {

// 「拖放对象」对象占位类型。命令为针对控件 HWND 的 OLE 拖放注册/撤销。
struct DropTarget {};

void construct();
void release();
int registerDropTarget(long long hwnd);
void unregisterDropTarget(long long hwnd);
const std::wstring& lastText();

} // namespace ycedrop
