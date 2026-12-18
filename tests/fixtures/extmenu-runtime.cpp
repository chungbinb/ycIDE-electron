// extmenu 超级菜单原生实现探针：验证 HMENU 子菜单枚举与图片数据缓存。
#include <cassert>
#include <windows.h>
#include <vector>
#include "yc_extmenu.hpp"

extern "C" int extmenu_SetBandPic(long long menu, const void* data, int adaptive);
extern "C" void* extmenu_GetChildrenMenu(long long menu);
extern "C" int extmenu_SetPic(long long menu, int index);

int main() {
    // 置侧条图片：缓存字节集，返回字节数
    std::vector<unsigned char> pic{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A};
    assert(extmenu_SetBandPic(0, &pic, 1) == (int)pic.size());

    // 无效菜单：安全降级
    assert(extmenu_SetPic(0, 0) == 0);
    {
        void* p = extmenu_GetChildrenMenu(0);
        assert(p);
        auto* arr = reinterpret_cast<std::vector<long long>*>(p);
        assert(arr->empty());
        delete arr;
    }

    // 真实菜单：创建一个含子菜单的弹出菜单，GetChildrenMenu 返回子菜单句柄
    HMENU parent = CreatePopupMenu();
    HMENU sub = CreatePopupMenu();
    AppendMenuW(parent, MF_POPUP, (UINT_PTR)sub, L"子菜单");
    {
        void* p = extmenu_GetChildrenMenu((long long)(intptr_t)parent);
        assert(p);
        auto* arr = reinterpret_cast<std::vector<long long>*>(p);
        assert(arr->size() == 1);
        assert((*arr)[0] == (long long)(intptr_t)sub);
        delete arr;
    }
    // 无位图槽时 SetPic 安全返回 0
    assert(extmenu_SetPic((long long)(intptr_t)parent, 0) == 0);
    DestroyMenu(parent);
    DestroyMenu(sub);   // 注意：DestroyMenu(parent) 会一并销毁子菜单，重复调用无害
    return 0;
}
