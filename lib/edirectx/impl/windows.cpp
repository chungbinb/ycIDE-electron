#include "../include/yc_edirectx.hpp"
#include <windows.h>
#include <commctrl.h>
#include <mmsystem.h>
#include <dsound.h>
#include <xinput.h>
#include <shellapi.h>
#include <fstream>
#include <filesystem>
#include <algorithm>
#include <array>
#include <cmath>
#include <map>
namespace ycdx{
using Args=std::array<Value,12>;
struct Surface{
    HDC dc=CreateCompatibleDC(nullptr);HBITMAP bm=nullptr;HGDIOBJ old=nullptr;HFONT font=nullptr;
    int w=0,h=0,key=0;unsigned* pixels=nullptr;Array mask;bool locked=false;
    ~Surface(){if(old)SelectObject(dc,old);DeleteDC(dc);if(bm)DeleteObject(bm);if(font)DeleteObject(font);}
    bool make(int x,int y){
        if(x<=0||y<=0||1LL*x*y>24000000)return false;
        BITMAPINFO info{};info.bmiHeader={40,x,-y,1,32,BI_RGB};
        void* data;auto next=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&data,nullptr,0);if(!next)return false;
        auto prev=SelectObject(dc,next);if(!old)old=prev;else DeleteObject(bm);
        bm=next;pixels=(unsigned*)data;w=x;h=y;mask.clear();SetBkMode(dc,TRANSPARENT);return true;
    }
    bool load(Text file){
        auto img=(HBITMAP)LoadImageW(nullptr,file.c_str(),IMAGE_BITMAP,0,0,LR_LOADFROMFILE|LR_CREATEDIBSECTION);
        if(!img)return false;BITMAP desc{};GetObjectW(img,sizeof desc,&desc);
        bool ok=make(desc.bmWidth,desc.bmHeight);
        if(ok){auto tmp=CreateCompatibleDC(dc);auto save=SelectObject(tmp,img);ok=BitBlt(dc,0,0,w,h,tmp,0,0,SRCCOPY);SelectObject(tmp,save);DeleteDC(tmp);}
        DeleteObject(img);return ok;
    }
    bool save(Text file){
        if(!bm)return false;GdiFlush();std::ofstream f(std::filesystem::path(file),std::ios::binary);
        BITMAPFILEHEADER head{0x4d42,DWORD(54+w*h*4),0,0,54};BITMAPINFOHEADER b{40,w,-h,1,32,BI_RGB};
        f.write((char*)&head,14).write((char*)&b,40).write((char*)pixels,w*h*4);f.close();return bool(f);
    }
    bool valid(int x,int y){return x>=0&&x<w&&y>=0&&y<h;}
    static unsigned rgb(unsigned v){return RGB(GetBValue(v),GetGValue(v),GetRValue(v));}
    static unsigned mix(unsigned dst,unsigned src,int a){
        a=std::clamp(a,0,255);unsigned r=0;
        for(int i=0;i<=16;i+=8)r|=((((src>>i)&255)*a+((dst>>i)&255)*(255-a))/255)<<i;
        return r;
    }
    bool draw(Surface& dest,int x,int y,Rect rc,int mode,double param,double extra){
        if(!bm||!dest.bm)return false;
        int left=rc.左边,top=rc.顶边,width=(rc.右边?rc.右边:w)-left,height=(rc.底边?rc.底边:h)-top;
        if(!valid(left,top)||width<=0||height<=0||width>w-left||height>h-top)return false;
        bool transparent=mode==134||mode==135||mode==137||mode==139||mode==141||mode==143||mode==145||mode==147||mode==148||mode==149||mode==152||mode==155;
        double scale=mode>=154?extra:mode==149||mode==150?param:1;
        double sx=mode==151||mode==152?param/width:scale,sy=mode==151||mode==152?extra/height:scale;
        if(sx<=0||sy<=0||!std::isfinite(sx+sy)||sx*width>65536||sy*height>65536)return false;
        double angle=mode>=154?param*0.01745329252:0,co=cos(angle),si=sin(angle);
        double cx=x+width*sx/2,cy=y+height*sy/2;
        int radius=int(std::hypot(width*sx,height*sy)/2)+1;
        GdiFlush();std::vector<unsigned> snapshot;
        if(this==&dest)snapshot.assign(pixels,pixels+w*h);
        auto src=snapshot.empty()?pixels:snapshot.data();
        for(int j=std::max(0,int(cy)-radius);j<std::min(dest.h,int(cy)+radius+1);j++)
        for(int i=std::max(0,int(cx)-radius);i<std::min(dest.w,int(cx)+radius+1);i++){
            double dx=i+.5-cx,dy=j+.5-cy;
            int u=int(floor((dx*co+dy*si)/sx+width*.5)),v=int(floor((dy*co-dx*si)/sy+height*.5));
            if(u<0||u>=width||v<0||v>=height)continue;
            if(mode==136||mode==137)u=width-1-u;if(mode==138||mode==139)v=height-1-v;
            int index=(top+v)*w+left+u;unsigned color=src[index]&0xffffff;
            if(transparent&&color==rgb(key))continue;
            auto& dst=dest.pixels[j*dest.w+i];int alpha=255;
            if(mode==140||mode==141||mode==146||mode==147)alpha=128;
            if(mode>=142&&mode<=145||mode==153)alpha=int(param);
            if(mode>=144&&mode<=147)color=0;
            if(mode==148&&index<mask.size())alpha=int(mask[index]);
            dst=alpha==255?color:mix(dst,color,alpha);
        }return true;
    }
};
struct Input{
    HWND window=nullptr;bool active[3]{true,true,true},exclusive[3]{};
    POINT mouse{},joy{},delta{},jd{};RECT bounds[2]{{-32768,-32768,32767,32767},{-32768,-32768,32767,32767}};
    double speed[2]{1,1};int wheel=0,interval=0;ULONGLONG last=0;
    static LRESULT CALLBACK hook(HWND w,UINT m,WPARAM a,LPARAM b,UINT_PTR id,DWORD_PTR ref){
        auto p=(Input*)ref;if(m==WM_MOUSEWHEEL)p->wheel+=GET_WHEEL_DELTA_WPARAM(a);
        if(m==WM_NCDESTROY){p->window=nullptr;RemoveWindowSubclass(w,hook,id);}
        return DefSubclassProc(w,m,a,b);
    }
    ~Input(){if(window)RemoveWindowSubclass(window,hook,(UINT_PTR)this);}
    Value run(int k,const Args& a){
        int x=a[0].integer(),y=a[1].integer();XINPUT_STATE state{};bool connected=XInputGetState(0,&state)==0;
        auto pair=[&](POINT p){a[0].set(p.x);a[1].set(p.y);return true;};
        switch(k){
        case 14:if(window)RemoveWindowSubclass(window,hook,(UINT_PTR)this);window=(HWND)(intptr_t)a[0].n;GetCursorPos(&mouse);
            return IsWindow(window)&&SetWindowSubclass(window,hook,(UINT_PTR)this,(DWORD_PTR)this);
        case 15:{
            auto now=GetTickCount64();if(now-last<interval)return true;last=now;
            bool focus=GetForegroundWindow()==GetAncestor(window,GA_ROOT);
            if(active[0]&&(!exclusive[0]||focus)){POINT p;GetCursorPos(&p);delta={LONG((p.x-mouse.x)*speed[0]),LONG((p.y-mouse.y)*speed[0])};mouse=p;}
            if(connected&&active[2]&&(!exclusive[2]||focus)){auto& g=state.Gamepad;POINT p{g.sThumbLX,g.sThumbLY};jd={LONG((p.x-joy.x)*speed[1]),LONG((p.y-joy.y)*speed[1])};joy=p;}return true;
        }
        case 18:case 19:if(x>a[2].integer()||y>a[3].integer())return false;bounds[19-k]={x,y,a[2].integer(),a[3].integer()};break;
        case 20:case 21:speed[k-20]=a[0].n;break;
        case 22:case 23:case 24:case 25:{
            int i=(k-22)/2;auto& b=bounds[i];if(!(k%2)){x=std::clamp<LONG>(x,b.left,b.right);y=std::clamp<LONG>(y,b.top,b.bottom);}
            (i?joy:mouse)={x,y};break;
        }
        case 26:case 30:{auto p=k==26?mouse:joy;auto b=bounds[k==30];return pair({std::clamp(p.x,b.left,b.right),std::clamp(p.y,b.top,b.bottom)});}
        case 27:return pair(mouse);case 28:return pair(delta);case 29:a[1].set(wheel);wheel=0;break;
        case 31:return pair(joy);case 32:return pair(jd);
        case 33:case 34:return (intptr_t)ShellExecuteW((HWND)(intptr_t)a[0].n,L"open",L"control.exe",k==33?L"main.cpl":L"joy.cpl",nullptr,SW_SHOW)>32;
        case 35:for(int i=0;i<3;i++)active[i]=a[i].ok();break;
        case 38:interval=std::max(0,x);break;
        case 39:case 40:{WORD s=k==40?0:WORD(std::clamp(x,0,65535));XINPUT_VIBRATION v{s,s};return XInputSetState(0,&v)==0;}
        case 41:case 42:case 43:exclusive[k-41]=x;break;
        case 46:return active[1]&&window&&GetForegroundWindow()==GetAncestor(window,GA_ROOT)?int(GetKeyState(x)):0;
        case 50:case 51:return speed[k-50];
        case 52:return connected;case 53:return GetSystemMetrics(SM_MOUSEPRESENT)!=0;case 55:return connected?14:0;
        case 59:{wchar_t s[128]{};if(!GetKeyNameTextW(MapVirtualKeyW(x,MAPVK_VK_TO_VSC)<<16,s,128))return false;a[1].write(s);break;}
        default:return false;
        }return true;
    }
};
struct Audio{
    IDirectSound8* device=nullptr;IDirectSoundBuffer* buffer=nullptr;IDirectSound3DBuffer* spatial=nullptr;IDirectSound3DListener* listener=nullptr;
    HWND hwnd=nullptr;bool loop=false,enabled=false;int tracks=0;std::map<int,int> lengths;
    Text alias=L"yc"+std::to_wstring((uintptr_t)this);
    ~Audio(){if(buffer)buffer->Release();if(spatial)spatial->Release();if(listener)listener->Release();if(device)device->Release();mciSendStringW((L"close "+alias).c_str(),nullptr,0,nullptr);}
    bool load(Audio&,Text);
    Value run(int,const Args&);
};
struct State{
    Surface surface;Object front{nullptr},back{nullptr};HWND hwnd=nullptr;bool full=false,vram=false;
    std::weak_ptr<State> prev,next;int shadowY=0,depth=32,x=0,y=0,fw=0,fh=0,frames=0;
    double attrs[284]{};std::vector<Color> palette=std::vector<Color>(256);
    Input input;Audio audio;
    State(){attrs[265]=1;attrs[270]=255;}
    Value screen(int,const Args&);
    Value sprite(int,const Args&);
};
Object::Object():p(std::make_shared<State>()){}
Object& device(const wchar_t* name){static thread_local std::map<Text,Object> registry;return registry[name];}
bool Audio::load(Audio& owner,Text file){
    if(!owner.device)return false;
    std::ifstream in(std::filesystem::path(file),std::ios::binary);char riff[12];WAVEFORMATEX fmt{};std::vector<char> data;
    if(!in.read(riff,12)||memcmp(riff,"RIFF",4)||memcmp(riff+8,"WAVE",4))return false;
    DWORD tag,size;
    while(in.read((char*)&tag,4)&&in.read((char*)&size,4)){
        if(size>128*1024*1024)return false;
        if(tag==mmioFOURCC('f','m','t',' ')){
            if(size<16||!in.read((char*)&fmt,16))return false;in.ignore(size-16);
        }else if(tag==mmioFOURCC('d','a','t','a')){data.resize(size);if(!in.read(data.data(),size))return false;}
        else in.ignore(size);if(size%2)in.ignore(1);
    }
    if(fmt.wFormatTag!=WAVE_FORMAT_PCM||data.empty())return false;
    DSBUFFERDESC desc{};desc.dwSize=sizeof desc;desc.dwBufferBytes=data.size();desc.lpwfxFormat=&fmt;
    desc.dwFlags=DSBCAPS_CTRLVOLUME|DSBCAPS_CTRLFREQUENCY|(fmt.nChannels==1&&(enabled||owner.enabled)?DSBCAPS_CTRL3D:DSBCAPS_CTRLPAN);
    IDirectSoundBuffer* tmp=nullptr;if(FAILED(owner.device->CreateSoundBuffer(&desc,&tmp,nullptr)))return false;
    void* dst;DWORD len;if(FAILED(tmp->Lock(0,data.size(),&dst,&len,nullptr,nullptr,0))){tmp->Release();return false;}
    memcpy(dst,data.data(),len);tmp->Unlock(dst,len,nullptr,0);
    if(buffer)buffer->Release();if(spatial){spatial->Release();spatial=nullptr;}
    buffer=tmp;buffer->QueryInterface(IID_IDirectSound3DBuffer,(void**)&spatial);loop=owner.loop;
    return true;
}
Value Audio::run(int k,const Args& a){
    int x=a[0].integer(),y=a[1].integer(),z=a[2].integer();
    auto send=[&](Text s){return !mciSendStringW(s.c_str(),nullptr,0,hwnd);};
    auto status=[&](Text what){wchar_t b[128]{};return !mciSendStringW((L"status "+alias+L" "+what).c_str(),b,128,nullptr)?_wtoi(b):0;};
    switch(k){
    case 195:hwnd=(HWND)(intptr_t)a[0].n;break;
    case 196:send(L"close "+alias);return send(L"open \""+a[0].text+L"\" type sequencer alias "+alias)&&send(L"play "+alias);
    case 197:case 209:return send(L"stop "+alias);
    case 198:return send(L"pause "+alias);case 199:return send(L"resume "+alias);
    case 200:return send(L"seek "+alias+L" to start")&&send(L"play "+alias);
    case 203:return tracks;case 204:tracks=x;break;case 205:return status(L"length");
    case 206:lengths[x]=y;break;case 207:return lengths.count(x)?lengths[x]:status(L"length track "+std::to_wstring(x));
    case 208:return send(L"set "+alias+L" time format tmsf")&&send(L"play "+alias+L" from "+std::to_wstring(x));
    case 210:send(L"close "+alias);if(!send(L"open cdaudio alias "+alias))return 0;send(L"set "+alias+L" time format milliseconds");return tracks=status(L"number of tracks");
    case 213:
        hwnd=(HWND)(intptr_t)a[0].n;
        if(!device&&FAILED(DirectSoundCreate8(nullptr,&device,nullptr)))return false;
        return SUCCEEDED(device->SetCooperativeLevel(hwnd?hwnd:GetDesktopWindow(),y?DSSCL_PRIORITY:DSSCL_NORMAL));
    case 214:{
        if(!device)return false;if(listener)return true;
        DSBUFFERDESC desc{};desc.dwSize=sizeof desc;desc.dwFlags=DSBCAPS_PRIMARYBUFFER|DSBCAPS_CTRL3D;
        IDirectSoundBuffer* primary=nullptr;if(FAILED(device->CreateSoundBuffer(&desc,&primary,nullptr)))return false;
        enabled=SUCCEEDED(primary->QueryInterface(IID_IDirectSound3DListener,(void**)&listener));primary->Release();return enabled;
    }
    case 215:{DSCAPS caps{sizeof caps};return device&&SUCCEEDED(device->GetCaps(&caps));}
    case 217:loop=x;break;
    case 218:return listener&&SUCCEEDED(listener->SetDistanceFactor(a[0].n,0))&&SUCCEEDED(listener->SetRolloffFactor(a[1].n,0))&&SUCCEEDED(listener->SetDopplerFactor(a[2].n,0));
    case 219:return listener&&SUCCEEDED(listener->SetPosition(a[0].n,a[1].n,a[2].n,0))&&SUCCEEDED(listener->SetOrientation(a[3].n,a[4].n,a[5].n,a[6].n,a[7].n,a[8].n,0));
    case 222:case 223:{DWORD v=MAKELONG(x*257,y*257);return !(k==222?midiOutSetVolume((HMIDIOUT)(intptr_t)-1,v):waveOutSetVolume((HWAVEOUT)(intptr_t)-1,v));}
    case 225:case 226:{DWORD v=0;if(k==225)midiOutGetVolume((HMIDIOUT)(intptr_t)-1,&v);else waveOutGetVolume((HWAVEOUT)(intptr_t)-1,&v);return (x?HIWORD(v):LOWORD(v))/257;}
    case 230:return a[0].object.p&&load(a[0].object.p->audio,a[1].text);
    case 244:enabled=true;return !buffer||spatial!=nullptr;
    default:{
        if(!buffer)return false;LONG level=0;DWORD n=0;
        switch(k){
        case 231:case 232:case 233:
            if(k==232){buffer->SetPan(x);buffer->SetVolume(y);buffer->SetFrequency(z);}
            if(k==233&&(!spatial||FAILED(spatial->SetPosition(x,y,z,0))))return false;
            buffer->SetCurrentPosition(0);return SUCCEEDED(buffer->Play(0,0,loop||a[k==231?0:3].ok()?DSBPLAY_LOOPING:0));
        case 234:return SUCCEEDED(buffer->Stop());
        case 235:return SUCCEEDED(buffer->SetVolume(x));case 236:buffer->GetVolume(&level);return int(level);
        case 237:return SUCCEEDED(buffer->SetPan(x));case 238:buffer->GetPan(&level);return int(level);
        case 239:return SUCCEEDED(buffer->SetFrequency(x));case 240:buffer->GetFrequency(&n);return int(n);
        case 241:return SUCCEEDED(buffer->GetStatus(&n))&&(n&DSBSTATUS_PLAYING);
        case 242:return spatial&&SUCCEEDED(spatial->SetConeOrientation(a[0].n,a[1].n,a[2].n,0))&&SUCCEEDED(spatial->SetConeAngles(a[3].integer(),a[4].integer(),0))&&SUCCEEDED(spatial->SetConeOutsideVolume(a[5].integer(),0));
        case 243:return spatial&&SUCCEEDED(spatial->SetMode(x,0))&&SUCCEEDED(spatial->SetMinDistance(a[1].n,0))&&SUCCEEDED(spatial->SetMaxDistance(a[2].n,0))&&SUCCEEDED(spatial->SetVelocity(a[3].n,a[4].n,a[5].n,0));
        default:return false;
        }
    }}return true;
}
Value State::screen(int k,const Args& a){
    int u=a[0].integer(),v=a[1].integer(),w=a[2].integer(),z=a[3].integer();
    auto make=[&](int width,int height){
        Object f,b;if(!f.p->surface.make(width,height)||!b.p->surface.make(width,height))return false;
        front=f;back=b;return true;
    };
    auto show=[&](){
        if(!front.p||!IsWindow(hwnd))return false;
        auto& s=front.p->surface;RECT r;GetClientRect(hwnd,&r);auto dc=GetDC(hwnd);
        auto ok=StretchBlt(dc,0,0,r.right,r.bottom,s.dc,0,0,s.w,s.h,SRCCOPY);ReleaseDC(hwnd,dc);return ok!=0;
    };
    DEVMODEW mode{};mode.dmSize=sizeof mode;
    switch(k){
    case 63:case 64:hwnd=(HWND)(intptr_t)a[0].n;depth=k==64?32:z;full=k==63;
        if(!make(v,w))return false;
        if(full&&IsWindow(hwnd))SetWindowPos(hwnd,HWND_TOP,0,0,GetSystemMetrics(SM_CXSCREEN),GetSystemMetrics(SM_CYSCREEN),SWP_SHOWWINDOW);
        return true;
    case 65:return back.p&&back.p->surface.load(a[0].text);
    case 66:{
        std::ifstream f(std::filesystem::path(a[0].text),std::ios::binary);BITMAPFILEHEADER file;BITMAPINFOHEADER bi;
        if(!f.read((char*)&file,sizeof file)||file.bfType!=0x4d42||!f.read((char*)&bi,sizeof bi)||bi.biBitCount>8)return false;
        f.seekg(sizeof file+bi.biSize);for(int i=0;i<256&&i<(1<<bi.biBitCount);i++){RGBQUAD c;if(!f.read((char*)&c,4))return false;palette[i]={c.rgbRed,c.rgbGreen,c.rgbBlue,0};}return true;
    }
    case 67:return back.p&&back.run(124,{u}).ok();
    case 69:if(!back.p)return false;std::swap(front,back);return show();
    case 70:if(u<0||u>=256)return false;palette[u]={v,w,z,0};break;
    case 73:if(!a[2].colors||u<0||u>256||v<0||v>256-u)return false;a[2].colors->assign(palette.begin()+u,palette.begin()+u+v);break;
    case 74:for(auto& c:palette)c={u,v,w,0};break;
    case 75:for(auto& c:palette){int g=(c.红色值*30+c.绿色值*59+c.兰色值*11)/100;c={g,g,g,c.透明值};}break;
    case 76:case 77:case 78:case 98:case 99:{
        if(!front.p||!back.p)return false;
        if(k==76&&a[1].colors)std::copy_n(a[1].colors->begin(),std::min<size_t>(256,a[1].colors->size()),palette.begin());
        auto& f=front.p->surface;auto& b=back.p->surface;if(f.w!=b.w||f.h!=b.h)return false;
        GdiFlush();std::vector<unsigned> src(f.pixels,f.pixels+f.w*f.h);
        for(int step=1;step<=16;step++){
            for(int j=0;j<f.w*f.h;j++)f.pixels[j]=Surface::mix(src[j],k==76||k==99?b.pixels[j]:k==78?Surface::rgb(RGB(u,v,w)):0,step*255/16);
            show();Sleep(std::clamp(k==78?z:u,0,1000)/16);
        }return true;
    }
    case 79:return back.p?back.p->surface.w:0;case 80:return back.p?back.p->surface.h:0;
    case 81:return depth;case 82:return front;case 83:return back;
    case 85:{int n=0;while(EnumDisplaySettingsW(nullptr,n,&mode))n++;return n;}
    case 86:if(!EnumDisplaySettingsW(nullptr,u,&mode))return false;a[1].set(mode.dmPelsWidth);a[2].set(mode.dmPelsHeight);a[3].set(mode.dmBitsPerPel);break;
    case 87:for(int i=0;EnumDisplaySettingsW(nullptr,i,&mode);i++)if(mode.dmPelsWidth==u&&mode.dmPelsHeight==v&&mode.dmBitsPerPel==w)return true;return false;
    case 88:GdiFlush();Sleep(16);break;
    case 89:vram=u;break;
    case 92:if(!make(u,v))return false;depth=w;break;
    case 100:return full;default:return false;
    }return true;
}
Value State::sprite(int k,const Args& a){
    int u=a[0].integer(),v=a[1].integer();auto other=a[0].object.p;
    auto rect=[](State& s){
        int columns=s.fw>0?s.surface.w/s.fw:0;if(!columns)return Rect{};
        int i=int(s.attrs[254]),l=(i%columns)*s.fw,t=(i/columns)*s.fh;return Rect{l,t,l+s.fw,t+s.fh};
    };
    switch(k){
    case 247:
        fw=a[2].integer();fh=a[3].integer();frames=a[4].integer();
        if(fw<=0||fh<=0||!surface.load(a[1].text))return false;
        surface.key=GetPixel(surface.dc,0,0);return frames>0&&frames<=(surface.w/fw)*(surface.h/fh);
    case 248:x=u;y=v;break;case 249:return x;case 250:return y;
    case 251:attrs[k]=u;attrs[k+1]=v;break;
    case 267:attrs[k]=u;shadowY=v;break;
    case 252:case 253:return attrs[k-1];case 254:if(u<0||u>=frames)return false;attrs[k]=u;break;
    case 256:return frames;
    case 276:next=other;break;case 278:prev=other;break;
    case 277:case 279:{Object o(nullptr);o.p=(k==277?next:prev).lock();return o;}
    case 280:case 281:{
        if(!other||!surface.bm||!other->surface.bm)return false;
        int l=std::max(x,other->x),t=std::max(y,other->y),r=std::min(x+fw,other->x+other->fw),b=std::min(y+fh,other->y+other->fh);
        if(k==280)return r>l&&b>t;
        auto first=rect(*this),second=rect(*other);
        for(int j=t;j<b;j++)for(int i=l;i<r;i++)if(GetPixel(surface.dc,first.左边+i-x,first.顶边+j-y)!=surface.key&&GetPixel(other->surface.dc,second.左边+i-other->x,second.顶边+j-other->y)!=other->surface.key)return true;
        return false;
    }
    case 282:return attrs[263]!=0;
    case 283:{
        if(!other||!frames)return false;int mode=a[3].integer();if(mode<132||mode>155)mode=134;
        double p=mode>=154?attrs[263]:mode>=151&&mode<=152?attrs[272]:mode>=149&&mode<=150?attrs[265]:mode>=144&&mode<=147?attrs[268]:attrs[270];
        double q=mode>=154?attrs[265]:attrs[274];bool shadow=mode>=144&&mode<=147;
        return surface.draw(other->surface,x-v+(shadow?attrs[267]:0),y-a[2].integer()+(shadow?shadowY:0),rect(*this),mode,p,q);
    }
    default:if(k==255||k>=258&&k<=266&&!(k%2)||k>=269&&k<=275&&k%2)return attrs[k-1];attrs[k]=a[0].n;
    }return true;
}
Value Object::run(int k,std::initializer_list<Value> args){
    if(!p||k<2||k>283)return false;Args a{};std::copy_n(args.begin(),std::min(args.size(),a.size()),a.begin());
    auto& s=p->surface;int x=a[0].integer(),y=a[1].integer(),z=a[2].integer(),w=a[3].integer(),u=a[4].integer();
    if(k<=11){
        if(k==2)return s.load(a[1].text);
        if(k==3){if(!a[0].object.p)return false;p=a[0].object.p;return true;}
        if(k==4)p->y-=x;if(k==5)p->y+=x;if(k==6)p->x-=x;if(k==7)p->x+=x;if(k==8){p->x=x;p->y=y;}
        if(k<9)return true;if(!a[0].object.p||!s.bm)return false;
        auto& dest=a[0].object.p->surface;
        for(int i=(p->x+y)%s.w-s.w;i<dest.w;i+=s.w)for(int j=(p->y+z)%s.h-s.h;j<dest.h;j+=s.h)
            s.draw(dest,i,j,{},k==11?134:132,0,0);
        return dest.bm!=nullptr;
    }
    if(k<=59)return p->input.run(k,a);
    if(k<=100)return p->screen(k,a);
    if(k>=247)return p->sprite(k,a);
    if(k>=195)return p->audio.run(k,a);
    if(k==110)return s.make(y,z);
    if(k==111||k==186)return s.load(a[k==111?1:0].text);
    if(!s.bm)return false;
    if(k>=132&&k<=155)return a[0].object.p&&s.draw(a[0].object.p->surface,y,z,a[3].rect,k,a[4].n,a[5].n);
    auto dc=s.dc;
    if(k>=115&&k<=124){
        int color=k==124?x:k==123?a[5].integer():k<=116||k==121||k==122?w:u;
        int save=SaveDC(dc);SelectObject(dc,GetStockObject(DC_PEN));SetDCPenColor(dc,color);
        SelectObject(dc,GetStockObject(k==118||k==122||k==124?DC_BRUSH:HOLLOW_BRUSH));SetDCBrushColor(dc,color);
        switch(k){
        case 115:MoveToEx(dc,z,x,nullptr);LineTo(dc,z,y);SetPixelV(dc,z,y,color);break;
        case 116:MoveToEx(dc,x,z,nullptr);LineTo(dc,y,z);SetPixelV(dc,y,z,color);break;
        case 117:case 118:Rectangle(dc,x,y,z,w);break;
        case 119:case 120:if(k==120)SetROP2(dc,R2_NOT);MoveToEx(dc,x,y,nullptr);LineTo(dc,z,w);break;
        case 121:case 122:Ellipse(dc,x-z,y-z,x+z,y+z);break;
        case 123:RoundRect(dc,x,y,z,w,u*2,u*2);break;
        case 124:Rectangle(dc,0,0,s.w,s.h);break;
        }
        RestoreDC(dc,save);return true;
    }
    switch(k){
    case 112:return SetPixelV(dc,x,y,z)!=0;
    case 113:if(!s.valid(x,y))return false;GdiFlush();s.pixels[y*s.w+x]=Surface::mix(s.pixels[y*s.w+x],Surface::rgb(z),w);break;
    case 114:return int(GetPixel(dc,x,y));
    case 126:SetTextColor(dc,z);return TextOutW(dc,x,y,a[3].text.c_str(),a[3].text.size())!=0;
    case 127:{auto& r=a[2].rect;RECT box{r.左边,r.顶边,r.右边,r.底边};SetTextColor(dc,y);return DrawTextW(dc,a[0].text.c_str(),-1,&box,DT_WORDBREAK|DT_NOPREFIX)>0;}
    case 128:return s.save(a[0].text);
    case 156:s.key=x;break;case 157:s.key=GetPixel(dc,0,0);break;case 158:return s.key;
    case 160:case 161:{
        auto f=CreateFontW(z,y,0,0,w&1?700:400,w&2,w&4,w&8,DEFAULT_CHARSET,0,0,0,0,a[0].text.c_str());
        if(!f)return false;SelectObject(dc,f);if(s.font)DeleteObject(s.font);s.font=f;break;
    }
    case 162:case 163:if(s.locked==(k==162))return false;s.locked=k==162;GdiFlush();break;
    case 168:return s.w;case 169:return s.h;
    case 178:{Value v;v.array=s.mask;return v;}
    case 179:if(a[0].array.size()!=s.w*s.h)return false;s.mask=a[0].array;break;
    default:return false;
    }return true;
}
}
