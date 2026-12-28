#include "../include/yc_erawsock.hpp"
#include <algorithm>
#include <cstdint>

namespace ycpacket {
namespace {
unsigned u16(const unsigned char* p) { return (unsigned(p[0]) << 8) | p[1]; }
uint32_t u32(const unsigned char* p) { return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | u16(p + 2); }
void put16(unsigned char* p, unsigned v) { p[0] = static_cast<unsigned char>(v >> 8); p[1] = static_cast<unsigned char>(v & 255); }
void put32(unsigned char* p, uint32_t v) { put16(p, v >> 16); put16(p + 2, v & 0xFFFF); }
// 网络字节序反码求和，用于 IPv4 / ICMP / TCP 首部校验和。
unsigned checksum16(const unsigned char* p, size_t n) {
    uint32_t sum = 0;
    for (size_t i = 0; i + 1 < n; i += 2) sum += (uint32_t(p[i]) << 8) | p[i + 1];
    if (n & 1) sum += uint32_t(p[n - 1]) << 8;
    while (sum >> 16) sum = (sum & 0xFFFF) + (sum >> 16);
    return ~sum & 0xFFFF;
}
bool parseIPv4(const std::wstring& s, unsigned char out[4]) {
    unsigned char v[4] = {};
    size_t pos = 0;
    for (int i = 0; i < 4; ++i) {
        if (pos >= s.size() || s[pos] < L'0' || s[pos] > L'9') return false;
        unsigned n = 0, digits = 0;
        while (pos < s.size() && s[pos] >= L'0' && s[pos] <= L'9') {
            n = n * 10 + unsigned(s[pos] - L'0');
            if (n > 255) return false;
            ++pos; ++digits;
        }
        if (!digits || (i < 3 && (pos >= s.size() || s[pos] != L'.'))) return false;
        if (i < 3) ++pos;
        v[i] = static_cast<unsigned char>(n);
    }
    if (pos != s.size()) return false;
    std::copy(v, v + 4, out);
    return true;
}
bool parseMac(const std::wstring& s, unsigned char out[6]) {
    unsigned char v[6] = {};
    auto hex = [](wchar_t c) -> int {
        if (c >= L'0' && c <= L'9') return c - L'0';
        if (c >= L'a' && c <= L'f') return c - L'a' + 10;
        if (c >= L'A' && c <= L'F') return c - L'A' + 10;
        return -1;
    };
    size_t pos = 0;
    for (int i = 0; i < 6; ++i) {
        if (pos + 1 >= s.size()) return false;
        int hi = hex(s[pos]), lo = hex(s[pos + 1]);
        if (hi < 0 || lo < 0) return false;
        v[i] = static_cast<unsigned char>((hi << 4) | lo);
        pos += 2;
        if (i < 5) {
            if (s[pos] != L':' && s[pos] != L'-') return false;
            ++pos;
        }
    }
    if (pos != s.size()) return false;
    std::copy(v, v + 6, out);
    return true;
}
std::wstring ipText(const unsigned char* p) {
    return std::to_wstring(p[0]) + L"." + std::to_wstring(p[1]) + L"." +
        std::to_wstring(p[2]) + L"." + std::to_wstring(p[3]);
}
std::wstring mac(const unsigned char* p) {
    constexpr wchar_t digits[] = L"0123456789ABCDEF";
    std::wstring text;
    for (int i = 0; i < 6; ++i) {
        if (i) text += L':';
        text += digits[p[i] >> 4];
        text += digits[p[i] & 15];
    }
    return text;
}
struct View { const unsigned char* p = nullptr; size_t n = 0; explicit operator bool() const { return p; } };
View ipv4(const unsigned char* p, size_t n) {
    if (n < 20 || p[0] >> 4 != 4) return {};
    auto h = size_t(p[0] & 15) * 4, total = size_t(u16(p + 2));
    if (h < 20 || h > n || total < h || total > n) return {};
    return {p, total};
}
View network(const Bytes& data, unsigned type) {
    if (data.size() < 14) return {};
    size_t offset = 14;
    unsigned protocol = u16(data.data() + 12);
    // 支持最多两层 802.1Q / 802.1ad 标签，仍按边界验证偏移。
    for (int depth = 0; depth < 2 && (protocol == 0x8100 || protocol == 0x88a8); ++depth) {
        if (data.size() < offset + 4) return {};
        protocol = u16(data.data() + offset + 2);
        offset += 4;
    }
    return protocol == type ? View{data.data() + offset, data.size() - offset} : View{};
}
void readIP(View v, IP& out) {
    out = {};
    if (!v) return;
    v = ipv4(v.p, v.n);
    if (!v) return;
    auto p = v.p;
    out.首部长度及版本号 = p[0]; out.服务类型 = p[1];
    out.总长度 = int(v.n); out.标识 = u16(p + 4); out.标志位 = u16(p + 6);
    out.生存时间 = p[8]; out.协议 = p[9]; out.IP首部校验和 = u16(p + 10);
    out.源IP地址 = ipText(p + 12); out.目的IP地址 = ipText(p + 16);
    if ((p[0] & 15) > 5) out.选项和填充 = u32(p + 20);
}
View payload(const Bytes& bytes, int protocol) {
    auto v = ipv4(bytes.data(), bytes.size());
    if (!v || v.p[9] != protocol || (u16(v.p + 6) & 0x1fff)) return {};
    auto header = size_t(v.p[0] & 15) * 4;
    return {v.p + header, v.n - header};
}
}
void RawReader::ip(const Bytes& b, IP& out) const { readIP({b.data(), b.size()}, out); }
void RawReader::tcp(const Bytes& b, TCP& out) const {
    out = {};
    auto v = payload(b, 6);
    if (!v || v.n < 20) return;
    auto p = v.p;
    size_t header = size_t(p[12] >> 4) * 4;
    if (header < 20 || header > v.n) return;
    out.源端口 = u16(p); out.目的端口 = u16(p + 2);
    out.序列号 = u32(p + 4); out.确认号 = u32(p + 8);
    out.首部长度及保留字 = p[12]; out.标志位 = p[13];
    out.窗口大小 = u16(p + 14); out.校验和 = u16(p + 16); out.紧急数据偏移量 = u16(p + 18);
    if (header > 20) out.选项和填充 = u32(p + 20);
}
void RawReader::icmp(const Bytes& b, ICMP& out) const {
    out = {};
    auto v = payload(b, 1);
    if (!v || v.n < 8) return;
    auto p = v.p;
    out.ICMP类型 = p[0]; out.子类型码 = p[1]; out.ICMP校验和 = u16(p + 2);
    out.标识符 = u16(p + 4); out.序号 = u16(p + 6);
}
void FrameReader::ip(const Bytes& b, IP& out) const { readIP(network(b, 0x0800), out); }
void FrameReader::ethernet(const Bytes& b, Ethernet& out) const {
    out = {};
    if (b.size() < 14) return;
    out.以太网目的地址 = mac(b.data()); out.以太网源地址 = mac(b.data() + 6); out.帧类型 = u16(b.data() + 12);
}
void FrameReader::arp(const Bytes& b, ARP& out) const {
    out = {};
    auto v = network(b, 0x0806);
    if (!v || v.n < 28) return;
    auto p = v.p;
    if (u16(p) != 1 || u16(p + 2) != 0x0800 || p[4] != 6 || p[5] != 4) return;
    out.硬件类型 = 1; out.协议类型 = 0x0800; out.硬件地址长度 = 6; out.协议地址长度 = 4;
    out.操作类型 = u16(p + 6);
    out.发送端以太网地址 = mac(p + 8); out.发送端IP地址 = ipText(p + 14);
    out.目的以太网地址 = mac(p + 18); out.目的IP地址 = ipText(p + 24);
}
// 构造报头：按结构体已填字段补齐默认值与网络字节序校验和，并与 Get* 解析格式保持一致。
// 注：TCP 校验和不含 IPv4 伪首部（结构体不携带源/目的 IP）；发包与抓包仍仅提供接口。
void RawReader::fillIP(IP& h) const {
    if (!h.首部长度及版本号) h.首部长度及版本号 = 0x45;
    if (!h.生存时间) h.生存时间 = 64;
    if (!h.协议) h.协议 = 1; // ICMP
    if (h.总长度 < 20) h.总长度 = 20;
    unsigned char p[20] = {};
    p[0] = h.首部长度及版本号; p[1] = h.服务类型;
    put16(p + 2, unsigned(h.总长度)); put16(p + 4, unsigned(h.标识)); put16(p + 6, unsigned(h.标志位));
    p[8] = h.生存时间; p[9] = h.协议;
    if (!parseIPv4(h.源IP地址, p + 12)) put32(p + 12, 0x7F000001u);
    if (!parseIPv4(h.目的IP地址, p + 16)) put32(p + 16, 0x7F000001u);
    h.IP首部校验和 = int(checksum16(p, 20));
    h.源IP地址 = ipText(p + 12); h.目的IP地址 = ipText(p + 16);
}
void RawReader::fillTCP(TCP& h) const {
    if (!h.首部长度及保留字) h.首部长度及保留字 = 0x50;
    if (!h.窗口大小) h.窗口大小 = 8192;
    unsigned char p[20] = {};
    put16(p, unsigned(h.源端口)); put16(p + 2, unsigned(h.目的端口));
    put32(p + 4, uint32_t(h.序列号)); put32(p + 8, uint32_t(h.确认号));
    p[12] = h.首部长度及保留字; p[13] = h.标志位;
    put16(p + 14, unsigned(h.窗口大小)); put16(p + 18, unsigned(h.紧急数据偏移量));
    h.校验和 = int(checksum16(p, 20));
}
void RawReader::fillICMP(ICMP& h) const {
    if (!h.ICMP类型) h.ICMP类型 = 8; // 回送请求
    unsigned char p[8] = {};
    p[0] = h.ICMP类型; p[1] = h.子类型码;
    put16(p + 4, unsigned(h.标识符)); put16(p + 6, unsigned(h.序号));
    h.ICMP校验和 = int(checksum16(p, 8));
}
void FrameReader::fillEthernet(Ethernet& h) const {
    unsigned char dst[6], src[6];
    if (!parseMac(h.以太网目的地址, dst)) std::fill(dst, dst + 6, 0xFF);
    if (!parseMac(h.以太网源地址, src)) std::fill(src, src + 6, 0);
    if (!h.帧类型) h.帧类型 = 0x0800;
    h.以太网目的地址 = mac(dst); h.以太网源地址 = mac(src);
}
void FrameReader::fillARP(ARP& h) const {
    if (!h.硬件类型) h.硬件类型 = 1;
    if (!h.协议类型) h.协议类型 = 0x0800;
    if (!h.硬件地址长度) h.硬件地址长度 = 6;
    if (!h.协议地址长度) h.协议地址长度 = 4;
    if (!h.操作类型) h.操作类型 = 1; // ARP 请求
    unsigned char sha[6], tha[6], sip[4], tip[4];
    if (!parseMac(h.发送端以太网地址, sha)) std::fill(sha, sha + 6, 0);
    if (!parseMac(h.目的以太网地址, tha)) std::fill(tha, tha + 6, 0);
    if (!parseIPv4(h.发送端IP地址, sip)) put32(sip, 0x7F000001u);
    if (!parseIPv4(h.目的IP地址, tip)) put32(tip, 0x7F000001u);
    h.发送端以太网地址 = mac(sha); h.目的以太网地址 = mac(tha);
    h.发送端IP地址 = ipText(sip); h.目的IP地址 = ipText(tip);
}
}
