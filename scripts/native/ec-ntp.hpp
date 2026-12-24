#pragma once
#include <ws2tcpip.h>
namespace yc_ntp {
struct Network {
    WSADATA data{};
    bool started=WSAStartup(MAKEWORD(2,2),&data)==0;
    PADDRINFOW list=nullptr;
    ~Network(){if(list)FreeAddrInfoW(list);if(started)WSACleanup();}
};
// The EC's DNSPod service sends an IPv4 string on connect. Deployments
// with a local relay can keep the request entirely on the loopback adapter.
inline Text relayAddress(){
    Network net;
    if(!net.started)return {};
    wchar_t port[8]{};
    SetLastError(ERROR_SUCCESS);
    DWORD n=GetEnvironmentVariableW(L"YCIDE_EC_IP_RELAY_PORT",port,8);
    bool local=n||GetLastError()!=ERROR_ENVVAR_NOT_FOUND;
    if(local&&(!n||n>5||wcsspn(port,L"0123456789")!=n||_wtoi(port)<1||_wtoi(port)>65535))return {};
    ADDRINFOW hints{};
    hints.ai_family=AF_INET;
    hints.ai_socktype=SOCK_STREAM;
    hints.ai_protocol=IPPROTO_TCP;
    if(local)hints.ai_flags=AI_NUMERICHOST;
    if(GetAddrInfoW(local?L"127.0.0.1":L"ns1.dnspod.net",local?port:L"6666",&hints,&net.list))return {};
    SOCKET sock=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
    if(sock==INVALID_SOCKET)return {};
    struct Close {SOCKET s;~Close(){closesocket(s);}} guard{sock};
    u_long mode=1;
    if(ioctlsocket(sock,FIONBIO,&mode))return {};
    auto deadline=GetTickCount64()+3000;
    auto ready=[&](bool writing){
        auto now=GetTickCount64();
        if(now>=deadline)return false;
        long ms=long(deadline-now);
        timeval wait{ms/1000,(ms%1000)*1000};
        fd_set fds;
        FD_ZERO(&fds);
        FD_SET(sock,&fds);
        return select(0,writing?nullptr:&fds,writing?&fds:nullptr,nullptr,&wait)==1;
    };
    if(connect(sock,net.list->ai_addr,int(net.list->ai_addrlen))&&
       (WSAGetLastError()!=WSAEWOULDBLOCK||!ready(true)))return {};
    char buffer[32]{};
    size_t size=0;
    while(size<sizeof(buffer)&&ready(false)){
        int length=recv(sock,buffer+size,int(sizeof(buffer)-size),0);
        if(length<=0)break;
        size+=length;
        if(memchr(buffer,'\n',size))break;
    }
    while(size&&(buffer[size-1]=='\r'||buffer[size-1]=='\n'||buffer[size-1]==0))--size;
    if(!size||size>15)return {};
    Text result(buffer,buffer+size);
    IN_ADDR address{};
    if(result.find_first_not_of(L"0123456789.")!=Text::npos||InetPtonW(AF_INET,result.c_str(),&address)!=1)return {};
    return result;
}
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
