static int coord(double v){return int(std::clamp(v,-1000000.,1000000.));}
void Movie::draw(void* context){
    HDC dc=(HDC)context;
    RECT bounds{};GetClientRect((HWND)window,&bounds);
    FillRect(dc,&bounds,(HBRUSH)GetStockObject(WHITE_BRUSH));
    root.p->advance();
    auto frame=root.at(root.p->frame);
    if(!root.p->visible||!frame.p)return;
    double fx=double(bounds.right)/width,fy=double(bounds.bottom)/height;
    auto& layers=frame.p->children;
    std::stable_sort(layers.begin(),layers.end(),[](const Object& a,const Object& b){return a.p->depth<b.p->depth;});
    std::function<void(const Object&,double,double)> render;
    render=[&](const Object& o,double left,double top){
        auto& e=*o.p;
        if(!e.visible || !e.opacity)return;
        double x=left+fx*e.x,y=top+fy*e.y;
        if(e.kind==1){
            e.advance();
            auto f=o.at(e.frame);
            if(f.p)for(auto& l:f.p->children)for(auto& child:l.p->children)render(child,x,y);
        } else if(e.kind==4){
            for(auto& [key,part]:e.parts)if(key.first==0)render(part,x,y);
        } else if(e.kind==3){
            RECT box{coord(x),coord(y),coord(x+fx*e.w),coord(y+fy*e.h)};
            HFONT font=CreateFontW(-std::clamp(e.fontSize,1,1024),0,0,0,e.style&1?FW_BOLD:FW_NORMAL,
                e.style&2,e.style&4,e.style&8,DEFAULT_CHARSET,0,0,0,0,e.font.c_str());
            auto old=SelectObject(dc,font);SetTextColor(dc,e.color);SetBkMode(dc,TRANSPARENT);
            DrawTextW(dc,e.content.c_str(),-1,&box,DT_NOPREFIX|(e.wrap?DT_WORDBREAK:0)|
                (e.align==1?DT_CENTER:e.align==2?DT_RIGHT:DT_LEFT));
            SelectObject(dc,old);DeleteObject(font);
        } else if(e.points.size()>=3){
            std::vector<POINT> pts;
            RECT b{LONG_MAX,LONG_MAX,LONG_MIN,LONG_MIN};
            for(auto pt:e.points){
                b.left=std::min(b.left,pt.x);b.top=std::min(b.top,pt.y);
                b.right=std::max(b.right,pt.x);b.bottom=std::max(b.bottom,pt.y);
            }
            double angle=e.angle*0.017453292519943295;
            for(auto pt:e.points){
                double dx=((double(pt.x)-b.left)/std::max(1.,double(b.right)-b.left)-.5)*e.w*e.sx/100;
                double dy=((double(pt.y)-b.top)/std::max(1.,double(b.bottom)-b.top)-.5)*e.h*e.sy/100;
                pts.push_back({coord(x+fx*(b.left/20.+e.w*.5+dx*cos(angle)-dy*sin(angle))),
                    coord(y+fy*(b.top/20.+e.h*.5+dx*sin(angle)+dy*cos(angle)))});
            }
            auto blend=[&](int c){return 255-(255-c)*e.opacity/100;};
            HBRUSH brush=CreateSolidBrush(RGB(blend(GetRValue(e.color)),blend(GetGValue(e.color)),blend(GetBValue(e.color))));
            auto old=SelectObject(dc,brush),pen=SelectObject(dc,GetStockObject(NULL_PEN));
            Polygon(dc,pts.data(),int(pts.size()));
            SelectObject(dc,pen);SelectObject(dc,old);DeleteObject(brush);
        }
    };
    for(auto& layer:layers)for(auto& obj:layer.p->children)render(obj,0,0);
}
Movie& movie(void* w){
    static thread_local Movie empty;
    auto m=(Movie*)GetWindowLongPtrW((HWND)w,GWLP_USERDATA);
    return m?*m:empty;
}
static LRESULT CALLBACK vectorProc(HWND w,UINT msg,WPARAM a,LPARAM b){
    auto m=(Movie*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(msg==WM_CREATE){
        m=new Movie;m->window=w;m->root.p->window=w;
        SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)m);
        SetTimer(w,1,16,nullptr);return 0;
    }
    if(msg==WM_NCDESTROY){
        KillTimer(w,1);SetWindowLongPtrW(w,GWLP_USERDATA,0);delete m;
    }
    if(msg==WM_TIMER && m){
        if(m->root.p->playing || std::any_of(m->definitions.begin(),m->definitions.end(),
            [](const auto& it){return it.second.p->playing;}))InvalidateRect(w,nullptr,FALSE);
        return 0;
    }
    if(msg==WM_PAINT&&m){
        PAINTSTRUCT ps;HDC dc=BeginPaint(w,&ps);m->draw(dc);EndPaint(w,&ps);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
extern "C" void evectoraframe_register_window_units(HINSTANCE instance){
    WNDCLASSW cls{};cls.lpfnWndProc=vectorProc;cls.hInstance=instance;
    cls.lpszClassName=L"YcVectorFrame";cls.hCursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
    RegisterClassW(&cls);
}
