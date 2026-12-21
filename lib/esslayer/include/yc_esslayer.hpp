#pragma once
#include <memory>
#include <string>
#include <vector>
#include <type_traits>
#include <functional>
namespace yctls {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
Bytes binary(const wchar_t*);
inline const Bytes& binary(const Bytes& b){return b;}
template<class T,std::enable_if_t<std::is_arithmetic_v<T>,int> =0> Bytes binary(T value){
    auto p=(const unsigned char*)&value;return Bytes(p,p+sizeof value);
}
struct State;
struct Endpoint {
    std::shared_ptr<State> p;
    Endpoint();
    ~Endpoint();
    Endpoint(const Endpoint&)=delete;
    Endpoint& operator=(const Endpoint&)=delete;
    bool credentials(const wchar_t*,const wchar_t*,bool);
    bool start(int,void(*)(),const wchar_t* =nullptr);
    void stop();
    void mode(int);
    bool dial(const wchar_t*,int,std::function<void()>);
    bool connect(const wchar_t* name,int port,void(*fn)(),int){return fn&&dial(name,port,fn);}
    bool connect(const wchar_t* name,int port,void(*fn)(int),int n){return fn&&dial(name,port,[=]{fn(n);});}
    bool connect(const wchar_t*,int,std::nullptr_t,int){return false;}
    bool send(int,const Bytes&);
    int message();
    int client();
    Text address(int);
    bool read(Bytes&);
    bool disconnect(int);
};
}
