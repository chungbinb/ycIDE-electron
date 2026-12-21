#pragma once
#include <string>
#include <vector>
#include <type_traits>
namespace ycjava{
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
struct Status{
    bool* b=nullptr;int* n=nullptr;
    Status(std::nullptr_t=nullptr){} Status(bool& x):b(&x){} Status(int& x):n(&x){}
    void set(bool ok){if(b)*b=ok;if(n)*n=ok;}
};
struct Value{
    long long i=0;double d=0;Text s;bool text=false;
    Value()=default;
    template<class T>Value(const T& n){
        if constexpr(std::is_convertible_v<T,const wchar_t*>){text=true;s=(const wchar_t*)n;}
        else if constexpr(std::is_same_v<T,Text>){text=true;s=n;}
        else{i=(long long)n;d=double(n);}
    }
    template<class T>void put(T&& out){
        using U=std::decay_t<T>;
        if constexpr(std::is_same_v<U,std::nullptr_t>)return;
        else if constexpr(std::is_integral_v<U>)out=U(i);
        else if constexpr(std::is_floating_point_v<U>)out=U(d);
        else if constexpr(std::is_assignable_v<T,const wchar_t*>)out=s.c_str();
    }
};
using Args=std::vector<Value>;
struct Java{
    bool create(const wchar_t*,const wchar_t*);
    Text version();
    int find(const wchar_t*);int define(const wchar_t*,int,const Bytes&);
    int ref(int,int);bool drop(int,int);bool test(int,int,int);
    int id(int,int,const wchar_t*,const wchar_t*);
    int construct(int,int,const Args&);
    bool field(int,int,Value&,bool);
    template<class T>bool read(int o,int f,T& out){Value v;if(!field(o,f,v,false))return false;v.put(out);return true;}
    bool write(int o,int f,Value v){return field(o,f,v,true);}
    bool call(int,int,int,Value&,const Args&);
    template<class T>bool invoke(int o,int c,int m,T&& out,const Args& args){
        Value v;if(!call(o,c,m,v,args))return false;v.put(out);return true;
    }
    int string(const wchar_t*);int length(int,int);Text text(int,Status={});
    int array(int,int);bool region(int,int,Value&,bool);
    template<class T>bool element(int a,int i,T& out){Value v;if(!region(a,i,v,false))return false;v.put(out);return true;}
    bool store(int a,int i,Value v){return region(a,i,v,true);}
    int objects(int,int,int);int at(int,int);bool assign(int,int,int);
    bool pending();int exception();bool clear(bool);Text message();
    bool action(int,int);bool raise(int,const wchar_t*);bool fatal(const wchar_t*);
};
}
