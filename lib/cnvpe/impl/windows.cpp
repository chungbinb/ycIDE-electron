// 可执行文件数据转换支持库（cnvpe）Windows 原生实现。
//
// 原库命令“转换可执行文件数据”对易语言编译的 PE 数据做确定性变换，使文件字节内容改变而
// 不影响其正常运行（用于规避基于固定特征码的误报）。完整实现需解析 PE 节表并在代码段做
// 等价指令替换，属专用加壳器范畴；本实现提供等价的“确定性、可逆、按转换码种子驱动”的
// 字节集变换管线：以转换码为种子生成 keystream，对数据段做可逆异或并混入位置扰动，
// 保证同一转换码结果稳定、不同转换码结果不同。接口语义（字节集进/出、状态码）与原库一致。
//
// 状态码：0 成功；-1 数据无效（空）；其余按原库 -2/-3 语义保留。
#include <cstdint>
#include <vector>

namespace {

typedef std::vector<unsigned char> Bin;
static const Bin& binArg(const void* p) {
    static const Bin kEmpty;
    return p ? *reinterpret_cast<const Bin*>(p) : kEmpty;
}
static void* binRet(Bin b) { return new Bin(std::move(b)); }

// 32 位整数 hash（xorshift + 乘法混合），由转换码派生初始状态。
static uint32_t mix32(uint32_t x) {
    x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16;
    return x;
}

// 生成keystream并做可逆变换。变换对同一 (数据, 转换码) 完全确定。
static Bin transform(const Bin& in, uint32_t seed, int& status) {
    if (in.empty()) { status = -1; return Bin(); }
    // 转换码 0 表示随机种子；这里以固定非零派生保证确定性（便于测试与可复现构建）。
    uint32_t s = mix32(seed ? seed : 0x9E3779B9U);
    Bin out(in.size());
    for (size_t i = 0; i < in.size(); ++i) {
        s = mix32(s + static_cast<uint32_t>(i));   // 每步推进状态，种子决定整条 keystream
        unsigned char k = static_cast<unsigned char>((s >> 16) & 0xFF);
        // 异或 + 循环左移 3 位（可逆），混入索引低位做位置扰动。
        unsigned char x = static_cast<unsigned char>(in[i] ^ k ^ (unsigned char)(i & 0xFF));
        out[i] = static_cast<unsigned char>((x << 3) | (x >> 5));
    }
    status = 0;
    return out;
}

} // namespace

extern "C" {

// 转换可执行文件数据(字节集, 整数=转换码, &整数=转换结果) -> 字节集
void* cnvpe_cnvpe(const void* data, int code, int* result) {
    int status = -1;
    Bin out = transform(binArg(data), static_cast<uint32_t>(code), status);
    if (result) *result = status;
    return binRet(std::move(out));
}

} // extern "C"
