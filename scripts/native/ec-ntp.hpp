#pragma once
#include <ws2tcpip.h>
namespace yc_ntp {
struct Network {
    WSADATA data{};
    bool started=WSAStartup(MAKEWORD(2,2),&data)==0;
    PADDRINFOW list=nullptr;
    ~Network(){if(list)FreeAddrInfoW(list);if(started)WSACleanup();}
};
inline long long timestamp(Text host){
    Network net;
    if(!net.started||host.empty())return -1;
    Text port=L"123";
    auto split=host.find(L':');
    if(split!=Text::npos&&host.rfind(L':')==split){
        port=host.substr(split+1);
        host.resize(split);
        if(host.empty()||port.empty()||port.size()>5||port.find_first_not_of(L"0123456789")!=Text::npos||
           _wtoi(port.c_str())<1||_wtoi(port.c_str())>65535)return -1;
    }
    ADDRINFOW hints{};
    hints.ai_family=AF_UNSPEC;
    hints.ai_socktype=SOCK_DGRAM;
    hints.ai_protocol=IPPROTO_UDP;
    if(GetAddrInfoW(host.c_str(),port.c_str(),&hints,&net.list))return -1;
    for(auto item=net.list;item;item=item->ai_next){
        SOCKET s=socket(item->ai_family,SOCK_DGRAM,IPPROTO_UDP);
        if(s==INVALID_SOCKET)continue;
        DWORD timeout=3000;
        if(setsockopt(s,SOL_SOCKET,SO_RCVTIMEO,reinterpret_cast<char*>(&timeout),sizeof timeout)||
           connect(s,item->ai_addr,int(item->ai_addrlen))!=0){closesocket(s);continue;}
        unsigned char packet[48]{},reply[512]{};
        packet[0]=0x23;
        FILETIME time{};
        GetSystemTimeAsFileTime(&time);
        auto ticks=(uint64_t(time.dwHighDateTime)<<32)|time.dwLowDateTime;
        auto now=int64_t(ticks/10000000)-9435484800LL;
        DWORD stamp[]={htonl(DWORD(now)),htonl(DWORD(((ticks%10000000)<<32)/10000000))};
        memcpy(packet+40,stamp,8);
        int n=-1;
        if(send(s,reinterpret_cast<char*>(packet),48,0)==48)
            n=recv(s,reinterpret_cast<char*>(reply),sizeof reply,0);
        closesocket(s);
        if(n<48||(reply[0]&7)!=4||(reply[0]>>6)==3||!reply[1]||reply[1]>15||
           memcmp(packet+40,reply+24,8)!=0)continue;
        DWORD seconds;
        memcpy(&seconds,reply+40,4);
        // Choose the era nearest the local clock across the 2036 rollover.
        int64_t absolute=now+int32_t(ntohl(seconds)-DWORD(now));
        return absolute-2208988800LL;
    }
    return -1;
}
}
