#pragma once
#include <string>
#include <functional>

// 拖放支持库（edroptarget）跨单元类型。
namespace ycedrop {

struct DropTarget {
    using Handler = std::function<void(int,const wchar_t*)>;
    bool enabled[4]{};
    long long window = 0;
    bool initialized = false;
    DropTarget() = default;
    DropTarget(const DropTarget&) = delete;
    ~DropTarget();
    bool attach(long long hwnd, Handler handler);
    void detach(long long hwnd);
};

void construct();
void release();
int registerDropTarget(long long hwnd);
void unregisterDropTarget(long long hwnd);
const std::wstring& lastText();

} // namespace ycedrop
