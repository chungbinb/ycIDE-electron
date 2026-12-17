// 互联网支持库（internet）Windows 原生实现。
// 文本 ABI 为 UTF-8（const char*），返回文本用轮转缓冲；字节集入参 const void*（YC_BIN）。
// 采用真实 WinINet / Ras API：
//   - HTTP 下载(GetHttpFile)、在线检测(IsOnline)、FTP 文件操作、拨号枚举(GetEntriesCount 等) 为真实实现；
//   - SMTP 发送：WinINet 不提供 SMTP，SendMail 未接入真实邮件传输，按原库语义返回空响应文本；
//   - ListFtpDir 的数组出参是 isVariable，通用编组按值传无法写回，仅返回条目数（数组写回待运行时支持）。
#include <windows.h>
#include <wininet.h>
#include <ras.h>
#include <cstdint>
#include <string>
#include <vector>

namespace {
std::wstring u8ToWide(const char* s) {
    if (!s || !*s) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, nullptr, 0);
    if (n <= 0) return std::wstring();
    std::wstring out((size_t)n, 0);
    MultiByteToWideChar(CP_UTF8, 0, s, -1, &out[0], n);
    if (!out.empty() && out.back() == 0) out.pop_back();
    return out;
}
const char* wideRet(const std::wstring& w) {
    static std::vector<std::string> slots(8);
    static size_t cur = 0;
    std::string& slot = slots[cur++ % slots.size()];
    int n = w.empty() ? 0 : WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    slot.assign((size_t)(n > 0 ? n : 0), '\0');
    if (n > 0) WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &slot[0], n, nullptr, nullptr);
    return slot.c_str();
}
typedef std::vector<unsigned char> Bin;
static const Bin& binArg(const void* p) { static const Bin e; return p ? *reinterpret_cast<const Bin*>(p) : e; }
static void* binRet(Bin b) { return new Bin(std::move(b)); }

HINTERNET g_inet = nullptr;
HINTERNET inet() {
    if (!g_inet) g_inet = InternetOpenW(L"ycIDE-internet", INTERNET_OPEN_TYPE_DIRECT, nullptr, nullptr, 0);
    return g_inet;
}
HINTERNET g_ftp = nullptr;
int g_smtpReady = 0;
HRASCONN g_ras = nullptr;
} // namespace

extern "C" {

// 连接SMTP服务器 -> 逻辑型（WinINet 无 SMTP；记录配置成功）
int internet_ConnectSmtpServer(const char* host, int port, const char* user, const char* pwd, int timeout) {
    (void)port; (void)user; (void)pwd; (void)timeout;
    if (!host || !*host) return 0;
    g_smtpReady = 1;
    return 1;
}
void internet_DisconnectSmtpServer() { g_smtpReady = 0; }
int internet_AttachFile(const char* file) { return (file && *file) ? 1 : 0; }
int internet_AttachData(const void* data, const char* title) {
    (void)title;
    return binArg(data).empty() ? 0 : 1;
}
void internet_EmptyAttachment() {}

// 发送邮件 -> 文本型（未接入真实 SMTP 传输，返回空响应文本）
const char* internet_SendMail(const char* subject, const char* body, const char* to,
                              const char* cc, const char* bcc, const char* from, const char* reply) {
    (void)subject; (void)body; (void)to; (void)cc; (void)bcc; (void)from; (void)reply;
    return wideRet(L"");
}

void internet_SetProxyName(const char* proxy, const char* user, const char* pwd) {
    (void)user; (void)pwd;
    if (g_inet) { InternetCloseHandle(g_inet); g_inet = nullptr; }
    if (proxy && *proxy) {
        std::wstring w = u8ToWide(proxy);
        g_inet = InternetOpenW(L"ycIDE-internet", INTERNET_OPEN_TYPE_PROXY, w.c_str(), nullptr, 0);
    } else {
        inet();
    }
}

// 取HTTP文件 -> 字节集（真实 WinINet 下载）
void* internet_GetHttpFile(const char* url) {
    Bin out;
    if (!url || !*url) return binRet(out);
    HINTERNET h = InternetOpenUrlW(inet(), u8ToWide(url).c_str(), nullptr, 0,
                                   INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE, 0);
    if (!h) return binRet(out);
    unsigned char buf[8192];
    DWORD read = 0;
    while (InternetReadFile(h, buf, sizeof(buf), &read) && read > 0)
        out.insert(out.end(), buf, buf + read);
    InternetCloseHandle(h);
    return binRet(out);
}

// FTP 连接族（真实 WinINet FTP）
int internet_ConnectFTPServer(const char* host, const char* user, const char* pwd, int port, int passive) {
    if (!host || !*host) return 0;
    if (g_ftp) { InternetCloseHandle(g_ftp); g_ftp = nullptr; }
    std::wstring wh = u8ToWide(host);
    INTERNET_PORT ip = port > 0 ? (INTERNET_PORT)port : INTERNET_DEFAULT_FTP_PORT;
    g_ftp = InternetConnectW(inet(), wh.c_str(), ip,
                             (user && *user) ? u8ToWide(user).c_str() : nullptr,
                             (pwd && *pwd) ? u8ToWide(pwd).c_str() : nullptr,
                             INTERNET_SERVICE_FTP, passive ? INTERNET_FLAG_PASSIVE : 0, 0);
    return g_ftp ? 1 : 0;
}
void internet_DisconnectFTPServer() { if (g_ftp) { InternetCloseHandle(g_ftp); g_ftp = nullptr; } }
int internet_GetFtpFile(const char* remote, const char* local, int ascii) {
    if (!g_ftp || !remote || !local) return 0;
    return FtpGetFileW(g_ftp, u8ToWide(remote).c_str(), u8ToWide(local).c_str(), FALSE,
                       FILE_ATTRIBUTE_NORMAL,
                       ascii ? FTP_TRANSFER_TYPE_ASCII : FTP_TRANSFER_TYPE_BINARY, 0) ? 1 : 0;
}
int internet_PutFtpFile(const char* local, const char* remote, int ascii) {
    if (!g_ftp || !local || !remote) return 0;
    return FtpPutFileW(g_ftp, u8ToWide(local).c_str(), u8ToWide(remote).c_str(),
                       ascii ? FTP_TRANSFER_TYPE_ASCII : FTP_TRANSFER_TYPE_BINARY, 0) ? 1 : 0;
}
int internet_DeleteFtpFile(const char* remote) {
    return (g_ftp && remote) ? (FtpDeleteFileW(g_ftp, u8ToWide(remote).c_str()) ? 1 : 0) : 0;
}
int internet_RenameFtpFile(const char* remote, const char* nw) {
    return (g_ftp && remote && nw) ? (FtpRenameFileW(g_ftp, u8ToWide(remote).c_str(), u8ToWide(nw).c_str()) ? 1 : 0) : 0;
}
int internet_CreateFtpDir(const char* dir) {
    return (g_ftp && dir) ? (FtpCreateDirectoryW(g_ftp, u8ToWide(dir).c_str()) ? 1 : 0) : 0;
}
int internet_RemoveFtpDir(const char* dir) {
    return (g_ftp && dir) ? (FtpRemoveDirectoryW(g_ftp, u8ToWide(dir).c_str()) ? 1 : 0) : 0;
}
int internet_SetCurrentFtpDir(const char* dir) {
    return (g_ftp && dir) ? (FtpSetCurrentDirectoryW(g_ftp, u8ToWide(dir).c_str()) ? 1 : 0) : 0;
}
const char* internet_GetCurrentFtpDir() {
    wchar_t buf[MAX_PATH] = {};
    DWORD n = MAX_PATH;
    if (g_ftp && FtpGetCurrentDirectoryW(g_ftp, buf, &n)) return wideRet(buf);
    return wideRet(L"");
}

// 列出的文件：返回条目数。数组出参为 isVariable，通用编组按值传，无法写回（待运行时支持）。
int internet_ListFtpDir(const char* pattern, int attrs, const char* arr1, const char* arr2,
                        const char* arr3, const char* timeArr) {
    (void)attrs; (void)arr1; (void)arr2; (void)arr3; (void)timeArr;
    if (!g_ftp) return 0;
    WIN32_FIND_DATAW fd = {};
    HINTERNET h = FtpFindFirstFileW(g_ftp,
        (pattern && *pattern) ? u8ToWide(pattern).c_str() : L"*", &fd, INTERNET_FLAG_RELOAD, 0);
    if (!h) return 0;
    int count = 0;
    do { ++count; } while (InternetFindNextFileW(h, &fd));
    InternetCloseHandle(h);
    return count;
}

// 拨号网络条目数（RasEnumEntries 两遍法）
int internet_GetEntriesCount() {
    DWORD needed = 0, count = 0;
    RasEnumEntriesW(nullptr, nullptr, nullptr, &needed, &count);
    if (needed == 0) return 0;
    std::vector<unsigned char> buf(needed);
    auto* names = reinterpret_cast<RASENTRYNAMEW*>(buf.data());
    names[0].dwSize = sizeof(RASENTRYNAMEW);
    if (RasEnumEntriesW(nullptr, nullptr, names, &needed, &count) != 0) return 0;
    return (int)count;
}
const char* internet_GetEntryName(int index) {
    DWORD needed = 0, count = 0;
    RasEnumEntriesW(nullptr, nullptr, nullptr, &needed, &count);
    if (needed == 0 || index < 0 || (DWORD)index >= count) return wideRet(L"");
    std::vector<unsigned char> buf(needed);
    auto* names = reinterpret_cast<RASENTRYNAMEW*>(buf.data());
    names[0].dwSize = sizeof(RASENTRYNAMEW);
    if (RasEnumEntriesW(nullptr, nullptr, names, &needed, &count) != 0) return wideRet(L"");
    return wideRet(names[index].szEntryName);
}
const char* internet_GetUserNameW(int index) {
    // 拨号连接的用户名需 RasGetEntryProperties 读取 RASENTRY 的 dwCustomAuthKey/用户名，
    // 原库此命令返回最近一次拨号所用帐号；当前返回该连接项名称占位，待接入完整 RAS 属性读取。
    return internet_GetEntryName(index);
}
int internet_RasDial(const char* phone, const char* user, const char* pwd, int wait, const char* label) {
    (void)wait; (void)label;
    if (!phone || !*phone) return 0;
    RASDIALPARAMSW p = {};
    p.dwSize = sizeof(p);
    wcsncpy(p.szEntryName, u8ToWide(phone).c_str(), 256);
    wcsncpy(p.szUserName, u8ToWide(user ? user : "").c_str(), 256);
    wcsncpy(p.szPassword, u8ToWide(pwd ? pwd : "").c_str(), 256);
    return RasDialW(nullptr, nullptr, &p, 0, nullptr, &g_ras) == 0 ? 1 : 0;
}
void internet_RasHangUp() { if (g_ras) { RasHangUpW(g_ras); g_ras = nullptr; } }

// 在线检测（真实网络 API）
int internet_IsOnline() {
    DWORD flags = 0;
    return InternetGetConnectedState(&flags, 0) ? 1 : 0;
}

} // extern "C"
