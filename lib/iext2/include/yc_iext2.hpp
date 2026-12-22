#pragma once
#include <string>
#include <vector>
#include <map>
#include <memory>
#include <climits>
namespace ycmedia {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
using Path=std::vector<long long>;
Text videoFile(void*,const wchar_t*);
int videoControl(void*,int,bool,int);
void setTip(void*,const wchar_t*);
Text getTip(void*);
struct Chars {Text 字体名称;int 字体大小=10,纵向偏移=0,效果=0,文本颜色=-1;};
struct Para {bool 项目符引导=false;int 首行缩进=0,非首行缩进=0,右边缩进=0,对齐方式=0;};
struct Editor {
    void* window=nullptr;
    std::shared_ptr<void> owned;
    void* handle();
    int op(int,int=0);
    Text line(int);
    Chars format(bool);
    Para paragraph();
    void apply(Chars,bool);
    void apply(Para);
    int search(int,bool,bool,const wchar_t*);
    Text document();
};
Editor& editor(void*);
inline Editor& editor(Editor& e){return e;}
Text plain(const wchar_t*);
Text convertText(Text&);
template<class T> Text convert(T& out){Text data;auto path=convertText(data);if(!path.empty())out=data.c_str();return path;}
Bytes group(int,int);
int append(Bytes&,const Bytes&,int);
Bytes merge(const Bytes&,const Bytes&);
int icon(Bytes&,const wchar_t*,int,bool);
int icons(const wchar_t*);
bool erase(Bytes&,int,int);
int count(const Bytes&);
Bytes extract(const Bytes&,int,int);
struct Frame {Bytes bytes;int key=-1,delay=100;};
struct Task {
    int step=0,delay=0,remaining=0;
    unsigned long long next=0,end=0;
};
struct Props {
    int x=0,y=0,w=0,h=0,color=0,light=0,tint=-1,strength=0,alpha=0,z=0,visible=1;
    int angle=0,follow=0,sx=1000,sy=1000,type=0,flip=0,collide=1;
};
struct Sprite:Props {
    Text text,extra,fontName=L"Microsoft YaHei";
    int fontSize=10,fontStyle=0;
    Bytes sound,bump;
    std::vector<Frame> frames;
    int frame=0,loops=-1,gap=0,pause=0,stopEdge=0,repeats=0;
    bool destroy=false,stopHit=false,removeEnd=false;
    unsigned long long expires=0,next=0;
    Task motion,rotation;
    Path route;
    size_t point=0;
    int width()const;
    int height()const;
};
struct Background;
struct Scene {
    Bytes backdrop;
    void setBackdrop(const Bytes&);
    void measureBase();
    int brushColor=0xffffff;
    void* window=nullptr;
    std::shared_ptr<Background> bg;
    std::map<int,Sprite> objects;
    std::map<int,Task> keys;
    Sprite base,dummy;
    int serial=0,px=0,py=0,keyboard=-1,buttons[11]{};
    unsigned long long keyTime=0;
    void initialize(const wchar_t*,int,int,int,int);
    void refresh();
    Sprite& item(int);
    std::vector<int> order();
    int op(int,int=0,int=0,int=0,int=0,int=0,int=0,int=0,int=0,int=0,int=0,int=0);
    int add(const Sprite*,int,int,bool,const wchar_t*);
    int copy(int,int,int,bool,const wchar_t*);
    int find(const wchar_t*);
    int hit(int,int,int,const wchar_t*,bool);
    void move(int,int,int,int,int,bool,int,bool,const Path&,int);
    void label(int,const wchar_t*,int);
    void picture(int,const Bytes&,int,int,bool);
    void collision(int,bool,const Bytes&);
    Bytes capture(int,int,int,int,int);
    Bytes save();
    bool restore(const Bytes&);
    void polygon(const Path&,int);
    int print(int,int,int,const wchar_t*);
    void draw(void*,int=0,int=0);
    void tick();
    void* canvas();
};
Scene& scene(void*);
inline Scene& scene(Scene& s){return s;}
inline Sprite* source(Scene& s){return &s.base;}
inline Sprite* source(void* w){return w?&scene(w).base:nullptr;}
}
