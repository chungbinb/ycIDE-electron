void Grid::heading(const wchar_t* t,const wchar_t* face,int n,bool b,int align){
    title=t;titleFace=face;titleSize=n;bold=b;titleAlign=align;
}
static void drawCell(HDC dc,RECT r,const Cell& p,int bg,int fg,Text text,int mode,int lines=0,int lineColor=0){
    auto f=p.style;
    auto brush=CreateSolidBrush(bg);FillRect(dc,&r,brush);DeleteObject(brush);
    if(lines){
        auto pen=SelectObject(dc,GetStockObject(DC_PEN));SetDCPenColor(dc,lineColor);
        if(lines&1){MoveToEx(dc,r.left,r.bottom-1,nullptr);LineTo(dc,r.right,r.bottom-1);}
        if(lines&2){MoveToEx(dc,r.right-1,r.top,nullptr);LineTo(dc,r.right-1,r.bottom);}
        SelectObject(dc,pen);
    }
    if(f[9]){
        MoveToEx(dc,r.left,r.top,nullptr);LineTo(dc,r.right,r.bottom);
        if(f[9]==2){MoveToEx(dc,r.left,r.top+4,nullptr);LineTo(dc,r.right-4,r.bottom);}
        if(f[9]==3){MoveToEx(dc,r.left,r.bottom,nullptr);LineTo(dc,r.right,r.top);}
    }
    if(p.type==6&&!p.image.empty()){
        static auto token=[](){ULONG_PTR t=0;Gdiplus::GdiplusStartupInput in;Gdiplus::GdiplusStartup(&t,&in,nullptr);return t;}();
        IStream* stream=nullptr;
        if(token&&SUCCEEDED(CreateStreamOnHGlobal(nullptr,TRUE,&stream))){
            stream->Write(p.image.data(),ULONG(p.image.size()),nullptr);stream->Seek({},STREAM_SEEK_SET,nullptr);
            {
                Gdiplus::Bitmap bmp(stream);Gdiplus::Graphics g(dc);
                g.SetClip(Gdiplus::Rect(r.left,r.top,r.right-r.left,r.bottom-r.top));
                int w=bmp.GetWidth(),h=bmp.GetHeight(),dx=r.right-r.left,dy=r.bottom-r.top;
                if(w&&h){
                    if(mode==1){for(int x=r.left;x<r.right;x+=w)for(int y=r.top;y<r.bottom;y+=h)g.DrawImage(&bmp,x,y,w,h);}
                    else{
                        if(mode==2){w=dx;h=dy;}
                        if(mode==5){double scale=std::min(double(dx)/w,double(dy)/h);w=int(w*scale);h=int(h*scale);}
                        g.DrawImage(&bmp,int(r.left)+(mode==4?0:(dx-w)/2),int(r.top)+(mode==4?0:(dy-h)/2),w,h);
                    }
                }
            }
            stream->Release();
        }
        return;
    }
    if(text.empty())return;
    if(f[7])text.assign(text.size(),L'*');
    HFONT font=CreateFontW(-MulDiv(std::clamp(f[0],1,512),GetDeviceCaps(dc,LOGPIXELSY),72),0,0,0,f[1]&1?700:400,
        f[1]&2,f[1]&4,f[1]&8,DEFAULT_CHARSET,0,0,0,0,p.face.c_str());
    auto old=SelectObject(dc,font);SetBkMode(dc,TRANSPARENT);SetTextColor(dc,fg);
    int margin=std::clamp(f[6],0,4096);InflateRect(&r,-margin,0);
    DrawTextW(dc,text.c_str(),-1,&r,DT_NOPREFIX|(f[5]?DT_WORDBREAK:DT_SINGLELINE|DT_VCENTER)|(f[4]==2?DT_CENTER:f[4]==3?DT_RIGHT:DT_LEFT));
    SelectObject(dc,old);DeleteObject(font);
}
void Grid::draw(void* context,int width,int height,bool printing){
    HDC dc=(HDC)context;int y=printing?margins[3]:0;
    int saved=SaveDC(dc);
    if(printing&&fitWidth){
        int total=margins[1];
        for(int c=0;c<=colsEnd();c++)total+=size(false,c);
        if(total>width&&width>0){
            SetMapMode(dc,MM_ANISOTROPIC);
            SetWindowExtEx(dc,total,1,nullptr);SetViewportExtEx(dc,width,1,nullptr);width=total;
        }
    }
    int footer=printing&&(pageNumber||datePosition)?24:0;
    if(footer){
        auto label=[&](int align,const wchar_t* text){
            if(!align)return;
            RECT r{margins[1],height-footer,width,height};
            SetTextColor(dc,RGB(0,0,0));SetBkMode(dc,TRANSPARENT);
            DrawTextW(dc,text,-1,&r,DT_SINGLELINE|DT_VCENTER|(align==2?DT_CENTER:align==3?DT_RIGHT:DT_LEFT));
        };
        wchar_t date[64]={};GetDateFormatW(LOCALE_USER_DEFAULT,DATE_SHORTDATE,nullptr,nullptr,date,64);
        label(datePosition,date);label(pageNumber,L"1");
        height-=footer;IntersectClipRect(dc,0,0,width,height);
    }
    if(printing&&!title.empty()){
        Cell p;p.face=titleFace;p.style[0]=titleSize;p.style[1]=bold;p.style[4]=titleAlign;
        drawCell(dc,{0,y,width,y+40},p,0xffffff,0,title,0);y+=40+margins[7];
    }
    for(int r=printing?0:first;r<=rowsEnd()&&y<height;r++){
        int x=printing?margins[1]:0;
        for(int c=printing?0:firstCol;c<=colsEnd()&&x<width;c++){
            int w=size(false,c),h=size(true,r);
            bool skip=false;
            for(auto& [a,b]:merged)if(r>=a.first&&r<=b.first&&c>=a.second&&c<=b.second){
                skip=a!=Key{r,c};if(!skip){w=extent(false,r,c);h=extent(true,r,c);}break;
            }
            if(!skip){
                Cell empty;auto it=cells.find({r,c});auto& p=it==cells.end()?empty:it->second;
                bool sel=!printing&&r>=top&&r<=bottom&&c>=left&&c<=right;
                int bg=p.style[3]==0xffffff?background:p.style[3];
                if(stripes[0]&&bg==16777215)bg=stripes[1+((stripes[0]==1?r:c)%2==0)];
                if(r<settings[4]||c<settings[5])bg=headerColor<0?GetSysColor(COLOR_BTNFACE):headerColor;
                auto& column=columns[c];Text t=p.text;
                if(!t.empty()&&(p.type==7||column.meta[0]==7))t=column.currency+t;
                if(!t.empty()&&(p.type==3||column.meta[0]==3)){
                    wchar_t* end=nullptr;double date=wcstod(t.c_str(),&end);
                    SYSTEMTIME st{};
                    if(end&&!*end&&VariantTimeToSystemTime(date,&st)){
                        static const wchar_t* formats[]={L"yyyy年M月d日 dddd",L"yyyy-M-d",L"yyyy/MM/dd",L"yy-M-d",
                            L"M/d/yyyy",L"MM/dd/yy",L"MMM d, yyyy",L"MMMM d, yyyy"};
                        int fmt=std::clamp(column.meta[1],1,8);
                        wchar_t buffer[128]{};
                        if(GetDateFormatW(fmt>4?0x409:0x804,0,&st,formats[fmt-1],buffer,128))t=buffer;
                    }
                }
                drawCell(dc,{x,y,x+w,y+h},p,sel?selectionColor:bg,
                         sel&&r==row&&c==col?focusColor:(p.style[2]?p.style[2]:foreground),
                         t,column.meta[2],gridLines,lineColor);
            }
            x+=size(false,c);
        }
        y+=size(true,r);
    }
    RestoreDC(dc,saved);
}
Bytes Grid::preview(){
    int w=margins[1]+margins[2],h=margins[3]+margins[4]+(title.empty()?0:40+margins[7])+(pageNumber||datePosition?24:0);
    for(int i=0;i<=colsEnd()&&w<4096;i++)w+=size(false,i);
    for(int i=0;i<=rowsEnd()&&h<4096;i++)h+=size(true,i);
    w=std::min(w,4096);h=std::min(h,4096);
    BITMAPINFO info{};auto& bi=info.bmiHeader;bi.biSize=sizeof bi;bi.biWidth=w;bi.biHeight=-h;bi.biPlanes=1;bi.biBitCount=32;
    BITMAPFILEHEADER bf{};bf.bfType=0x4d42;bf.bfOffBits=sizeof bf+sizeof bi;bf.bfSize=bf.bfOffBits+w*h*4;
    HDC dc=CreateCompatibleDC(nullptr);void* bits=nullptr;auto bmp=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,nullptr,0);
    if(!bmp){DeleteDC(dc);return {};}
    auto old=SelectObject(dc,bmp);PatBlt(dc,0,0,w,h,WHITENESS);draw(dc,w,h,true);GdiFlush();
    Bytes out(bf.bfSize);memcpy(out.data(),&bf,sizeof bf);memcpy(out.data()+sizeof bf,&bi,sizeof bi);memcpy(out.data()+bf.bfOffBits,bits,w*h*4);
    SelectObject(dc,old);DeleteObject(bmp);DeleteDC(dc);return out;
}
// A statement opens preview. The expression form still returns BMP bytes.
static LRESULT CALLBACK previewProc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){
        auto grid=static_cast<Grid*>(((CREATESTRUCTW*)b)->lpCreateParams);
        SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)grid);
        if(grid->printButton)CreateWindowW(L"BUTTON",L"打印",WS_CHILD|WS_VISIBLE,8,6,80,26,w,(HMENU)1,nullptr,nullptr);
        CreateWindowW(L"BUTTON",L"关闭",WS_CHILD|WS_VISIBLE,96,6,80,26,w,(HMENU)2,nullptr,nullptr);
        return 0;
    }
    auto grid=(Grid*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(grid&&msg==WM_COMMAND){
        if(LOWORD(a)==1&&grid->printButton)grid->print(0);
        if(LOWORD(a)==2)DestroyWindow(w);
        return 0;
    }
    if(grid&&msg==WM_PAINT){
        PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);RECT r;GetClientRect(w,&r);
        SetViewportOrgEx(dc,0,38,nullptr);
        grid->draw(dc,r.right,r.bottom-38,true);
        EndPaint(w,&ps);return 0;
    }
    if(msg==WM_SIZE)InvalidateRect(w,nullptr,TRUE);
    return DefWindowProcW(w,msg,a,b);
}
void Grid::showPreview(){
    WNDCLASSW wc{};
    wc.lpfnWndProc=previewProc;wc.hInstance=GetModuleHandleW(nullptr);
    wc.hCursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    wc.lpszClassName=L"ycIDE.GridPreview";RegisterClassW(&wc);
    auto owner=GetAncestor((HWND)window,GA_ROOT);
    auto dialog=CreateWindowW(wc.lpszClassName,L"打印预览",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,
        CW_USEDEFAULT,CW_USEDEFAULT,840,670,owner,nullptr,wc.hInstance,this);
    if(!dialog)return;
    EnableWindow(owner,FALSE);ShowWindow(dialog,SW_SHOW);
    MSG message{};
    while(IsWindow(dialog)){
        int status=GetMessageW(&message,nullptr,0,0);
        if(status<=0){if(!status)PostQuitMessage(int(message.wParam));break;}
        TranslateMessage(&message);DispatchMessageW(&message);
    }
    if(IsWindow(dialog))DestroyWindow(dialog);
    EnableWindow(owner,TRUE);SetActiveWindow(owner);
}
void Grid::print(intptr_t printer){
    PRINTDLGW dlg{sizeof(dlg)};dlg.hwndOwner=(HWND)window;dlg.Flags=PD_RETURNDC|PD_NOSELECTION;
    HDC dc=(HDC)printer;
    if(dc){draw(dc,GetDeviceCaps(dc,HORZRES)-margins[2],GetDeviceCaps(dc,VERTRES)-margins[4],true);return;}
    if(!printDialog)dlg.Flags|=PD_RETURNDEFAULT;
    if(!PrintDlgW(&dlg))return;
    dc=dlg.hDC;
    if(GetObjectType(dc)==OBJ_DC){
        DOCINFOW doc{sizeof(doc)};doc.lpszDocName=title.empty()?L"高级表格":title.c_str();
        if(StartDocW(dc,&doc)>0){
            if(StartPage(dc)>0){draw(dc,GetDeviceCaps(dc,HORZRES)-margins[2],GetDeviceCaps(dc,VERTRES)-margins[4],true);EndPage(dc);}
            EndDoc(dc);
        }
    }
    if(dlg.hDC)DeleteDC(dlg.hDC);if(dlg.hDevMode)GlobalFree(dlg.hDevMode);if(dlg.hDevNames)GlobalFree(dlg.hDevNames);
}
Grid& get(void* w){
    static thread_local Grid empty;auto p=(Grid*)GetWindowLongPtrW((HWND)w,GWLP_USERDATA);return p?*p:empty;
}
static LRESULT CALLBACK proc(HWND w,UINT msg,WPARAM a,LPARAM b){
    if(msg==WM_CREATE){auto p=new Grid;p->window=w;SetWindowLongPtrW(w,GWLP_USERDATA,(LONG_PTR)p);}
    auto g=(Grid*)GetWindowLongPtrW(w,GWLP_USERDATA);
    if(!g)return DefWindowProcW(w,msg,a,b);
    if(msg==WM_NCDESTROY){SetWindowLongPtrW(w,GWLP_USERDATA,0);delete g;}
    else if(msg==WM_PAINT){
        PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);RECT r;GetClientRect(w,&r);
        SetDCBrushColor(dc,g->background);FillRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));g->draw(dc,r.right,r.bottom,false);EndPaint(w,&ps);return 0;
    }else if(msg==WM_LBUTTONUP||msg==WM_CAPTURECHANGED){
        g->dragMode=0;if(msg==WM_LBUTTONUP&&GetCapture()==w)ReleaseCapture();return 0;
    }else if(msg==WM_LBUTTONDOWN||(msg==WM_MOUSEMOVE&&g->dragMode)){
        int px=short(LOWORD(b)),py=short(HIWORD(b));
        if(g->dragMode>=2){
            bool vertical=g->dragMode==2;
            g->resize(vertical,g->dragIndex,std::clamp(g->dragSize+(vertical?py:px)-g->dragStart,1,4096));
            return 0;
        }
        int r=g->first,c=g->firstCol,x=px,y=py;
        while(r<=g->rowsEnd()&&y>=g->size(true,r))y-=g->size(true,r++);
        while(c<=g->colsEnd()&&x>=g->size(false,c))x-=g->size(false,c++);
        if(!g->valid(r,c))return 0;
        if(msg==WM_MOUSEMOVE){
            g->select(std::min(r,g->row),g->wholeRow?0:std::min(c,g->col),
                      std::max(r,g->row),g->wholeRow?g->colsEnd():std::max(c,g->col));
            return 0;
        }
        SetFocus(w);
        bool rowEdge=g->resizeRows&&c<g->settings[5]&&g->size(true,r)-y<=3;
        bool colEdge=g->resizeCols&&r<g->settings[4]&&g->size(false,c)-x<=3;
        if(rowEdge||colEdge){
            g->dragMode=rowEdge?2:3;g->dragIndex=rowEdge?r:c;
            g->dragStart=rowEdge?py:px;g->dragSize=g->size(rowEdge,g->dragIndex);
            SetCapture(w);return 0;
        }
        if(!g->headerClick&&(r<g->settings[4]||c<g->settings[5]))return 0;
        g->cursor(r,c);
        if(g->allowBlock){g->dragMode=1;SetCapture(w);}
        return 0;
    }else if(msg==WM_MOUSEWHEEL){
        g->first=std::clamp(g->first-GET_WHEEL_DELTA_WPARAM(a)/120,0,g->rowsEnd());g->refresh();return 0;
    }else if(msg==WM_GETDLGCODE)return DLGC_WANTARROWS|DLGC_WANTCHARS;
    else if(msg==WM_KEYDOWN&&a==VK_RETURN){
        if(!g->enterMode&&g->settings[6])g->editing=!g->editing;
        if(g->enterMode==1&&g->valid(g->row,g->col+1))g->cursor(g->row,g->col+1);
        if(g->enterMode==2&&g->valid(g->row+1,g->col))g->cursor(g->row+1,g->col);
        return 0;
    }else if(msg==WM_CHAR&&a==VK_RETURN)return 0;
    else if(msg==WM_KEYDOWN&&a>=VK_LEFT&&a<=VK_DOWN){
        if(g->editing)return 0;
        int r=g->row+(a==VK_DOWN)-(a==VK_UP),c=g->col+(a==VK_RIGHT)-(a==VK_LEFT);
        if(g->valid(r,c))g->cursor(r,c);return 0;
    }else if(msg==WM_CHAR&&g->settings[6]&&g->valid(g->row,g->col)){
        auto& p=g->cell(g->row,g->col);if(p.style[8])return 0;
        auto& col=g->columns[g->col];
        if(col.meta[0]==8&&!col.options.empty()){
            auto it=std::find(col.options.begin(),col.options.end(),p.text);
            p.text=it==col.options.end()||++it==col.options.end()?col.options.front():*it;
        }else if(col.meta[0]==5)p.text=p.text==L"真"?L"假":L"真";
        else if(a==VK_BACK&&!p.text.empty())p.text.pop_back();else if(a>=32)p.text+=wchar_t(a);
        if(g->editFg>=0)p.style[2]=g->editFg;if(g->editBg>=0)p.style[3]=g->editBg;
        g->calculate();g->refresh();return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
