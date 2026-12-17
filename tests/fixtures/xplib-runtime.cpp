// xplib 原生实现探针：验证 XP 风格切换及非法风格参数安全失败。
#include <cassert>
extern "C" {
int xplib_SetXP(int style);
}
int main() {
    assert(xplib_SetXP(1) == 1);
    assert(xplib_SetXP(0) == 1);
    assert(xplib_SetXP(4) == 0);
    return 0;
}
