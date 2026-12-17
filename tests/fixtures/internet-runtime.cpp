// internet 互联网支持库原生实现探针：验证 FTP 未连接、SMTP 未配置、拨号枚举等安全路径 ABI。
// 不作网络请求（无外网依赖），仅验证确定性降级与 WinINet/Ras 符号链接正确。
#include <cassert>
#include <cstring>

extern "C" {
int internet_ConnectSmtpServer(const char*, int, const char*, const char*, int);
void internet_DisconnectSmtpServer();
const char* internet_SendMail(const char*, const char*, const char*, const char*, const char*, const char*, const char*);
int internet_IsOnline();
int internet_GetEntriesCount();
const char* internet_GetEntryName(int);
int internet_ConnectFTPServer(const char*, const char*, const char*, int, int);
}

int main() {
    // SMTP 未配置时 SendMail 返回空文本
    const char* r = internet_SendMail("s","b","to","","","from","");
    assert(r && !*r);
    // 未配置服务器地址连接失败
    assert(internet_ConnectSmtpServer("", 25, "", "", 0) == 0);
    internet_DisconnectSmtpServer();
    // 未连接 FTP 时操作失败
    assert(internet_ConnectFTPServer("", "", "", 0, 0) == 0);
    // 拨号枚举与在线检测不崩溃（结果依环境而定）
    (void)internet_GetEntriesCount();
    (void)internet_GetEntryName(0);
    (void)internet_IsOnline();
    return 0;
}
