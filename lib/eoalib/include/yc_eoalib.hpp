#pragma once
#include <string>
#include <memory>
#include <vector>
#include <initializer_list>
namespace ycoa {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
struct Margin {int 左边距=200,上边距=200,右边距=200,下边距=200;};
struct Value {
    Text text;
    Bytes bytes;
    Margin margin;
    double number=0;
    int* out=nullptr;
    Value()=default;
    Value(int n):number(n){}
    Value(double n):number(n){}
    Value(const wchar_t* s):text(s?s:L""){}
    Value(Text s):text(std::move(s)){}
    Value(Bytes b):bytes(std::move(b)){}
    Value(Margin m):margin(m){}
    bool truth()const{return number!=0;}
    int integer()const{return int(number);}
};
inline Value output(int& n){Value v;v.out=&n;return v;}
inline Value output(std::nullptr_t){return {};}
struct State;
struct Document {
    std::shared_ptr<State> p;
    Document();
    Document share(){return *this;}
    Value run(int,std::initializer_list<Value>);
};
std::vector<Text> fonts();
Document& get(void*);
inline Document& get(Document& doc){return doc;}
}
