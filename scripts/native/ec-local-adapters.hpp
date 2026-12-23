#pragma once
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include "ec-enumerate.hpp"

// Only local Windows adapter tables are read. All addresses are formatted
// numerically, without name lookups or socket operations.
namespace yc_local_adapters {
using namespace ycbridge;
inline Text physical(const BYTE* address,ULONG length,wchar_t separator=L'-'){
    static const wchar_t hex[]=L"0123456789ABCDEF";
    Text result;
    for(ULONG i=0;i<length;++i){
        if(i)result+=separator;
        result+=hex[address[i]>>4];
        result+=hex[address[i]&15];
    }
    return result;
}
inline Text numeric(const SOCKET_ADDRESS& address){
    auto sa=address.lpSockaddr;
    if(!sa||address.iSockaddrLength<int(sizeof(ADDRESS_FAMILY)))return {};
    const void* data=nullptr;
    if(sa->sa_family==AF_INET&&address.iSockaddrLength>=int(sizeof(sockaddr_in)))
        data=&reinterpret_cast<const sockaddr_in*>(sa)->sin_addr;
    if(sa->sa_family==AF_INET6&&address.iSockaddrLength>=int(sizeof(sockaddr_in6)))
        data=&reinterpret_cast<const sockaddr_in6*>(sa)->sin6_addr;
    wchar_t text[INET6_ADDRSTRLEN]{};
    return data&&InetNtopW(sa->sa_family,data,text,INET6_ADDRSTRLEN)?Text(text):Text{};
}
inline Text mask(unsigned prefix){
    if(prefix>32)return {};
    IN_ADDR value{};
    value.s_addr=htonl(prefix==0?0u:0xffffffffu<<(32-prefix));
    wchar_t text[INET_ADDRSTRLEN]{};
    return InetNtopW(AF_INET,&value,text,INET_ADDRSTRLEN)?Text(text):Text{};
}
template<typename T> inline void addressList(T* item,Text& ipv4,Text& ipv6){
    for(;item;item=item->Next){
        auto text=numeric(item->Address);
        if(text.empty())continue;
        auto& output=item->Address.lpSockaddr->sa_family==AF_INET?ipv4:ipv6;
        if(!output.empty())output+=L"\r\n";
        output+=text;
    }
}
inline Text label(const wchar_t* text){return text?Text(text):Text{};}
inline Text ansi(const char* text){
    auto count=MultiByteToWideChar(CP_ACP,0,text,-1,nullptr,0);
    if(count<2)return {};
    Text result(count,0);
    if(!MultiByteToWideChar(CP_ACP,0,text,-1,result.data(),count))return {};
    result.resize(count-1);
    return result;
}
inline bool output(Bytes& data,std::initializer_list<Text> fields){
    for(auto& value:fields)if(!yc_enumerate::append(data,value))return false;
    return true;
}
inline bool modern(Bytes& out,const IP_ADAPTER_ADDRESSES& a){
    Text ip4,subnet,ip6,dns4,dns6,gw4,gw6;
    for(auto p=a.FirstUnicastAddress;p;p=p->Next){
        auto text=numeric(p->Address);
        if(text.empty())continue;
        if(p->Address.lpSockaddr->sa_family==AF_INET){
            ip4=text;
            subnet=mask(p->OnLinkPrefixLength);
        }else ip6=text;
    }
    addressList(a.FirstDnsServerAddress,dns4,dns6);
    addressList(a.FirstGatewayAddress,gw4,gw6);
    if(a.PhysicalAddressLength>sizeof(a.PhysicalAddress))return false;
    return output(out,{std::to_wstring(a.OperStatus),label(a.Description),label(a.FriendlyName),
        physical(a.PhysicalAddress,a.PhysicalAddressLength),a.Dhcpv4Enabled?L"1":L"0",
        ip4,subnet,gw4,numeric(a.Dhcpv4Server),dns4,ip6,std::to_wstring(a.Ipv6IfIndex),gw6,dns6});
}
inline bool legacy(Bytes& out,const IP_ADAPTER_INFO& a,const IP_ADAPTER_ADDRESSES* more,bool comet){
    while(more&&more->IfIndex!=a.Index)more=more->Next;
    Text dns[2];
    if(more){
        int pos=0;
        for(auto p=more->FirstDnsServerAddress;p&&pos<2;p=p->Next){
            if(p->Address.lpSockaddr&&p->Address.lpSockaddr->sa_family==AF_INET)
                dns[pos++]=numeric(p->Address);
        }
    }
    auto ip=&a.IpAddressList,gw=&a.GatewayList;
    if(comet){
        while(ip->Next)ip=ip->Next;
        while(gw->Next)gw=gw->Next;
        if(!output(out,{ansi(a.AdapterName),std::to_wstring(a.Type),a.DhcpEnabled?L"1":L"0"}))return false;
    }
    if(a.AddressLength>sizeof(a.Address))return false;
    return output(out,{ansi(a.Description),more?label(more->FriendlyName):Text{},physical(a.Address,a.AddressLength),
        ansi(ip->IpAddress.String),ansi(ip->IpMask.String),ansi(gw->IpAddress.String),dns[0],dns[1]});
}
// A local interface may change between calls. Retry with the API-provided
// size, and do not traverse links after any failed call.
template<typename T,typename F> inline T* table(Bytes& buffer,F fetch){
    ULONG size=15*1024;
    for(int attempt=0;attempt<4&&size&&size<=64*1024*1024;++attempt){
        buffer.resize(size);
        auto ptr=reinterpret_cast<T*>(buffer.data());
        auto status=fetch(ptr,&size);
        if(status==ERROR_SUCCESS)return ptr;
        if(status!=ERROR_BUFFER_OVERFLOW)break;
    }
    return nullptr;
}
inline Text localMac(const Text& target){
    if(target.empty()){
        // The original no-argument form prefers connected PCI adapters.
        for(auto sql:{
            L"SELECT MACAddress FROM Win32_NetworkAdapter WHERE PNPDeviceID LIKE '%PCI%' AND NetConnectionStatus=2",
            L"SELECT MACAddress FROM Win32_NetworkAdapter WHERE NetConnectionStatus=2"}){
            Text result;
            yc_enumerate::visit(sql,[&](IWbemClassObject* item){
                if(result.empty()){
                    yc_automation::Value value;
                    if(SUCCEEDED(item->Get(L"MACAddress",0,&value.v,nullptr,nullptr)))result=value.text();
                }
                return true;
            });
            if(!result.empty())return result;
        }
        return {};
    }
    // Explicit IPv4 must belong to a local interface. Never send a packet
    // or resolve the argument as a hostname.
    if(target.size()>=INET_ADDRSTRLEN||target==L"0.0.0.0")return {};
    Bytes buffer;
    auto rows=table<IP_ADAPTER_INFO>(buffer,GetAdaptersInfo);
    for(auto p=rows;p;p=p->Next){
        if(p->AddressLength!=6)continue;
        for(auto ip=&p->IpAddressList;ip;ip=ip->Next){
            if(ansi(ip->IpAddress.String)==target)return physical(p->Address,6,L':');
        }
    }
    return {};
}
inline Bytes info(int mode){
    Bytes out,addresses,legacyRows;
    auto current=table<IP_ADAPTER_ADDRESSES>(addresses,[](IP_ADAPTER_ADDRESSES* rows,ULONG* size){
        return GetAdaptersAddresses(AF_UNSPEC,GAA_FLAG_SKIP_ANYCAST|GAA_FLAG_INCLUDE_GATEWAYS,nullptr,rows,size);
    });
    if(mode==2){
        for(auto p=current;p;p=p->Next)if(!modern(out,*p))return {};
    }else if(mode==0||mode==1){
        auto rows=table<IP_ADAPTER_INFO>(legacyRows,GetAdaptersInfo);
        for(auto p=rows;p;p=p->Next)if(!legacy(out,*p,current,mode==1))return {};
    }
    return out;
}
}
