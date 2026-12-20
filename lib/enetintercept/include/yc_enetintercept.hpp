#pragma once
#include <vector>
#include <string>
namespace ycnetdata {
using Bytes = std::vector<unsigned char>;
struct Address {
    int family = 2, port = 0;
    unsigned char ip[4]{};
    bool setFamily(int f) {
        if (f < 0 || f > 65535) return false;
        family = f;
        return true;
    }
    bool set(int a,int b,int c,int d,int p);
    template<class A,class B,class C,class D,class P>
    bool get(A& a,B& b,C& c,D& d,P& p) const {
        if (family != 2) return false;
        a=ip[0]; b=ip[1]; c=ip[2]; d=ip[3]; p=port;
        return true;
    }
};
struct Data {
    Bytes bytes;
    bool allocate(int n);
    bool assign(const Bytes& data);
    bool fromText(const wchar_t* s);
    std::wstring text() const;
    template<class T> bool read(int i,T& out) const {
        if (i < 0 || size_t(i) >= bytes.size()) return false;
        out = bytes[i];
        return true;
    }
};
}

namespace ycnetdata {
struct Caller {
    std::wstring name;
    int pid,tid;
    Caller();
};
struct Provider {};
int providerVersion();
}
