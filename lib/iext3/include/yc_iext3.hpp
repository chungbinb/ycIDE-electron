#pragma once
#include <vector>
#include <string>
namespace ycpages {
using Text=std::wstring;
struct Item {
    Text title,tip;
    int fields[4][4]={{-1,-1,-1,-1},{},{-1,-1,-1,-1},{-1,-1,-1,-1}};
    bool disabled=false,hidden=false;
    void* child=nullptr;
    std::vector<Item> rows;
};
struct Pages {
    void* hwnd=nullptr;
    bool tabs=false;
    int selected=0;
    std::vector<Item> pages;
    Item* find(int,int=-1);
    int add(Text,int,int,int=-1,int=-1,int=-1,void* =nullptr);
    bool row(Text,int,int,int,int);
    bool remove(int,int=-1);
    int size()const{return int(pages.size());}
    int count(int);
    int clear();
    bool rename(int,int,Text,bool=false);
    Text name(int,int,bool=false);
    int field(int,int,int,int* =nullptr,int* =nullptr,int* =nullptr,int* =nullptr);
    int set(int,int,int,int,int=-1,int=-1,int=-1);
    bool flag(int,int,bool,int=-1);
    void refresh();
    void select(int i){auto p=find(i);if(p&&!p->hidden&&!p->disabled&&i>=0){selected=i;refresh();}}
};
inline int* out(int& n){return &n;}
inline int* out(std::nullptr_t){return nullptr;}
template<class T> void* handle(T h){return (void*)(intptr_t)h;}
Pages& get(void*);
inline Pages& get(Pages& p){return p;}
}
