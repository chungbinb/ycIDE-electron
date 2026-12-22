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
    struct Font{Text name;int size=10;bool bold=false,italic=false,underline=false,strike=false;};
    Font fonts[2];
    int menuColors[14]={-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1};
    int scroll=0,height=28,speed=25,layout=0,hotMenu=-1,hotRow=-1;
    bool flat=false;
    using Blob=std::vector<unsigned char>;
    Blob images[2];
    bool readItems(const Blob&);
    Blob writeItems()const;
    void* callbacks[5]{};
    void* form=nullptr;
    int hover=-1, direction=0, style=0, shape=0, fontSize=10;
    int colors[11]={-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1};
    bool showHidden=false, enableDisabled=false, multi=false, hide=false, gradient=false, customStart=false;
    Text font;
    void area(int index,int* rect) const;
    bool loadTabs(const unsigned char*,size_t);
    int selected=0,selectedRow=-1;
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
    void select(int i){auto p=find(i);if(p&&(showHidden||!p->hidden)&&(enableDisabled||!p->disabled)&&i>=0){if(selected!=i)selectedRow=-1;selected=i;refresh();}}
};
inline int* out(int& n){return &n;}
inline int* out(std::nullptr_t){return nullptr;}
template<class T> void* handle(T h){return (void*)(intptr_t)h;}
Pages& get(void*);
inline Pages& get(Pages& p){return p;}
}
