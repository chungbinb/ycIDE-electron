#pragma once
#include <string>
#include <vector>
#include <functional>
#include <memory>
namespace ycdx{
struct Rect{int 左边=0,顶边=0,右边=0,底边=0;};
struct Color{int 红色值=0,绿色值=0,兰色值=0,透明值=0;};
using Text=std::wstring;
using Array=std::vector<long long>;
struct State;struct Value;
struct Object{
    std::shared_ptr<State> p;
    Object();
    Object(std::nullptr_t){}
    Value run(int,std::initializer_list<Value>);
};
struct Value{
    Object object{nullptr};double n=0;Text text;Rect rect;Array array;
    std::vector<Color>* colors=nullptr;int* target=nullptr;std::function<void(const wchar_t*)> write;
    Value()=default;Value(double d):n(d){}Value(int i):n(i){}Value(bool b):n(b){}
    Value(Object o):object(o){}Value(const wchar_t* t):text(t?t:L""){}
    Value(Rect r):rect(r){}Value(const Array& a):array(a){}Value(std::vector<Color>& a):colors(&a){}
    int integer()const{return int(n);}bool ok()const{return n!=0;}
    void set(int v)const{if(target)*target=v;}
};
inline Value out(int& n){Value v;v.target=&n;return v;}
template<class T>Value output(T& t){Value v;v.write=[&t](const wchar_t* s){t=s;};return v;}
Object& device(const wchar_t*);
inline Object& device(Object& o){return o;}
}
