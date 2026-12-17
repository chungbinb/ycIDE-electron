// 操作系统界面功能支持库（shell）Windows 原生实现。
// ycIDE 文本 ABI 为 UTF-8（const char*），返回值文本需在堆上以 const char* 交回，
// 由 yc_utf8_to_wide 包装；因此这里用静态轮转缓冲保存最近若干返回文本。
// 全部命令均为真实的 Win32 Shell API：快捷方式(IShellLink)、浏览文件夹(SHBrowseForFolder)、
// 回收站删除(SHFileOperation)、Shell 复制/移动/执行(SHFileOperation/ShellExecuteEx)、
// 系统特殊目录(SHGetSpecialFolderPathW)、退出系统(ExitWindowsEx)。
#include <windows.h>
#include <shlobj.h>
#include <objidl.h>
#include <cstdio>
#include <cstdint>
#include <cwchar>
#include <string>
#include <vector>

namespace {

// UTF-8 <-> UTF-16 工具（与运行时的 yc_wide_to_utf8 / yc_utf8_to_wide 同源语义）
std::wstring u8ToWide(const char* s) {
    if (!s || !*s) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, nullptr, 0);
    if (n <= 0) return std::wstring();
    std::wstring out(static_cast<size_t>(n), 0);
    MultiByteToWideChar(CP_UTF8, 0, s, -1, &out[0], n);
    if (!out.empty() && out.back() == 0) out.pop_back();
    return out;
}

// 返回文本用轮转缓冲：调用点立即由 yc_utf8_to_wide 复制走，8 槽足以覆盖一次表达式求值。
const char* utf8Ret(const std::wstring& w) {
    static std::vector<std::string> slots(8);
    static size_t cursor = 0;
    std::string& slot = slots[cursor++ % slots.size()];
    if (w.empty()) { slot.clear(); return slot.c_str(); }
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    slot.assign(static_cast<size_t>(n > 0 ? n : 0), '\0');
    if (n > 0) WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &slot[0], n, nullptr, nullptr);
    return slot.c_str();
}

int csidlOf(int kind) {
    switch (kind) {
        case 1: return CSIDL_MYDOCUMENTS;        // 我的文档
        case 2: return CSIDL_FAVORITES;          // 我的收藏夹
        case 3: return CSIDL_DESKTOPDIRECTORY;   // 系统桌面
        case 4: return CSIDL_FONTS;              // 系统字体
        case 5: return CSIDL_STARTMENU;          // 开始菜单组
        case 6: return CSIDL_PROGRAMS;           // 程序菜单组
        case 7: return CSIDL_STARTUP;            // 启动菜单组
        case 8: return CSIDL_APPDATA;            // 程序数据目录
        case 9: return CSIDL_WINDOWS;            // Windows 安装目录
        case 10: return CSIDL_SYSTEM;            // Windows 系统目录
        default: return -1;   // 11（临时文件目录）在调用处单独处理
    }
}

} // namespace

extern "C" {

// 创建快捷方式(文件名, 目标, 备注, 命令行, 工作目录, 热键) -> 逻辑型
int shell_CreateLink(const char* lnk, const char* target, const char* remark,
                     const char* args, const char* workdir, int hotkey) {
    if (!lnk || !*lnk) return 0;
    HRESULT hr = CoInitialize(nullptr);
    IShellLinkW* link = nullptr;
    hr = CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                          IID_IShellLinkW, reinterpret_cast<void**>(&link));
    if (FAILED(hr)) { if (SUCCEEDED(hr) || hr == S_FALSE) CoUninitialize(); return 0; }
    std::wstring wt = u8ToWide(target);
    std::wstring wr = u8ToWide(remark);
    std::wstring wa = u8ToWide(args);
    std::wstring wd = u8ToWide(workdir);
    if (!wt.empty()) link->SetPath(wt.c_str());
    if (!wr.empty()) link->SetDescription(wr.c_str());
    if (!wa.empty()) link->SetArguments(wa.c_str());
    if (!wd.empty()) link->SetWorkingDirectory(wd.c_str());
    if (hotkey) link->SetHotkey(static_cast<WORD>(hotkey));
    IPersistFile* file = nullptr;
    hr = link->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&file));
    int ok = 0;
    if (SUCCEEDED(hr)) {
        std::wstring wl = u8ToWide(lnk);
        ok = SUCCEEDED(file->Save(wl.c_str(), TRUE)) ? 1 : 0;
        file->Release();
    }
    link->Release();
    CoUninitialize();
    return ok;
}

// 查询快捷方式(文件名) -> 文本型（目标路径，失败返回空文本）
const char* shell_GetShortCut(const char* lnk) {
    if (!lnk || !*lnk) return utf8Ret(L"");
    CoInitialize(nullptr);
    IShellLinkW* link = nullptr;
    HRESULT hr = CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                                  IID_IShellLinkW, reinterpret_cast<void**>(&link));
    if (FAILED(hr)) { CoUninitialize(); return utf8Ret(L""); }
    IPersistFile* file = nullptr;
    std::wstring result;
    if (SUCCEEDED(link->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&file)))) {
        std::wstring wl = u8ToWide(lnk);
        if (SUCCEEDED(file->Load(wl.c_str(), STGM_READ))) {
            wchar_t buf[MAX_PATH] = {};
            WIN32_FIND_DATAW wfd = {};
            if (SUCCEEDED(link->Resolve(nullptr, SLR_NO_UI | SLR_NOUPDATE)) &&
                SUCCEEDED(link->GetPath(buf, MAX_PATH, &wfd, SLGP_RAWPATH))) {
                result = buf;
            }
        }
        file->Release();
    }
    link->Release();
    CoUninitialize();
    return utf8Ret(result);
}

// 浏览文件夹(标题, 是否包含文件, 窗口句柄文本) -> 文本型
const char* shell_BrowseForFolder(const char* title, int includeFiles, const char* hwndText) {
    (void)includeFiles;
    HWND owner = nullptr;
    if (hwndText && *hwndText) {
        // 原库“窗口句柄”参数为文本型，通常传空；若能解析为十六进制句柄则使用。
        unsigned long long h = wcstoull(u8ToWide(hwndText).c_str(), nullptr, 0);
        owner = reinterpret_cast<HWND>(static_cast<uintptr_t>(h));
    }
    wchar_t display[MAX_PATH] = {};
    std::wstring wt = u8ToWide(title);
    BROWSEINFOW bi = {};
    bi.hwndOwner = owner;
    bi.pszDisplayName = display;
    bi.lpszTitle = wt.c_str();
    bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
    LPITEMIDLIST pidl = SHBrowseForFolderW(&bi);
    std::wstring result;
    if (pidl) {
        wchar_t path[MAX_PATH] = {};
        if (SHGetPathFromIDListW(pidl, path)) result = path;
        CoTaskMemFree(pidl);
    }
    return utf8Ret(result);
}

// 删除到回收站(删除选项, 文件) -> 逻辑型
int shell_DeleteIntoRecycleBin(int flags, const char* file) {
    if (!file || !*file) return 0;
    std::wstring w = u8ToWide(file);
    // 路径须以双 NUL 结尾
    w.push_back(L'\0');
    SHFILEOPSTRUCTW op = {};
    op.hwnd = nullptr;
    op.wFunc = FO_DELETE;
    op.pFrom = w.data();
    op.pTo = nullptr;
    op.fFlags = FOF_ALLOWUNDO;
    if (flags & 1) op.fFlags |= FOF_NOCONFIRMATION;   // 不询问删除
    if (flags & 2) op.fFlags |= FOF_NOERRORUI;        // 不提示错误
    if (flags & 4) op.fFlags |= FOF_SILENT;           // 不显示进度
    return SHFileOperationW(&op) == 0 && !op.fAnyOperationsAborted ? 1 : 0;
}

// 复制文件(目的目录, 源文件) -> 逻辑型
int shell_ShellCopyFile(const char* dest, const char* src) {
    if (!dest || !*dest || !src || !*src) return 0;
    std::wstring wf = u8ToWide(src); wf.push_back(L'\0');
    std::wstring wt = u8ToWide(dest); wt.push_back(L'\0');
    SHFILEOPSTRUCTW op = {};
    op.wFunc = FO_COPY;
    op.pFrom = wf.data();
    op.pTo = wt.data();
    op.fFlags = FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT;
    return SHFileOperationW(&op) == 0 && !op.fAnyOperationsAborted ? 1 : 0;
}

// 移动文件(目的目录, 源文件) -> 逻辑型
int shell_ShellMoveFile(const char* dest, const char* src) {
    if (!dest || !*dest || !src || !*src) return 0;
    std::wstring wf = u8ToWide(src); wf.push_back(L'\0');
    std::wstring wt = u8ToWide(dest); wt.push_back(L'\0');
    SHFILEOPSTRUCTW op = {};
    op.wFunc = FO_MOVE;
    op.pFrom = wf.data();
    op.pTo = wt.data();
    op.fFlags = FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT;
    return SHFileOperationW(&op) == 0 && !op.fAnyOperationsAborted ? 1 : 0;
}

// ShellExecute(命令类型, 文件名, 命令行, 目录, 显示方式) -> 逻辑型
int shell_ShellExecuteW(int op, const char* file, const char* params,
                        const char* dir, int show) {
    if (!file || !*file) return 0;
    const wchar_t* verb = nullptr;
    switch (op) {
        case 1: verb = L"edit"; break;
        case 2: verb = L"explore"; break;
        case 3: verb = L"find"; break;
        case 4: verb = L"open"; break;
        case 5: verb = L"print"; break;
        default: verb = nullptr; break;
    }
    std::wstring wf = u8ToWide(file);
    std::wstring wp = u8ToWide(params);
    std::wstring wd = u8ToWide(dir);
    HINSTANCE h = ShellExecuteW(nullptr, verb, wf.c_str(),
                                wp.empty() ? nullptr : wp.c_str(),
                                wd.empty() ? nullptr : wd.c_str(), show ? show : SW_SHOWNORMAL);
    return reinterpret_cast<intptr_t>(h) > 32 ? 1 : 0;
}

// 取系统特殊目录(目录类型) -> 文本型
const char* shell_GetSpecialFolderPath(int kind) {
    wchar_t path[MAX_PATH] = {};
    if (kind == 11) { // 临时文件目录
        DWORD n = GetTempPathW(MAX_PATH, path);
        return utf8Ret(n ? std::wstring(path, n) : L"");
    }
    int csidl = csidlOf(kind);
    if (csidl < 0) return utf8Ret(L"");
    if (!SHGetSpecialFolderPathW(nullptr, path, csidl, FALSE)) return utf8Ret(L"");
    return utf8Ret(std::wstring(path));
}

// 退出系统(关闭方式, 是否强制) -> 逻辑型
int shell_ExitWindows(int mode, int force) {
    if (mode == 4 || mode == 5) { // 休眠/冬眠：SetSystemPowerState 不依赖 ExitWindowsEx 的电源标志
        return SetSystemPowerState(mode == 4, force ? TRUE : FALSE) ? 1 : 0;
    }
    UINT flags = 0;
    switch (mode) {
        case 1: flags = EWX_SHUTDOWN; break;
        case 2: flags = EWX_REBOOT; break;
        case 3: flags = EWX_LOGOFF; break;
        default: return 0;
    }
    if (force) flags |= EWX_FORCE;
    // 关机需要 SeShutdownPrivilege；进程通常没有，故实际成功与否取决于权限。
    return ExitWindowsEx(flags, 0) ? 1 : 0;
}

} // extern "C"
