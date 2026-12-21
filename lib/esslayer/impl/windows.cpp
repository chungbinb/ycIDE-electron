#include "../include/yc_esslayer.hpp"
#define SECURITY_WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <security.h>
#include <schannel.h>
#include <wincrypt.h>
#include <ncrypt.h>
#include <thread>
#include <map>
#include <mutex>
#include <atomic>
#include <condition_variable>
#include <algorithm>
#include <fstream>
#include <filesystem>
namespace yctls {
Bytes binary(const wchar_t* text){
    int n=WideCharToMultiByte(CP_UTF8,0,text,-1,nullptr,0,nullptr,nullptr);
    Bytes b(n);if(n){WideCharToMultiByte(CP_UTF8,0,text,-1,(char*)b.data(),n,nullptr,nullptr);b.pop_back();}return b;
}
struct Credential {
    PCCERT_CONTEXT cert=nullptr;
    CredHandle handle{};
    Text name;
    bool server=false,valid=false;
    ~Credential(){
        if(valid)FreeCredentialsHandle(&handle);
        if(cert)CertFreeCertificateContext(cert);
    }
    bool load(const wchar_t* file,const wchar_t* arg,bool incoming){
        server=incoming;
        std::ifstream input(std::filesystem::path(file),std::ios::binary|std::ios::ate);
        if(!input||input.tellg()<1||input.tellg()>16777216)return false;
        Bytes b(size_t(input.tellg()));input.seekg(0);if(!input.read((char*)b.data(),b.size()))return false;
        cert=CertCreateCertificateContext(X509_ASN_ENCODING,b.data(),DWORD(b.size()));
        if(!cert||!*arg)return false;
        if(server){
            CRYPT_KEY_PROV_INFO info{};
            info.pwszContainerName=(wchar_t*)arg;
            info.pwszProvName=(wchar_t*)MS_KEY_STORAGE_PROVIDER;
            info.dwKeySpec=0;
            if(!CertSetCertificateContextProperty(cert,CERT_KEY_PROV_INFO_PROP_ID,0,&info))return false;
            HCRYPTPROV_OR_NCRYPT_KEY_HANDLE key{};DWORD spec=0;BOOL release=FALSE;
            if(!CryptAcquireCertificatePrivateKey(cert,CRYPT_ACQUIRE_ONLY_NCRYPT_KEY_FLAG|CRYPT_ACQUIRE_SILENT_FLAG|
                CRYPT_ACQUIRE_COMPARE_KEY_FLAG,nullptr,&key,&spec,&release))return false;
            if(release)NCryptFreeObject(key);
        }else{
            name=arg;
            wchar_t dns[512]{};
            if(!CertGetNameStringW(cert,CERT_NAME_DNS_TYPE,0,nullptr,dns,512)||_wcsicmp(dns,arg))return false;
        }
        return cert&&CertVerifyTimeValidity(nullptr,cert->pCertInfo)==0;
    }
    bool acquire(int mode){
        if(!cert||(mode!=0&&mode!=1))return false;
        if(valid)FreeCredentialsHandle(&handle);
        SCHANNEL_CRED c{};c.dwVersion=SCHANNEL_CRED_VERSION;
        c.dwFlags=SCH_USE_STRONG_CRYPTO;
        if(server){
            c.cCreds=1;c.paCred=&cert;c.dwFlags|=SCH_CRED_NO_SYSTEM_MAPPER;
        }else c.dwFlags|=SCH_CRED_MANUAL_CRED_VALIDATION|SCH_CRED_NO_DEFAULT_CREDS;
        c.grbitEnabledProtocols=server?SP_PROT_TLS1_2_SERVER:SP_PROT_TLS1_2_CLIENT;
        if(!mode)c.grbitEnabledProtocols|=server?SP_PROT_TLS1_3_SERVER:SP_PROT_TLS1_3_CLIENT;
        TimeStamp expires;
        auto rc=AcquireCredentialsHandleW(nullptr,(wchar_t*)UNISP_NAME_W,server?SECPKG_CRED_INBOUND:SECPKG_CRED_OUTBOUND,
            nullptr,&c,nullptr,nullptr,&handle,&expires);valid=rc==SEC_E_OK;
        return valid;
    }
};
struct Link {
    SOCKET fd;
    Text address;
    CtxtHandle ctx{};
    SecPkgContext_StreamSizes sizes{};
    std::mutex writer;
    Bytes encrypted;
    bool active=false;
    std::atomic<bool> ready{false};
    explicit Link(SOCKET s):fd(s){
        DWORD ms=12000;setsockopt(s,SOL_SOCKET,SO_RCVTIMEO,(char*)&ms,sizeof ms);
        setsockopt(s,SOL_SOCKET,SO_SNDTIMEO,(char*)&ms,sizeof ms);
    }
    ~Link(){if(active)DeleteSecurityContext(&ctx);closesocket(fd);}
    void close(){ready=false;shutdown(fd,SD_BOTH);}
    bool push(const void* data,size_t n){
        auto src=(const char*)data;
        while(n){int sent=::send(fd,src,int(n),0);if(sent<=0)return false;n-=sent;src+=sent;}
        return true;
    }
    bool pull(){
        char data[16384];int n=recv(fd,data,sizeof data,0);if(n<=0||encrypted.size()>1048576)return false;
        encrypted.insert(encrypted.end(),data,data+n);return true;
    }
    void consume(size_t extra){
        if(extra<=encrypted.size())encrypted.erase(encrypted.begin(),encrypted.end()-extra);
    }
    bool handshake(Credential& cred){
        bool incoming=cred.server,need=incoming,complete=false;
        for(int step=0;step<256;step++){
            if(need&&!pull())return false;
            SecBuffer in[2]={{ULONG(encrypted.size()),SECBUFFER_TOKEN,encrypted.data()},{0,SECBUFFER_EMPTY,nullptr}};
            SecBuffer out{0,SECBUFFER_TOKEN,nullptr};
            SecBufferDesc src{SECBUFFER_VERSION,2,in},dst{SECBUFFER_VERSION,1,&out};
            ULONG attr=0;TimeStamp expires;
            auto prev=active?&ctx:nullptr;
            SECURITY_STATUS status=incoming?
                AcceptSecurityContext(&cred.handle,prev,&src,ASC_REQ_STREAM|ASC_REQ_ALLOCATE_MEMORY|ASC_REQ_CONFIDENTIALITY|ASC_REQ_REPLAY_DETECT|ASC_REQ_SEQUENCE_DETECT,
                    SECURITY_NATIVE_DREP,&ctx,&dst,&attr,&expires):
                InitializeSecurityContextW(&cred.handle,prev,cred.name.data(),ISC_REQ_STREAM|ISC_REQ_ALLOCATE_MEMORY|ISC_REQ_CONFIDENTIALITY|ISC_REQ_REPLAY_DETECT|ISC_REQ_SEQUENCE_DETECT,
                    0,SECURITY_NATIVE_DREP,active?&src:nullptr,0,&ctx,&dst,&attr,&expires);
            if(status==SEC_E_OK||status==SEC_I_CONTINUE_NEEDED)active=true;
            bool sent=!out.cbBuffer||push(out.pvBuffer,out.cbBuffer);
            if(out.pvBuffer)FreeContextBuffer(out.pvBuffer);
            if(!sent)return false;
            if(status==SEC_E_INCOMPLETE_MESSAGE){need=true;continue;}
            consume(in[1].BufferType==SECBUFFER_EXTRA?in[1].cbBuffer:0);
            if(status==SEC_E_OK){complete=true;break;}
            if(status!=SEC_I_CONTINUE_NEEDED||step==255)return false;
            need=encrypted.empty();
        }
        if(!complete)return false;
        if(!incoming){
            PCCERT_CONTEXT peer=nullptr;
            if(QueryContextAttributesW(&ctx,SECPKG_ATTR_REMOTE_CERT_CONTEXT,&peer)!=SEC_E_OK||!peer)return false;
            bool match=peer->cbCertEncoded==cred.cert->cbCertEncoded&&
                !memcmp(peer->pbCertEncoded,cred.cert->pbCertEncoded,peer->cbCertEncoded)&&!CertVerifyTimeValidity(nullptr,peer->pCertInfo);
            CertFreeCertificateContext(peer);if(!match)return false;
        }
        DWORD timeout=0;setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,(char*)&timeout,sizeof timeout);
        ready=QueryContextAttributesW(&ctx,SECPKG_ATTR_STREAM_SIZES,&sizes)==SEC_E_OK&&sizes.cbMaximumMessage>0;
        return ready;
    }
    bool write(const Bytes& data){
        std::lock_guard<std::mutex> lock(writer);
        if(!ready||data.size()>16777216)return false;
        DWORD len=htonl(DWORD(data.size()));Bytes frame(4);memcpy(frame.data(),&len,4);frame.insert(frame.end(),data.begin(),data.end());
        for(size_t offset=0;offset<frame.size();){
            ULONG n=ULONG(std::min<size_t>(frame.size()-offset,sizes.cbMaximumMessage));
            Bytes b(sizes.cbHeader+n+sizes.cbTrailer);auto start=b.data()+sizes.cbHeader;
            memcpy(start,frame.data()+offset,n);
            SecBuffer parts[4]={{sizes.cbHeader,SECBUFFER_STREAM_HEADER,b.data()},{n,SECBUFFER_DATA,start},
                {sizes.cbTrailer,SECBUFFER_STREAM_TRAILER,start+n},{0,SECBUFFER_EMPTY,nullptr}};
            SecBufferDesc desc{SECBUFFER_VERSION,4,parts};
            if(EncryptMessage(&ctx,0,&desc,0)!=SEC_E_OK){close();return false;}
            for(int j=0;j<3;j++)if(!push(parts[j].pvBuffer,parts[j].cbBuffer)){close();return false;}
            offset+=n;
        }
        return true;
    }
    bool next(Bytes& data){
        while(ready){
            if(encrypted.empty()&&!pull())return false;
            SecBuffer parts[4]={{ULONG(encrypted.size()),SECBUFFER_DATA,encrypted.data()}};
            SecBufferDesc desc{SECBUFFER_VERSION,4,parts};
            auto status=DecryptMessage(&ctx,&desc,0,nullptr);
            if(status==SEC_E_INCOMPLETE_MESSAGE){if(!pull())return false;continue;}
            if(status!=SEC_E_OK)return false;
            size_t extra=0;
            for(auto& part:parts){
                if(part.BufferType==SECBUFFER_EXTRA)extra=part.cbBuffer;
                if(part.BufferType==SECBUFFER_DATA&&part.cbBuffer){
                    auto b=(unsigned char*)part.pvBuffer;data.insert(data.end(),b,b+part.cbBuffer);
                }
            }
            consume(extra);return true;
        }
        return false;
    }
};
#include "endpoint.inc"
}
