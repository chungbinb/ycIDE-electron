#include "../include/yc_commobj.hpp"
#include <windows.h>
#include <cstdio>
#include <map>
namespace ycfast {
// 按原接口用 GBK 字节位置取子串，负数从末尾倒数。
Buffer encode(const wchar_t* s) {
    if (!s || !*s) return {};
    int len=int(wcslen(s));
    Buffer b(WideCharToMultiByte(936,0,s,len,nullptr,0,nullptr,nullptr),0);
    WideCharToMultiByte(936,0,s,len,b.data(),int(b.size()),nullptr,nullptr);
    return b;
}
std::wstring decode(const Buffer& b) {
    std::wstring s(b.size(),0);
    s.resize(MultiByteToWideChar(936,0,b.data(),int(b.size()),s.data(),int(s.size())));
    return s;
}
Buffer width(const Buffer& b,bool full) {
    auto s=decode(b);
    for (auto& c:s) {
        if (full && c>=33 && c<=126) c+=0xfee0;
        else if (full && c==32) c=0x3000;
        else if (!full && c>=0xff01 && c<=0xff5e) c-=0xfee0;
        else if (!full && c==0x3000) c=32;
    }
    return encode(s.c_str());
}
static void fold(Buffer& b,bool upper) {
    for (size_t i=0;i<b.size();++i) {
        auto& c=b[i];
        if ((unsigned char)c>=0x81) { ++i; continue; }
        if (upper && c>='a' && c<='z') c-=32;
        if (!upper && c>='A' && c<='Z') c+=32;
    }
}
int Store::find(Buffer needle,int start,bool reverse,bool sensitive) const {
    if (needle.empty() || pos(start)>=data.size()) return -1;
    Buffer copy;
    if (!sensitive) { copy=data; fold(copy,false); fold(needle,false); }
    const auto& source=sensitive ? data : copy;
    auto p=reverse ? source.rfind(needle,pos(start)) : source.find(needle,pos(start));
    return p==Buffer::npos ? -1 : int(p+1);
}
int Store::substitute(const Buffer& from,const Buffer& to,int start,int maxCount,bool sensitive) {
    int count=0;
    while (maxCount<0 || count<maxCount) {
        int i=find(from,start,false,sensitive);
        if (i<0) break;
        if (!replace(i,int(from.size()),to)) break;
        start=i+int(to.size());
        ++count;
    }
    return count;
}
bool Store::changeCase(int start,int count,bool upper) {
    auto s=part(start,count);
    fold(s,upper);
    return replace(start,count,s);
}
bool Store::trim(int mode) {
    auto text=decode(data);
    const wchar_t* blanks=L" \t\u3000";
    if (mode&1) text.erase(0,text.find_first_not_of(blanks));
    if (mode&2) text.erase(text.find_last_not_of(blanks)+1);
    if (mode==4) text.erase(std::remove_if(text.begin(),text.end(),[](wchar_t c){
        return c==L' '||c==L'\t'||c==L'\u3000';
    }),text.end());
    data=encode(text.c_str());
    return true;
}
bool Store::reserve(size_t n) {
    if (n>size_t(maximum)) return false;
    if (n<=data.capacity()) return true;
    size_t capacity=std::min(size_t(maximum),std::max(size_t(minimum),n+increment));
    try { data.reserve(capacity); return true; } catch (...) { return false; }
}
bool Store::limits(int low,int high) {
    if (low==-1) low=minimum;
    if (high==-1) high=maximum;
    if (low<0 || high<low || size_t(high)<data.size()) return false;
    minimum=low;
    maximum=high;
    return true;
}
// Integer-only legacy programs receive a scoped token. Writes can only
// target the currently borrowed store, within the size requested by it.
struct Borrow { Store* owner; size_t count; };
static thread_local std::map<int,Borrow> borrowed;
void Store::closeLegacy(){
    for(auto it=borrowed.begin();it!=borrowed.end();){
        if(it->second.owner==this)it=borrowed.erase(it);else ++it;
    }
}
int Store::legacyBuffer(int count){
    if(!buffer(count))return 0;
    static thread_local unsigned serial=0;
    do{serial=serial%2147483647+1;}while(borrowed.count(int(serial)));
    borrowed.emplace(int(serial),Borrow{this,count==-1?data.size():size_t(count)});
    return int(serial);
}
bool Store::writeLegacy(int id,const Buffer& input){
    auto it=borrowed.find(id);
    if(it==borrowed.end()||input.size()>it->second.count)return false;
    auto& data=it->second.owner->data;
    if(input.size()>data.size())return false;
    std::copy(input.begin(),input.end(),data.begin());
    return true;
}
long long Store::buffer(int size) {
    closeLegacy();
    if (size==-1) size=int(data.size());
    if (size<=0 || !reserve(size)) return 0;
    if (size_t(size)>data.size()) data.resize(size,0);
    return reinterpret_cast<long long>(data.data());
}
bool Store::release(int length) {
    closeLegacy();
    if (length<0 || size_t(length)>data.size()) return false;
    data.resize(length);
    return true;
}
template<class T,class Convert>
static std::vector<T> split(const Buffer& data,const Buffer& sep,int limit,Convert convert) {
    std::vector<T> result;
    size_t start=0;
    while (limit<0 || int(result.size())<limit) {
        auto end=sep.empty() || int(result.size())+1==limit ? Buffer::npos : data.find(sep,start);
        result.push_back(convert(data.substr(start,end-start)));
        if (end==Buffer::npos) break;
        start=end+sep.size();
    }
    return result;
}
std::vector<std::wstring> Store::splitText(const wchar_t* sep,int limit) const {
    return split<std::wstring>(data,encode(sep),limit,decode);
}
std::vector<Bytes> Store::splitBytes(const Buffer& sep,int limit) const {
    return split<Bytes>(data,sep,limit,[](const Buffer& b){return Bytes(b.begin(),b.end());});
}
bool Store::file(const wchar_t* path,bool write) {
    if (!path || !*path) return false;
    FILE* f=_wfopen(path,write ? L"wb" : L"rb");
    if (!f) return false;
    if (write) {
        bool ok=fwrite(data.data(),1,data.size(),f)==data.size();
        return fclose(f)==0 && ok;
    }
    Buffer next;
    char chunk[8192];
    try {
        while (auto n=fread(chunk,1,sizeof(chunk),f)) {
            if (next.size()+n>size_t(maximum)) { fclose(f); return false; }
            next.append(chunk,n);
        }
    }
    catch (...) { fclose(f); return false; }
    bool ok=!ferror(f);
    if (fclose(f) || !ok) return false;
    data.swap(next);
    return true;
}
}
