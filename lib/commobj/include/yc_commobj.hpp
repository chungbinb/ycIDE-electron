#pragma once
#include <string>
#include <vector>
#include <type_traits>
#include <algorithm>
namespace ycfast {
using Bytes=std::vector<unsigned char>;
using Buffer=std::string;
Buffer encode(const wchar_t*);
std::wstring decode(const Buffer&);
Buffer width(const Buffer&,bool);
inline Buffer binary(const Bytes& b) { return Buffer(b.begin(),b.end()); }
inline Buffer binary(const wchar_t* s) { return encode(s); }
inline Buffer binary(const std::wstring& s) { return encode(s.c_str()); }
template<class T,std::enable_if_t<std::is_arithmetic_v<T>,int> = 0>
Buffer binary(T v) { return Buffer(reinterpret_cast<const char*>(&v),sizeof(v)); }
inline Buffer text(const Bytes& b) { return binary(b); }
inline Buffer text(const wchar_t* s) { return encode(s); }
inline Buffer text(const std::wstring& s) { return encode(s.c_str()); }
inline Buffer text(bool v) { return encode(v ? L"真" : L"假"); }
template<class T,std::enable_if_t<std::is_arithmetic_v<T>,int> = 0>
Buffer text(T v) {
    auto s=std::to_string(v);
    if constexpr (std::is_floating_point_v<T>) {
        if (s.find('.')!=Buffer::npos) {
            while (s.back()=='0') s.pop_back();
            if (s.back()=='.') s.pop_back();
        }
    }
    return s;
}
struct Store {
    Buffer data;
    int minimum=10240, maximum=2147483647, increment=10240;
    bool limits(int low,int high);
    bool growth(int n) {
        if (n<0) return false;
        increment=n;
        return true;
    }
    long long buffer(int size);
    int legacyBuffer(int size);
    static bool writeLegacy(int id,const Buffer& input);
    void closeLegacy();
    ~Store(){closeLegacy();}
    bool release(int length);
    bool finishText() {
        closeLegacy();
        auto end=data.find(char(0));
        if (end!=Buffer::npos) data.resize(end);
        return true;
    }
    std::vector<std::wstring> splitText(const wchar_t*,int) const;
    std::vector<Bytes> splitBytes(const Buffer&,int) const;
    bool assign(const Buffer& s) { return replace(1,-1,s); }
    bool append(const Buffer& s) { return data.size()<2147483647 && replace(int(data.size()+1),0,s); }
    size_t pos(long long i) const { return i<0 ? data.size()+i : i ? size_t(i-1) : Buffer::npos; }
    Buffer part(int start,int count) const {
        auto p=pos(start);
        return p<data.size() ? data.substr(p,count) : Buffer();
    }
    Bytes bytes(int start,int count) const {
        auto s=part(start,count);
        return Bytes(s.begin(),s.end());
    }
    int at(int i) const { return pos(i)<data.size() ? (unsigned char)data[pos(i)] : 0; }
    bool replace(int start,int count,const Buffer& s) {
        if (pos(start)>data.size()) return false;
        size_t removed=std::min(size_t(count),data.size()-pos(start));
        if (!reserve(data.size()-removed+s.size())) return false;
        data.replace(pos(start),count,s);
        return true;
    }
    int find(Buffer needle,int start,bool reverse,bool sensitive) const;
    int substitute(const Buffer&,const Buffer&,int,int,bool);
    bool changeCase(int,int,bool);
    bool trim(int);
    bool file(const wchar_t*,bool);
    bool reserve(size_t n);
};
}
