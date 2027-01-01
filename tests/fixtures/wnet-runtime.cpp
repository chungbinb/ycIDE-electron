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
    assert(n == 0 && names.empty());

    std::wstring share; int rtype = -1;
    int c = ycwnet::getSharedRes(0, &share, &rtype);
    assert(c == 0 && share.empty());

    // 连接速度返回正数估算
    assert(ycwnet::getConnectionSpeed(L"\\\\server\\share") > 0);

    // 断开不存在的映射 -> 失败（0），并设置错误信息
    assert(ycwnet::cancelResMap(L"Z:", 0, 0) == 0);
    assert(!ycwnet::lastError().empty());

    // UNC 路径查询非法输入 -> 失败，不崩溃
    std::wstring unc, conn, rel;
    assert(ycwnet::getUNCPath(L"not-a-drive", &unc, &conn, &rel) == 0);

    // 通过测试替身检查真实封装传递的参数和用户取消后的结果。
    assert(ycwnet::openMapDlg(L"", 0, 0, 0, 0).empty());
    assert(testWnetDialogOpened && !ycwnet::lastError().empty());
    ycwnet::openCancelMapDlg(0);
    assert(testWnetDialogClosed && !ycwnet::lastError().empty());

    ycwnet::release();
    return 0;
}
