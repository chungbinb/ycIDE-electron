#pragma once
#include <cstddef>
#include <string>
#include <vector>

// 局域网操作支持库（wnet）跨单元类型。文本统一 UTF-16（std::wstring / const wchar_t*），
// 与 Win32 WNet API 一致；IDE 侧成员模板用 YC_TEXT(...) 包装返回值、textOut 写回文本变量。
namespace ycwnet {

// 「局域网操作」对象占位类型（所有命令为无状态 Win32 API 封装）。
struct WNet {};

// 输出参数取址助手：整数/逻辑用 out，文本变量用 textOut（取 YC_TEXT 的 .s）。
template<class T> inline T* out(T& value) { return &value; }
inline std::nullptr_t out(std::nullptr_t) { return nullptr; }
template<class Text> inline auto textOut(Text& value) -> decltype(&value.s) { return &value.s; }
inline std::nullptr_t textOut(std::nullptr_t) { return nullptr; }

// 命令实现（返回文本均为宽文本，由 IDE 侧 YC_TEXT 包装）。
void construct();
void release();

// 取共享资源：type(0全部/1文件夹/2打印机)，首个资源名写回 name、资源类型写回 resType。
// 返回找到的资源数目。
int getSharedRes(int type, std::wstring* name, int* resType,
                 std::vector<std::wstring>* names=nullptr, std::vector<int>* types=nullptr);
// 取所有主机名：写回主机名集合（换行分隔），返回主机数目。
int getServerName(std::wstring* names);
// 取连接速度：返回字节/秒（长整数）。
long long getConnectionSpeed(const wchar_t* path);
// 映射资源：成功返回设备名称，失败返回空文本。
const std::wstring& mapRes(const wchar_t* remote, const wchar_t* local, const wchar_t* user, const wchar_t* pass, int prompt, int reconnect);
// 断开映射：返回是否成功。
int cancelResMap(const wchar_t* local, int permanent, int force);
// 打开映射/中断对话框：使用 Windows 系统对话框。
const std::wstring& openMapDlg(const wchar_t* path, int canInput, int reconnectOpt, int autoConnect, int parent);
void openCancelMapDlg(int parent);
// 取对应资源：本地驱动器 -> 网络资源路径。
const std::wstring& getResPath(const wchar_t* local);
// 取资源路径：网络驱动器 -> UNC 路径，写回资源路径/连接名/相对路径，返回是否成功。
int getUNCPath(const wchar_t* local, std::wstring* unc, std::wstring* conn, std::wstring* relative);
// 取错误信息。
const std::wstring& lastError();

} // namespace ycwnet
