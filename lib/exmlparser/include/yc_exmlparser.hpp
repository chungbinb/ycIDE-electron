#pragma once
#include <memory>
#include <string>
#include <vector>
#include <type_traits>
namespace ycxml {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
struct Status {
    bool* b=nullptr;int* i=nullptr;
    Status(std::nullptr_t=nullptr){}
    Status(bool* p):b(p){}
    Status(int* p):i(p){}
    void set(bool ok)const{if(b)*b=ok;if(i)*i=ok;}
};
template<class T> Status status(T& b){return &b;}
inline Status status(std::nullptr_t){return {};}
struct Node;
struct Tree {
    std::shared_ptr<Node> root;
    bool create(const wchar_t*);
    bool load(const wchar_t*);
    bool load(const Bytes&);
    template<class T> bool load(const T& t){
        if constexpr(std::is_convertible_v<T,const wchar_t*>)return load((const wchar_t*)t);
        return false;
    }
    void reset(){root.reset();}
    bool save(const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*);
    Bytes data(const wchar_t*,const wchar_t*,const wchar_t*,Status);
    Text get(int,const wchar_t*,const wchar_t*,Status);
    template<class T> bool output(T& dest,int k,const wchar_t* path=L"",const wchar_t* name=L""){
        bool ok=false;auto t=get(k,path,name,&ok);if(ok)dest=t.c_str();return ok;
    }
    bool size(const wchar_t* path,int& n){bool ok=false;n=count(path,false,&ok);return ok;}
    int count(const wchar_t*,bool,Status);
    std::vector<Text> list(const wchar_t*,int,Status);
    Bytes bytes(const wchar_t*,Status);
    bool binary(const wchar_t* path,Bytes& b){bool ok=false;auto tmp=bytes(path,&ok);if(ok)b.swap(tmp);return ok;}
    bool putBinary(const wchar_t*,const Bytes&);
    bool insert(const wchar_t*,const wchar_t*,const wchar_t*,bool);
    bool attr(const wchar_t*,const wchar_t*,const wchar_t*,int);
    bool remove(const wchar_t*,bool);
    bool rename(const wchar_t*,const wchar_t*);
    bool set(const wchar_t*,const wchar_t*,bool,bool);
    static bool match(const wchar_t*,const wchar_t*);
};
}
