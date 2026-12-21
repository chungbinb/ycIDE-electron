#pragma once
#include <memory>
#include <string>
#include <vector>
#include <cstdint>
namespace ycsci {
using Bytes=std::vector<unsigned char>;
using Text=std::wstring;
std::string utf8(const wchar_t*);
inline int* out(int& i){return &i;}
inline int* out(std::nullptr_t){return nullptr;}
struct Editor {
    void* window=nullptr;
    std::shared_ptr<void> owned;
    intptr_t handle();
    intptr_t send(int,intptr_t=0,intptr_t=0);
    intptr_t sendText(int,intptr_t,const wchar_t*);
    void add(int,const wchar_t*,int);
    void styles(int,const Bytes&,int);
    void styles(int k,const std::vector<long long>& arr,int n){styles(k,Bytes(arr.begin(),arr.end()),n);}
    Text text(int);
    Text line(int);
    Text range(int,int);
    Text character(int);
    Bytes styled(int,int);
    bool find(int,int,int,const wchar_t*,int*,int*);
    void selection(int*,int*);
    void separator(const wchar_t*);
    void property(const wchar_t*,const wchar_t*);
    Text property(const wchar_t*);
    Text toggle(int);
    int bytePos(int);
    int charPos(int);
    void underline(int,int);
};
Editor& editor(void*);
inline Editor& editor(Editor& e){return e;}
}
