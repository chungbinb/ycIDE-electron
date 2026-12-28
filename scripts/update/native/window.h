int hit(HWND hwnd,LPARAM lp){
    RECT r;GetClientRect(hwnd,&r);
    int x=MulDiv(GET_X_LPARAM(lp),780,max(1L,r.right)),y=MulDiv(GET_Y_LPARAM(lp),443,max(1L,r.bottom));
    if(y<32) return x>=732?(installing?0:6):x>=684?5:0;
    if(y>=140 && y<181 && x>=215 && x<385) return x<313?1:2;
    if(!installing && y>=362 && y<390 && x>=604 && x<760)
        return x>=674?4:x<664 && actionable()?3:0;
    return 0;
}
void activate(HWND hwnd,int id){
    if(id==1 || id==2){
        ui.showNotes=id==2;ui.scroll=0;ui.follow=true;
        InvalidateRect(hwnd,nullptr,FALSE);
    }else if(id==5 || (id==4 && ui.phase==Download)) ShowWindow(hwnd,SW_MINIMIZE);
    else if(id==4 && (ui.phase==Offer || ui.phase==Ready)){
        ui.focus=0;
        if(ui.phase==Ready) installing=true;
        ui.phase=ui.phase==Offer?Download:Install;
        SetEvent(decision);
    }else if(id==3 || id==6 || id==4) SendMessageW(hwnd,WM_CLOSE,0,0);
}
LRESULT CALLBACK proc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    switch(msg){
    case Change:
        (*reinterpret_cast<function<void()>*>(lp))();
        InvalidateRect(hwnd,nullptr,FALSE);return 0;
    case WM_TIMER:reloadTheme(false);return 0;
    case WM_ERASEBKGND:return 1;
    case WM_PAINT:{
        PAINTSTRUCT ps;auto dc=BeginPaint(hwnd,&ps);
        RECT r;GetClientRect(hwnd,&r);
        auto mem=CreateCompatibleDC(dc);
        auto bitmap=CreateCompatibleBitmap(dc,r.right,r.bottom);
        auto old=SelectObject(mem,bitmap);
        paint(mem,r.right,r.bottom);
        BitBlt(dc,0,0,r.right,r.bottom,mem,0,0,SRCCOPY);
        SelectObject(mem,old);DeleteObject(bitmap);DeleteDC(mem);
        EndPaint(hwnd,&ps);return 0;
    }
    case WM_MOUSELEAVE:ui.hover=0;InvalidateRect(hwnd,nullptr,FALSE);return 0;
    case WM_MOUSEMOVE:{
        auto id=hit(hwnd,lp);
        if(ui.hover!=id){
            ui.hover=id;InvalidateRect(hwnd,nullptr,FALSE);
            TRACKMOUSEEVENT t{sizeof(t),TME_LEAVE,hwnd,0};TrackMouseEvent(&t);
        }
        if(id) SetCursor(LoadCursorW(nullptr,IDC_HAND));
        return 0;
    }
    case WM_LBUTTONDOWN:{
        RECT r;GetClientRect(hwnd,&r);
        int id=hit(hwnd,lp);ui.focus=0;
        if(id) activate(hwnd,id);
        else if(GET_Y_LPARAM(lp)*443<32*r.bottom) SendMessageW(hwnd,WM_NCLBUTTONDOWN,HTCAPTION,0);
        return 0;
    }
    case WM_KEYDOWN:
        if(installing) return 0;
        if(wp==VK_TAB){
            int delta=GetKeyState(VK_SHIFT)<0?3:1;
            do{ui.focus=(ui.focus+delta-1)%4+1;}while(ui.focus==3 && !actionable());
            InvalidateRect(hwnd,nullptr,FALSE);return 0;
        }
        if(wp==VK_ESCAPE){SendMessageW(hwnd,WM_CLOSE,0,0);return 0;}
        if(wp==VK_RETURN || wp==VK_SPACE){if(ui.focus) activate(hwnd,ui.focus);return 0;}
        if(wp!=VK_DOWN && wp!=VK_UP && wp!=VK_NEXT && wp!=VK_PRIOR) break;
        [[fallthrough]];
    case WM_MOUSEWHEEL:{
        int direction=(msg==WM_MOUSEWHEEL?GET_WHEEL_DELTA_WPARAM(wp)<0:wp==VK_DOWN || wp==VK_NEXT)?1:-1;
        ui.follow=false;
        ui.scroll=clamp(ui.scroll+direction*(ui.showNotes?36:1),0,ui.limit);
        InvalidateRect(hwnd,nullptr,FALSE);return 0;
    }
    case WM_CLOSE:
        if(ui.finished) DestroyWindow(hwnd);
        else if(!installing){cancelled=true;SetEvent(decision);InvalidateRect(hwnd,nullptr,FALSE);}
        return 0;
    case Done:
        ui.finished=true;installing=false;
        if(cancelled || (ui.phase!=Latest && ui.phase!=Failed)) DestroyWindow(hwnd);
        else InvalidateRect(hwnd,nullptr,FALSE);
        return 0;
    case WM_DESTROY:PostQuitMessage(0);return 0;
    }
    return DefWindowProcW(hwnd,msg,wp,lp);
}
