#include "../include/yc_erawsock.hpp"
#include <cstdint>

namespace ycpacket {
namespace {
unsigned u16(const unsigned char* p) { return (unsigned(p[0]) << 8) | p[1]; }
uint32_t u32(const unsigned char* p) { return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | u16(p + 2); }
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
}
