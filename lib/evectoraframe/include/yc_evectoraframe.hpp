#pragma once
#include <memory>
#include <string>
#include <vector>
#include <map>
#include <type_traits>
namespace ycvector {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
struct Key {
    Text name;
    int id=0;
    template<class T> Key(const T& v){
        if constexpr(std::is_convertible_v<T,const wchar_t*>)name=(const wchar_t*)v;
        else id=int(v);
    }
};
struct Element;
struct Object {
    std::shared_ptr<Element> p;
    Object();
    explicit Object(std::shared_ptr<Element> e):p(std::move(e)){}
    int get(int) const;
    double angle() const;
    Text text(int) const;
    bool number(int,double,bool=true);
    bool rename(const wchar_t*,int=0);
    bool valid() const;
    void play(bool);
    bool jump(int);
    Object at(int) const;
    void font(const wchar_t*,int,int);
    void focus();
    Object member(int,int,int) const;
    bool assign(int,int,Object,int);
    Bytes sound() const;
    void audio(const Bytes&,int,int,int);
    void listen(int);
};
struct Movie {
    Object root;
    std::map<int,Object> definitions;
    void* window=nullptr;
    int width=1,height=1;
    Movie();
    bool load(const Bytes&);
    Object lookup(Key,int) const;
    int clone(Key,int,int,int);
    bool erase(Key,int,int,int);
    bool order(Key,int,int,int);
    void draw(void*);
};
Movie& movie(void*);
inline Movie& movie(Movie& m){return m;}
Text convert(const Bytes&,Bytes&);
}
