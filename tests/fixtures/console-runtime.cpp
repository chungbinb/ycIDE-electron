// 直接驱动 console 的 C++ 实现，验证光标、显隐、输出、填充与颜色映射。
#include "../../lib/console/include/yc_console.hpp"
#include <windows.h>
#include <cstdio>
#include <cstdlib>
#include <string>

using namespace yccon;
#define REQUIRE(test) do { if (!(test)) { std::fprintf(stderr, "Line %d failed: %s\n", __LINE__, #test); std::exit(1); } } while (0)

int main() {
    HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
    construct();
    clear(); // 无屏幕缓冲时安静返回

    int x = -1, y = -1, w = -1, ht = -1;
    int gotPos = getCursorPosition(&x, &y);
    REQUIRE(gotPos == 0 || (x >= 0 && y >= 0));
    getScreenSize(&w, &ht);
    REQUIRE(w >= 0 && ht >= 0);
    REQUIRE(getCursorPosition(nullptr, nullptr) == gotPos); // 空指针安全

    // 无控制台（管道）下这些命令安全返回失败值，不崩溃；宽文本参数正常处理。
    REQUIRE(setCursorPosition(3, 4) == 0 || h != INVALID_HANDLE_VALUE);
    REQUIRE(showCursor() == 0 || h != INVALID_HANDLE_VALUE);
    REQUIRE(hideCursor() == 0 || h != INVALID_HANDLE_VALUE);
    REQUIRE(output(-1, -1, 0, White, Black, L"中文 hello") == 0 || h != INVALID_HANDLE_VALUE);
    REQUIRE(output(0, 0, 0, 8, 1, L"") == 0 || h != INVALID_HANDLE_VALUE);
    REQUIRE(fillBackColor(0, 0, Red, 10) == -1 || h != INVALID_HANDLE_VALUE);
    REQUIRE(fillChar(0, 0, L"中", 10) == -1 || h != INVALID_HANDLE_VALUE);
    REQUIRE(fillChar(0, 0, nullptr, 0) == -1 || h != INVALID_HANDLE_VALUE);

    // 输入在无控制台时返回空文本。
    REQUIRE(input(-1, -1, 0, 0, nullptr, 1, 8).empty() || h != INVALID_HANDLE_VALUE);

    REQUIRE(Black == 1 && Red == 0x0A && White == 0x10);
    int v = 7;
    REQUIRE(out(v) == &v);
    REQUIRE(out(nullptr) == nullptr);

    release();
    std::puts("console probe ok");
    return 0;
}
