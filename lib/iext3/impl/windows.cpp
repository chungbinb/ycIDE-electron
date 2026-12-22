#include "../include/yc_iext3.hpp"
#include <windows.h>
#include <algorithm>
#include <commctrl.h>
namespace ycpages {
Item* Pages::find(int i,int j){
    if(i==-1)i=selected;
    if(i<0||i>=size())return nullptr;
    auto& p=pages[i];
    if(j==-1)return &p;
    return j>=0&&j<int(p.rows.size())?&p.rows[j]:nullptr;
}
bool Pages::readItems(const Blob& data){
    size_t pos=0;
    auto read=[&](int& x){
        if(data.size()-pos<4)return false;
        memcpy(&x,data.data()+pos,4);pos+=4;return true;
    };
    auto title=[&](Item& item){
        int len;
        if(!read(len)||len<0||size_t(len)>data.size()-pos)return false;
        if(len){
            auto s=(const char*)data.data()+pos;
            int n=MultiByteToWideChar(936,0,s,len,nullptr,0);
            if(!n)return false;
            item.title.resize(n);MultiByteToWideChar(936,0,s,len,item.title.data(),n);pos+=len;
        }
        return true;
    };
    int count;
    if(!read(count)||count<0||count>4096)return false;
    std::vector<Item> result;
    for(int i=0;i<count;i++){
        Item page;int type,extra,rows;
        if(!title(page)||!read(type)||type!=0||!read(page.fields[1][0]))return false;
        for(auto& x:page.fields[0])if(!read(x))return false;
        if(!read(extra)||!read(rows)||rows<0||rows>65536)return false;
        for(int j=0;j<rows;j++){
            Item row;
            if(!title(row)||!read(row.fields[0][0])||!read(row.fields[1][0]))return false;
            page.rows.push_back(std::move(row));
        }
        result.push_back(std::move(page));
    }
    if(pos!=data.size())return false;
    for(auto& item:pages)if(item.child)ShowWindow((HWND)item.child,SW_HIDE);
    pages.swap(result);selected=0;selectedRow=-1;refresh();return true;
}
Pages::Blob Pages::writeItems()const{
    Blob out;
    auto add=[&](int x){auto p=(unsigned char*)&x;out.insert(out.end(),p,p+4);};
    auto title=[&](const Item& item){
        auto s=item.title.data();int len=int(item.title.size());
        int n=WideCharToMultiByte(936,0,s,len,nullptr,0,nullptr,nullptr);
        add(n);auto offset=out.size();out.resize(offset+n);
        if(n)WideCharToMultiByte(936,0,s,len,(char*)out.data()+offset,n,nullptr,nullptr);
    };
    add(size());
    for(auto& page:pages){
        title(page);add(0);add(page.fields[1][0]);
        for(auto x:page.fields[0])add(x);
        add(0);add(int(page.rows.size()));
        for(auto& row:page.rows){title(row);add(row.fields[0][0]);add(row.fields[1][0]);}
    }
    return out;
}
bool Pages::loadTabs(const unsigned char* data,size_t n){
    if(n<8)return false;
    auto read=[&](size_t at){int v;memcpy(&v,data+at,4);return v;};
    int count=read(4);
    if(read(0)!=1||count<0||count>4096)return false;
    size_t pos=8;std::vector<Item> result;
    for(int i=0;i<count;++i){
        if(n-pos<88)return false;
        int len=read(pos);pos+=4;
        if(len<0||size_t(len)>n-pos-84)return false;
        Item page;
        if(len){
            auto s=(const char*)data+pos;
            int chars=MultiByteToWideChar(936,0,s,len,nullptr,0);
            if(!chars)return false;
            page.title.resize(chars);MultiByteToWideChar(936,0,s,len,page.title.data(),chars);
        }
        pos+=len;
        for(int j=0;j<4;j++)for(int k=0;k<3;k++)page.fields[j][k]=read(pos+j*16+k*4);
        result.push_back(std::move(page));pos+=84;
    }
    if(pos!=n)return false;
    pages.swap(result);selected=0;refresh();return true;
}
void Pages::area(int index,int* r)const{
    RECT bounds{};GetClientRect((HWND)hwnd,&bounds);
    int width=bounds.right,height=bounds.bottom,visible=0,rank=0;
    for(int i=0;i<size();++i)if(showHidden||!pages[i].hidden){if(i<index)rank++;visible++;}
    bool side=direction==2||direction==3;
    int per=multi?std::max(1,side?height/28:width/104):std::max(1,visible);
    int depth=hide?0:((visible+per-1)/per)*(side?104:28);
    if(index<0){
        r[0]=direction==2?depth:0;r[1]=direction==0?depth:0;
        r[2]=std::max(0,width-(side?depth:0));r[3]=std::max(0,height-(side?0:depth));
    }else{
        int x=(side?rank/per:rank%per)*104,y=(side?rank%per:rank/per)*28;
        r[0]=direction==3?width-x-104:x;r[1]=direction==1?height-y-28:y;
        r[2]=hide?0:104;r[3]=hide?0:28;
    }
}
void Pages::refresh(){
    if(!hwnd)return;
    HWND h=(HWND)hwnd;
    RECT r{};GetClientRect(h,&r);
    int top=0;
    for(int i=0;i<size();i++){
        auto& p=pages[i];
        if(!p.hidden)top+=std::clamp(height,1,1024);
        if(p.child&&IsWindow((HWND)p.child)){
            bool show=i==selected&&!p.hidden;
            if(show){
                POINT pt{0,top};MapWindowPoints(h,GetParent((HWND)p.child),&pt,1);
                MoveWindow((HWND)p.child,pt.x,pt.y,r.right,std::max(0L,r.bottom-top),TRUE);
            }
            ShowWindow((HWND)p.child,show?SW_SHOWNA:SW_HIDE);
        }
    }
    InvalidateRect(h,nullptr,TRUE);
}
int Pages::add(Text s,int i,int value,int icon,int hover,int active,void* child){
    if(i<0||i>size())i=size();
    Item p;p.title=s;p.child=child;p.fields[1][0]=value;
    auto f=p.fields[0];f[0]=icon;f[1]=hover;f[2]=active;
    pages.insert(pages.begin()+i,p);refresh();return i;
}
bool Pages::row(Text s,int i,int j,int icon,int value){
    auto p=find(i);if(!p)return false;
    auto& a=p->rows;if(j<0||j>int(a.size()))j=int(a.size());
    Item item;item.title=s;item.fields[0][0]=icon;item.fields[1][0]=value;
    a.insert(a.begin()+j,item);refresh();return true;
}
int Pages::count(int i){auto p=find(i);return p?int(p->rows.size()):0;}
bool Pages::remove(int i,int j){
    if(!find(i,j))return false;
    if(i==-1)i=selected;
    if(j==-1){
        if(pages[i].child)ShowWindow((HWND)pages[i].child,SW_HIDE);
        selectedRow=-1;pages.erase(pages.begin()+i);selected=std::max(0,std::min(selected,size()-1));
    }else{
        pages[i].rows.erase(pages[i].rows.begin()+j);
        if(i==selected && j<=selectedRow)selectedRow=j==selectedRow?-1:selectedRow-1;
    }
    refresh();return true;
}
int Pages::clear(){int n=size();while(size())remove(size()-1);return n;}
bool Pages::rename(int i,int j,Text s,bool tip){
    auto p=find(i,j);if(!p)return false;
    (tip?p->tip:p->title)=s;refresh();return true;
}
Text Pages::name(int i,int j,bool tip){
    auto p=find(i,j);return p?(tip?p->tip:p->title):Text();
}
int Pages::field(int i,int j,int k,int* a,int* b,int* c,int* d){
    auto p=find(i,j);if(!p)return -1;
    auto f=p->fields[k==4?0:k];int rect[4]{};
    if(k==4){
        if(tabs){if(p->hidden&&!showHidden)return -1;area(i==-1?selected:i,rect);}
        else if(i==-1){RECT r{};GetClientRect((HWND)hwnd,&r);rect[2]=r.right;}
        else{
            if(p->hidden)return -1;
            for(int n=0;n<i;n++)if(!pages[n].hidden)rect[0]+=104;
            rect[2]=104;
        }
        if(!tabs)rect[3]=28;f=rect;
    }
    if(a)*a=f[0];if(b)*b=f[1];if(c)*c=f[2];if(d)*d=f[3];return f[0];
}
int Pages::set(int i,int j,int k,int a,int b,int c,int d){
    auto p=find(i,j);if(!p)return -1;
    auto f=p->fields[k];int old=f[0];f[0]=a;f[1]=b;f[2]=c;f[3]=d;refresh();return old;
}
bool Pages::flag(int i,int j,bool hidden,int value){
    auto p=find(i,j);if(!p)return false;
    auto& f=hidden?p->hidden:p->disabled;
    if(value<0)return f;
    f=value;
    if(j==-1&&value&&i==selected)for(int n=0;n<size();n++)if(!pages[n].hidden&&!pages[n].disabled){selected=n;break;}
    refresh();return true;
}
Pages& get(void* h){
    static thread_local Pages empty;
    auto p=(Pages*)GetWindowLongPtrW((HWND)h,GWLP_USERDATA);
    return p?*p:empty;
}
static HIMAGELIST readImages(const Pages::Blob& data){
    size_t offset=data.size()>=10&&!memcmp(data.data(),"MITL",4)?8:0;
    if(data.size()<offset+2||memcmp(data.data()+offset,"IL",2))return nullptr;
    IStream* stream=nullptr;HIMAGELIST images=nullptr;
    if(SUCCEEDED(CreateStreamOnHGlobal(nullptr,TRUE,&stream))){
        if(SUCCEEDED(stream->Write(data.data()+offset,ULONG(data.size()-offset),nullptr))&&
           SUCCEEDED(stream->Seek({},STREAM_SEEK_SET,nullptr)))images=ImageList_Read(stream);
        stream->Release();
    }
    return images;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){
        auto p=new Pages;p->hwnd=w;
        wchar_t name[64];GetClassNameW(w,name,64);p->tabs=wcscmp(name,L"YcTabs")==0;
        SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)p);
    }
    auto p=(Pages*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(msg==WM_NCDESTROY){delete p;SetWindowLongPtrW(w,GWLP_USERDATA,0);}
    else if(p&&msg==WM_SIZE)p->refresh();
    else if(p&&p->tabs&&(msg==WM_MOUSEMOVE||msg==WM_MOUSELEAVE)){
        int hot=-1;
        if(msg==WM_MOUSEMOVE){
            TRACKMOUSEEVENT event{sizeof(event),TME_LEAVE,w,0};TrackMouseEvent(&event);
            for(int i=0;i<p->size();i++)if(p->showHidden||!p->pages[i].hidden){
                int v[4];p->area(i,v);RECT r{v[0],v[1],v[0]+v[2],v[1]+v[3]};
                if(PtInRect(&r,{LOWORD(b),HIWORD(b)})){hot=i;break;}
            }
        }
        if(p->hover!=hot){p->hover=hot;InvalidateRect(w,nullptr,FALSE);
            if(hot>=0&&p->callbacks[3])reinterpret_cast<void(*)(void*,int)>(p->callbacks[3])(p->form,hot);
        }
    }
    else if(p&&p->tabs&&(msg==WM_LBUTTONDOWN||msg==WM_RBUTTONDOWN)){
        for(int i=0;i<p->size();++i){
            auto& item=p->pages[i];
            if((item.hidden&&!p->showHidden)||(item.disabled&&!p->enableDisabled))continue;
            int v[4];p->area(i,v);RECT r{v[0],v[1],v[0]+v[2],v[1]+v[3]};
            if(!PtInRect(&r,{LOWORD(b),HIWORD(b)}))continue;
            auto click=p->callbacks[msg==WM_LBUTTONDOWN?2:4];
            if(click)reinterpret_cast<void(*)(void*,int)>(click)(p->form,i);
            if(msg==WM_RBUTTONDOWN||(Pages*)GetWindowLongPtrW(w,GWLP_USERDATA)!=p||p->selected==i)return 0;
            if(p->callbacks[0]&&!reinterpret_cast<int(*)(void*,int)>(p->callbacks[0])(p->form,i))return 0;
            if((Pages*)GetWindowLongPtrW(w,GWLP_USERDATA)!=p||i>=p->size())return 0;
            p->select(i);
            if(p->selected==i&&p->callbacks[1])reinterpret_cast<void(*)(void*)>(p->callbacks[1])(p->form);
            return 0;
        }
        return 0;
    }
    else if(p&&!p->tabs&&msg==WM_MOUSELEAVE){
        p->hotMenu=p->hotRow=-1;InvalidateRect(w,nullptr,FALSE);
    }
    else if(p&&!p->tabs&&msg==WM_MOUSEWHEEL){
        int step=std::clamp(p->speed,1,1024);
        p->scroll=std::clamp(p->scroll+(GET_WHEEL_DELTA_WPARAM(a)<0?step:-step),0,std::max(0,p->count(-1)*28));
        InvalidateRect(w,nullptr,TRUE);
    }
    else if(p&&(msg==WM_PAINT||(!p->tabs&&(msg==WM_LBUTTONDOWN||msg==WM_MOUSEMOVE||msg==WM_LBUTTONUP)))){
        PAINTSTRUCT ps{};auto dc=msg==WM_PAINT?BeginPaint(w,&ps):nullptr;
        RECT client{};GetClientRect(w,&client);
        HFONT font=nullptr;HGDIOBJ old=nullptr;
        if(dc&&p->tabs){
            auto bg=CreateSolidBrush(p->colors[4]==-1?GetSysColor(COLOR_WINDOW):p->colors[4]);
            FillRect(dc,&client,bg);DeleteObject(bg);
            font=CreateFontW(-MulDiv(std::clamp(p->fontSize,1,200),GetDeviceCaps(dc,LOGPIXELSY),72),0,0,0,0,0,0,0,DEFAULT_CHARSET,0,0,0,0,p->font.c_str());
            if(font)old=SelectObject(dc,font);
        }
        HIMAGELIST icons=nullptr;
        if(dc&&!p->tabs){
            int bg=p->menuColors[0];
            SetDCBrushColor(dc,bg<0?GetSysColor(COLOR_WINDOW):bg);FillRect(dc,&client,(HBRUSH)GetStockObject(DC_BRUSH));
            icons=readImages(p->images[p->layout?1:0]);
        }
        int hit=-1,sub=-1,x=0,y=-p->scroll;
        auto display=[&](Item& item,int i,bool row){
            if(item.hidden&&!p->showHidden)return;
            int line=row?28:std::clamp(p->height,1,1024);
            RECT r{x,y,p->tabs?x+104:client.right,y+line};
            int j=row?int(&item-p->pages[i].rows.data()):-1;
            if(!p->tabs&&dc&&r.bottom>0&&r.top<client.bottom){
                auto c=p->menuColors;
                bool hot=i==p->hotMenu&&j==p->hotRow,active=i==p->selected&&(!row||j==p->selectedRow);
                int state=hot?(GetKeyState(VK_LBUTTON)<0?1:2):active?3:0;
                int bg=row?c[0]:c[1+state],fg=row?c[9+(hot?1:active?2:0)]:c[5+state];
                if(bg<0)bg=row?GetSysColor(COLOR_WINDOW):GetSysColor(COLOR_BTNFACE);
                if((active||hot)&&p->style)bg=GetSysColor(COLOR_HIGHLIGHT);
                SetDCBrushColor(dc,bg);FillRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));
                if(!row&&!p->flat){
                    SetDCBrushColor(dc,c[12]<0?GetSysColor(COLOR_3DHIGHLIGHT):c[12]);
                    FrameRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));
                    RECT edge{0,r.bottom-1,r.right,r.bottom};
                    SetDCBrushColor(dc,c[13]<0?GetSysColor(COLOR_3DSHADOW):c[13]);FillRect(dc,&edge,(HBRUSH)GetStockObject(DC_BRUSH));
                }
                int icon=item.fields[0][0];
                if(row&&icons&&icon>=0){ImageList_Draw(icons,icon,dc,4,r.top+5,ILD_TRANSPARENT);r.left+=24;}
                auto& f=p->fonts[row];
                auto hf=CreateFontW(-MulDiv(std::clamp(f.size,1,200),GetDeviceCaps(dc,LOGPIXELSY),72),0,0,0,f.bold?700:400,f.italic,f.underline,f.strike,DEFAULT_CHARSET,0,0,0,0,f.name.c_str());
                auto original=hf?SelectObject(dc,hf):nullptr;
                SetBkMode(dc,TRANSPARENT);SetTextColor(dc,fg<0?GetSysColor(COLOR_WINDOWTEXT):fg);
                DrawTextW(dc,item.title.c_str(),-1,&r,(row&&p->layout?DT_LEFT:DT_CENTER)|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS);
                if(hf){SelectObject(dc,original);DeleteObject(hf);}
            }
            if(!p->tabs){
                if(!dc&&PtInRect(&r,{LOWORD(b),HIWORD(b)})){hit=i;sub=j;}
                y+=line;return;
            }
            if(p->tabs){
                if(p->hide)return;
                int v[4];p->area(i,v);r={v[0],v[1],v[0]+v[2],v[1]+v[3]};
            }
            if(dc){
                bool active=p->selected==i&&(!row||p->selectedRow==int(&item-p->pages[i].rows.data()));
                int state=active?2:(i==p->hover?1:0);
                int color=item.fields[2][state];
                if(p->tabs&&color==-1)color=p->colors[5+state];
                if(p->tabs&&color==-1&&p->style)color=GetSysColor(active?COLOR_WINDOW:COLOR_BTNFACE);
                int saved=SaveDC(dc);
                if(p->tabs&&p->shape){
                    POINT poly[]={{r.left,r.bottom},{r.left+7,r.top},{r.right-7,r.top},{r.right,r.bottom}};
                    auto clip=CreatePolygonRgn(poly,4,WINDING);ExtSelectClipRgn(dc,clip,RGN_AND);DeleteObject(clip);
                }
                auto brush=CreateSolidBrush(color==-1?(active?RGB(199,225,250):GetSysColor(row?COLOR_WINDOW:COLOR_BTNFACE)):color);
                FillRect(dc,&r,brush);DeleteObject(brush);
                if(p->tabs&&p->gradient){
                    int start=p->customStart?p->colors[8+state]:-1;
                    if(color==-1)color=GetSysColor(COLOR_BTNFACE);
                    for(int n=0;n<28;n++){
                        auto mix=[&](int shift){return (((start>>shift)&255)*(27-n)+((color>>shift)&255)*n)/27;};
                        RECT line{r.left,r.top+n,r.right,r.top+n+1};
                        SetDCBrushColor(dc,RGB(mix(0),mix(8),mix(16)));FillRect(dc,&line,(HBRUSH)GetStockObject(DC_BRUSH));
                    }
                }
                if(p->colors[3]!=-1){SetDCBrushColor(dc,p->colors[3]);FrameRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));}
                SetBkMode(dc,TRANSPARENT);SetTextColor(dc,item.disabled&&!p->enableDisabled?GetSysColor(COLOR_GRAYTEXT):p->colors[state]==-1?GetSysColor(COLOR_WINDOWTEXT):p->colors[state]);
                DrawTextW(dc,item.title.c_str(),-1,&r,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS);RestoreDC(dc,saved);
            }
        };
        for(int i=0;i<p->size();i++){
            auto& item=p->pages[i];display(item,i,false);
            if(!item.hidden&&!p->tabs&&p->selected==i)for(auto& row:item.rows){if(y>=client.bottom)break;display(row,i,true);}
        }
        if(icons)ImageList_Destroy(icons);
        if(!dc&&!p->tabs){
            if(msg==WM_MOUSEMOVE){
                TRACKMOUSEEVENT event{sizeof(event),TME_LEAVE,w,0};TrackMouseEvent(&event);
                if(hit!=p->hotMenu||sub!=p->hotRow){p->hotMenu=hit;p->hotRow=sub;InvalidateRect(w,nullptr,FALSE);}
            }else if(msg==WM_LBUTTONUP&&hit>=0){
                bool changed=p->selected!=hit;
                if(changed)p->scroll=0;
                p->selected=hit;p->selectedRow=sub;p->refresh();
                if(sub>=0&&p->callbacks[1])reinterpret_cast<void(*)(void*,int,int)>(p->callbacks[1])(p->form,hit,sub);
                else if(changed&&p->callbacks[0])reinterpret_cast<void(*)(void*,int)>(p->callbacks[0])(p->form,hit);
            }
        }
        if(font){SelectObject(dc,old);DeleteObject(font);}
        if(dc)EndPaint(w,&ps);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
}
extern "C" void iext3_register_window_units(HINSTANCE h){
    WNDCLASSW wc{};wc.hInstance=h;wc.lpfnWndProc=ycpages::proc;wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    wc.hCursor=LoadCursor(nullptr,IDC_ARROW);
    for(auto n:{L"YcTabs",L"YcAccordion"}){wc.lpszClassName=n;RegisterClassW(&wc);}
}
