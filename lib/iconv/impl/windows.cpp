// 编码转换支持库（iconv）Windows 原生实现。
// ycIDE 的文本 ABI 为 UTF-8；字节集按 ABI v2 走 const void* -> YC_BIN / 堆上 YC_BIN* 返回。
// 编码转换以 Unicode(UTF-16) 为枢纽：源字节集 -> UTF-16 -> 目标字节集，
// 覆盖 Win32 代码页能表达的常见编码（GBK/GB2312/BIG5/SJIS/EUC-JP/EUC-KR/UTF-8/UTF-16/UTF-32/Latin-1/ASCII 等）。
#include <windows.h>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {

typedef std::vector<unsigned char> Bin;
static const Bin& binArg(const void* p) {
    static const Bin kEmpty;
    return p ? *reinterpret_cast<const Bin*>(p) : kEmpty;
}
static void* binRet(Bin b) { return new Bin(std::move(b)); }

// 编码名（大小写不敏感）转 Win32 代码页。返回 0 表示无法识别。
// GNU iconv 名字与 Windows 代码页名都接受，尽量与原库常量表一致。
UINT codePageOf(const char* raw) {
    if (!raw || !*raw) return 0;
    std::string s;
    for (const char* p = raw; *p; ++p) s += static_cast<char>(tolower(static_cast<unsigned char>(*p)));
    // 去掉分隔符与 gnu 别名前缀，便于 "utf-8"/"UTF8"/"utf_8" 归一。
    std::string n;
    for (char c : s) if (c != '-' && c != '_' && c != ' ') n += c;

    if (n == "utf8") return CP_UTF8;
    if (n == "utf16" || n == "utf16le" || n == "ucs2" || n == "ucs2le") return 1200;   // UTF-16LE
    if (n == "utf16be" || n == "ucs2be" || n == "unicodefffe") return 1201;             // UTF-16BE
    if (n == "utf32" || n == "utf32le" || n == "ucs4" || n == "ucs4le") return 12000;   // UTF-32LE
    if (n == "utf32be" || n == "ucs4be") return 12001;                                  // UTF-32BE
    if (n == "ascii" || n == "usascii") return 20127;
    if (n == "iso88591" || n == "latin1" || n == "iso8859" ) return 28591;
    if (n == "iso885915") return 28605;
    if (n == "gb2312" || n == "gbk" || n == "euccn" || n == "cp936" || n == "chinese") return 936;
    if (n == "gb18030") return 54936;
    if (n == "big5" || n == "cp950") return 950;
    if (n == "big5hkscs") return 950;
    if (n == "shiftjis" || n == "sjis" || n == "cp932" || n == "windows31j") return 932;
    if (n == "eucjp") return 51932;
    if (n == "iso2022jp") return 50220;
    if (n == "euckr" || n == "cp949" || n == "ksc5601") return 949;
    if (n == "iso2022kr") return 50225;
    if (n == "johab") return 1361;
    if (n == "windows1250" || n == "cp1250") return 1250;
    if (n == "windows1251" || n == "cp1251") return 1251;
    if (n == "windows1252" || n == "cp1252") return 1252;
    if (n == "windows1253" || n == "cp1253") return 1253;
    if (n == "windows1254" || n == "cp1254") return 1254;
    if (n == "windows1255" || n == "cp1255") return 1255;
    if (n == "windows1256" || n == "cp1256") return 1256;
    if (n == "windows1257" || n == "cp1257") return 1257;
    if (n == "windows1258" || n == "cp1258") return 1258;
    if (n == "koi8r") return 20866;
    if (n == "koi8u") return 21866;
    if (n == "cp437") return 437;
    if (n == "cp850") return 850;
    if (n == "cp866") return 866;
    if (n == "tis620") return 874;
    if (n == "cp1258") return 1258;
    return 0;
}

// 字节集 -> UTF-16（宽文本）。UTF-16/32 代码页需手动解码，其余走 MultiByteToWideChar。
bool toWide(UINT cp, const Bin& in, std::wstring& out) {
    if (cp == 1200) { // UTF-16LE
        if (in.size() % 2) return false;
        out.assign(reinterpret_cast<const wchar_t*>(in.data()), in.size() / 2);
        return true;
    }
    if (cp == 1201) { // UTF-16BE -> 逐字节交换
        if (in.size() % 2) return false;
        out.resize(in.size() / 2);
        for (size_t i = 0; i < out.size(); ++i)
            out[i] = static_cast<wchar_t>((in[i * 2] << 8) | in[i * 2 + 1]);
        return true;
    }
    if (cp == 12000 || cp == 12001) { // UTF-32 -> UTF-16（含代理对）
        if (in.size() % 4) return false;
        const bool be = (cp == 12001);
        out.clear();
        for (size_t i = 0; i < in.size(); i += 4) {
            uint32_t c = be ? ((uint32_t)in[i] << 24) | ((uint32_t)in[i + 1] << 16) | ((uint32_t)in[i + 2] << 8) | in[i + 3]
                            : ((uint32_t)in[i + 3] << 24) | ((uint32_t)in[i + 2] << 16) | ((uint32_t)in[i + 1] << 8) | in[i];
            if (c <= 0xFFFF) {
                out += static_cast<wchar_t>(c);
            } else if (c <= 0x10FFFF) {
                c -= 0x10000;
                out += static_cast<wchar_t>(0xD800 + (c >> 10));
                out += static_cast<wchar_t>(0xDC00 + (c & 0x3FF));
            } else return false;
        }
        return true;
    }
    if (in.empty()) { out.clear(); return true; }
    int need = MultiByteToWideChar(cp, 0, reinterpret_cast<const char*>(in.data()), (int)in.size(), nullptr, 0);
    if (need <= 0) return false;
    out.resize(need);
    return MultiByteToWideChar(cp, 0, reinterpret_cast<const char*>(in.data()), (int)in.size(), &out[0], need) > 0;
}

// UTF-16 -> 目标字节集。UTF-16/32 手动编码，其余走 WideCharToMultiByte。
bool fromWide(UINT cp, const std::wstring& in, Bin& out) {
    if (cp == 1200) { // UTF-16LE
        out.assign(reinterpret_cast<const unsigned char*>(in.data()),
                   reinterpret_cast<const unsigned char*>(in.data()) + in.size() * sizeof(wchar_t));
        return true;
    }
    if (cp == 1201) { // UTF-16BE
        out.clear(); out.reserve(in.size() * 2);
        for (wchar_t w : in) { out.push_back((unsigned char)((w >> 8) & 0xFF)); out.push_back((unsigned char)(w & 0xFF)); }
        return true;
    }
    if (cp == 12000 || cp == 12001) { // UTF-16 -> UTF-32
        const bool be = (cp == 12001);
        out.clear(); out.reserve(in.size() * 4);
        for (size_t i = 0; i < in.size(); ++i) {
            uint32_t c = in[i];
            if (c >= 0xD800 && c <= 0xDBFF && i + 1 < in.size() && in[i + 1] >= 0xDC00 && in[i + 1] <= 0xDFFF) {
                c = 0x10000 + ((c - 0xD800) << 10) + (in[i + 1] - 0xDC00); ++i;
            }
            if (be) { out.push_back((unsigned char)((c >> 24) & 0xFF)); out.push_back((unsigned char)((c >> 16) & 0xFF)); out.push_back((unsigned char)((c >> 8) & 0xFF)); out.push_back((unsigned char)(c & 0xFF)); }
            else    { out.push_back((unsigned char)(c & 0xFF)); out.push_back((unsigned char)((c >> 8) & 0xFF)); out.push_back((unsigned char)((c >> 16) & 0xFF)); out.push_back((unsigned char)((c >> 24) & 0xFF)); }
        }
        return true;
    }
    if (in.empty()) { out.clear(); return true; }
    BOOL used = FALSE;
    int need = WideCharToMultiByte(cp, 0, in.data(), (int)in.size(), nullptr, 0, nullptr, &used);
    if (need <= 0) return false;
    out.resize(need);
    return WideCharToMultiByte(cp, 0, in.data(), (int)in.size(), reinterpret_cast<char*>(&out[0]), need, nullptr, &used) > 0;
}

// 一次性转换：from/to 为 UTF-8 编码的编码名（文本型经通用编组到达）。
bool convert(const void* data, const char* from, const char* to, Bin& out) {
    UINT fcp = codePageOf(from), tcp = codePageOf(to);
    if (!fcp || !tcp) return false;
    std::wstring wide;
    if (!toWide(fcp, binArg(data), wide)) return false;
    return fromWide(tcp, wide, out);
}

// 转换环境：句柄 -> 目标编码代码页。句柄用正整数，0/-1 表示失败。
struct ConvCtx { UINT from, to; };
std::vector<ConvCtx*> g_contexts;

ConvCtx* ctxByHandle(int h) {
    if (h <= 0 || (size_t)h > g_contexts.size()) return nullptr;
    return g_contexts[h - 1];
}

} // namespace

extern "C" {

// 编码转换(字节集, 文本, 文本, &逻辑) -> 字节集
void* iconv_iconv(const void* data, const char* from, const char* to, int* result) {
    Bin out;
    bool ok = convert(data, from, to, out);
    if (result) *result = ok ? 1 : 0;
    return binRet(ok ? std::move(out) : Bin());
}

// 编码转换_打开(文本, 文本) -> 整数型（句柄，-1 失败）
int iconv_iconv_open(const char* from, const char* to) {
    UINT fcp = codePageOf(from), tcp = codePageOf(to);
    if (!fcp || !tcp) return -1;
    g_contexts.push_back(new ConvCtx{ fcp, tcp });
    return (int)g_contexts.size();
}

// 编码转换_转换(句柄, 字节集, &逻辑) -> 字节集
void* iconv_iconv_iconv(int handle, const void* data, int* result) {
    ConvCtx* ctx = ctxByHandle(handle);
    if (!ctx) { if (result) *result = 0; return binRet(Bin()); }
    std::wstring wide;
    bool ok = toWide(ctx->from, binArg(data), wide);
    Bin out;
    if (ok) ok = fromWide(ctx->to, wide, out);
    if (result) *result = ok ? 1 : 0;
    return binRet(ok ? std::move(out) : Bin());
}

// 编码转换_关闭(句柄) -> 逻辑型
int iconv_iconv_close(int handle) {
    ConvCtx* ctx = ctxByHandle(handle);
    if (!ctx) return 0;
    delete ctx;
    g_contexts[handle - 1] = nullptr;
    return 1;
}

} // extern "C"
