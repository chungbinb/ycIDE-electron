#pragma once
#include <memory>
#include <string>
#include <cstdint>
namespace ycword {
struct State;
struct Word {
    std::shared_ptr<State> p;
    Word();
    bool create();
    void release();
    intptr_t object(int);
    void quit();
    void activate();
    bool bind(Word&,bool);
    bool macro(const wchar_t*);
    bool add();
    bool open(const wchar_t*);
    void save(const wchar_t*);
    void preview(bool);
    void print(bool,bool,int,const wchar_t*,const wchar_t*,const wchar_t*,int,int,const wchar_t*,int,bool,bool,int,int,int,int);
    void type(int,const wchar_t*);
    void select();
    void go(int,int,int,const wchar_t*);
    void move(int,int,int,int);
    bool shapes(Word&);
    bool picture(const wchar_t*,bool,bool,double,double,double,double);
    bool shape(int,double,double,double,double);
    bool box(const wchar_t*,int,double,double,double,double);
    bool art(const wchar_t*,int,const wchar_t*,double,bool,bool,double,double);
    bool close();
    bool visible(int=-1);
    std::wstring version();
    int count();
    std::wstring content(const wchar_t* =nullptr);
    void attach(void*);
};
Word& instance(const wchar_t*);
inline Word& instance(Word& w){return w;}
}
