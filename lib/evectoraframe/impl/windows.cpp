#include "../include/yc_evectoraframe.hpp"
#include <windows.h>
#include <mmsystem.h>
#include <algorithm>
#include <cmath>
#include <functional>
#include <thread>
namespace ycvector {
struct Element {
    int id=-1,kind=0,x=0,y=0,w=0,h=0,sx=100,sy=100,opacity=100,depth=0;
    int rate=12,repeat=-1,frame=0,color=0,fontSize=14,style=0,align=0,start=0,cursor=0;
    bool visible=true,playing=false,readOnly=false,selectable=true,wrap=false,multi=false;
    double angle=0;
    ULONGLONG since=0;
    HWND window=nullptr;
    Text name,content,font=L"Microsoft YaHei";
    std::vector<Object> children;
    std::vector<POINT> points;
    std::map<std::pair<int,int>,Object> parts;
    Bytes sound,stream;
    int sample=3,bits=16,channels=1;
    void redraw() const {if(IsWindow(window))InvalidateRect(window,nullptr,TRUE);}
    void advance(){
        if(!playing || children.empty())return;
        auto n=(GetTickCount64()-since)*rate/1000;
        if(!n)return;
        since+=n*1000/rate;
        auto loops=(frame+n)/children.size();
        if(repeat>=0 && loops>unsigned(repeat)){playing=false;frame=int(children.size())-1;return;}
        if(repeat>=0)repeat-=int(loops);
        frame=int((frame+n)%children.size());
    }
};
static Object create(int kind,int id,HWND w){
    auto p=std::make_shared<Element>();
    p->kind=kind;p->id=id;p->window=w;
    return Object(p);
}
Object::Object():p(std::make_shared<Element>()){}
static Object invalid(){return Object(nullptr);}
bool Object::valid()const{return p && p->id>=0;}
int Object::get(int key)const{
    if(!p)return -1;
    p->advance();
    switch(key){
    case 1:return p->id;
    case 4:return p->x;case 6:return p->y;case 8:return p->w;case 10:return p->h;
    case 12:return p->visible;case 14:return p->sx;case 16:return p->sy;case 20:return p->opacity;
    case 46:case 62:case 69:return int(p->children.size());
    case 47:return p->id==0;
    case 51:return p->frame;case 53:return p->repeat;case 55:return p->rate;case 57:return p->playing;
    case 70:return p->depth;case 82:return p->color;case 88:return p->fontSize;case 89:return p->style;
    case 90:return p->readOnly;case 92:return p->selectable;case 94:return p->wrap;case 96:return p->multi;
    case 98:return p->align;case 100:return p->cursor;case 102:return p->start;
    default:return -1;
    }
}
double Object::angle() const{return p?p->angle:0;}
Text Object::text(int key) const{
    if(!p)return {};
    if(key==2)return p->name;
    if(key==87)return p->font;
    if(key==104)return p->content.substr(std::min(p->cursor,p->start),std::abs(p->cursor-p->start));
    return p->content;
}
bool Object::rename(const wchar_t* s,int key){
    if(!p)return false;
    if(key==81){p->content=s?s:L"";p->cursor=p->start=0;}
    else p->name=s?s:L"";
    p->redraw();return true;
}
bool Object::number(int op,double v,bool update){
    if(!p || !std::isfinite(v) || v>INT_MAX || v<INT_MIN)return false;
    int n=int(v);
    switch(op){
    case 5:p->x=n;break;case 7:p->y=n;break;
    case 9:if(n<0)return false;p->w=n;break;case 11:if(n<0)return false;p->h=n;break;
    case 13:p->visible=n;break;case 15:p->sx=n;break;case 17:p->sy=n;break;
    case 19:p->angle=v;break;case 21:if(n<0||n>100)return false;p->opacity=n;break;
    case 54:p->repeat=std::max(-1,n);break;case 56:p->rate=std::clamp(n,1,1000);break;
    case 71:p->depth=n;break;case 83:p->color=n;break;
    case 91:p->readOnly=n;break;case 93:p->selectable=n;break;case 95:p->wrap=n;break;
    case 97:p->multi=n;break;case 99:p->align=n;break;
    case 101:p->cursor=std::clamp(n,0,int(p->content.size()));break;
    case 103:p->start=std::clamp(n,0,int(p->content.size()));break;
    default:return false;
    }
    if(update)p->redraw();return true;
}
void Object::play(bool start){
    if(!p)return;
    p->advance();p->playing=start&&!p->children.empty();p->since=GetTickCount64();p->redraw();
}
bool Object::jump(int i){
    if(!p||i<0||i>=int(p->children.size()))return false;
    p->frame=i;p->since=GetTickCount64();p->redraw();return true;
}
Object Object::at(int i)const{
    if(!p||i<0||i>=int(p->children.size()))return invalid();
    return p->children[i];
}
void Object::font(const wchar_t* family,int size,int style){
    if(!p||!family||size<1)return;
    p->font=family;p->fontSize=size;p->style=style;p->redraw();
}
void Object::focus(){if(p&&IsWindow(p->window))SetFocus(p->window);}
Object Object::member(int state,int index,int kind) const{
    if(!p)return invalid();
    auto it=p->parts.find({state,index});
    return it!=p->parts.end() && it->second.p->kind==kind?it->second:invalid();
}
bool Object::assign(int state,int index,Object o,int kind){
    if(!p || !o.p || o.p==p || index<0 || state<0 || state>3 || (o.p->kind && o.p->kind!=kind))return false;
    o.p->kind=kind;
    p->parts[{state,index}]=o;p->redraw();return true;
}
Bytes Object::sound()const{return p?p->sound:Bytes{};}
void Object::audio(const Bytes& b,int sample,int bits,int channels){
    if(!p||sample<0||sample>3||(bits!=8&&bits!=16)||(channels!=0&&channels!=1))return;
    p->sound=b;p->sample=sample;p->bits=bits;p->channels=channels+1;
}
void Object::listen(int times){
    if(!p||p->sound.empty()||times<1)return;
    unsigned rate=44100>>(3-p->sample),align=p->channels*p->bits/8;
    Bytes wav;
    auto word=[&](unsigned n,int bytes=4){for(int i=0;i<bytes;i++)wav.push_back(n>>(8*i));};
    word(0x46464952);word(36+unsigned(p->sound.size()));word(0x45564157);word(0x20746d66);
    word(16);word(1,2);word(p->channels,2);word(rate);word(rate*align);word(align,2);word(p->bits,2);
    word(0x61746164);word(unsigned(p->sound.size()));wav.insert(wav.end(),p->sound.begin(),p->sound.end());
    std::thread([data=std::move(wav),times]{for(int i=0;i<times;i++)if(!PlaySoundW((LPCWSTR)data.data(),nullptr,SND_MEMORY|SND_SYNC|SND_NODEFAULT))break;}).detach();
}
Movie::Movie():root(create(1,0,nullptr)){}
Object Movie::lookup(Key k,int kind)const{
    if(k.name.empty() && k.id<=0 && kind==1)return root;
    auto frame=root.at(root.p->frame);
    if(frame.p)for(auto& l:frame.p->children)for(auto& o:l.p->children)
        if((!kind||kind==o.p->kind) && (k.name.empty()?o.p->id==k.id:o.p->name==k.name))return o;
    for(auto& it:definitions)if((!kind || it.second.p->kind==kind) && (k.name.empty()?k.id==it.first:it.second.p->name==k.name))return it.second;
    return invalid();
}
int Movie::clone(Key k,int sprite,int frame,int layer){
    auto src=lookup(k,0),dest=lookup(sprite,1).at(frame).at(layer);
    if(!src.valid()||!dest.p||src.p->kind==1)return -1;
    auto obj=Object(std::make_shared<Element>(*src.p));
    int id=definitions.empty()?1:definitions.rbegin()->first+1;
    obj.p->id=id;obj.p->name.clear();definitions[id]=obj;
    dest.p->children.push_back(obj);root.p->redraw();return id;
}
bool Movie::erase(Key k,int sprite,int frame,int layer){
    auto src=lookup(k,0);if(!src.valid())return false;
    bool removed=false;
    auto remove=[&](Object s){
        if(!s.p||s.p->kind!=1)return;
        int f=0;
        for(auto& a:s.p->children){
            if(frame<0||frame==f){
                int l=0;
                for(auto& b:a.p->children){
                    if(layer<0||layer==l){
                        auto& c=b.p->children;
                        auto last=std::remove_if(c.begin(),c.end(),[&](auto& x){return x.p->id==src.p->id;});
                        if(last!=c.end()){removed=true;c.erase(last,c.end());}
                    }
                    ++l;
                }
            }
            ++f;
        }
    };
    remove(lookup(sprite,1));
    if(sprite==0)for(auto& pair:definitions)remove(pair.second);
    if(removed && !sprite && frame<0 && layer<0)definitions.erase(src.p->id);
    root.p->redraw();return removed;
}
bool Movie::order(Key k,int sprite,int frame,int mode){
    auto src=lookup(k,0),f=lookup(sprite,1).at(frame);
    if(!src.p||!f.p||mode<1||mode>4)return false;
    auto& a=f.p->children;
    for(size_t i=0;i<a.size();i++)for(auto& o:a[i].p->children)if(o.p->id==src.p->id){
        size_t j=mode==1?a.size()-1:mode==2?std::min(i+1,a.size()-1):mode==3?(i?i-1:0):0;
        auto item=a[i];a.erase(a.begin()+i);a.insert(a.begin()+j,item);
        for(int n=0;n<int(a.size());n++)a[n].p->depth=n;
        root.p->redraw();return true;
    }
    return false;
}
#include "timeline.inc"
#include "window.inc"
}
