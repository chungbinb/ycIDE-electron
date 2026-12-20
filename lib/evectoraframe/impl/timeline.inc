// 仅读取 FWS 的显示列表。动作、脚本和外部资源不执行。
// YCVA v1 保存已解析的画布、帧速率和逐帧矢量路径，与旧版 EVA 不互通。
struct Reader {
    const Bytes& data;
    size_t bit=0;
    size_t end;
    Reader(const Bytes& b):data(b),end(b.size()){}
    size_t pos()const{return (bit+7)/8;}
    void seek(size_t n){if(n>end)throw 1;bit=n*8;}
    unsigned bits(unsigned n){
        if(n>31||bit+n>end*8)throw 1;
        unsigned r=0;
        while(n--){r=r*2+((data[bit/8]>>(7-bit%8))&1);++bit;}
        return r;
    }
    int signedBits(int n){
        if(!n)return 0;
        unsigned v=bits(n),high=1u<<(n-1);
        return int((v^high)-high);
    }
    unsigned u(int n=1){
        size_t p=pos();seek(p+n);
        unsigned v=0;
        for(int j=0;j<n;j++)v|=unsigned(data[p+j])<<(j*8);
        return v;
    }
    Text string(){
        size_t start=pos();
        while(u())if(pos()-start>65536)throw 1;
        int n=int(pos()-start-1);
        Text s(n,0);
        if(n)s.resize(MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,(const char*)data.data()+start,n,s.data(),n));
        return s;
    }
    RECT rect(){
        int n=bits(5);
        int l=signedBits(n),r=signedBits(n),t=signedBits(n),b=signedBits(n);
        seek(pos());return {l,t,r,b};
    }
};
struct Place {
    int id=0,x=0,y=0;
    Text name;
    void matrix(Reader& r){
        if(r.bits(1)){
            int n=r.bits(5);
            if(r.signedBits(n)!=65536||r.signedBits(n)!=65536)throw 2;
        }
        if(r.bits(1))throw 2;
        int n=r.bits(5);
        x=r.signedBits(n)/20;y=r.signedBits(n)/20;
        r.seek(r.pos());
    }
};
static void shape(Reader& r,Element& e,int tag){
    auto box=r.rect();
    e.w=(box.right-box.left)/20;e.h=(box.bottom-box.top)/20;
    if(r.u()!=1||r.u()!=0)throw 2;
    e.color=r.u(3);
    if(tag==32)e.opacity=r.u()*100/255;
    if(r.u()!=0)throw 2;
    int fill=r.bits(4),line=r.bits(4);
    int64_t x=0,y=0;
    auto point=[&](double px,double py){
        if(std::abs(px)>100000000 || std::abs(py)>100000000 || e.points.size()>=65536)throw 1;
        e.points.push_back({LONG(px),LONG(py)});
    };
    while(true){
        if(!r.bits(1)){
            int flags=r.bits(5);
            if(!flags)break;
            if(flags&16)throw 2;
            if(flags&1){
                if(!e.points.empty())throw 2;
                int n=r.bits(5);x=r.signedBits(n);y=r.signedBits(n);point(x,y);
            }
            if(flags&2)r.bits(fill);
            if(flags&4)r.bits(fill);
            if(flags&8)r.bits(line);
            continue;
        }
        if(e.points.empty())point(0,0);
        bool straight=r.bits(1);int n=r.bits(4)+2;
        if(straight){
            if(r.bits(1)){x+=r.signedBits(n);y+=r.signedBits(n);}
            else if(r.bits(1))y+=r.signedBits(n);
            else x+=r.signedBits(n);
            point(x,y);
        }else{
            auto cx=x+r.signedBits(n),cy=y+r.signedBits(n);
            auto ex=cx+r.signedBits(n),ey=cy+r.signedBits(n);
            for(int j=1;j<=12;j++){
                double t=j/12.,s=1-t;
                point(s*s*x+2*s*t*cx+t*t*ex,s*s*y+2*s*t*cy+t*t*ey);
            }
            x=ex;y=ey;
        }
    }
    if(e.points.size()<3)throw 2;
}
struct Writer {
    Bytes out;
    void put(unsigned v,int n=4){
        if(out.size()>67108864)throw 1;
        for(int i=0;i<n;i++)out.push_back(v>>(8*i));
    }
    void text(const Text& s){
        if(s.size()>65535)throw 1;
        put(unsigned(s.size()),2);
        for(auto c:s)put(c,2);
    }
};
static void placement(Reader& r,int tag,std::map<int,Place>& display){
    if(tag==4){
        int id=r.u(2),depth=r.u(2);
        Place p;p.id=id;p.matrix(r);display[depth]=p;
    } else if(tag==26){
        int flags=r.u(),depth=r.u(2);
        if(flags&0xd8)throw 2;
        auto& p=display[depth];
        if(flags&2)p.id=r.u(2);
        if(flags&4)p.matrix(r);
        if(flags&32)p.name=r.string();
    } else if(tag==5||tag==28){
        if(tag==5)r.u(2);
        display.erase(r.u(2));
    } else throw 2;
}
using Catalog=std::map<int,Element>;
static void emitItem(Writer& w,int depth,const Place& p,const Catalog& defs){
    if(!defs.count(p.id))throw 1;
    const auto& e=defs.at(p.id);
    w.put(depth);w.put(p.id);w.put(e.kind);w.put(p.x);w.put(p.y);
    w.put(e.w);w.put(e.h);w.put(e.color);w.put(e.opacity);
    w.text(p.name);w.text(e.content);w.put(unsigned(e.points.size()));
    for(auto pt:e.points){w.put(pt.x);w.put(pt.y);}
    if(e.kind==1||e.kind==4){
        if(w.out.size()+e.stream.size()>67108864)throw 1;
        w.out.insert(w.out.end(),e.stream.begin(),e.stream.end());
    }
}
// 子精灵只接受已定义的路径与文本，拒绝循环引用、脚本和未处理的显示标签。
static Bytes subTimeline(Reader& r,int kind,const Catalog& defs){
    Writer w;
    int frames=kind==4?4:int(r.u(2));
    if(!frames)throw 1;
    w.put(frames);
    auto emit=[&](const std::map<int,Place>& objects){
        w.put(unsigned(objects.size()));
        for(auto& [depth,p]:objects){
            auto i=defs.find(p.id);
            if(i==defs.end() || (i->second.kind!=2 && i->second.kind!=3))throw 2;
            emitItem(w,depth,p,defs);
        }
    };
    if(kind==4){
        std::map<int,Place> states[4];
        for(int flags=r.u();flags;flags=r.u()){
            if(flags>15)throw 2;
            Place p;p.id=r.u(2);int depth=r.u(2);p.matrix(r);
            for(int j=0;j<4;j++)if(flags&(1<<j))states[j][depth]=p;
        }
        if(r.pos()<r.end && r.u()!=0)throw 2;
        for(auto& state:states)emit(state);
    }else{
        std::map<int,Place> display;
        auto limit=r.end;
        int seen=0;
        for(;;){
            unsigned h=r.u(2),tag=h>>6,n=h&63;
            if(n==63)n=r.u(4);
            if(r.pos()+n>limit)throw 1;
            r.end=r.pos()+n;
            if(!tag)break;
            if(tag==1){emit(display);++seen;}
            else if(tag!=43)placement(r,tag,display);
            size_t next=r.end;r.end=limit;r.seek(next);
        }
        if(frames!=seen)throw 1;
        r.end=limit;
    }
    return std::move(w.out);
}
Text convert(const Bytes& data,Bytes& dest){
    if(data.size()<12||data.size()>67108864||memcmp(data.data(),"FWS",3))return L"只支持未压缩的 FWS 动画";
    try{
        Reader r(data);
        r.seek(4);if(r.u(4)!=data.size())throw 1;
        RECT rect=r.rect();
        int width=(rect.right-rect.left)/20,height=(rect.bottom-rect.top)/20;
        int rate=r.u(2)/256,frames=r.u(2);
        if(width<=0||height<=0||!frames||!rate||width>32768||height>32768)throw 1;
        std::map<int,Element> definitions;
        std::map<int,Place> display;
        Writer w;
        w.put(0x41564359);w.put(1);w.put(width);w.put(height);w.put(rate);w.put(frames);
        int seen=0,slots=0;
        size_t stored=0;
        bool ended=false;
        while(r.pos()<data.size()){
            unsigned head=r.u(2),tag=head>>6,n=head&63;
            if(n==63)n=r.u(4);
            size_t end=r.pos()+n;
            if(end>data.size())throw 1;
            r.end=end;
            if(!tag){ended=true;break;}
            if(tag==1){
                if(++seen>frames || (slots+=int(display.size()))>100000)throw 1;
                w.put(unsigned(display.size()));
                for(auto& [depth,p]:display)emitItem(w,depth,p,definitions);
            } else if(tag==7||tag==39){
                int id=r.u(2);
                if(definitions.count(id))throw 1;
                auto& e=definitions[id];e.kind=tag==7?4:1;
                e.stream=subTimeline(r,e.kind,definitions);
                if((stored+=e.stream.size())>67108864)throw 1;
            } else if(tag==2||tag==22||tag==32){
                int id=r.u(2);
                auto& e=definitions[id];e.kind=2;shape(r,e,tag);
            } else if(tag==37){
                auto& e=definitions[r.u(2)];e.kind=3;
                RECT box=r.rect();e.w=(box.right-box.left)/20;e.h=(box.bottom-box.top)/20;
                int flags=r.u(),more=r.u();
                if(more&128)throw 2;
                if(flags&1){r.u(2);r.u(2);}
                if(flags&4){e.color=r.u(3);r.u();}
                if(flags&2)r.u(2);
                if(more&32)r.seek(r.pos()+9);
                r.string();
                if(flags&128)e.content=r.string();
            } else if(tag!=9&&tag!=43&&tag!=69&&tag!=77&&tag!=65)placement(r,tag,display);
            r.end=data.size();r.seek(end);
        }
        if(!ended||seen!=frames)throw 1;
        dest.swap(w.out);return {};
    }catch(int code){return code==2?L"包含不支持的绘制样式、标签或脚本":L"动画数据损坏或超出限制";}
}
static Text readText(Reader& r){
    unsigned n=r.u(2); Text s;
    while(n--)s+=wchar_t(r.u(2));
    return s;
}
static Object readItem(Reader& r,HWND target,int& remaining,int rate,bool nested){
    if(--remaining<0)throw 1;
    int id=r.u(4),kind=r.u(4);
    if(id<1||id>65535||kind<1||kind>4||(nested && kind!=2 && kind!=3))throw 1;
    Object item=create(kind,id,target);
    auto& e=*item.p;
    e.x=int(r.u(4));e.y=int(r.u(4));e.w=r.u(4);e.h=r.u(4);e.color=r.u(4);e.opacity=r.u(4);
    if(e.w<0||e.h<0||e.w>10000000||e.h>10000000||e.opacity<0||e.opacity>100)throw 1;
    e.name=readText(r);e.content=readText(r);
    unsigned np=r.u(4);if(np>65536)throw 1;
    while(np--)e.points.push_back({LONG(r.u(4)),LONG(r.u(4))});
    if(kind==1||kind==4){
        unsigned frames=r.u(4);
        if(!frames||frames>65535||(kind==4&&frames!=4)||frames>unsigned(remaining))throw 1;
        remaining-=int(frames);e.rate=rate;
        for(unsigned i=0;i<frames;i++){
            Object frame=create(5,i,target);
            unsigned n=r.u(4);
            if(n>unsigned(remaining))throw 1;
            for(unsigned j=0;j<n;j++){
                int depth=r.u(4);
                Object child=readItem(r,target,remaining,rate,true);
                if(kind==4)e.parts[{int(i),int(j)}]=child;
                else{
                    Object layer=create(6,depth,target);layer.p->depth=depth;
                    layer.p->children.push_back(child);frame.p->children.push_back(layer);
                }
            }
            if(kind==1)e.children.push_back(frame);
        }
    }
    return item;
}
bool Movie::load(const Bytes& data){
    if(data.size()<24 || data.size()>67108864)return false;
    try {
        Reader r(data);
        if(r.u(4)!=0x41564359||r.u(4)!=1)return false;
        int w=r.u(4),h=r.u(4),rate=r.u(4),count=r.u(4);
        if(w<=0||h<=0||w>32768||h>32768||rate<=0||rate>1000||count<1||count>65535)return false;
        HWND target=(HWND)window;
        auto sprite=create(1,0,target);sprite.p->rate=rate;sprite.p->w=w;sprite.p->h=h;
        std::map<int,Object> defs;
        int remaining=100000;
        for(int i=0;i<count;i++){
            Object frame=create(5,i,target);
            unsigned n=r.u(4);if(n>unsigned(remaining))return false;
            while(n--){
                int depth=r.u(4);
                auto layer=create(6,depth,target),item=readItem(r,target,remaining,rate,false);
                layer.p->depth=depth;
                defs.emplace(item.p->id,item);
                layer.p->children.push_back(item);frame.p->children.push_back(layer);
            }
            sprite.p->children.push_back(frame);
        }
        if(r.pos()!=data.size())return false;
        definitions.swap(defs);root=sprite;width=w;height=h;root.p->redraw();return true;
    }catch(int){return false;}
}
