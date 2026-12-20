#pragma once
#include <string>
#include <map>
#include <cstdint>
namespace yctip {
struct Tip {
    void* window=nullptr;
    void* popup=nullptr;
    std::map<uintptr_t,std::wstring> messages;
    bool attach(uintptr_t,const wchar_t* =nullptr,int=-1,int=0,int=0,int=0,int=0);
    bool toolbar(uintptr_t);
    bool show(int,int,const wchar_t*,int,bool);
    ~Tip();
};
Tip& get(void*);
inline Tip& get(Tip& t){return t;}
}
