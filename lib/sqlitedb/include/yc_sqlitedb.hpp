#pragma once
#include <string>
#include <vector>
#include <memory>
#include <map>
#include <type_traits>
namespace ycsql_sqlitedb {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
struct Table:std::vector<Text>{int columns=0;};
struct Field{Text 名称;int 类型=0,最大文本长度=0;};
Text quote(Text);
struct Status{
    bool* b=nullptr;int* n=nullptr;
    Status(std::nullptr_t=nullptr){} Status(bool& x):b(&x){} Status(int& x):n(&x){}
    void set(bool ok){if(b)*b=ok;if(n)*n=ok;}
};
struct Value{
    Text text;Bytes bytes;int kind=5;
    Value(std::nullptr_t=nullptr){}
    Value(Text s):text(s),kind(3){}
    Value(Bytes b):bytes(b),kind(4){}
    template<class T,std::enable_if_t<!std::is_same_v<std::decay_t<T>,Value>,int> =0>
    Value(const T& x){
        if constexpr(std::is_convertible_v<T,const wchar_t*>){text=(const wchar_t*)x;kind=3;}
        else if constexpr(std::is_integral_v<T>){text=std::to_wstring((long long)x);kind=1;}
        else {wchar_t buf[64];swprintf(buf,64,L"%.17g",double(x));text=buf;kind=2;}
    }
    long long integer()const{return wcstoll(text.c_str(),nullptr,10);}
    double real()const{return wcstod(text.c_str(),nullptr);}
    template<class T>bool put(T& out){
        if constexpr(std::is_same_v<T,Bytes>)out=bytes;
        else if constexpr(std::is_integral_v<T>)out=(T)integer();
        else if constexpr(std::is_convertible_v<T,const wchar_t*>||std::is_same_v<T,Text>)out=text.c_str();
        else out=T(real());return kind!=5;
    }
};
struct Connection;
struct Rows;
struct Database{
    std::shared_ptr<Connection> db;
    bool alive()const;
    bool open(Text,bool);
    bool close();
    bool exec(Text);
    bool timeout(int);
    int error();
    Text message();
    long long last();
    bool transaction(int,Text);
    bool exists(Text);
    Text definition(Text);
    std::vector<Text> tables(bool,bool,bool);
    bool create(Text,const Field&);
    bool createFields(Text,const std::vector<Field>&);
    Rows first(Text,Text);
    Rows statement(Text);
    Rows query(Text);
};
struct Rows{
    Database database;
    Text name,sql;
    bool opened=false;
    int pos=-1,editing=0;
    std::vector<Text> params,names;
    std::vector<std::vector<Value>> rows;
    std::vector<long long> ids;
    std::map<int,Value> bindings,changes;
    bool prepare(Text,const Database&);
    bool table(Text,const Database&);
    bool refresh();
    bool open(){pos=-1;return refresh();}
    bool close();
    bool go(int);
    bool end()const{return pos>=intCount();}
    int intCount()const{return int(rows.size());}
    int columns()const{return int(names.size());}
    int paramCount()const{return int(params.size());}
    int index(const Value&,bool=false);
    bool bind(Value,Value);
    bool write(Value,Value);
    Value get(Value,Status={});
    template<class T>bool read(Value index,T& out){return get(index).put(out);}
    Table all(bool);
    bool edit(bool);
    bool erase();
    bool submit();
    bool cancel(){editing=0;changes.clear();return true;}
    bool find(Text);
};
}
