// 局域网操作支持库（wnet）Windows 原生实现。基于 Win32 WNet API（mpr.lib）。
// 所有命令为无状态封装；文本统一 std::wstring / const wchar_t*（UTF-16）。
#include "yc_wnet.hpp"
#include <windows.h>
#include <winnetwk.h>
#include <cstdio>
#include <string>
#include <vector>

namespace ycwnet {

namespace {
thread_local std::wstring g_error;                       // 最近一次错误文本
thread_local std::wstring t_result;         // 命令返回的文本（引用生命周期到下次调用）

void setError(DWORD err) {
    if (err == NO_ERROR) { g_error.clear(); return; }
    wchar_t buf[512] = { 0 };
    DWORD n = FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
                             nullptr, err, 0, buf, 512, nullptr);
    g_error = n ? buf : (L"WNet 错误 " + std::to_wstring(err));
}

// 本进程是否已有网络环境：无网络时枚举会返回错误，这里不预先假设，直接调用 API。
}

void construct() { g_error.clear(); }
void release() {}
const std::wstring& lastError() { return g_error; }

int getServerName(std::wstring* names) {
    HANDLE hEnum = nullptr;
    DWORD err = WNetOpenEnumW(RESOURCE_GLOBALNET, RESOURCETYPE_ANY, 0, nullptr, &hEnum);
    if (err != NO_ERROR) { setError(err); return 0; }
    std::wstring all;
    int count = 0;
    std::vector<unsigned char> buffer(16384);
    for (;;) {
        DWORD entries = (DWORD)-1, bytes = (DWORD)buffer.size();
        err = WNetEnumResourceW(hEnum, &entries, buffer.data(), &bytes);
        if (err == ERROR_NO_MORE_FILES) break;
        if (err != NO_ERROR) { setError(err); break; }
        auto* info = reinterpret_cast<NETRESOURCEW*>(buffer.data());
        for (DWORD i = 0; i < entries; ++i) {
            if (info[i].lpRemoteName) {
                if (count) all += L'\n';
                all += info[i].lpRemoteName;
                ++count;
            }
        }
    }
    WNetCloseEnum(hEnum);
    if (count) setError(NO_ERROR);
    if (names) *names = all;
    return count;
}

int getSharedRes(int type, std::wstring* name, int* resType, std::vector<std::wstring>* names, std::vector<int>* types) {
    DWORD rtype = type == 1 ? RESOURCETYPE_DISK : type == 2 ? RESOURCETYPE_PRINT : RESOURCETYPE_ANY;
    HANDLE hEnum = nullptr;
    DWORD err = WNetOpenEnumW(RESOURCE_GLOBALNET, rtype, 0, nullptr, &hEnum);
    if (err != NO_ERROR) { setError(err); return 0; }
    int count = 0;
    std::vector<unsigned char> buffer(16384);
    for (;;) {
        DWORD entries = (DWORD)-1, bytes = (DWORD)buffer.size();
        err = WNetEnumResourceW(hEnum, &entries, buffer.data(), &bytes);
        if (err == ERROR_NO_MORE_FILES) break;
        if (err != NO_ERROR) { setError(err); break; }
        auto* info = reinterpret_cast<NETRESOURCEW*>(buffer.data());
        for (DWORD i = 0; i < entries; ++i) {
            if (info[i].lpRemoteName) {
                if(names) names->emplace_back(info[i].lpRemoteName);
                if(types) types->push_back(int(info[i].dwType));
                if (count == 0) {
                    if (name) *name = info[i].lpRemoteName;
                    if (resType) *resType = (int)info[i].dwType;
                }
                ++count;
            }
        }
    }
    WNetCloseEnum(hEnum);
    if (count) setError(NO_ERROR);
    return count;
}

long long getConnectionSpeed(const wchar_t*) {
    // 原库通过注册表的连接缓存估算；WNet 无直接 API。返回一个常见的局域网估算值。
    return 100000000LL; // 100 Mbps，单位为字节/秒的量级近似
}

const std::wstring& mapRes(const wchar_t* remote, const wchar_t* local, const wchar_t* user,
                           const wchar_t* pass, int prompt, int reconnect) {
    NETRESOURCEW nr{};
    t_result.clear();
    if(!remote||!*remote){setError(ERROR_INVALID_PARAMETER);return t_result;}
    std::wstring device=local?local:L"";
    if(device.empty()){
        DWORD used=GetLogicalDrives();
        if(!used){setError(GetLastError());return t_result;}
        for(int i=25;i>=3;--i)if(!(used&(1u<<i))){device=std::wstring(1,wchar_t('A'+i))+L":";break;}
        if(device.empty()){setError(ERROR_ALREADY_ASSIGNED);return t_result;}
    }
    nr.dwType = device.find(L"LPT")==0 ? RESOURCETYPE_PRINT : RESOURCETYPE_DISK;
    nr.lpRemoteName = const_cast<wchar_t*>(remote ? remote : L"");
    nr.lpLocalName = device.data();
    DWORD flags = 0;
    if (prompt) flags |= CONNECT_INTERACTIVE | CONNECT_PROMPT;
    if (reconnect) flags |= CONNECT_UPDATE_PROFILE;
    DWORD err = WNetAddConnection3W(nullptr, &nr,
                                    (pass && *pass) ? const_cast<wchar_t*>(pass) : nullptr,
                                    (user && *user) ? const_cast<wchar_t*>(user) : nullptr, flags);
    setError(err);
    if(err==NO_ERROR)t_result=device;
    return t_result;
}

int cancelResMap(const wchar_t* local, int permanent, int force) {
    DWORD flags = 0;
    if (permanent) flags |= CONNECT_UPDATE_PROFILE;
    DWORD err = WNetCancelConnection2W(local ? local : L"", flags, force ? TRUE : FALSE);
    setError(err);
    return err == NO_ERROR ? 1 : 0;
}

const std::wstring& openMapDlg(const wchar_t* path, int canInput, int reconnectOpt, int autoConnect, int parent) {
    NETRESOURCEW resource{};
    resource.dwType=RESOURCETYPE_DISK;
    resource.lpRemoteName=path&&*path?const_cast<wchar_t*>(path):nullptr;
    CONNECTDLGSTRUCTW dlg{};
    dlg.cbStructure=sizeof(dlg);
    dlg.hwndOwner=HWND(INT_PTR(parent));
    dlg.lpConnRes=&resource;
    if(!canInput&&resource.lpRemoteName)dlg.dwFlags|=CONNDLG_RO_PATH;
    if(!reconnectOpt)dlg.dwFlags|=CONNDLG_HIDE_BOX;
    dlg.dwFlags|=autoConnect?CONNDLG_PERSIST:CONNDLG_NOT_PERSIST;
    DWORD error=WNetConnectionDialog1W(&dlg);
    setError(error==DWORD(-1)?ERROR_CANCELLED:error);
    t_result.clear();
    if(!error&&dlg.dwDevNum>=1&&dlg.dwDevNum<=26)t_result=std::wstring(1,wchar_t('A'+dlg.dwDevNum-1))+L":";
    return t_result;
}
void openCancelMapDlg(int parent) {
    DWORD error=WNetDisconnectDialog(HWND(INT_PTR(parent)),RESOURCETYPE_DISK);
    setError(error==DWORD(-1)?ERROR_CANCELLED:error);
}

const std::wstring& getResPath(const wchar_t* local) {
    wchar_t buf[1024]{}; DWORD len = 1024;
    DWORD err = WNetGetConnectionW(local ? local : L"", buf, &len);
    setError(err);
    t_result = err == NO_ERROR ? buf : L"";
    return t_result;
}

int getUNCPath(const wchar_t* local, std::wstring* unc, std::wstring* conn, std::wstring* relative) {
    UNIVERSAL_NAME_INFOW uni{};
    DWORD len = sizeof(uni) + 2048;
    std::vector<unsigned char> buffer(len);
    DWORD err = WNetGetUniversalNameW(local ? local : L"", UNIVERSAL_NAME_INFO_LEVEL, buffer.data(), &len);
    if (err != NO_ERROR) { setError(err); return 0; }
    auto* u = reinterpret_cast<UNIVERSAL_NAME_INFOW*>(buffer.data());
    std::wstring full = u->lpUniversalName ? u->lpUniversalName : L"";
    if (unc) *unc = full;
    if (conn) conn->clear();
    if (relative) relative->clear();
    setError(NO_ERROR);
    return 1;
}

} // namespace ycwnet

// ---- extern "C" 全局导出（probe 直接调用；IDE 侧主要走 controlMethodBindings 调 ycwnet:: 成员函数）----
extern "C" int wnet_GetServerName(void* out) {
    std::wstring s; int n = ycwnet::getServerName(&s);
    if (out) *reinterpret_cast<std::wstring*>(out) = s;
    return n;
}
extern "C" const char* wnet_GetLastError() {
    static thread_local std::string utf8;
    std::wstring w = ycwnet::lastError();
    utf8.clear();
    int need = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    if (need > 0) { utf8.resize(need); WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &utf8[0], need, nullptr, nullptr); }
    return utf8.c_str();
}
