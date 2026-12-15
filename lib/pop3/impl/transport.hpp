#pragma once
#define SECURITY_WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <security.h>
#include <schannel.h>
#include <wincrypt.h>
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>

namespace ycpop::transport {
using std::string;
using std::wstring;

struct Proxy {
    int type = 0, port = 0;
    wstring host;
    string user, password;
    void clear() {
        if (!password.empty()) SecureZeroMemory(password.data(),password.size());
        user.clear(); password.clear(); host.clear();
        type=0; port=0;
    }
    ~Proxy() { clear(); }
};

inline bool valid(const string& text) { return text.find_first_of("\r\n")==string::npos; }

class Stream {
    SOCKET fd = INVALID_SOCKET;
    WSADATA wsa{};
    bool initialized = WSAStartup(MAKEWORD(2,2),&wsa)==0;
    bool hasCredential = false, hasContext = false, encrypted = false;
    CredHandle credential{};
    CtxtHandle context{};
    SecPkgContext_StreamSizes sizes{};
    string incoming, plain;
    size_t offset = 0;
    bool transmit(const void* data,size_t size) {
        auto p=static_cast<const char*>(data);
        while (size) {
            int n=send(fd,p,int(size),0);
            if (n<=0) return false;
            p+=n; size-=n;
        }
        return true;
    }
    bool receive(void* dest,size_t size) {
        auto p=static_cast<char*>(dest);
        while (size) {
            int n=recv(fd,p,int(size),0);
            if (n<=0) return false;
            p+=n; size-=n;
        }
        return true;
    }
    bool append(string& s) {
        char block[16384];
        int n=recv(fd,block,sizeof(block),0);
        if (n<=0) return false;
        s.append(block,n);
        return true;
    }
    bool more() {
        if (!encrypted) return append(plain);
        for (;;) {
            if (incoming.empty() && !append(incoming)) return false;
            SecBuffer chunks[4]={{ULONG(incoming.size()),SECBUFFER_DATA,incoming.data()}};
            SecBufferDesc desc{SECBUFFER_VERSION,4,chunks};
            auto status=DecryptMessage(&context,&desc,0,nullptr);
            if (status==SEC_E_INCOMPLETE_MESSAGE) {
                if (incoming.size()>1024*1024 || !append(incoming)) return false;
                continue;
            }
            if (status!=SEC_E_OK) return false;
            size_t keep=0,old=plain.size();
            for (auto& b : chunks) {
                if (b.BufferType==SECBUFFER_DATA && b.cbBuffer) plain.append((char*)b.pvBuffer,b.cbBuffer);
                if (b.BufferType==SECBUFFER_EXTRA) keep=b.cbBuffer;
            }
            if (keep>=incoming.size()) return false;
            incoming.erase(0,incoming.size()-keep);
            if (plain.size()!=old) return true;
        }
    }
    bool http(const string& target, const Proxy& proxy) {
        string request="CONNECT "+target+" HTTP/1.1\r\nHost: "+target+"\r\n";
        if (!proxy.user.empty()) {
            auto data=proxy.user+":"+proxy.password;
            DWORD len=0;
            constexpr DWORD flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;
            if (!CryptBinaryToStringA((BYTE*)data.data(),DWORD(data.size()),flags,nullptr,&len)) return false;
            string value(len,0);
            if (!CryptBinaryToStringA((BYTE*)data.data(),DWORD(data.size()),flags,value.data(),&len)) return false;
            request+="Proxy-Authorization: Basic "+string(value.c_str())+"\r\n";
            SecureZeroMemory(data.data(),data.size());
            SecureZeroMemory(value.data(),value.size());
        }
        request+="\r\n";
        bool sent=transmit(request.data(),request.size());
        SecureZeroMemory(request.data(),request.size());
        if (!sent) return false;
        string response;
        char ch;
        while (response.size()<16384 && receive(&ch,1)) {
            response+=ch;
            if (response.size()>=4 && response.compare(response.size()-4,4,"\r\n\r\n")==0)
                return response.compare(0,5,"HTTP/")==0 && response.compare(8,4," 200")==0;
        }
        return false;
    }
    bool socks(const string& host,int port,const Proxy& proxy) {
        if (host.empty() || host.size()>255 || proxy.user.size()>255 || proxy.password.size()>255) return false;
        unsigned char reply[260]{};
        unsigned char auth[]={5,1,(unsigned char)(proxy.user.empty()?0:2)};
        if (!transmit(auth,3) || !receive(reply,2) || reply[0]!=5 || reply[1]!=auth[2]) return false;
        if (auth[2]==2) {
            string info=string(1,1)+char(proxy.user.size())+proxy.user+char(proxy.password.size())+proxy.password;
            bool sent=transmit(info.data(),info.size());
            SecureZeroMemory(info.data(),info.size());
            if (!sent || !receive(reply,2) || reply[0]!=1 || reply[1]!=0) return false;
        }
        string target=string("\5\1\0\3",4)+char(host.size())+host+char(port>>8)+char(port);
        if (!transmit(target.data(),target.size()) || !receive(reply,4) || reply[0]!=5 || reply[1]!=0) return false;
        int len=0;
        if (reply[3]==1) len=4;
        else if (reply[3]==4) len=16;
        else if (reply[3]==3 && receive(reply,1)) len=reply[0];
        return len && receive(reply,len+2);
    }
public:
    bool local = false;
    Stream() = default;
    Stream(const Stream&)=delete;
    ~Stream() {
        if (hasContext) DeleteSecurityContext(&context);
        if (hasCredential) FreeCredentialsHandle(&credential);
        if (fd!=INVALID_SOCKET) closesocket(fd);
        if (initialized) WSACleanup();
    }
    bool open(const wstring& host, const string& name,int port,int timeout,const Proxy& proxy) {
        if (!initialized || !valid(name) || name.find_first_of(" \t/")!=string::npos) return false;
        ADDRINFOW hint{},*addresses=nullptr;
        hint.ai_socktype=SOCK_STREAM; hint.ai_protocol=IPPROTO_TCP;
        auto& dest=proxy.type?proxy.host:host;
        if (GetAddrInfoW(dest.c_str(),std::to_wstring(proxy.type?proxy.port:port).c_str(),&hint,&addresses)!=0) return false;
        for (auto* ai=addresses; ai; ai=ai->ai_next) {
            fd=socket(ai->ai_family,ai->ai_socktype,ai->ai_protocol);
            if (fd==INVALID_SOCKET) continue;
            u_long mode=1;
            if (ioctlsocket(fd,FIONBIO,&mode)==0) {
                int result=connect(fd,ai->ai_addr,int(ai->ai_addrlen));
                if (result==SOCKET_ERROR && WSAGetLastError()==WSAEWOULDBLOCK) {
                    WSAPOLLFD poll{fd,POLLWRNORM,0};
                    if (WSAPoll(&poll,1,timeout)>0 && (poll.revents&POLLWRNORM)) {
                        int error=0,n=sizeof(error);
                        if (getsockopt(fd,SOL_SOCKET,SO_ERROR,(char*)&error,&n)==0 && !error) result=0;
                    }
                }
                mode=0;
                if (result==0 && ioctlsocket(fd,FIONBIO,&mode)==0) {
                    local=!proxy.type && ((ai->ai_family==AF_INET && (ntohl(((sockaddr_in*)ai->ai_addr)->sin_addr.s_addr)>>24)==127) ||
                        (ai->ai_family==AF_INET6 && IN6_IS_ADDR_LOOPBACK(&((sockaddr_in6*)ai->ai_addr)->sin6_addr)));
                    break;
                }
            }
            closesocket(fd); fd=INVALID_SOCKET;
        }
        FreeAddrInfoW(addresses);
        if (fd==INVALID_SOCKET) return false;
        if (setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,(char*)&timeout,sizeof(timeout)) ||
            setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,(char*)&timeout,sizeof(timeout))) return false;
        if (proxy.type==1) return http(name+":"+std::to_string(port),proxy);
        if (proxy.type==2) return socks(name,port,proxy);
        return true;
    }

    bool tls(wstring host) {
        if (offset!=plain.size() || hasCredential) return false;
        SCHANNEL_CRED options{};
        options.dwVersion=SCHANNEL_CRED_VERSION;
        options.dwFlags=SCH_CRED_NO_DEFAULT_CREDS|SCH_CRED_AUTO_CRED_VALIDATION|SCH_USE_STRONG_CRYPTO;
        TimeStamp expiry{};
        if (AcquireCredentialsHandleW(nullptr,const_cast<wchar_t*>(UNISP_NAME_W),SECPKG_CRED_OUTBOUND,
            nullptr,&options,nullptr,nullptr,&credential,&expiry)!=SEC_E_OK) return false;
        hasCredential=true;
        const ULONG flags=ISC_REQ_STREAM|ISC_REQ_ALLOCATE_MEMORY|ISC_REQ_CONFIDENTIALITY|ISC_REQ_REPLAY_DETECT|ISC_REQ_SEQUENCE_DETECT;
        for (int pass=0; pass<1024; ++pass) {
            bool first=!hasContext;
            if (!first && incoming.empty() && !append(incoming)) return false;
            SecBuffer b[2]={{ULONG(incoming.size()),SECBUFFER_TOKEN,incoming.data()}};
            SecBufferDesc input{SECBUFFER_VERSION,2,b};
            SecBuffer out{0,SECBUFFER_TOKEN,nullptr};
            SecBufferDesc output{SECBUFFER_VERSION,1,&out};
            ULONG actual=0;
            SECURITY_STATUS status=InitializeSecurityContextW(&credential,first?nullptr:&context,
                host.data(),flags,0,SECURITY_NATIVE_DREP,first?nullptr:&input,0,&context,&output,&actual,&expiry);
            if (status==SEC_E_OK || status==SEC_I_CONTINUE_NEEDED) hasContext=true;
            const bool sent=!out.pvBuffer || !out.cbBuffer || transmit(out.pvBuffer,out.cbBuffer);
            if (out.pvBuffer) FreeContextBuffer(out.pvBuffer);
            if (!sent) return false;
            if (status==SEC_E_INCOMPLETE_MESSAGE) {
                if (incoming.size()>1024*1024 || !append(incoming)) return false;
                continue;
            }
            if (status!=SEC_E_OK && status!=SEC_I_CONTINUE_NEEDED) return false;
            const size_t keep=b[1].BufferType==SECBUFFER_EXTRA?b[1].cbBuffer:0;
            if (keep>incoming.size()) return false;
            incoming.erase(0,incoming.size()-keep);
            if (status==SEC_E_OK) {
                if (QueryContextAttributesW(&context,SECPKG_ATTR_STREAM_SIZES,&sizes)!=SEC_E_OK || !sizes.cbMaximumMessage) return false;
                encrypted=true;
                return true;
            }
        }
        return false;
    }
    bool sendLine(const string& text) {
        if (!valid(text) || text.size()>16384) return false;
        if (!encrypted) return transmit(text.data(),text.size()) && transmit("\r\n",2);
        string line=text+"\r\n";
        size_t pos=0;
        bool ok=true;
        while (pos<line.size()) {
            ULONG n=ULONG(std::min<size_t>(line.size()-pos,sizes.cbMaximumMessage));
            string block(sizes.cbHeader+n+sizes.cbTrailer,0);
            auto body=block.data()+sizes.cbHeader;
            std::memcpy(body,line.data()+pos,n);
            SecBuffer buffers[4]={{sizes.cbHeader,SECBUFFER_STREAM_HEADER,block.data()},
                {n,SECBUFFER_DATA,body},{sizes.cbTrailer,SECBUFFER_STREAM_TRAILER,body+n}};
            SecBufferDesc desc{SECBUFFER_VERSION,4,buffers};
            if (EncryptMessage(&context,0,&desc,0)!=SEC_E_OK) ok=false;
            for (int i=0; ok && i<3; ++i) ok=transmit(buffers[i].pvBuffer,buffers[i].cbBuffer);
            SecureZeroMemory(block.data(),block.size());
            if (!ok) break;
            pos+=n;
        }
        SecureZeroMemory(line.data(),line.size());
        return ok;
    }
    bool line(string& row) {
        if (offset>32768 || offset==plain.size()) { plain.erase(0,offset); offset=0; }
        size_t start=offset;
        for (;;) {
            auto end=plain.find('\n',start);
            if (end!=string::npos) {
                row.assign(plain,offset,end-offset);
                if (!row.empty() && row.back()=='\r') row.pop_back();
                offset=end+1;
                return true;
            }
            start=plain.size();
            if (start-offset>4*1024*1024 || !more()) return false;
        }
    }
};
} // namespace ycpop::transport
