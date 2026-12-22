#pragma once
#include <string>
#include <map>
#include <vector>
#include <memory>
namespace ycvcl{
using Text=std::wstring;
struct Cell{Text text;int data=0;};
struct Row{int type=0,limit=0;bool locked=false;Text choices,mask,key;};
struct Item{Text text;int image=-1,selected=-1,indent=0,value=0;};
struct Dialog;
struct Control{
    void* hwnd=nullptr;
    int rows=10,cols=5,rgb=0,l=0,t=0,r=0,b=0;
    Text needle,path,tip;
    bool findFlag(unsigned flag)const;
    Text findText()const;
    std::shared_ptr<Dialog> dialog;
    std::map<std::pair<int,int>,Cell> cells;
    std::map<int,Row> meta;
    std::vector<Item> items;
    void hint(const wchar_t*);
    void refresh();
    Cell& cell(int i,int j){return cells[{i,j}];}
    Row& row(int i){return meta[i];}
    bool write(int,int,const wchar_t*);
    bool data(int i,int j,int x){if(i<0||j<0)return false;cell(i,j).data=x;return true;}
    bool add(const wchar_t*,int,int,int,int);
    template<class T,class V>static void out(T&& dst,V v){if constexpr(!std::is_same_v<std::decay_t<T>,std::nullptr_t>)dst=v;}
    template<class A,class B,class C,class D,class E>bool get(int i,A&& a,B&& b,C&& c,D&& d,E&& e){
        if(i<0||i>=count())return false;auto& v=items[i];
        out(a,v.text.c_str());out(b,v.image);out(c,v.selected);out(d,v.indent);out(e,v.value);return true;
    }
    bool modify(int,const wchar_t*,int,int,int,int);
    int count(){return int(items.size());}
    bool color();bool find();void dismiss();bool file();
    template<class T,class V>bool change(int i,T Row::*field,const V& v){
        if(i<0)return false;
        if constexpr(std::is_same_v<T,Text>)row(i).*field=(const wchar_t*)v;
        else row(i).*field=v;
        if(fieldName(field))cell(i,0).text=row(i).key;refresh();return true;
    }
    template<class T>bool fieldName(T Row::*f){if constexpr(std::is_same_v<T,Text>)return f==&Row::key;return false;}
    int locate(const wchar_t*);
    bool set(const wchar_t*,const wchar_t*);
    Text value(const wchar_t*);
    bool select(int,int,int,int);
    bool selection(int& a,int& x,int& c,int& d){a=l;x=t;c=r;d=b;return true;}
    bool hasList(int i){return !row(i).choices.empty();}
    bool erase(int);
    int insert(const wchar_t*,const wchar_t*,bool);
};
Control& get(void*);
Control& get(const wchar_t*);
inline Control& get(Control& c){return c;}
}
