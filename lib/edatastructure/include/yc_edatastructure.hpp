#pragma once
#include <string>
#include <map>
#include <vector>
#include <deque>
#include <variant>
#include <type_traits>
namespace ycds {
using Bytes=std::vector<unsigned char>;
using Text=std::wstring;
extern thread_local Text reason;
bool check(bool ok,const wchar_t* message=L"不存在指定节点或属性");
struct Date { double value; };
using Value=std::variant<long double,bool,Date,Text,Bytes>;
inline Value value(const wchar_t* x){return Text(x?x:L"");}
inline Value value(const Text& x){return x;}
inline Value value(const Bytes& x){return x;}
template<class T> Value value(const T& x){
    if constexpr(std::is_same_v<T,bool>) return x;
    else if constexpr(std::is_arithmetic_v<T>) return (long double)x;
    else if constexpr(std::is_convertible_v<T,const wchar_t*>) return value((const wchar_t*)x);
    else return Date{double(x)};
}
struct Node {
    std::map<Text,Value> props;
    bool put(const Text&,Value,bool);
    bool erase(const Text& s){ return check(props.erase(s)>0); }
    std::vector<Text> names() const;
    bool type(const Text&,int&) const;
    template<class T> bool get(const Text& key,T& out,int kind) const {
        auto i=props.find(key);
        if(!check(i!=props.end() && int(i->second.index())==kind,L"属性不存在或数据类型不匹配")) return false;
        if(kind==0 && (!std::is_arithmetic_v<T> || std::is_same_v<T,bool>))return check(false,L"需要数值变量");
        const Value& v=i->second;
        if constexpr(std::is_same_v<T,Bytes>) out=std::get<Bytes>(v);
        else if constexpr(std::is_convertible_v<T,const wchar_t*> || std::is_same_v<T,Text>) out=std::get<Text>(v).c_str();
        else if constexpr(std::is_same_v<T,bool>) out=std::get<bool>(v);
        else if constexpr(std::is_arithmetic_v<T>) {
            if(kind!=0) return check(false,L"需要数值变量");
            out=T(std::get<0>(v));
        } else if constexpr(std::is_assignable_v<T&,double>) out=std::get<Date>(v).value;
        else return check(false,L"不支持的属性类型");
        return true;
    }
};
struct Sequence {
    std::deque<Node> nodes;
    bool take(Node&,bool,bool);
    bool push(const Node& n){nodes.push_back(n);return true;}
};
struct Entry {
    Node data;
    int parent=-1,left=-1,right=-1;
    std::vector<int> children;
};
struct Tree {
    std::map<int,Entry> nodes;
    int current=-1,root=-1;
    bool clear(){nodes.clear();current=root=-1;return true;}
    bool select(int);
    bool end(bool);
    bool step(bool);
    bool insert(Node,int,int);
    bool remove(int,bool,int);
    bool modify(Node,int);
    bool fetch(Node&,int) const;
    bool key(int&) const;
    int depth() const;
    bool move(int);
    int index() const;
    int count() const;
};
struct Table {
    std::map<Bytes,Node> nodes;
    bool put(const Bytes& k,Node v){nodes.insert_or_assign(k,std::move(v));return check(true);}
    bool fetch(const Bytes& k,Node& n) const {
        auto i=nodes.find(k);
        if(!check(i!=nodes.end())) return false;
        n=i->second;return true;
    }
    std::vector<Bytes> keys() const;
};
}
