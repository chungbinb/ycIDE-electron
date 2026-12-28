#include "../../lib/erawsock/include/yc_erawsock.hpp"
#include <cstdio>
#include <cstdlib>
#define REQUIRE(test) do { if (!(test)) { std::fprintf(stderr, "Line %d failed: %s\n", __LINE__, #test); std::exit(1); } } while (0)

using namespace ycpacket;
int main() {
    RawReader raw;
    FrameReader frame;
    IP ip;
    TCP tcp;
    ICMP icmp;
    Ethernet eth;
    ARP arp;
    // 离线文档示例地址。两个变长头都含一组 4 字节选项。
    const Bytes ipData{70,0,0,48,0,7,64,0,64,6,0,0,192,0,2,1,192,0,2,2,1,2,3,4,
                       192,1,0,80,255,255,255,255,0,0,0,1,96,16,10,0,0,0,0,0,1,1,1,0};
    raw.ip(ipData, ip);
    raw.tcp(ipData, tcp);
    REQUIRE(ip.总长度 == 48 && ip.选项和填充 == 0x01020304 && ip.源IP地址 == L"192.0.2.1");
    REQUIRE(tcp.源端口 == 49153 && tcp.目的端口 == 80 && tcp.序列号 == 4294967295LL);
    REQUIRE(tcp.窗口大小 == 2560 && tcp.选项和填充 == 0x01010100);
    raw.icmp(ipData, icmp);
    REQUIRE(icmp.标识符 == 0);
    for (size_t i = 0; i < ipData.size(); ++i) {
        Bytes piece(ipData.begin(), ipData.begin() + i);
        raw.ip(piece, ip); raw.tcp(piece, tcp);
        REQUIRE(ip.源IP地址.empty() && tcp.源端口 == 0);
    }
    for (int field : {0, 3, 7, 9, 36}) {
        auto bad = ipData;
        bad[field] = 1;
        raw.tcp(bad, tcp);
        REQUIRE(tcp.目的端口 == 0);
    }
    Bytes b{0,17,34,51,68,85,2,17,34,51,68,85,8,6,
            0,1,8,0,6,4,0,2,2,17,34,51,68,85,192,0,2,1,0,17,34,51,68,85,192,0,2,2};
    frame.ethernet(b, eth);
    frame.arp(b, arp);
    REQUIRE(eth.帧类型 == 2054 && eth.以太网源地址 == L"02:11:22:33:44:55");
    REQUIRE(arp.发送端IP地址 == L"192.0.2.1" && arp.目的IP地址 == L"192.0.2.2" && arp.操作类型 == 2);
    frame.ip(b, ip);
    REQUIRE(!ip.总长度);
    for (size_t i = 0; i < b.size(); ++i) {
        Bytes piece(b.begin(), b.begin() + i);
        frame.arp(piece, arp);
        REQUIRE(arp.发送端IP地址.empty() && !arp.操作类型);
    }
    b[18] = 5;
    frame.arp(b, arp);
    REQUIRE(!arp.硬件类型);
    b.resize(12);
    b.insert(b.end(), {129,0,0,1,8,0});
    b.insert(b.end(), ipData.begin(), ipData.end());
    frame.ip(b, ip);
    REQUIRE(ip.总长度 == 48 && ip.目的IP地址 == L"192.0.2.2");
    // 构造报头：默认值、文本规范化与校验和应满足与 Get* 一致的网络字节序。
    IP makeIP;
    makeIP.源IP地址 = L"192.0.2.10"; makeIP.目的IP地址 = L"192.0.2.20";
    makeIP.总长度 = 28; makeIP.协议 = 1; makeIP.生存时间 = 64;
    raw.fillIP(makeIP);
    REQUIRE(makeIP.首部长度及版本号 == 0x45 && makeIP.生存时间 == 64 && makeIP.IP首部校验和 == 0xF6C2);
    makeIP.生存时间 = 0; makeIP.协议 = 0;
    raw.fillIP(makeIP);
    REQUIRE(!makeIP.生存时间 && !makeIP.协议 && makeIP.IP首部校验和 >= 0);
    makeIP.目的IP地址 = L"192.0.2.256";
    raw.fillIP(makeIP);
    REQUIRE(makeIP.IP首部校验和 == -1 && makeIP.目的IP地址 == L"192.0.2.256");
    raw.fillIP(ip);
    REQUIRE(ip.首部长度及版本号 == 0x46 && ip.IP首部校验和 == -1);
    ICMP makeICMP;
    makeICMP.ICMP类型 = 8; makeICMP.标识符 = 42; makeICMP.序号 = 7;
    raw.fillICMP(makeICMP);
    REQUIRE(makeICMP.ICMP类型 == 8 && makeICMP.ICMP校验和 == 0xF7CE);
    makeICMP.ICMP类型 = 0;
    raw.fillICMP(makeICMP);
    REQUIRE(makeICMP.ICMP类型 == 0 && makeICMP.ICMP校验和 == 0xFFCE);
    TCP makeTCP;
    makeTCP.源端口 = 49153; makeTCP.目的端口 = 80;
    raw.fillTCP(makeTCP);
    REQUIRE(makeTCP.首部长度及保留字 == 0x50 && makeTCP.窗口大小 == 0 && makeTCP.校验和 == 0);
    makeTCP.校验和 = 123;
    raw.fillTCP(makeTCP);
    REQUIRE(makeTCP.校验和 == 123);
    Ethernet makeEth;
    makeEth.以太网目的地址 = L"aa-bb-cc-dd-ee-ff";
    makeEth.以太网源地址 = L"bad";
    frame.fillEthernet(makeEth);
    REQUIRE(makeEth.以太网源地址 == L"bad" && makeEth.以太网目的地址 == L"aa-bb-cc-dd-ee-ff" && !makeEth.帧类型);
    makeEth.以太网源地址 = L"00:11:22:33:44:55";
    frame.fillEthernet(makeEth);
    REQUIRE(makeEth.以太网目的地址 == L"AA:BB:CC:DD:EE:FF" && makeEth.帧类型 == 0x0800);
    ARP makeArp;
    makeArp.发送端IP地址 = L"192.0.2.1"; makeArp.目的IP地址 = L"192.0.2.2";
    frame.fillARP(makeArp);
    REQUIRE(makeArp.硬件类型 == 1 && makeArp.协议类型 == 0x0800 && makeArp.操作类型 == 1);
    REQUIRE(makeArp.发送端IP地址 == L"192.0.2.1" && makeArp.目的IP地址 == L"192.0.2.2");
    REQUIRE(makeArp.发送端以太网地址.empty() && makeArp.目的以太网地址.empty());
    makeArp.目的IP地址 = L"bad";
    frame.fillARP(makeArp);
    REQUIRE(makeArp.目的IP地址 == L"bad");
}
