#include "../include/yc_egrid.hpp"
#include <windows.h>
#include <commdlg.h>
#include <gdiplus.h>
#include <algorithm>
#include <iomanip>
#include <fstream>
#include <filesystem>
namespace ycgrid {
void Grid::option(int Grid::*field,int n){
    if(field==&Grid::enterMode||field==&Grid::pageNumber||field==&Grid::datePosition||field==&Grid::gridLines)
        n=std::clamp(n,0,3);
    this->*field=n;
    if(field==&Grid::wholeRow||field==&Grid::allowBlock)cursor(row,col);
    refresh();
}
void Grid::configure(int i,int n){
    if(i<0||i>=7||n<0)return;
    settings[i]=std::clamp(n,i<4?1:0,i<2?100000:4096);
    if(!valid(row,col))cursor(0,0);
    refresh();
}
void Grid::refresh(){if(window)InvalidateRect((HWND)window,nullptr,TRUE);}
Cell& Grid::cell(int r,int c){
    if(!valid(r,c)){missing=Cell{};return missing;}
    return cells[{r,c}];
}
void Grid::cursor(int r,int c){
    if(!valid(r,c))r=c=-1;
    row=top=bottom=r;col=left=right=c;
    if(wholeRow&&r>=0){left=0;right=colsEnd();}
    editing=false;
    refresh();
}
bool Grid::block(int r,int c,int& y,int& x){
    if(y==-1)y=r;if(x==-1)x=c;
    return valid(r,c)&&valid(y,x)&&y>=r&&x>=c;
}
void Grid::select(int r,int c,int y,int x){
    if(block(r,c,y,x)){top=r;left=c;bottom=y;right=x;refresh();}
}
bool Grid::put(int r,int c,int k,const wchar_t* s){
    if(!valid(r,c)||k<1||k>8)return false;
    if(k==6){
        std::ifstream f(std::filesystem::path(s),std::ios::binary|std::ios::ate);
        if(!f||f.tellg()<=0||f.tellg()>16777216)return false;
        Bytes b(size_t(f.tellg()));f.seekg(0);if(!f.read((char*)b.data(),b.size()))return false;
        return put(r,c,k,b);
    }
    auto& p=cell(r,c);p.type=k;p.text=s;p.image.clear();
    if(k==5)p.text=(p.text==L"1"||p.text==L"真")?L"真":L"假";
    calculate();refresh();return true;
}
bool Grid::put(int r,int c,int k,const Bytes& b){
    if(k!=6||!valid(r,c))return false;
    auto& p=cell(r,c);p.type=6;p.image=b;p.text.clear();refresh();return true;
}
bool Grid::style(int i,int r,int c,int y,int x,int v){
    if(!block(r,c,y,x)||1LL*(y-r+1)*(x-c+1)>500000)return false;
    for(int a=r;a<=y;a++)for(int b=c;b<=x;b++)cell(a,b).style[i]=v;
    refresh();return true;
}
bool Grid::font(int r,int c,int y,int x,const wchar_t* s){
    if(!block(r,c,y,x)||1LL*(y-r+1)*(x-c+1)>500000)return false;
    for(int a=r;a<=y;a++)for(int b=c;b<=x;b++)cell(a,b).face=s;
    refresh();return true;
}
bool Grid::clear(int r,int c,int y,int x){
    if(!block(r,c,y,x))return false;
    for(auto& [key,p]:cells)if(key.first>=r&&key.first<=y&&key.second>=c&&key.second<=x){p.text.clear();p.image.clear();}
    calculate();refresh();return true;
}
bool Grid::merge(int r,int c,int y,int x){
    if(!block(r,c,y,x))return false;
    for(auto& [a,b]:merged)if(a.first<=y&&a.second<=x&&b.first>=r&&b.second>=c)return false;
    merged[{r,c}]={y,x};refresh();return true;
}
void Grid::split(int r,int c){
    for(auto& [a,b]:merged)if(a.first<=r&&a.second<=c&&b.first>=r&&b.second>=c){merged.erase(a);break;}
    refresh();
}
bool Grid::resize(bool vertical,int i,int n){
    if(i<0||i>(vertical?rowsEnd():colsEnd())||n<1||n>4096)return false;
    (vertical?heights:widths)[i]=n;refresh();return true;
}
int Grid::size(bool v,int i){
    if(i<0||i>(v?rowsEnd():colsEnd()))return 0;
    auto& map=v?heights:widths;return map.count(i)?map[i]:settings[v?2:3];
}
int Grid::extent(bool v,int r,int c){
    if(r<0)r=row;if(c<0)c=col;
    for(auto& [a,b]:merged)if(a.first<=r&&a.second<=c&&b.first>=r&&b.second>=c){
        int n=0;for(int j=v?a.first:a.second;j<=(v?b.first:b.second);j++)n+=size(v,j);return n;
    }
    return size(v,v?r:c);
}
bool Grid::shift(bool vertical,int pos,bool insert,const wchar_t* title){
    int& n=settings[vertical?0:1];
    if(pos==-1&&insert)pos=n;
    if(pos<0||pos>n||(!insert&&(n<=1||pos==n))||(insert&&n>=100000))return false;
    int delta=insert?1:-1;
    auto change=[&](int& i){if(i>=pos)i+=delta;};
    auto shiftMap=[&](auto& values){
        std::decay_t<decltype(values)> updated;
        for(auto& [key,v]:values){if(!insert&&key==pos)continue;int i=key;change(i);updated[i]=std::move(v);}
        values.swap(updated);
    };
    shiftMap(vertical?heights:widths);
    if(!vertical)shiftMap(columns);
    decltype(cells) updated;
    for(auto& [key,v]:cells){
        Key k=key;int& i=vertical?k.first:k.second;if(!insert&&i==pos)continue;
        change(i);updated[k]=std::move(v);
    }
    cells.swap(updated);n+=delta;
    decltype(merged) spans;
    for(auto [start,end]:merged){
        Key a=start;int& lo=vertical?a.first:a.second;int& hi=vertical?end.first:end.second;
        if(!insert&&lo==hi&&lo==pos)continue;
        if(insert||lo!=pos)change(lo);change(hi);spans[a]=end;
    }
    merged.swap(spans);
    if(vertical){
        for(auto& [c,s]:sums)for(int& i:s)change(i);
    }else{
        shiftMap(sums);shiftMap(math);
        for(auto it=math.begin();it!=math.end();){
            auto& q=it->second;
            if(!insert&&(q[0]==pos||q[1]==pos)){it=math.erase(it);continue;}
            change(q[0]);change(q[1]);++it;
        }
    }
    if(insert&&*title)cell(vertical?pos:0,vertical?0:pos).text=title;
    cursor(std::clamp(row,0,rowsEnd()),std::clamp(col,0,colsEnd()));calculate();return true;
}
bool Grid::column(int c,int i,int n){
    if(!valid(0,c)||(i==0&&(n<1||n>8))||(i==3&&(n<0||n>15)))return false;
    auto& col=columns[c];col.meta[i]=n;if(!i&&(n==4||n==8))col.options=options;refresh();return true;
}
bool Grid::currency(int c,int code,const wchar_t* custom){
    if(!valid(0,c)||code<1||code>5)return false;
    const wchar_t* symbols[]={L"¥",L"$",L"€",L"£",custom};columns[c].currency=symbols[code-1];refresh();return true;
}
bool Grid::option(int c,const wchar_t* t){
    if(!valid(0,c))return false;columns[c].options.emplace_back(t);return true;
}
bool Grid::formula(int a,int b,int op,int c){
    if(!valid(0,a)||!valid(0,b)||!valid(0,c)||op<1||op>4||a==c||b==c)return false;
    math[c]={a,b,op};calculate();refresh();return true;
}
bool Grid::sum(int c,int a,int b,int result){
    if(b<0||b>rowsEnd())return false;
    if(result==-1)result=b+1;
    if(!valid(a,c)||!valid(result,c)||a>b||(result>=a&&result<=b))return false;
    sums[c]={a,b,result};calculate();refresh();return true;
}
void Grid::calculate(){
    if(math.empty()&&sums.empty())return;
    auto number=[&](int r,int c){auto it=cells.find({r,c});return it==cells.end()?0.:wcstod(it->second.text.c_str(),nullptr);};
    auto set=[&](int r,int c,double v){
        std::wostringstream s;int n=columns[c].meta[3];if(n>=0)s<<std::fixed<<std::setprecision(n);else s.precision(15);
        s<<v;auto& p=cell(r,c);p.text=s.str();p.type=2;
    };
    for(auto& [c,q]:math)for(int r=settings[4];r<=rowsEnd();r++){
        if(!cells.count({r,q[0]})&&!cells.count({r,q[1]}))continue;
        double a=number(r,q[0]),b=number(r,q[1]);int k=q[2];
        if(k==4&&!b)cell(r,c).text=L"#DIV/0";else set(r,c,k==1?a+b:k==2?a-b:k==3?a*b:a/b);
    }
    for(auto& [c,q]:sums){double v=0;for(int r=q[0];r<=q[1];r++)v+=number(r,c);set(q[2],c,v);}
}
#include "storage.inc"
#include "window.inc"
}
extern "C" void egrid_register_window_units(HINSTANCE h){
    WNDCLASSW wc{};wc.hInstance=h;wc.lpszClassName=L"YcGrid";wc.lpfnWndProc=ycgrid::proc;wc.hCursor=LoadCursor(nullptr,IDC_ARROW);RegisterClassW(&wc);
}
