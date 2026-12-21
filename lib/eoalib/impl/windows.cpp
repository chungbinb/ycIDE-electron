#include "../include/yc_eoalib.hpp"
#include <windows.h>
#include <commdlg.h>
#include <wininet.h>
#include <wincrypt.h>
#include <gdiplus.h>
#include <algorithm>
#include <fstream>
#include <filesystem>
#include <map>
#include <set>
#include <sstream>
#include <cmath>
#include <array>
#include <limits>
namespace ycoa {
namespace fs=std::filesystem;
using Key=std::pair<int,int>;
struct Cell {
    Text name,text,note,choices,image;
    double value=0;
    int bg=0xffffff,fg=0,type=0,align=0,vertical=0,style=0,locked=0,font=0,rows=1,cols=1;
    std::vector<Text> menu;
};
struct Object {
    Text name,text,image,data;
    int kind=0,x=40,y=40,w=240,h=120,page=1,selected=1,locked=0,group=0,behind=0,style=0;
    int rows=3,cols=3,r=1,c=1,rx=12,ry=12,number=0;
    std::map<Key,Cell> cells;
    std::map<int,int> heights,widths;
    std::vector<Text> menu;
    bool valid(int row,int col)const{return row>=1&&col>=1&&row<=rows&&col<=cols;}
    Cell& current(){return cells[{r,c}];}
};
struct Sheet {
    Text name=L"工作表1",text;
    int pages=1,page=1;
    std::vector<Object> items;
    Object* object(const Text& name=L""){
        for(auto it=items.rbegin();it!=items.rend();++it)if(name.empty()?it->selected:it->name==name)return &*it;
        return nullptr;
    }
    int index(const Text& name){for(int i=0;i<int(items.size());i++)if(items[i].name==name)return i;return -1;}
    void unselect(){for(auto& o:items)o.selected=0;}
    Object& add(int k){
        unselect();Object o;o.kind=k;o.page=page;
        int i=1;Text base=k==21?L"表格":k==23?L"文本框":k==25?L"图表":L"对象";
        do{o.name=base+std::to_wstring(i++);}while(object(o.name));
        o.number=i-1;items.push_back(o);return items.back();
    }
    Object* table(const Text& name){
        auto p=object(name);if(p&&p->kind==21)return p;
        if(name.empty())for(auto& o:items)if(o.kind==21)return &o;
        return nullptr;
    }
    Cell* alias(const Text& name,Object** owner=nullptr,Key* pos=nullptr){
        for(auto& o:items)if(o.kind==21){
            if(name.empty()&&o.selected){if(owner)*owner=&o;if(pos)*pos={o.r,o.c};return &o.current();}
            if(!name.empty())for(auto& [k,p]:o.cells)if(p.name==name){
                if(owner)*owner=&o;if(pos)*pos=k;return &p;
            }
        }
        return nullptr;
    }
};
struct Change {Text sheet,before,after,user;};
struct Book {
    std::vector<Sheet> sheets{Sheet{}};
    int current=0,width=2100,height=2970,background=0xffffff,showMargins=0,headAlign=1,footAlign=1;
    int protection=0,zoom=100,font=0,fontSize=12,fg=0,shade=0,align=0,indent=0,script=0;
    int watermarkColor=0xc0c0c0,watermarkFont=0,horizontal=1,tracking=0,aliases=0,backMode=0;
    Margin margin;
    Text header,footer,watermark,backgroundFile,user=L"用户";
    std::map<Text,int> insertColor,deleteColor;
    std::vector<Change> changes;
    Sheet& sheet(){return sheets[current];}
    int index(const Text& name){for(int i=0;i<int(sheets.size());i++)if(sheets[i].name==name)return i;return -1;}
};
using Args=std::array<Value,8>;
struct State {
    Book book;
    HWND window=nullptr;
    Text file,password,previewText,caption=L"办公组件",search;
    Sheet copied;
    bool copiedSheet=false,modified=false,paused=false;
    int revision=-1,group=0;
    size_t caret=0,anchor=0;
    std::vector<Text> candidates;
    std::vector<Book> undo,redo;
    void refresh(){if(window&&!paused)InvalidateRect(window,nullptr,TRUE);}
    void checkpoint(){
        if(undo.size()>=24)undo.erase(undo.begin());undo.push_back(book);redo.clear();modified=true;
    }
    void edit(Text text){
        auto& s=book.sheet();
        if(book.tracking&&s.text!=text)book.changes.push_back({s.name,s.text,text,book.user});
        s.text=std::move(text);caret=anchor=std::min(caret,s.text.size());
        s.pages=std::max(s.pages,1+int(std::count(s.text.begin(),s.text.end(),L'\f')));
    }
    void insert(const Text& value){
        auto t=book.sheet().text;size_t start=std::min({caret,anchor,t.size()}),end=std::min(t.size(),std::max(caret,anchor));
        t.replace(start,end-start,value);edit(t);caret=anchor=start+value.size();
    }
    void replace(Text from,Text to,bool sensitive){
        if(from.empty())return;
        auto text=book.sheet().text,cmp=text;
        if(!sensitive){CharLowerBuffW(cmp.data(),DWORD(cmp.size()));CharLowerBuffW(from.data(),DWORD(from.size()));}
        size_t start=0;
        while((start=cmp.find(from,start))!=Text::npos){
            text.replace(start,from.size(),to);cmp.replace(start,from.size(),to);start+=to.size();
        }
        edit(text);
    }
    void draw(HDC,int,int,int);
    bool image(Text,int,int,bool);
    void print(int,bool);
    Value files(int,const Args&);
    Value objects(int,const Args&);
    Value tables(int,const Args&);
    Value execute(int,const Args&);
};
Document::Document():p(std::make_shared<State>()){}
static bool input(HWND,Text,Text&,bool=false);
static Text choose(HWND,bool);
static bool validFile(const Text& file){return !file.empty()&&GetFileAttributesW(file.c_str())!=INVALID_FILE_ATTRIBUTES;}
static void setOut(const Value& v,int n){if(v.out)*v.out=n;}
static Text number(double v){std::wostringstream s;s.precision(15);s<<v;return s.str();}
static Text allText(Sheet& s){
    Text t=s.text;
    for(auto& o:s.items){
        if(!o.text.empty())t+=L"\r\n"+o.text;
        for(auto& [k,c]:o.cells)if(!c.text.empty())t+=L"\t"+c.text;
    }
    return t;
}
#include "storage.inc"
#include "objects.inc"
#include "table.inc"
#include "commands.inc"
#include "window.inc"
}
extern "C" void eoalib_register_window_units(HINSTANCE h){
    WNDCLASSW wc{};wc.hInstance=h;wc.lpszClassName=L"YcOffice";wc.lpfnWndProc=ycoa::proc;
    wc.hCursor=LoadCursor(nullptr,IDC_IBEAM);RegisterClassW(&wc);
}
