#pragma once
#include <string>
#include <vector>
#include <map>
#include <array>
#include <type_traits>
#include <sstream>
namespace ycgrid {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
using Key=std::pair<int,int>;
struct Cell {
    Text text,face=L"Microsoft YaHei";
    Bytes image;
    int type=1,style[10]={10,0,0,16777215,1,0,2,0,0,0};
};
struct Column {
    int meta[4]={1,1,1,-1};
    Text currency;
    std::vector<Text> options;
};
template<class T> struct Result:T {
    Bytes image;bool flag;
    Result(const Cell& c):T(c.text.c_str()),image(c.image),flag(c.text==L"真"||c.text==L"1"){}
    friend T yc_dbg_fmt(const Result& v){return T(Text(L"“")+v.c_str()+L"”");}
    operator Bytes()const{return image;}
    explicit operator bool()const{return flag;}
};
struct Grid {
    void* window=nullptr;
    int headerColor=-1;
    int allowBlock=1,printDialog=1,printButton=1,enterMode=0;
    int lineColor=0xe3e3e3,background=0xffffff,foreground=0,focusColor=0,selectionColor=0xffe4ca;
    int pageNumber=0,datePosition=0,fitWidth=0,gridLines=3;
    int resizeRows=1,resizeCols=1,headerClick=1,wholeRow=0;
    int dragMode=0,dragIndex=0,dragStart=0,dragSize=0;
    bool editing=false;
    void option(int Grid::*,int);
    void showPreview();
    int settings[7]={20,10,25,96,1,1,1};
    int row=0,col=0,top=0,left=0,bottom=0,right=0,first=0,firstCol=0;
    int stripes[3]{},margins[8]{},titleSize=14,titleAlign=2,editFg=-1,editBg=-1;
    bool bold=false;
    Text title,titleFace;
    std::map<Key,Cell> cells;
    std::map<int,Column> columns;
    std::map<int,int> heights,widths;
    std::map<Key,Key> merged;
    std::map<int,std::array<int,3>> math,sums;
    std::vector<Text> options;
    Cell missing;
    int rowsEnd()const{return settings[0]-1;}
    int colsEnd()const{return settings[1]-1;}
    bool valid(int r,int c)const{return r>=0&&c>=0&&r<=rowsEnd()&&c<=colsEnd();}
    void configure(int,int);
    void cursor(int,int);
    void select(int,int,int,int);
    void all(){select(0,0,rowsEnd(),colsEnd());}
    void refresh();
    Cell& cell(int,int);
    template<class T> Result<T> result(int r,int c){return Result<T>(cell(r,c));}
    bool put(int,int,int,const wchar_t*);
    bool put(int,int,int,const Bytes&);
    template<class T> bool put(int r,int c,int k,const T& value){
        if constexpr(std::is_convertible_v<T,const wchar_t*>)return put(r,c,k,(const wchar_t*)value);
        else{std::wostringstream s;s.precision(15);s<<double(value);return put(r,c,k,s.str().c_str());}
    }
    bool block(int,int,int&,int&);
    bool style(int,int,int,int,int,int);
    bool font(int,int,int,int,const wchar_t*);
    void stripe(int t,int a,int b){stripes[0]=t;stripes[1]=a;stripes[2]=b;refresh();}
    bool clearAll(){return clear(0,0,rowsEnd(),colsEnd());}
    bool clear(int,int,int,int);
    bool merge(int,int,int,int);
    void split(int,int);
    int extent(bool,int,int);
    bool resize(bool,int,int);
    int size(bool,int);
    bool shift(bool,int,bool,const wchar_t*);
    int kind(int c){return valid(0,c)?columns[c].meta[0]:0;}
    bool column(int,int,int);
    bool currency(int,int,const wchar_t*);
    bool option(int,const wchar_t*);
    bool formula(int,int,int,int);
    bool sum(int,int,int,int);
    bool removeSum(int c){return sums.erase(c)>0;}
    void calculate();
    bool save(const wchar_t*);
    bool load(const wchar_t*);
    void clipboard(int);
    void heading(const wchar_t*,const wchar_t*,int,bool,int);
    void margin(int i,int v){if(i>0&&i<8)margins[i]=v;}
    void editStyle(int fg,int bg){editFg=fg;editBg=bg;}
    void draw(void*,int,int,bool);
    Bytes preview();
    void print(intptr_t);
};
Grid& get(void*);
inline Grid& get(Grid& g){return g;}
}
