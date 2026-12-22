static Text choose(HWND w,bool save){
    if(!w)return {};
    wchar_t path[MAX_PATH]{};OPENFILENAMEW d{sizeof d};d.hwndOwner=w;d.lpstrFile=path;d.nMaxFile=MAX_PATH;
    d.lpstrFilter=L"文档\0*.ycoa;*.txt\0所有文件\0*.*\0";d.Flags=OFN_NOCHANGEDIR|(save?OFN_OVERWRITEPROMPT:OFN_FILEMUSTEXIST);
    return (save?GetSaveFileNameW(&d):GetOpenFileNameW(&d))?path:L"";
}
static bool input(HWND w,Text title,Text& t,bool secret){
    if(!w)return false;
    auto parent=GetAncestor(w,GA_ROOT);
    auto dlg=CreateWindowExW(WS_EX_DLGMODALFRAME,L"STATIC",title.c_str(),WS_POPUP|WS_CAPTION|WS_SYSMENU|WS_VISIBLE,150,150,400,135,parent,nullptr,nullptr,nullptr);
    if(!dlg)return false;
    auto e=CreateWindowExW(WS_EX_CLIENTEDGE,L"EDIT",t.c_str(),WS_VISIBLE|WS_CHILD|ES_AUTOHSCROLL|(secret?ES_PASSWORD:0),10,10,370,26,dlg,nullptr,nullptr,nullptr);
    auto ok=CreateWindowW(L"BUTTON",L"确定",WS_CHILD|WS_VISIBLE,290,48,90,28,dlg,nullptr,nullptr,nullptr);
    EnableWindow(parent,FALSE);SetFocus(e);MSG m;bool accept=false;
    while(IsWindow(dlg)&&GetMessageW(&m,nullptr,0,0)>0){
        if((m.hwnd==ok&&m.message==WM_LBUTTONUP)||(m.message==WM_KEYDOWN&&m.wParam==VK_RETURN)){accept=true;break;}
        if(m.message==WM_KEYDOWN&&m.wParam==VK_ESCAPE)break;
        TranslateMessage(&m);DispatchMessageW(&m);
    }
    if(accept){t.resize(GetWindowTextLengthW(e)+1);t.resize(GetWindowTextW(e,t.data(),t.size()));}
    EnableWindow(parent,TRUE);DestroyWindow(dlg);SetFocus(w);return accept;
}
static int CALLBACK collect(const LOGFONTW* f,const TEXTMETRICW*,DWORD,LPARAM p){
    ((std::set<Text>*)p)->insert(f->lfFaceName);return 1;
}
std::vector<Text> fonts(){
    auto dc=GetDC(nullptr);std::set<Text> list;EnumFontFamiliesW(dc,nullptr,collect,(LPARAM)&list);ReleaseDC(nullptr,dc);return {list.begin(),list.end()};
}
static void picture(HDC dc,const Text& path,RECT r){
    if(path.empty()||path[0]==L'\\'||!validFile(path))return;
    Gdiplus::GdiplusStartupInput config;ULONG_PTR token;
    if(Gdiplus::GdiplusStartup(&token,&config,nullptr)!=Gdiplus::Ok)return;
    {Gdiplus::Image img(path.c_str());Gdiplus::Graphics g(dc);g.DrawImage(&img,(int)r.left,(int)r.top,(int)(r.right-r.left),(int)(r.bottom-r.top));}
    Gdiplus::GdiplusShutdown(token);
}
void State::draw(HDC dc,int width,int height,int page){
    int save=SaveDC(dc);auto& s=book.sheet();
    auto fill=[&](RECT r,int color){auto b=CreateSolidBrush(color);FillRect(dc,&r,b);DeleteObject(b);};
    RECT full{0,0,width,height};fill(full,book.background);picture(dc,book.backgroundFile,full);
    SetBkMode(dc,TRANSPARENT);SelectObject(dc,GetStockObject(HOLLOW_BRUSH));
    auto makeFont=[&](int id){
        auto f=fontById(id);
        return CreateFontW(-std::clamp(id?f.字体大小:book.fontSize,1,200)*4/3,0,0,0,f.加粗?700:400,
            f.倾斜,f.下划线,f.删除线,DEFAULT_CHARSET,0,0,0,0,f.字体名称.c_str());
    };
    auto font=makeFont(book.font);
    SelectObject(dc,font);
    auto label=[&](Text t,RECT r,int align,int color,int flags=DT_WORDBREAK){
        SetTextColor(dc,color);DrawTextW(dc,t.c_str(),t.size(),&r,DT_NOPREFIX|flags|(align==1?DT_CENTER:align==2?DT_RIGHT:DT_LEFT));
    };
    auto& m=book.margin;RECT body{m.左边距*96/254,m.上边距*96/254,width-m.右边距*96/254,height-m.下边距*96/254};
    if(book.showMargins)DrawFocusRect(dc,&body);
    label(book.header,{0,0,width,body.top},book.headAlign,book.fg);
    label(book.footer,{0,body.bottom,width,height},book.footAlign,book.fg);
    Text mark;for(auto c:book.watermark){mark+=c;if(!book.horizontal)mark+=L"\n";}
    auto water=book.watermarkFont?makeFont(book.watermarkFont):nullptr;
    if(water)SelectObject(dc,water);
    label(mark,{0,height/2,width,height},1,book.watermarkColor);
    if(water){SelectObject(dc,font);DeleteObject(water);}
    for(int layer=1;layer>=0;--layer){
        if(!layer){
            auto start=pageStart(s.text,page);
            if(book.shade)SetBkMode(dc,OPAQUE);
            label((book.indent?L"　　":L"")+s.text.substr(start,s.text.find(L'\f',start)-start),body,book.align,book.fg);
            SetBkMode(dc,TRANSPARENT);
        }
        for(auto& o:s.items)if(o.page==page&&!!o.behind==layer){
            int x=o.x,y=o.y,w=o.w,h=o.h,u=x+w,v=y+h;RECT r{x,y,u,v};
            switch(o.kind){
            case 0:DrawFrameControl(dc,&r,DFC_BUTTON,DFCS_BUTTONPUSH);break;
            case 1:{
                double a=o.rx*0.017453293,b=o.ry*0.017453293;
                (o.style==1?Pie:o.style==2?Chord:Arc)(dc,x,y,u,v,x+w*(1+cos(a))/2,y+h*(1-sin(a))/2,x+w*(1+cos(b))/2,y+h*(1-sin(b))/2);break;
            }
            case 3:case 16:{
                POINT a[]={{x+w/2,y},{x,v},{u,v}};Polygon(dc,a,3);
                if(o.kind==3)Ellipse(dc,x,v-h/6,u,v+h/6);else{MoveToEx(dc,x+w/2,y,nullptr);LineTo(dc,x+w/3,v);}break;
            }
            case 4:case 5:{
                POINT a[]={{x,v},{x+w/3,y},{x+w*2/3,v},{u,y}};
                if(o.kind==4)PolyBezier(dc,a,4);else Polyline(dc,a,4);break;
            }
            case 6:{
                int l=x+w/3,r=u-w/3,t=y+h/3,b=v-h/3;
                POINT a[]={{l,y},{r,y},{r,t},{u,t},{u,b},{r,b},{r,v},{l,v},{l,b},{x,b},{x,t},{l,t}};
                Polygon(dc,a,12);break;
            }
            case 7:{
                int a=std::min(w,h)/5;Rectangle(dc,x,y+a,u-a,v);
                POINT pts[]={{x,y+a},{x+a,y},{u,y},{u,v-a},{u-a,v},{u-a,y+a},{u,y}};
                Polyline(dc,pts,7);break;
            }
            case 8:Ellipse(dc,x,y,u,y+h/4);Ellipse(dc,x,v-h/4,u,v);
                MoveToEx(dc,x,y+h/8,nullptr);LineTo(dc,x,v-h/8);MoveToEx(dc,u,y+h/8,nullptr);LineTo(dc,u,v-h/8);break;
            case 10:case 13:case 14:case 15:{
                POINT pts[10];int count=o.kind==10?8:o.kind==13?10:o.kind==14?5:6;
                for(int j=0;j<count;j++){
                    double angle=j*6.283185307/count,rad=count>=8&&j%2?0.2:0.5;
                    pts[j]={LONG(x+w*(.5+rad*sin(angle))),LONG(y+h*(.5-rad*cos(angle)))};
                }Polygon(dc,pts,count);break;
            }
            case 2:case 9:case 22:Ellipse(dc,x,y,u,v);break;
            case 11:picture(dc,o.image,r);break;
            case 12:MoveToEx(dc,x,y,nullptr);LineTo(dc,u,v);break;
            case 20:RoundRect(dc,x,y,u,v,o.rx,o.ry);break;
            case 21:{
                std::vector<int> xs{x},ys{y};std::set<Key> covered;
                for(int i=1;i<=o.rows;i++)ys.push_back(ys.back()+(o.heights.count(i)?o.heights[i]:h/o.rows));
                for(int j=1;j<=o.cols;j++)xs.push_back(xs.back()+(o.widths.count(j)?o.widths[j]:w/o.cols));
                for(int i=1;i<=o.rows;i++)for(int j=1;j<=o.cols;j++){
                    if(covered.count({i,j}))continue;
                    Cell empty;auto it=o.cells.find({i,j});auto& c=it==o.cells.end()?empty:it->second;
                    int bottom=std::min(o.rows,i+c.rows-1),right=std::min(o.cols,j+c.cols-1);
                    RECT box{xs[j-1],ys[i-1],xs[right],ys[bottom]};
                    for(int a=i;a<=bottom;a++)for(int b=j;b<=right;b++)covered.insert({a,b});
                    fill(box,c.bg);picture(dc,c.image,box);
                    if(c.style>=0)FrameRect(dc,&box,(HBRUSH)GetStockObject(BLACK_BRUSH));
                    auto cellFont=c.font?makeFont(c.font):nullptr;
                    if(cellFont)SelectObject(dc,cellFont);
                    label(book.aliases?c.name:c.text,box,c.align,c.fg,DT_SINGLELINE|(c.vertical==1?DT_VCENTER:c.vertical==2?DT_BOTTOM:0));
                    if(cellFont){SelectObject(dc,font);DeleteObject(cellFont);}
                }break;
            }
            case 25:{
                auto t=o.data;for(auto& c:t)if(c==L','||c==L';'||c==L'|')c=L' ';
                std::wistringstream in(t);std::vector<double> values;double a,max=1;
                while(in>>a){values.push_back(a);max=std::max(max,std::abs(a));}
                int step=w/std::max(1,int(values.size()));
                for(int i=0;i<int(values.size());i++){
                    int top=v-int((h-25)*values[i]/max);
                    if(o.style==5){if(i)LineTo(dc,x+i*step,top);else MoveToEx(dc,x,top,nullptr);}
                    else fill({x+i*step,top,x+(i+1)*step-2,v},RGB(60,120,200));
                }break;
            }
            default:Rectangle(dc,x,y,u,v);
            }
            label(o.text,r,1,book.fg);
        }
    }
    RestoreDC(dc,save);DeleteObject(font);
}
bool State::image(Text name,int page,int scale,bool mirror){
    if(page<=0)page=book.sheet().page;if(page>book.sheet().pages||name.empty())return false;
    if(scale<=0)scale=100;if(scale>500)return false;
    int w=book.width*96/254,h=book.height*96/254,W=w*scale/100,H=h*scale/100;
    if(!W||!H||1LL*W*H>24000000)return false;
    BITMAPINFO bi{};auto& b=bi.bmiHeader;b.biSize=40;b.biWidth=W;b.biHeight=H;b.biPlanes=1;b.biBitCount=32;
    BITMAPFILEHEADER header{0x4d42,DWORD(54+W*H*4),0,0,54};
    auto dc=CreateCompatibleDC(nullptr);void* pixels=nullptr;auto bmp=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&pixels,nullptr,0);
    if(!bmp){DeleteDC(dc);return false;}
    auto old=SelectObject(dc,bmp);SetMapMode(dc,MM_ANISOTROPIC);SetWindowExtEx(dc,w,h,nullptr);
    SetViewportExtEx(dc,mirror?-W:W,H,nullptr);if(mirror)SetViewportOrgEx(dc,W,0,nullptr);
    draw(dc,w,h,page);GdiFlush();
    std::ofstream out(fs::path(name),std::ios::binary);out.write((char*)&header,14).write((char*)&b,40).write((char*)pixels,W*H*4);
    SelectObject(dc,old);DeleteObject(bmp);DeleteDC(dc);out.close();return bool(out);
}
void State::print(int k,bool setup){
    if(!window)return;
    if(k==274){auto dc=GetDC(window);RECT r;GetClientRect(window,&r);draw(dc,r.right,r.bottom,book.sheet().page);ReleaseDC(window,dc);return;}
    PRINTDLGW d{sizeof d};d.hwndOwner=window;d.Flags=k==275?PD_PRINTSETUP:PD_RETURNDC|(setup?0:PD_RETURNDEFAULT);
    if(!PrintDlgW(&d))return;
    if(d.hDC){
        DOCINFOW info{sizeof info,caption.c_str()};
        if(StartDocW(d.hDC,&info)>0){
            for(int i=1;i<=book.sheet().pages;i++){
                if(StartPage(d.hDC)<=0)break;
                SetMapMode(d.hDC,MM_ANISOTROPIC);SetWindowExtEx(d.hDC,96,96,nullptr);
                SetViewportExtEx(d.hDC,GetDeviceCaps(d.hDC,LOGPIXELSX),GetDeviceCaps(d.hDC,LOGPIXELSY),nullptr);
                draw(d.hDC,book.width*96/254,book.height*96/254,i);EndPage(d.hDC);
            }EndDoc(d.hDC);
        }DeleteDC(d.hDC);
    }
    GlobalFree(d.hDevNames);GlobalFree(d.hDevMode);
}
Document& get(void* hwnd){
    static thread_local Document empty;
    auto p=(Document*)GetPropW((HWND)hwnd,L"YcOfficeDoc");return p?*p:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM wp,LPARAM lp){
    if(msg==WM_CREATE){auto d=new Document;d->p->window=w;SetPropW(w,L"YcOfficeDoc",d);return 0;}
    auto d=(Document*)GetPropW(w,L"YcOfficeDoc");
    if(d){
        auto& st=*d->p;auto& s=st.book.sheet();auto zoom=st.book.zoom;
        if(msg==WM_NCDESTROY){RemovePropW(w,L"YcOfficeDoc");st.window=nullptr;delete d;}
        else if(msg==WM_PAINT){
            PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);RECT r;GetClientRect(w,&r);
            SetMapMode(dc,MM_ANISOTROPIC);SetWindowExtEx(dc,100,100,nullptr);SetViewportExtEx(dc,zoom,zoom,nullptr);
            int x=GetPropW(w,L"YcVerticalRuler")?20:0,y=GetPropW(w,L"YcHorizontalRuler")?20:0;
            SetViewportOrgEx(dc,x,y,nullptr);
            st.draw(dc,(r.right-x)*100/zoom,(r.bottom-y)*100/zoom,s.page);
            SetMapMode(dc,MM_TEXT);SetViewportOrgEx(dc,0,0,nullptr);
            SelectObject(dc,GetStockObject(DEFAULT_GUI_FONT));SetBkMode(dc,TRANSPARENT);
            for(int axis=0;axis<2;axis++){
                if(!(axis?x:y))continue;
                RECT strip{0,0,axis?x:r.right,axis?r.bottom:y};
                FillRect(dc,&strip,GetSysColorBrush(COLOR_BTNFACE));
                int length=axis?r.bottom:r.right;
                for(int n=0;;n++){
                    int at=(axis?y:x)+MulDiv(n,GetDeviceCaps(dc,axis?LOGPIXELSY:LOGPIXELSX)*zoom,2540);
                    if(at>=length)break;
                    int tick=n%10?4:9;
                    MoveToEx(dc,axis?20-tick:at,axis?at:20-tick,nullptr);
                    LineTo(dc,axis?20:at,axis?at:20);
                    if(n%10==0){auto label=std::to_wstring(n/10);TextOutW(dc,axis?0:at+1,axis?at:0,label.c_str(),int(label.size()));}
                }
            }
            EndPaint(w,&ps);return 0;
        }else if(msg==WM_LBUTTONDOWN){
            SetFocus(w);
            int x=int(LOWORD(lp))-(GetPropW(w,L"YcVerticalRuler")?20:0);
            int y=int(HIWORD(lp))-(GetPropW(w,L"YcHorizontalRuler")?20:0);
            if(x<0||y<0)return 0;
            x=x*100/zoom;y=y*100/zoom;
            if(!(wp&MK_CONTROL))s.unselect();
            for(auto it=s.items.rbegin();it!=s.items.rend();++it){
                auto& o=*it;if(o.page!=s.page||x<o.x||y<o.y||x>=o.x+o.w||y>=o.y+o.h)continue;
                o.selected=1;o.r=1+(y-o.y)*o.rows/o.h;o.c=1+(x-o.x)*o.cols/o.w;break;
            }st.refresh();return 0;
        }else if(msg==WM_CHAR&&st.book.protection!=1){
            if(st.book.protection==2&&(!s.object()||s.object()->kind!=21||wp<32&&wp!=8&&wp!=13))return 0;
            if(wp==1||wp==3||wp==22||wp==24||wp==26){d->run(wp==1?120:wp==3?19:wp==22?20:wp==24?21:22,{});return 0;}
            if(wp<32&&wp!=8&&wp!=13)return 0;
            st.checkpoint();wchar_t ch=wp==13?L'\n':wchar_t(wp);
            if(auto o=s.object()){
                if(o->locked||(o->kind==21&&o->current().locked))return 0;
                auto& t=o->kind==21?o->current().text:o->text;
                if(wp!=8)t+=ch;else if(!t.empty())t.pop_back();
            }else{if(wp==8&&st.anchor==st.caret&&st.anchor)--st.anchor;st.insert(wp==8?Text{}:Text(1,ch));}
            st.refresh();return 0;
        }
    }
    return DefWindowProcW(w,msg,wp,lp);
}
