#pragma once
#include <string>
#include <vector>
namespace ycpacket {
using Bytes = std::vector<unsigned char>;
struct IP {
    unsigned char 首部长度及版本号 = 0, 服务类型 = 0;
    int 总长度 = 0, 标识 = 0, 标志位 = 0;
    unsigned char 生存时间 = 0, 协议 = 0;
    int IP首部校验和 = 0;
    std::wstring 源IP地址, 目的IP地址;
    long long 选项和填充 = 0;
};
struct TCP {
    int 源端口 = 0, 目的端口 = 0;
    long long 序列号 = 0, 确认号 = 0;
    unsigned char 首部长度及保留字 = 0, 标志位 = 0;
    int 窗口大小 = 0, 校验和 = 0, 紧急数据偏移量 = 0;
    long long 选项和填充 = 0;
};
struct ICMP {
    unsigned char ICMP类型 = 0, 子类型码 = 0;
    int ICMP校验和 = 0, 序号 = 0, 标识符 = 0;
};
struct Ethernet {
    std::wstring 以太网目的地址, 以太网源地址;
    int 帧类型 = 0;
};
struct ARP {
    int 硬件类型 = 0, 协议类型 = 0;
    unsigned char 硬件地址长度 = 0, 协议地址长度 = 0;
    int 操作类型 = 0;
    std::wstring 发送端以太网地址, 发送端IP地址, 目的以太网地址, 目的IP地址;
};
struct RawReader {
    void ip(const Bytes&, IP&) const;
    void tcp(const Bytes&, TCP&) const;
    void icmp(const Bytes&, ICMP&) const;
    void fillIP(IP&) const;
    void fillTCP(TCP&) const;
    void fillICMP(ICMP&) const;
};
struct FrameReader {
    void ip(const Bytes&, IP&) const;
    void ethernet(const Bytes&, Ethernet&) const;
    void arp(const Bytes&, ARP&) const;
    void fillEthernet(Ethernet&) const;
    void fillARP(ARP&) const;
};
}
