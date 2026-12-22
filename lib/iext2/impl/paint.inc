struct Background {
    int w,h;
    HDC dc;
    HBITMAP bmp;
    HGDIOBJ old;
    Background(int width,int height):w(width),h(height){
        HDC screen=GetDC(nullptr);dc=CreateCompatibleDC(screen);bmp=CreateCompatibleBitmap(screen,w,h);ReleaseDC(nullptr,screen);
        old=SelectObject(dc,bmp);PatBlt(dc,0,0,w,h,WHITENESS);SetBkMode(dc,TRANSPARENT);
    }
    ~Background(){SelectObject(dc,old);DeleteObject(bmp);DeleteDC(dc);}
};
void Scene::setBackdrop(const Bytes& data){
    init();
    auto dc=(HDC)canvas();
    if(data.empty())PatBlt(dc,0,0,bg->w,bg->h,WHITENESS);
    else{
        Stream stream(data);gd::Bitmap image(stream.p);
        if(image.GetLastStatus()!=gd::Ok)return;
        gd::Graphics g(dc);
        g.Clear(gd::Color::White);
        g.DrawImage(&image,0,0,int(image.GetWidth()),int(image.GetHeight()));
    }
    backdrop=data;refresh();
}
void Scene::measureBase(){
    if(!base.frames.empty())return;
    init();
    HDC dc=GetDC((HWND)window);
    {
        gd::Graphics g(dc);
        gd::Font font(base.fontName.c_str(),float(base.fontSize),base.fontStyle,gd::UnitPoint);
        gd::RectF area{};
        g.MeasureString(base.text.c_str(),-1,&font,gd::PointF(0,0),&area);
        base.w=int(area.Width+0.99f);base.h=int(area.Height+0.99f);
    }
    ReleaseDC((HWND)window,dc);
    if(objects.count(0))objects[0]=base;
}
void* Scene::canvas(){
    RECT r{0,0,640,480};if(window)GetClientRect((HWND)window,&r);
    int w=std::clamp(int(r.right),1,4096),h=std::clamp(int(r.bottom),1,4096);
    if(!bg||w!=bg->w||h!=bg->h){
        auto p=std::make_shared<Background>(w,h);
        if(bg)BitBlt(p->dc,0,0,w,h,bg->dc,0,0,SRCCOPY);
        bg=p;
    }
    return bg->dc;
}
static int paintOp(Scene& s,int k,int a,int b,int c,int d,int e,int f,int g,int h){
    auto dc=(HDC)s.canvas();
    switch(k){
    case 97:return PatBlt(dc,a,b,c?c:s.bg->w,d?d:s.bg->h,WHITENESS);
    case 98:return SetPixel(dc,a,b,c);
    case 99:MoveToEx(dc,a,b,nullptr);return LineTo(dc,c,d);
    case 100:return Ellipse(dc,a,b,c,d);
    case 101:return Arc(dc,a,b,c,d,e,f,g,h);
    case 102:return Chord(dc,a,b,c,d,e,f,g,h);
    case 103:return Pie(dc,a,b,c,d,e,f,g,h);
    case 104:{
        auto old=SelectObject(dc,GetStockObject(DC_BRUSH));
        auto color=SetDCBrushColor(dc,s.brushColor);
        int result=Rectangle(dc,a,b,c,d);
        SetDCBrushColor(dc,color);SelectObject(dc,old);
        return result;
    }
    case 105:return PatBlt(dc,a,b,c-a,d-b,BLACKNESS);
    case 106:return RoundRect(dc,a,b,c,d,e,f<0?e:f);
    case 107:return PatBlt(dc,a,b,c-a,d-b,DSTINVERT);
    case 109:s.px=a;s.py=b;return 1;
    case 115:{
        DWORD ops[]={SRCCOPY,SRCCOPY,NOTSRCCOPY,SRCINVERT,SRCPAINT,SRCAND};
        return BitBlt(dc,e,f,c?c:s.bg->w,d?d:s.bg->h,dc,a,b,g>=0&&g<=5?ops[g]:DWORD(g));
    }}
    return 0;
}
void Scene::polygon(const Path& points,int count){
    std::vector<POINT> pts;
    for(size_t i=0;i+1<points.size()&&(count<=0||int(pts.size())<count);i+=2)
        pts.push_back({LONG(points[i]),LONG(points[i+1])});
    if(pts.size()>2)Polygon((HDC)canvas(),pts.data(),int(pts.size()));refresh();
}
int Scene::print(int k,int x,int y,const wchar_t* t){
    HDC dc=(HDC)canvas();int n=lstrlenW(t);SIZE z{};GetTextExtentPoint32W(dc,t,n,&z);
    if(k==113)return z.cx;if(k==114)return z.cy;
    if(k==112){px=x;py=y;}TextOutW(dc,px,py,t,n);
    if(k==110){px=0;py+=z.cy;}else px+=z.cx;
    refresh();return z.cx;
}
void Scene::draw(void* target,int x,int y){
    init();auto dc=(HDC)target;canvas();
    BitBlt(dc,0,0,bg->w,bg->h,bg->dc,x,y,SRCCOPY);
    gd::Graphics g(dc);
    for(auto id:order()){
        auto& s=item(id);if(!s.visible||s.alpha>=100)continue;
        auto state=g.Save();int w=s.width(),h=s.height();
        g.TranslateTransform(float(s.x)-x+w*.5f,float(s.y)-y+h*.5f);
        if(s.follow)g.RotateTransform(float(s.angle));
        g.ScaleTransform(s.flip&1?-1.f:1.f,s.flip&2?-1.f:1.f);
        if(!s.frames.empty()){
            auto& frame=s.frames[s.frame];Stream stream(frame.bytes);gd::Bitmap src(stream.p);
            gd::ImageAttributes attrs;
            float t=s.tint<0?0.f:std::clamp(s.strength/100.f,0.f,1.f);
            gd::ColorMatrix mat{};
            for(int n=0;n<3;n++){
                mat.m[n][n]=1-t;mat.m[4][n]=(s.light+t*((s.tint>>(n*8))&255))/255.f;
            }
            mat.m[3][3]=1-s.alpha/100.f;mat.m[4][4]=1;attrs.SetColorMatrix(&mat);
            if(frame.key>=0){gd::Color key;key.SetFromCOLORREF(frame.key);attrs.SetColorKey(key,key);}
            g.DrawImage(&src,gd::Rect(-w/2,-h/2,w,h),0,0,src.GetWidth(),src.GetHeight(),gd::UnitPixel,&attrs);
        }else if(!s.text.empty()){
            gd::Font font(s.fontName.c_str(),float(std::max(1,h-2)),s.fontStyle,gd::UnitPixel);
            gd::SolidBrush brush(gd::Color(255*(100-s.alpha)/100,GetRValue(s.color),GetGValue(s.color),GetBValue(s.color)));
            g.DrawString(s.text.c_str(),-1,&font,gd::PointF(-w*.5f,-h*.5f),&brush);
        }
        g.Restore(state);
    }
}
Bytes Scene::capture(int x,int y,int w,int h,int key){
    if(w<1||h<1||double(w)*h>16000000)return {};
    Background dest(w,h);
    if(key>=0){RECT r{0,0,w,h};auto brush=CreateSolidBrush(key);FillRect(dest.dc,&r,brush);DeleteObject(brush);}
    draw(dest.dc,x,y);SelectObject(dest.dc,dest.old);return bitmap(dest.bmp);
}
void Scene::initialize(const wchar_t* text,int color,int angle,int alpha,int type){
    label(-1,text,color);
    base=dummy;base.angle=angle%360;base.alpha=std::clamp(alpha,0,100);base.type=type;
    objects[0]=base;refresh();
}
Scene& scene(void* w){
    static thread_local Scene empty;
    auto p=(Scene*)GetWindowLongPtrW((HWND)w,GWLP_USERDATA);return p?*p:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){
        auto s=new Scene;s->window=w;SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)s);
        SetTimer(w,1,16,nullptr);
    }
    auto s=(Scene*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(msg==WM_NCDESTROY){KillTimer(w,1);delete s;SetWindowLongPtrW(w,GWLP_USERDATA,0);}
    else if(s&&msg==WM_TIMER){s->tick();return 0;}
    else if(s&&msg==WM_PAINT){
        PAINTSTRUCT ps;HDC dc=BeginPaint(w,&ps);s->draw(dc);EndPaint(w,&ps);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
