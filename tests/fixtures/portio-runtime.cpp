// portio 端口访问原生实现探针：验证无驱动降级语义与整数数组返回 ABI。
#include <cassert>
#include <vector>

extern "C" {
int portio_PortIn(int port);
void portio_PortOut(int port, int value);
void* portio_CheckParallelPort();
void portio_SetECPMode(int port, int mode);
}

int main() {
    // 无 port95nt 驱动时：读入恒 0，写出/置模式无操作（不崩溃），查询返回空整数数组。
    assert(portio_PortIn(0x378) == 0);
    portio_PortOut(0x378, 0xFF);
    portio_SetECPMode(0x378, 4);

    void* p = portio_CheckParallelPort();
    assert(p);
    std::vector<long long>* arr = reinterpret_cast<std::vector<long long>*>(p);
    assert(arr->empty());
    delete arr;
    return 0;
}
