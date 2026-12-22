#pragma once
#include <string>
namespace yclunar {
using Text=std::wstring;
struct Lunar {int year=0,month=0,day=0;bool leap=false;};
double solar(int,int,int,bool);
Lunar lunar(double);
template<class T> bool toSolar(int y,int m,int d,bool leap,T& dest){
    double v=solar(y,m,d,leap);
    if(v < -10000) return false;
    dest=v;return true;
}
inline bool fromSolar(double v,int& y,int& m,int& d,bool& flag){
    auto l=lunar(v);
    if(!l.year) return false;
    y=l.year;m=l.month;d=l.day;flag=l.leap;return true;
}
inline int* out(int& n){return &n;}
inline int* out(std::nullptr_t){return nullptr;}
template<class T> Text* text(T& t){return &t.s;}
inline Text* text(std::nullptr_t){return nullptr;}
int days(int,int,bool);
int yearDays(int);
int leapMonth(int);
Text stems(int,int);
Text cycle(int);
Text animal(int,int*);
Text zodiac(double,int*);
Text element(const wchar_t*);
Text festival(int,int,int,bool,int*);
double term(int,int);
Text format(double,const wchar_t*);
bool pillars(double,int*,int*,int*,int*);
bool labels(double,Text*,Text*,Text*,Text*);
struct Control {
    void* hwnd=nullptr;
    double date;
    Text formatMask;
    bool header=true;
    void showHeader(bool);
    Control();
    bool set(double);
    bool gregorian(int,int,int);
    bool add(int);
    void popup(bool);
};
inline Control& control(Control& c){return c;}
Control& control(void*);
}
