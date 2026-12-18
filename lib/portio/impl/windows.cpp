// 端口访问支持库（portio）Windows 原生实现。
//
// 原库依赖 port95nt.sys 驱动在用户态执行 x86 IN/OUT 指令。现代 Windows（尤其 x64）默认
// 不允许用户态直接端口 IO，且驱动早已停止维护。本实现严格遵循原库文档在“未安装 port95nt
// 时”的降级语义：端口读入恒返回 0，端口写出/置模式为无操作，查询并口返回空整数数组。
// 这样命令接口完整、可编译链接、行为确定且安全（不会因执行特权指令崩溃）。
// 数组返回按 ycIDE ABI：在堆上 new std::vector<long long>，由 yc_ary_take 接管。
#include <vector>

extern "C" {

// 端口读入(整数型 端口号) -> 字节型
int portio_PortIn(int port) {
    (void)port;
    return 0;   // 无 port95nt 驱动：原库文档规定此时失败并返回 0
}

// 端口写出(整数型 端口号, 字节型 数据) -> 无返回值
void portio_PortOut(int port, int value) {
    (void)port; (void)value;
}

// 查询并口() -> 整数型数组（无并口/无驱动时返回空数组）
void* portio_CheckParallelPort() {
    return new std::vector<long long>();
}

// 置ECP模式(整数型 端口号, 整数型 模式) -> 无返回值
void portio_SetECPMode(int port, int mode) {
    (void)port; (void)mode;
}

} // extern "C"
