// iconv 编码转换原生实现探针：直接调用 impl 导出的 extern "C" 符号，验证字节集 ABI 与转换正确性。
#include <cassert>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

using Bin = std::vector<unsigned char>;

extern "C" {
void* iconv_iconv(const void* data, const char* from, const char* to, int* result);
int iconv_iconv_open(const char* from, const char* to);
void* iconv_iconv_iconv(int handle, const void* data, int* result);
int iconv_iconv_close(int handle);
}

static Bin take(void* p) {
    assert(p);
    Bin out = std::move(*reinterpret_cast<Bin*>(p));
    delete reinterpret_cast<Bin*>(p);
    return out;
}
static std::string str(const Bin& b) { return std::string(reinterpret_cast<const char*>(b.data()), b.size()); }

int main() {
    // 1) UTF-8 -> UTF-16LE（“中” = U+4E2D -> 2D 4E）
    {
        const char* src = "\xE4\xB8\xAD";
        Bin in(reinterpret_cast<const unsigned char*>(src), reinterpret_cast<const unsigned char*>(src) + 3);
        int ok = -1;
        Bin out = take(iconv_iconv(&in, "UTF-8", "UTF-16LE", &ok));
        assert(ok == 1);
        assert(out.size() == 2 && out[0] == 0x2D && out[1] == 0x4E);
    }
    // 2) UTF-16LE -> UTF-8 往返
    {
        Bin in{0x2D, 0x4E};
        int ok = -1;
        Bin out = take(iconv_iconv(&in, "UTF-16LE", "UTF-8", &ok));
        assert(ok == 1 && str(out) == "\xE4\xB8\xAD");
    }
    // 3) GBK -> UTF-8（“中” GBK = D6 D0）
    {
        Bin in{0xD6, 0xD0};
        int ok = -1;
        Bin out = take(iconv_iconv(&in, "GBK", "UTF-8", &ok));
        assert(ok == 1 && str(out) == "\xE4\xB8\xAD");
    }
    // 4) UTF-8 -> GBK 往返
    {
        const char* src = "\xE4\xB8\xAD";
        Bin in(reinterpret_cast<const unsigned char*>(src), reinterpret_cast<const unsigned char*>(src) + 3);
        Bin out = take(iconv_iconv(&in, "UTF-8", "GB2312", nullptr));
        assert(out.size() == 2 && out[0] == 0xD6 && out[1] == 0xD0);
    }
    // 5) ASCII 透明转换
    {
        Bin in{'A', 'B', 'C'};
        Bin out = take(iconv_iconv(&in, "ASCII", "UTF-8", nullptr));
        assert(str(out) == "ABC");
    }
    // 6) 未知编码 -> 失败标志，返回空字节集
    {
        Bin in{'A'};
        int ok = 1;
        Bin out = take(iconv_iconv(&in, "NOT-A-REAL-ENC", "UTF-8", &ok));
        assert(ok == 0 && out.empty());
    }
    // 7) 句柄流程：open -> convert -> close
    {
        int h = iconv_iconv_open("UTF-8", "UTF-16LE");
        assert(h > 0);
        const char* src = "\xE4\xB8\xAD";
        Bin in(reinterpret_cast<const unsigned char*>(src), reinterpret_cast<const unsigned char*>(src) + 3);
        int ok = -1;
        Bin out = take(iconv_iconv_iconv(h, &in, &ok));
        assert(ok == 1 && out.size() == 2 && out[0] == 0x2D && out[1] == 0x4E);
        assert(iconv_iconv_close(h) == 1);
        assert(iconv_iconv_close(h) == 0);
    }
    // 8) 非法句柄转换 -> 失败
    {
        Bin in{'A'};
        int ok = 1;
        Bin out = take(iconv_iconv_iconv(9999, &in, &ok));
        assert(ok == 0 && out.empty());
    }
    return 0;
}
