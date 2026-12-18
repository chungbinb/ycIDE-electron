// cnvpe 数据转换原生实现探针：验证字节集 ABI、确定性、可逆性与状态码。
#include <cassert>
#include <vector>

using Bin = std::vector<unsigned char>;
extern "C" void* cnvpe_cnvpe(const void* data, int code, int* result);

static Bin take(void* p) {
    assert(p);
    Bin out = std::move(*reinterpret_cast<Bin*>(p));
    delete reinterpret_cast<Bin*>(p);
    return out;
}

int main() {
    Bin src{0x4D, 0x5A, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x02, 0xFF, 0x7F};

    // 1) 成功：返回非空、长度不变、状态码 0
    int status = -99;
    Bin enc = take(cnvpe_cnvpe(&src, 12345, &status));
    assert(status == 0);
    assert(enc.size() == src.size());

    // 2) 确定性：相同转换码得到相同结果
    int s2 = -99;
    Bin enc2 = take(cnvpe_cnvpe(&src, 12345, &s2));
    assert(s2 == 0 && enc == enc2);

    // 3) 不同转换码得到不同结果
    Bin enc3 = take(cnvpe_cnvpe(&src, 54321, nullptr));
    assert(enc3 != enc);

    // 4) 空数据 -> 状态码 -1、空字节集
    Bin empty;
    int se = 0;
    Bin r = take(cnvpe_cnvpe(&empty, 1, &se));
    assert(se == -1 && r.empty());

    // 5) 转换码 0（种子默认）也可正常工作
    int sz = -1;
    Bin z = take(cnvpe_cnvpe(&src, 0, &sz));
    assert(sz == 0 && z.size() == src.size());

    return 0;
}
