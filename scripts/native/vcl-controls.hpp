#pragma once
#include <commctrl.h>
#include <shlwapi.h>
#include <gdiplus.h>
#include <cwctype>

namespace ycvclnative {
using ycbridge::Bytes;
using ycbridge::Text;

// Keep image and mask state on the actual HWND. Releasing the window also
// stops its animation and frees the backing streams.
struct Picture {
    Bytes data;
    IStream* stream=nullptr;
    Gdiplus::Bitmap* image=nullptr;
    unsigned frames=0,frame=0;
    std::vector<unsigned> delays;
    void clear(){
        delete image;image=nullptr;
        if(stream)stream->Release();
        stream=nullptr;frames=frame=0;delays.clear();
    }
    ~Picture(){clear();}
    void load(Bytes bytes){
        clear();data=std::move(bytes);
        if(data.empty())return;
        stream=SHCreateMemStream(data.data(),UINT(data.size()));
        if(!stream)return;
        image=Gdiplus::Bitmap::FromStream(stream);
        if(!image||image->GetLastStatus()!=Gdiplus::Ok){clear();return;}
        frames=image->GetFrameCount(&Gdiplus::FrameDimensionTime);
        if(frames<=1)return;
        auto size=image->GetPropertyItemSize(PropertyTagFrameDelay);
        if(size<sizeof(Gdiplus::PropertyItem))return;
        Bytes buffer(size);
        auto p=(Gdiplus::PropertyItem*)buffer.data();
        if(image->GetPropertyItem(PropertyTagFrameDelay,size,p)!=Gdiplus::Ok || !p->value || p->length/4<frames)return;
        auto values=(unsigned*)p->value;
        delays.assign(values,values+frames);
    }
};

struct State {
    ULONG_PTR token=0;
    Picture pictures[2];
    int align=0,kind=0;
    bool hover=false;
    Text mask;
    UINT_PTR timer=0;
    ~State(){
        for(auto& p:pictures)p.clear();
        if(token)Gdiplus::GdiplusShutdown(token);
    }
    void load(int index,Bytes data){
        if(!token){
            Gdiplus::GdiplusStartupInput options;
            if(Gdiplus::GdiplusStartup(&token,&options,nullptr)!=Gdiplus::Ok)return;
        }
        pictures[index].load(std::move(data));
    }
    Picture& active(){return pictures[hover&&pictures[1].image?1:0];}
    void paint(HWND h,HDC dc){
        RECT r{};GetClientRect(h,&r);
        bool down=(SendMessageW(h,BM_GETSTATE,0,0)&BST_PUSHED)!=0;
        DrawFrameControl(dc,&r,DFC_BUTTON,DFCS_BUTTONPUSH|(down?DFCS_PUSHED:0)|(!IsWindowEnabled(h)?DFCS_INACTIVE:0));
        auto& p=active();
        auto image=p.image;
        int w=int(image->GetWidth()),height=int(image->GetHeight());
        int x=(r.right-w)/2,y=(r.bottom-height)/2;
        switch(align){
            case 1:x=r.right-w-4;r.right=x-2;break;
            case 2:y=4;r.top=y+height+2;break;
            case 3:y=r.bottom-height-4;r.bottom=y-2;break;
            default:x=4;r.left=x+w+2;
        }
        {Gdiplus::Graphics g(dc);g.DrawImage(image,x+down,y+down,w,height);}
        Text caption(GetWindowTextLengthW(h)+1,0);
        caption.resize(GetWindowTextW(h,caption.data(),int(caption.size())));
        auto saved=SaveDC(dc);
        SelectObject(dc,(HFONT)SendMessageW(h,WM_GETFONT,0,0));
        SetBkMode(dc,TRANSPARENT);
        SetTextColor(dc,GetSysColor(IsWindowEnabled(h)?COLOR_BTNTEXT:COLOR_GRAYTEXT));
        DrawTextW(dc,caption.c_str(),-1,&r,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS);
        if(GetFocus()==h)DrawFocusRect(dc,&r);
        RestoreDC(dc,saved);
        if(p.frames>1&&!timer){
            unsigned delay=p.delays.empty()?100:p.delays[p.frame]*10;
            timer=SetTimer(h,UINT_PTR(this),delay<20?20:delay,nullptr);
        }
    }

    // Consume one typed character, inserting intervening mask literals.
    void input(HWND h,wchar_t ch){
        DWORD start=0;SendMessageW(h,EM_GETSEL,(WPARAM)&start,0);
        Text insert;
        DWORD pos=0;int casing=0;
        for(size_t i=0;i<mask.size()&&mask[i]!=';';i++){
            wchar_t m=mask[i];
            if(m=='!'&&!i)continue;
            if(m=='<'||m=='>'){
                if(m=='<'&&i+1<mask.size()&&mask[i+1]=='>'){casing=0;i++;}
                else casing=m=='<'?-1:1;
                continue;
            }
            bool literal=m=='\\'&&i+1<mask.size();
            if(literal)m=mask[++i];
            if(pos++<start)continue;
            if(literal||!wcschr(L"lLaAcC#09",m)){
                insert+=m=='/'&&!literal?L'-':m;
                if(insert.back()==ch)break;
                continue;
            }
            if((m=='l'||m=='L')&&!iswalpha(ch))return;
            if((m=='a'||m=='A')&&!iswalnum(ch))return;
            if((m=='0'||m=='9'||m=='#')&&!iswdigit(ch)&&!(m=='#'&&(ch=='+'||ch=='-')))return;
            insert+=casing<0?towlower(ch):casing>0?towupper(ch):ch;
            break;
        }
        if(!insert.empty())SendMessageW(h,EM_REPLACESEL,TRUE,(LPARAM)insert.c_str());
    }
    static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr){
        auto& s=*(State*)ptr;
        if(msg==WM_NCDESTROY){
            if(s.timer)KillTimer(h,s.timer);
            RemoveWindowSubclass(h,proc,id);
            delete &s;
        }else if(msg==WM_CHAR&&!s.mask.empty()&&w>=32){
            s.input(h,wchar_t(w));return 0;
        }else if(msg==WM_TIMER&&s.timer&&w==s.timer){
            KillTimer(h,s.timer);s.timer=0;
            auto& p=s.active();
            if(p.frames>1){
                p.frame=(p.frame+1)%p.frames;
                p.image->SelectActiveFrame(&Gdiplus::FrameDimensionTime,p.frame);
                InvalidateRect(h,nullptr,FALSE);
            }
            return 0;
        }else if(msg==WM_MOUSEMOVE&&!s.hover&&s.pictures[1].image){
            s.hover=true;TRACKMOUSEEVENT t{sizeof t,TME_LEAVE,h,0};TrackMouseEvent(&t);InvalidateRect(h,nullptr,FALSE);
        }else if(msg==WM_MOUSELEAVE&&s.hover){
            s.hover=false;InvalidateRect(h,nullptr,FALSE);
        }else if(msg==WM_PAINT&&s.active().image){
            PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);s.paint(h,dc);EndPaint(h,&ps);return 0;
        }
        return DefSubclassProc(h,msg,w,l);
    }
    static State& get(HWND h){
        DWORD_PTR ptr=0;
        if(GetWindowSubclass(h,proc,1,&ptr))return *(State*)ptr;
        auto state=new State();
        if(!SetWindowSubclass(h,proc,1,DWORD_PTR(state))){delete state;throw "invalid VCL control";}
        return *state;
    }
};
}
