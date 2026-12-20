static int clampNum(double v){return int(std::clamp(v,-10000000.,10000000.));}
int Sprite::width()const{return clampNum(double(w)*sx/1000);}
int Sprite::height()const{return clampNum(double(h)*sy/1000);}
static RECT box(const Sprite& s,int x=INT_MIN,int y=INT_MIN){
    if(x==INT_MIN)x=s.x;if(y==INT_MIN)y=s.y;
    return {x,y,clampNum(double(x)+s.width()),clampNum(double(y)+s.height())};
}
void Scene::refresh(){if(window)InvalidateRect((HWND)window,nullptr,FALSE);}
Sprite& Scene::item(int id){
    auto it=objects.find(id);if(it!=objects.end())return it->second;
    dummy={};return dummy;
}
std::vector<int> Scene::order(){
    std::vector<int> ids;
    for(auto& p:objects)ids.push_back(p.first);
    std::stable_sort(ids.begin(),ids.end(),[&](int x,int y){return item(x).z<item(y).z;});return ids;
}
int Scene::add(const Sprite* p,int x,int y,bool visible,const wchar_t* extra){
    Sprite s=p?*p:Sprite{};
    s.x=x==INT_MIN?s.x:x;s.y=y==INT_MIN?s.y:y;s.visible=visible;s.extra=extra;
    if(serial==INT_MAX)return -1;
    objects[++serial]=std::move(s);refresh();return serial;
}
int Scene::copy(int i,int x,int y,bool visible,const wchar_t* extra){
    return objects.count(i)?add(&item(i),x,y,visible,extra):-1;
}
int Scene::find(const wchar_t* t){for(auto& [id,s]:objects)if(s.extra==t)return id;return -1;}
int Scene::hit(int i,int x,int y,const wchar_t* t,bool only){
    if(!objects.count(i))return -1;
    RECT r=box(item(i),x,y);
    for(auto& [id,s]:objects){
        if(id==i||(only&&!s.collide)||(*t&&s.extra!=t))continue;
        RECT b=box(s),z;if(IntersectRect(&z,&r,&b))return id;
    }
    return -1;
}
void Scene::collision(int i,bool enabled,const Bytes& b){auto& s=item(i);s.collide=enabled;s.bump=b;}
void Scene::label(int i,const wchar_t* text,int color){
    auto& s=item(i);s.text=text;if(color!=-1)s.color=color;
    HDC dc=GetDC((HWND)window);SIZE z{};GetTextExtentPoint32W(dc,text,int(s.text.size()),&z);ReleaseDC((HWND)window,dc);
    s.w=z.cx;s.h=z.cy;s.frames.clear();refresh();
}
void Scene::picture(int i,const Bytes& data,int key,int delay,bool append){
    init();auto& s=item(i);
    if(data.empty()){if(!append){s.frames.clear();s.w=s.h=0;refresh();}return;}
    Stream stream(data);gd::Bitmap src(stream.p);if(src.GetLastStatus()!=gd::Ok)return;
    if(!append){s.frames.clear();s.frame=0;}
    s.w=src.GetWidth();s.h=src.GetHeight();s.text.clear();
    // Expand animated GIFs once so automatic and manual stepping share one timeline.
    UINT frames=src.GetFrameCount(&gd::FrameDimensionTime);
    if(frames>1 && frames<=4096 && double(s.w)*s.h*frames<=16000000){
        Bytes timing(src.GetPropertyItemSize(PropertyTagFrameDelay));
        auto times=(gd::PropertyItem*)timing.data();
        if(timing.empty()||src.GetPropertyItem(PropertyTagFrameDelay,UINT(timing.size()),times)!=gd::Ok
            ||times->length<frames*sizeof(UINT))times=nullptr;
        for(UINT n=0;n<frames;n++){
            if(src.SelectActiveFrame(&gd::FrameDimensionTime,n)!=gd::Ok)break;
            HBITMAP image=nullptr;
            if(src.GetHBITMAP(gd::Color(255,255,255,255),&image)!=gd::Ok)break;
            auto bytes=bitmap(image);DeleteObject(image);
            int ms=times?int(std::clamp(((UINT*)times->value)[n],1u,6000u)*10):100;
            s.frames.push_back({std::move(bytes),key,ms});
        }
    }else s.frames.push_back({data,key,std::max(1,delay)});
    refresh();
}
static void sound(const Bytes& b){if(!b.empty())PlaySoundW((LPCWSTR)b.data(),nullptr,SND_MEMORY|SND_SYNC|SND_NODEFAULT);}
static Task task(int step,int delay,int distance,int duration){
    auto now=GetTickCount64();
    return {step,std::max(1,delay),distance,now+std::max(1,delay),duration>0?now+duration:0};
}
void Scene::move(int id,int step,int delay,int distance,int duration,bool stop,int edge,bool remove,const Path& path,int repeats){
    auto& s=item(id);s.motion=task(step,delay,distance,duration);s.stopHit=stop;s.stopEdge=edge;s.removeEnd=remove;
    s.route=path;s.point=0;s.repeats=repeats;
}
static void forward(Sprite& s,int distance){
    double angle=s.angle*0.017453292519943295;
    s.x=clampNum(round(s.x+distance*cos(angle)));s.y=clampNum(round(s.y+distance*sin(angle)));
}
static int boundary(const Sprite& s,int x,int y,HWND w){
    RECT r=box(s,x,y),client{0,0,640,480};if(w)GetClientRect(w,&client);
    if(r.right<0||r.bottom<0||r.left>client.right||r.top>client.bottom)return -1;
    return (r.left<=0)|((r.top<=0)<<1)|((r.right>=client.right)<<2)|((r.bottom>=client.bottom)<<3);
}
static int paintOp(Scene&,int,int,int,int,int,int,int,int,int);
int Scene::op(int k,int a,int b,int c,int d,int e,int f,int g,int h,int j,int l,int m){
    if(k>=97&&k<=115)return paintOp(*this,k,a,b,c,d,e,f,g,h);
    auto& s=item(a);
    if(k==36||k==37||k==45||k==47||k==48||k==50||k==52||k==56||k==63||k==65||k==66||
       k==68||k==69||k==77||k==84||k==94||k==95)refresh();
    switch(k){
    case 33:return base.width();case 34:return base.height();
    case 36:sound(s.sound);return objects.erase(a);
    case 37:objects.clear();break;
    case 38:return int(objects.size());
    case 39:return a>=0&&size_t(a)<objects.size()?order()[a]:-1;
    case 40:return objects.count(a);
    case 43:return s.color;
    case 45:s.light=b;break;case 46:return s.light;
    case 47:s.tint=b;s.strength=c;break;
    case 48:s.alpha=std::clamp(b,0,100);break;case 49:return s.alpha;
    case 50:s.z=b;break;case 51:return s.z;
    case 52:s.visible=b;break;case 53:return s.visible;
    case 56:if(d&&s.collide&&hit(a,b,c,L"",true)>=0)sound(s.bump);else{s.x=b;s.y=c;}break;
    case 57:return s.x;case 58:return s.y;case 59:return s.width();case 60:return s.height();
    case 63:s.angle=b%360;return s.angle;case 64:return s.angle;
    case 65:s.angle=(s.angle+b%360)%360;break;case 66:s.follow=b;break;case 67:return s.follow;
    case 68:forward(s,b);break;case 69:s.sx=b;s.sy=c<0?b:c;break;
    case 70:return s.sx;case 71:return s.sy;
    case 73:s.motion={};break;case 74:s.rotation=task(b,c,d,e);break;case 75:s.rotation={};break;
    case 76:{int args[]={a,b,c,d,e,f,g,h,j,l,m};std::copy(args,args+11,buttons);keyboard=a;break;}
    case 77:s.loops=b;s.destroy=c;s.gap=std::clamp(d,0,3600000);s.pause=std::clamp(e,0,3600000);
        s.next=GetTickCount64()+(s.frames.empty()?0:s.frames[s.frame].delay)+s.gap;break;
    case 78:{auto ids=order();for(auto it=ids.rbegin();it!=ids.rend();++it){
        auto& obj=item(*it);auto r=box(obj);if(obj.visible&&PtInRect(&r,{a,b}))return *it;}return -1;}
    case 79:{RECT r1=box(s),r2=box(item(b)),r;return IntersectRect(&r,&r1,&r2);}
    case 81:return boundary(s,b,c,(HWND)window);
    case 82:{auto r=box(s,b,c);return r.left>=d&&r.top>=e&&r.right<=double(d)+f&&r.bottom<=double(e)+g;}
    case 84:if(a!=b&&objects.count(a)&&objects.count(b)){
        auto& other=item(b);int x=other.x,y=other.y;other.x=s.x+c;other.y=s.y+d;
        auto all=std::move(objects);objects.emplace(a,all.at(a));objects.emplace(b,all.at(b));
        auto data=capture(s.x,s.y,std::max(s.width(),c+other.width()),std::max(s.height(),d+other.height()),-1);
        objects=std::move(all);other.x=x;other.y=y;if(!data.empty()){picture(a,data,-1,0,false);objects.erase(b);}
    }break;
    case 86:s.expires=b>0?GetTickCount64()+b:0;break;
    case 90:s.type=b;break;case 91:return s.type;
    case 92:keys[b]=task(1,a,0,0);break;case 93:keys.clear();break;
    case 94:if(!s.frames.empty())s.frame=(s.frame+1)%s.frames.size();break;
    case 95:s.flip=b&3;break;case 96:return s.flip;
    case 116:return (GetAsyncKeyState(a)&0x8000)!=0;
    }
    return 0;
}
void Scene::tick(){
    auto now=GetTickCount64();bool changed=false;
    for(auto& [key,t]:keys)if(now>=t.next){
        t.next=now+t.delay;
        if(GetAsyncKeyState(key)&0x8000)PostMessageW((HWND)window,WM_KEYDOWN,key,0);
    }
    for(auto it=objects.begin();it!=objects.end();){
        auto& s=it->second;int id=it->first;bool remove=s.expires&&now>=s.expires;
        if(id==keyboard&&now>=keyTime){
            keyTime=now+std::max(1,buttons[2]);
            for(int n=5;n<11;n++)if(buttons[n]&&(GetAsyncKeyState(buttons[n])&0x8000)){
                int dx[]={0,0,-1,1},dy[]={-1,1,0,0};
                if(n<9){
                    int x=s.x+dx[n-5]*buttons[1],y=s.y+dy[n-5]*buttons[1];
                    if(!buttons[3]||hit(id,x,y,L"",true)<0){s.x=x;s.y=y;}
                    if(buttons[4])s.angle=n==5?-90:n==6?90:n==7?180:0;
                }else s.angle=(s.angle+(n==9?-1:1)*buttons[1])%360;
                changed=true;
            }
        }
        for(auto t:{&s.motion,&s.rotation})if(t->delay&&now>=t->next){
            changed=true;t->next=now+t->delay;
            bool done=t->end&&now>=t->end;
            int step=t->step;
            if(t->remaining>0){
                int dist=std::min(t->remaining,abs(clampNum(step)));step=step<0?-dist:dist;
                t->remaining-=dist;done|=!t->remaining;
            }
            if(t==&s.rotation)s.angle=(s.angle+step%360)%360;
            else{
                if(s.route.size()>=2){
                    s.x=s.route[s.point++];s.y=s.route[s.point++];
                    if(s.point+1>=s.route.size()){s.point=0;if(s.repeats>0)done|=!--s.repeats;}
                }else forward(s,step);
                if(s.stopHit&&hit(id,s.x,s.y,L"",true)>=0){done=true;sound(s.bump);}
                if(s.stopEdge&&(boundary(s,s.x,s.y,(HWND)window)&s.stopEdge))done=true;
                if(done&&s.removeEnd)remove=true;
            }
            if(done)*t={};
        }
        if(s.loops>=0&&!s.frames.empty()&&now>=s.next){
            changed=true;s.next=now+s.gap;
            if(++s.frame>=int(s.frames.size())){
                s.frame=0;s.next+=std::max(0,s.pause);
                if(s.loops>0&&!--s.loops){s.loops=-1;remove|=s.destroy;s.frame=int(s.frames.size())-1;}
            }
            s.next+=std::max(1,s.frames[s.frame].delay);
        }
        if(remove){sound(s.sound);it=objects.erase(it);changed=true;}else ++it;
    }
    if(changed)refresh();
}
