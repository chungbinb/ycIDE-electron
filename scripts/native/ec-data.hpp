#pragma once
#include <wincrypt.h>
#include <bcrypt.h>
#include <immintrin.h>

namespace yc_ec_data {
// The Windows providers own the states and keys. Their native handles never
// cross the legacy module's 32-bit integer ABI.
struct Digest {
    BCRYPT_ALG_HANDLE provider=nullptr;
    BCRYPT_HASH_HANDLE hash=nullptr;
    ~Digest(){
        if(hash)BCryptDestroyHash(hash);
        if(provider)BCryptCloseAlgorithmProvider(provider,0);
    }
    bool start(LPCWSTR alg,const Bytes* key=nullptr){
        if(BCryptOpenAlgorithmProvider(&provider,alg,nullptr,key?BCRYPT_ALG_HANDLE_HMAC_FLAG:0)<0)return false;
        return BCryptCreateHash(provider,&hash,nullptr,0,key?const_cast<PUCHAR>(key->data()):nullptr,
            key?ULONG(key->size()):0,0)>=0;
    }
    bool add(const Bytes& bytes){
        return bytes.empty()||BCryptHashData(hash,const_cast<PUCHAR>(bytes.data()),ULONG(bytes.size()),0)>=0;
    }
    Text finish(bool upper=false){
        DWORD len=0,n=0;
        if(BCryptGetProperty(hash,BCRYPT_HASH_LENGTH,(PUCHAR)&len,sizeof len,&n,0)<0||!len||len>64)return {};
        BYTE output[64];
        if(BCryptFinishHash(hash,output,len,0)<0)return {};
        const auto digits=upper?L"0123456789ABCDEF":L"0123456789abcdef";
        Text result;
        for(DWORD i=0;i<len;++i){
            result+=digits[output[i]>>4];
            result+=digits[output[i]&15];
        }
        return result;
    }
};
inline Text digest(const Bytes& input,const Bytes& key,int kind){
    Digest d;
    if(kind==1){if(!d.start(BCRYPT_MD5_ALGORITHM,&key))return {};}
    else if(kind==256||kind==512){
        if(!d.start(kind==256?BCRYPT_SHA256_ALGORITHM:BCRYPT_SHA512_ALGORITHM))return {};
    }else return {};
    return d.add(input)?d.finish():Text{};
}
struct FileHash:Digest {
    HANDLE file=INVALID_HANDLE_VALUE;
    LONGLONG length=0,read=0;
    ~FileHash(){if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);}
};
// The EC loop invokes a typed project callback between chunks. Keep each
// invocation independent, including when a callback hashes another file.
inline thread_local std::map<int,std::unique_ptr<FileHash>> files;
inline int begin(const Text& path){
    if(files.size()>=32||path.empty())return 0;
    auto d=std::make_unique<FileHash>();
    d->file=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_SEQUENTIAL_SCAN,nullptr);
    LARGE_INTEGER size{};
    if(d->file==INVALID_HANDLE_VALUE||GetFileType(d->file)!=FILE_TYPE_DISK||!GetFileSizeEx(d->file,&size)||
       size.QuadPart<0||!d->start(BCRYPT_MD5_ALGORITHM))return 0;
    d->length=size.QuadPart;
    int id=1;while(files.count(id))++id;
    files.emplace(id,std::move(d));
    return id;
}
inline int next(int id){
    auto it=files.find(id);
    if(it==files.end())return -1;
    auto& d=*it->second;
    if(d.read==d.length)return 100;
    Bytes buffer(size_t(std::min<LONGLONG>(d.length-d.read,8*1024*1024)));
    DWORD n=0;
    if(!ReadFile(d.file,buffer.data(),DWORD(buffer.size()),&n,nullptr)||!n){
        files.erase(it);return -1;
    }
    buffer.resize(n);
    if(!d.add(buffer)){files.erase(it);return -1;}
    d.read+=n;
    return d.read==d.length?100:std::min(99,int(100.0*d.read/d.length));
}
inline Text finish(int id){
    auto it=files.find(id);
    if(it==files.end())return {};
    auto d=std::move(it->second);files.erase(it);
    return d->read==d->length?d->finish(true):Text{};
}
struct Cipher {
    HCRYPTPROV provider=0;
    HCRYPTKEY key=0;
    ~Cipher(){
        if(key)CryptDestroyKey(key);
        if(provider)CryptReleaseContext(provider,0);
    }
};
// Match the original provider, key import and mode. The public EC routine
// handles algorithm selection, default IV, and key lengths.
inline Bytes transform(Bytes data,const Bytes& secret,ALG_ID alg,const Bytes& iv,DWORD pad,DWORD mode,bool encrypt){
    bool stream=alg==CALG_RC2||alg==CALG_RC4;
    bool aes=alg==CALG_AES_128||alg==CALG_AES_192||alg==CALG_AES_256;
    if((!stream&&!aes&&alg!=CALG_DES&&alg!=CALG_3DES)||secret.empty()||secret.size()>256||
        data.size()>INT_MAX-32)return {};
    Cipher c;
    if(!CryptAcquireContextW(&c.provider,nullptr,nullptr,aes?PROV_RSA_AES:PROV_RSA_FULL,CRYPT_VERIFYCONTEXT))return {};
    struct {BLOBHEADER header;DWORD length;BYTE key[256];} blob{{PLAINTEXTKEYBLOB,CUR_BLOB_VERSION,0,alg},DWORD(secret.size()),{}};
    memcpy(blob.key,secret.data(),secret.size());
    BOOL ok=CryptImportKey(c.provider,(BYTE*)&blob,DWORD(sizeof(BLOBHEADER)+sizeof(DWORD)+secret.size()),0,0,&c.key);
    SecureZeroMemory(&blob,sizeof blob);
    if(!ok)return {};
    const size_t block=aes?16:8;
    if(!stream){
        if(mode<CRYPT_MODE_CBC||mode>CRYPT_MODE_CTS||iv.size()<block||
           !CryptSetKeyParam(c.key,KP_MODE,(BYTE*)&mode,0)||!CryptSetKeyParam(c.key,KP_IV,iv.data(),0))return {};
        if(encrypt&&pad!=1){
            const BYTE n=BYTE(block-data.size()%block);
            size_t end=data.size();
            if(pad==2||pad==3||pad==4)data.resize(end+n,0);
            else if(pad==5||pad==7)data.resize(end+n,n);
            else return {};
            if(pad==3||pad==4)data.back()=n;
            if(pad==4&&n>1&&BCryptGenRandom(nullptr,data.data()+end,n-1,BCRYPT_USE_SYSTEM_PREFERRED_RNG)<0)return {};
        }
        if(data.empty()||data.size()%block)return {};
    }
    DWORD size=DWORD(data.size());
    if(encrypt){
        data.resize(data.size()+32);
        if(!CryptEncrypt(c.key,0,stream,0,data.data(),&size,DWORD(data.size())))return {};
    }else if(data.empty()||!CryptDecrypt(c.key,0,stream,0,data.data(),&size))return {};
    data.resize(size);
    if(!stream&&!encrypt&&!data.empty()){
        if(pad==2){while(!data.empty()&&!data.back())data.pop_back();}
        else if(pad==3||pad==5||pad==7){
            BYTE n=data.back();
            if(!n||n>block||n>data.size())return {};
            for(size_t i=1;i<n;i++)if(data[size-1-i]!=(pad==3?0:n))return {};
            data.resize(size-n);
        }
    }
    return data;
}

__attribute__((target("rdrnd"))) inline bool randomWord(unsigned& value){return _rdrand32_step(&value)!=0;}
__attribute__((target("rdseed"))) inline bool seedWord(unsigned& value){return _rdseed32_step(&value)!=0;}
inline int random(int lo,int hi,bool seed){
    unsigned a=0,b=0,c=0,d=0,value=0;
    if(seed){
        if(__get_cpuid_max(0,nullptr)<7)return 0;
        __cpuid_count(7,0,a,b,c,d);
        if(!(b&bit_RDSEED))return 0;
        for(int i=0;i<16;i++)if(seedWord(value))return int(value);
        return 0;
    }
    if(!__get_cpuid(1,&a,&b,&c,&d)||!(c&bit_RDRND)||lo>hi)return 0;
    const uint64_t range=uint64_t(int64_t(hi)-lo+1);
    for(int i=0;i<10;i++)if(randomWord(value))return int(int64_t(lo)+int64_t(value%range));
    return 0;
}
}
