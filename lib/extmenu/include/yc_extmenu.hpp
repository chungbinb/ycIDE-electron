#pragma once
#include <cstddef>
#include <vector>

// 超级菜单支持库（extmenu）跨单元类型。菜单句柄按 intptr_t 传递（x64 下 HMENU 是指针）。
namespace ycextmenu {

// 「超级菜单」对象占位类型。命令为针对 HMENU 的 Win32 菜单操作封装。
struct SuperMenu {};

// 置菜单项图片：按图片索引在本库维护的位图槽中取 HBITMAP，设置到菜单项的 hbmpItem。
// menu=0 表示无操作。返回是否成功。
int setPic(long long menu, int index);
// 置侧条图片：解码字节集图片数据并缓存（视觉渲染依赖窗口单元框架，当前仅缓存数据）。
// 返回缓存的图片字节数。
int setBandPic(long long menu, const void* data, int adaptive);
// 取子菜单：返回父菜单的直接子菜单句柄数组（元素为 HMENU 的 intptr_t 位模式）。
std::vector<long long>* getChildrenMenu(long long menu);

} // namespace ycextmenu
