// wnet 局域网操作原生实现探针：验证构造/析构与稳健命令在无网络环境下不崩溃。
#include <cassert>
#include <string>
#include "yc_wnet.hpp"

int main() {
    ycwnet::construct();

    // 取错误信息：初始为空，调用失败命令后应有内容（无网络环境下枚举通常失败）。
    assert(ycwnet::lastError().empty());

    std::wstring names;
    int n = ycwnet::getServerName(&names);
    assert(n >= 0); // 无网络时 0，有网络时 >0；都不应崩溃

    std::wstring share; int rtype = -1;
    int c = ycwnet::getSharedRes(0, &share, &rtype);
    assert(c >= 0);

    // 连接速度返回正数估算
    assert(ycwnet::getConnectionSpeed(L"\\\\server\\share") > 0);

    // 断开不存在的映射 -> 失败（0），并设置错误信息
    assert(ycwnet::cancelResMap(L"Z:", 0, 0) == 0);
    assert(!ycwnet::lastError().empty());

    // UNC 路径查询非法输入 -> 失败，不崩溃
    std::wstring unc, conn, rel;
    assert(ycwnet::getUNCPath(L"not-a-drive", &unc, &conn, &rel) == 0);

    // 对话框命令安全降级
    assert(ycwnet::openMapDlg(L"", 0, 0, 0, 0).empty());
    ycwnet::openCancelMapDlg(0);

    ycwnet::release();
    return 0;
}
