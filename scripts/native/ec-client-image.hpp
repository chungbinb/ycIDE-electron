#pragma once
namespace yc_client_image {
// Only ask a process-local window on the calling thread to draw its client.
// Never sample a screen DC or fall back to printing the desktop or children.
inline Bytes paint(int handle,int x,int y,int w,int h){
    static thread_local bool printing=false;
    HWND window=yc_controls::owned(handle);
    RECT bounds{};
    if(printing||!window||GetWindowThreadProcessId(window,nullptr)!=GetCurrentThreadId()||
       IsIconic(window)||!GetClientRect(window,&bounds)||x<0||y<0||x>=bounds.right||y>=bounds.bottom)return {};
    int availableW=bounds.right-x,availableH=bounds.bottom-y;
    if(!w)w=availableW;
    if(!h)h=availableH;
    if(w<1||h<1||w>availableW||h>availableH||int64_t(w)*h>16*1024*1024)return {};
    BITMAPINFO info{};
    auto& header=info.bmiHeader;
    header.biSize=sizeof(header);
    header.biWidth=w;
    header.biHeight=h;
    header.biPlanes=1;
    header.biBitCount=32;
    void* pixels=nullptr;
    auto bmp=CreateDIBSection(nullptr,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    if(!bmp)return {};
    auto dc=CreateCompatibleDC(nullptr);
    auto prior=dc?SelectObject(dc,bmp):nullptr;
    bool painted=false;
    if(prior&&SetViewportOrgEx(dc,-x,-y,nullptr)){
        // WM_PRINTCLIENT has no useful return code. Mark the reserved byte
        // to detect windows that ignore it, including solid black controls.
        auto first=static_cast<DWORD*>(pixels);
        constexpr DWORD blank=0x5affffff;
        std::fill_n(first,w*h,blank);
        printing=true;
        SendMessageW(window,WM_PRINTCLIENT,WPARAM(dc),PRF_ERASEBKGND|PRF_CLIENT);
        printing=false;
        GdiFlush();
        painted=GetWindowThreadProcessId(window,nullptr)==GetCurrentThreadId()&&
                std::any_of(first,first+w*h,[&](DWORD pixel){return pixel!=blank;});
    }
    if(prior)SelectObject(dc,prior);
    if(dc)DeleteDC(dc);
    Bytes data;
    if(painted){
        size_t stride=(size_t(w)*3+3)&~size_t(3);
        header.biBitCount=24;
        header.biSizeImage=DWORD(stride*h);
        BITMAPFILEHEADER file{};
        file.bfType=0x4d42;
        file.bfOffBits=sizeof(file)+sizeof(header);
        file.bfSize=file.bfOffBits+header.biSizeImage;
        data.resize(file.bfSize);
        memcpy(data.data(),&file,sizeof(file));
        memcpy(data.data()+sizeof(file),&header,sizeof(header));
        for(int row=0;row<h;++row){
            auto out=data.data()+file.bfOffBits+row*stride;
            auto in=static_cast<const unsigned char*>(pixels)+size_t(row)*w*4;
            for(int i=0;i<w;++i)memcpy(out+3*i,in+4*i,3);
        }
    }
    DeleteObject(bmp);
    return data;
}
// Translate a screen-space request into a single local client rectangle.
// Even when another window overlaps it, pixels come only from WM_PRINTCLIENT.
inline Bytes area(int x,int y,int w,int h){
    if(x<0||y<0||w<0||h<0)return {};
    POINT pt{x,y};
    auto window=WindowFromPoint(pt);
    // WindowFromPoint skips some static controls. Limit the fallback to
    // our own active window, with the same client bounds checks below.
    if(!window||GetWindowThreadProcessId(window,nullptr)!=GetCurrentThreadId())window=GetActiveWindow();
    if(!window||GetWindowThreadProcessId(window,nullptr)!=GetCurrentThreadId())return {};
    if(!w)w=GetSystemMetrics(SM_CXSCREEN)-x;
    if(!h)h=GetSystemMetrics(SM_CYSCREEN)-y;
    if(w<=0||h<=0||!ScreenToClient(window,&pt))return {};
    return paint(int(INT_PTR(window)),pt.x,pt.y,w,h);
}
// The original matching code uses 8-bit palette indices, bottom row
// first. Do not count padding bytes as pixels or match across scanlines.
inline int stride(const Bytes& data,int w,int h){
    if(w<1||w>INT_MAX-3||h<1||int64_t(w)*h>INT_MAX)return 0;
    int n=(w+3)&~3;
    return int64_t(n)*h==int64_t(data.size())?n:0;
}
inline int color(const Bytes& source,int w,int h,int value,int tolerance){
    int n=stride(source,w,h);
    if(!n||value<0||value>255||tolerance<0||tolerance>255)return -1;
    for(int row=0;row<h;++row){
        const auto line=source.data()+size_t(row)*n;
        for(int x=0;x<w;++x)if(abs(int(line[x])-value)<=tolerance)return row*w+x;
    }
    return -1;
}
inline int locate(const Bytes& source,int w,int h,const Bytes& target,int tw,int th){
    int n=stride(source,w,h),m=stride(target,tw,th);
    if(!n||!m||tw>w||th>h)return -1;
    for(int row=0;row<=h-th;++row){
        auto line=source.data()+size_t(row)*n;
        for(int x=0;x<=w-tw;++x){
            if(line[x]!=target[0]||line[x+tw-1]!=target[tw-1])continue;
            int i=th-1;
            while(i>=0&&!memcmp(line+x+size_t(i)*n,target.data()+size_t(i)*m,tw))--i;
            if(i<0)return row*w+x;
        }
    }
    return -1;
}
}
