#pragma once
#include <wininet.h>
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <locale>
#include <sstream>

namespace yc_format {
// A format is data. Nothing here calls the C varargs formatter or
// reinterprets a number supplied by an application as an address.
struct Invalid {};
constexpr size_t limit=16*1024*1024;
constexpr int fieldLimit=1024*1024;
inline void check(bool ok){if(!ok)throw Invalid{};}
inline Text terminated(const Bytes& data){
    const auto n=data.size();
    check(n>=2&&n%2==0&&!data[n-1]&&!data[n-2]);
    return yc_ec::readWide(data);
}
struct Input {
    Frame& frame;
    int index=0;
    Array *array=nullptr;
    explicit Input(Frame& f,bool packed):frame(f){
        if(packed){
            check(f.args[1].tag==8);
            array=reinterpret_cast<Array*>(f.raw(1));
            check(array&&array->size>=0&&(!array->size||array->data));
        }else check(f.args[1].tag==1);
    }
    int next(){
        check(!array&&index<20&&!(frame.raw(1)&(1u<<index)));
        return 2+index++;
    }
    uint32_t word(){
        if(array){
            check(index<array->size);
            return uint32_t(static_cast<const int*>(array->data)[index++]);
        }
        int i=next();
        check(frame.args[i].tag==1||frame.args[i].tag==2);
        return uint32_t(frame.raw(i));
    }
    uint64_t number(bool large){
        if(!large)return word();
        if(array){
            uint64_t lo=word();
            return lo|(uint64_t(word())<<32);
        }
        int i=next(),tag=frame.args[i].tag;
        if(tag==6)return uint64_t(frame.number<long long>(frame.raw(i)));
        check(tag==1||tag==2);
        return uint64_t(int(frame.raw(i)));
    }
    double real(){
        if(array){
            auto bits=number(true);
            double d;
            memcpy(&d,&bits,sizeof(d));
            return d;
        }
        int i=next();
        check(frame.args[i].tag==7);
        return frame.number<double>(frame.raw(i));
    }
    Text string(bool wideInput){
        int i=next();
        if(frame.args[i].tag==3){
            Text value=wide((void*)frame.raw(i));
            value.resize(wcslen(value.c_str()));
            return value;
        }
        check(wideInput&&frame.args[i].tag==4);
        return terminated(bytes(frame.raw(i)));
    }
};

struct Field {
    bool left=false,plus=false,blank=false,alt=false,zero=false;
    int width=0,precision=-1;
    Text length;
    wchar_t code=0;
    static int dimension(const Text& fmt,size_t& pos,Input& input){
        if(pos<fmt.size()&&fmt[pos]==L'*'){
            ++pos;
            int n=int(input.word());
            check(n>=-fieldLimit&&n<=fieldLimit);
            return n;
        }
        int n=0;
        while(pos<fmt.size()&&fmt[pos]>=L'0'&&fmt[pos]<=L'9'){
            n=n*10+int(fmt[pos++]-L'0');
            check(n<=fieldLimit);
        }
        return n;
    }
    Field(const Text& fmt,size_t& pos,Input& input){
        while(pos<fmt.size()){
            auto c=fmt[pos];
            if(c==L'-')left=true;
            else if(c==L'+')plus=true;
            else if(c==L' ')blank=true;
            else if(c==L'#')alt=true;
            else if(c==L'0')zero=true;
            else break;
            ++pos;
        }
        width=dimension(fmt,pos,input);
        if(width<0){left=true;width=-width;}
        if(pos<fmt.size()&&fmt[pos]==L'.'){
            ++pos;
            precision=dimension(fmt,pos,input);
            if(precision<0)precision=-1;
        }
        for(const wchar_t* modifier:{L"I64",L"I32",L"ll",L"hh",L"l",L"h",L"w",L"L",L"j",L"z",L"t"}){
            auto n=wcslen(modifier);
            if(!fmt.compare(pos,n,modifier)){length=modifier;pos+=n;break;}
        }
        check(pos<fmt.size());
        code=fmt[pos++];
    }
    Text sign(bool negative)const{
        return negative?L"-":plus?L"+":blank?L" ":L"";
    }
    Text render(Input& input,bool isWide)const{
        Text prefix,value;
        bool padZero=zero&&!left;
        int size=-1;
        if(code&&wcschr(L"diuoxX",code)){
            check(length!=L"w"&&length!=L"L");
            bool large=length==L"ll"||length==L"I64"||length==L"j";
            int bits=large?64:length==L"hh"?8:length==L"h"?16:32;
            uint64_t mask=UINT64_MAX>>(64-bits);
            uint64_t n=input.number(large)&mask;
            if(code==L'd'||code==L'i'){
                bool negative=(n>>(bits-1))!=0;
                prefix=sign(negative);
                if(negative)n=(~n+1)&mask;
            }
            unsigned base=code==L'o'?8:code==L'x'||code==L'X'?16:10;
            if(alt&&base==16&&n)prefix=code==L'x'?L"0x":L"0X";
            auto digits=code==L'X'?L"0123456789ABCDEF":L"0123456789abcdef";
            if(n||precision!=0)do{value+=digits[n%base];n/=base;}while(n);
            std::reverse(value.begin(),value.end());
            if(precision>=0){
                padZero=false;
                if(int(value.size())<precision)value.insert(0,precision-value.size(),L'0');
            }
            if(alt&&base==8&&(value.empty()||value.front()!=L'0'))value.insert(0,1,L'0');
        }else if(code&&wcschr(L"fFeEgG",code)){
            check((length.empty()||length==L"l"||length==L"L")&&precision<=4096);
            double n=input.real();
            prefix=sign(std::signbit(n));
            std::wostringstream stream;
            stream.imbue(std::locale::classic());
            if(alt)stream<<std::showpoint;
            if(code==L'f'||code==L'F')stream<<std::fixed;
            if(code==L'e'||code==L'E')stream<<std::scientific;
            if(code>=L'A'&&code<=L'Z')stream<<std::uppercase;
            stream<<std::setprecision(precision<0?6:precision)<<std::fabs(n);
            check(!stream.fail());
            value=stream.str();
        }else if(code&&wcschr(L"cCsS",code)){
            check(length.empty()||length==L"l"||length==L"w"||length==L"h");
            bool wideInput=length.empty()?((code==L's'||code==L'c')==isWide):length!=L"h";
            padZero=false;
            bool character=code==L'c'||code==L'C';
            if(character){
                unsigned c=input.word();
                check(c<=(wideInput?65535u:127u));
                value=wchar_t(c);
            }else value=input.string(wideInput);
            check(value.size()<=limit);
            if(isWide){
                if(!character&&precision>=0&&size_t(precision)<value.size()){
                    value.resize(precision);
                    if(!value.empty()&&IS_HIGH_SURROGATE(value.back()))value.pop_back();
                }
            }else{
                // ANSI widths and precisions in the module count GBK bytes.
                int n=WideCharToMultiByte(936,0,value.data(),int(value.size()),nullptr,0,nullptr,nullptr);
                check(n||value.empty());
                std::string s(n,0);
                if(n)WideCharToMultiByte(936,0,value.data(),int(value.size()),s.data(),n,nullptr,nullptr);
                size=n;
                if(!character&&precision>=0&&n>precision){
                    size=0;
                    while(size<precision){
                        int step=IsDBCSLeadByteEx(936,BYTE(s[size]))?2:1;
                        if(size+step>precision)break;
                        size+=step;
                    }
                }
                value.resize(MultiByteToWideChar(936,0,s.data(),size,nullptr,0));
                if(size)MultiByteToWideChar(936,0,s.data(),size,value.data(),int(value.size()));
            }
        }else throw Invalid{}; // Includes %p, %n and all unrecognized specifiers.
        if(size<0)size=int(value.size());
        int padding=width-size-int(prefix.size());
        if(padding>0){
            if(left)value.append(padding,L' ');
            else if(padZero)value.insert(0,padding,L'0');
            else prefix.insert(0,padding,L' ');
        }
        return prefix+value;
    }
};
inline Word format(Frame& f,bool isWide,bool array){
    try{
        check(f.args[0].tag==(isWide?4:3));
        Text fmt=isWide?terminated(bytes(f.raw(0))):wide((void*)f.raw(0));
        fmt.resize(wcslen(fmt.c_str()));
        check(fmt.size()<=limit);
        Text result;
        Input input(f,array);
        for(size_t i=0;i<fmt.size();){
            if(fmt[i]!=L'%')result+=fmt[i++];
            else if(++i<fmt.size()&&fmt[i]==L'%'){result+=L'%';++i;}
            else{
                Field field(fmt,i,input);
                result+=field.render(input,isWide);
            }
            check(result.size()<=limit);
        }
        if(isWide)return f.bin(yc_ec::utf16(result));
        result.resize(wcslen(result.c_str()));
        return f.text(result);
    }catch(const Invalid&){
        auto empty=isWide?f.bin({}):f.text({});
        SetLastError(ERROR_INVALID_PARAMETER);
        return empty;
    }
}

// Query the local WinINet cache only. Never fetch or create a cache entry.
inline Text cachedPath(const Text& url){
    DWORD size=0;
    if(url.empty()||GetUrlCacheEntryInfoW(url.c_str(),nullptr,&size)||GetLastError()!=ERROR_INSUFFICIENT_BUFFER||
       size<sizeof(INTERNET_CACHE_ENTRY_INFOW)||size>limit)return {};
    Bytes storage(size);
    auto info=reinterpret_cast<INTERNET_CACHE_ENTRY_INFOW*>(storage.data());
    if(!GetUrlCacheEntryInfoW(url.c_str(),info,&size)||!info->lpszLocalFileName)return {};
    return info->lpszLocalFileName;
}
}
