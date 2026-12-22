#pragma once
#include <string>
#include <map>
#include <functional>
#include <array>
#include <cstdint>
namespace yctip {
struct Tip {
    void* window=nullptr;
    void* popup=nullptr;
    int colors[3]={0xffffe1,0xffffff,0xe1ffff}, transparency=0,effect=0;
    std::map<std::array<uintptr_t,5>,uintptr_t> regions;
    std::map<uintptr_t,std::wstring> messages;
    std::wstring shown;
    bool visible=false;
    std::function<bool(uintptr_t,int&,int&,std::wstring&)> before;
    std::function<void()> hide;
    void refresh();
    bool attach(uintptr_t,const wchar_t* =nullptr,int=-1,int=0,int=0,int=0,int=0);
    bool toolbar(uintptr_t);
    bool show(int,int,const wchar_t*,int,bool);
    ~Tip();
};
Tip& get(void*);
inline Tip& get(Tip& t){return t;}
}
