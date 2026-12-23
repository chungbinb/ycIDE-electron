#pragma once
#include <memory>
#include <string>
#include <type_traits>
#include <initializer_list>
namespace yceexcel2000 {
struct Arg{
    int type=0;int n=0;double d=0;std::wstring t;
    Arg(){} Arg(int v):type(1),n(v){} Arg(double v):type(2),d(v){} Arg(bool v):type(3),n(v){}
    Arg(const wchar_t* s):type(4),t(s?s:L""){}
};
template<class T>Arg arg(const T& v){if constexpr(std::is_convertible_v<T,const wchar_t*>)return Arg((const wchar_t*)v);else return Arg(int(v));}
struct State;
struct Office {
    std::shared_ptr<State> p;
    Office();
    void attach(void*);
    bool create();
    void release();
    intptr_t object(int);
    int sheetIndex() const;
    void selectSheet(int);
    std::wstring cellAddress(bool) const;
    void cellAddress(bool,const std::wstring&);
    std::wstring content() const;
    void content(const std::wstring&);
    bool bind(Office&,int);
    bool visible(int=-1);
    bool run(int,std::initializer_list<Arg>);
};
Office& instance(const wchar_t*);
inline Office& instance(Office& v){return v;}
}
