#pragma once
namespace yc_automation {
struct Table {
  Grid 数据源;
  std::shared_ptr<int> zoom=std::make_shared<int>(100);
  static auto& bindings(){
    static thread_local std::map<HWND,Table*> windows;
    return windows;
  }
  void bind(HWND h,const Grid& grid){
    auto& old=数据源.state->views;
    old.erase(std::remove(old.begin(),old.end(),h),old.end());
    数据源=grid;
    数据源.state->views.push_back(h);
    page=0;
    InvalidateRect(h,nullptr,TRUE);
  }
  HWND viewHandle=nullptr;
  Table& active(){
    auto it=bindings().find(viewHandle);
    return it==bindings().end()||it->second->zoom!=zoom?*this:*it->second;
  }
  // Screen coordinates use logical grid dimensions (tenths of a millimetre).
  int options[8]={0x909090,0xffffff,1,1,1,0,0,1};
  HWND form=nullptr;
  uintptr_t events[6]{};
  int anchorRow=1,anchorCol=1,resizeRow=0,resizeCol=0,origin=0,original=0,topRow=1;
  int pixels(int units)const{return (std::max)(4,MulDiv(units,*zoom*96,25400));}
  int locate(int n,const std::vector<int>& sizes,int first,int& edge){
    if(n<edge)return 0;
    for(int i=first;i<=int(sizes.size());i++){
      edge+=pixels(sizes[i-1]);
      if(n<edge)return i;
    }
    return 0;
  }
  void drawSheet(HDC dc,RECT bounds){
    auto& s=*数据源.state;
    auto brush=CreateSolidBrush(options[1]<0?GetSysColor(COLOR_WINDOW):options[1]);
    FillRect(dc,&bounds,brush);DeleteObject(brush);
    int left=options[3]?36:0,top=options[3]?20:0;
    SetBkMode(dc,TRANSPARENT);
    auto old=SelectObject(dc,GetStockObject(DEFAULT_GUI_FONT));
    auto line=CreateSolidBrush(options[0]);
    auto cell=[&](RECT r,const std::wstring& text,bool header,bool selected,COLORREF color,int bg){
      if(header||selected)FillRect(dc,&r,GetSysColorBrush(header?COLOR_BTNFACE:COLOR_HIGHLIGHT));
      else if(bg>=0){auto b=CreateSolidBrush(bg);FillRect(dc,&r,b);DeleteObject(b);}
      if(header||options[4]||!text.empty())FrameRect(dc,&r,line);
      SetTextColor(dc,selected?GetSysColor(COLOR_HIGHLIGHTTEXT):color);
      r.left+=3;
      DrawTextW(dc,text.c_str(),int(text.size()),&r,DT_SINGLELINE|DT_VCENTER|DT_NOPREFIX|DT_END_ELLIPSIS);
    };
    topRow=std::clamp(topRow,1,(std::max)(1,s.rows()));
    int y=top;
    for(int i=topRow;i<=s.rows()&&y<bounds.bottom;i++){
      int bottom=y+pixels(s.heights[i-1]);
      if(left)cell({0,y,left,bottom},std::to_wstring(i),true,false,0,-1);
      int x=left;
      for(int j=1;j<=s.cols()&&x<bounds.right;j++){
        int right=x+pixels(s.widths[j-1]);
        if(top&&i==topRow)cell({x,0,right,top},std::to_wstring(j),true,false,0,-1);
        auto& item=s.cell(i,j);
        cell({x,y,right,bottom},item.style[9]?std::wstring(item.text.size(),L'*'):item.text,false,
          i>=row&&i<row+rows&&j>=col&&j<col+cols,item.style[1],item.style[2]);
        x=right;
      }
      y=bottom;
    }
    DeleteObject(line);SelectObject(dc,old);
  }
  void mouse(HWND h,UINT msg,int x,int y){
    auto& s=*数据源.state;
    int edgeX=options[3]?36:0,edgeY=options[3]?20:0;
    int c=locate(x,s.widths,1,edgeX),r=locate(y,s.heights,topRow,edgeY);
    if(msg==WM_LBUTTONDOWN){
      SetFocus(h);SetCapture(h);resizeRow=resizeCol=0;
      if(!c&&r&&!options[5]&&edgeY-y<=4){resizeRow=r;origin=y;original=s.heights[r-1];return;}
      if(!r&&c&&!options[6]&&edgeX-x<=4){resizeCol=c;origin=x;original=s.widths[c-1];return;}
      if(!r||!c)return;
      anchorRow=r;anchorCol=c;
    }else if(resizeRow||resizeCol){
      auto& sizes=resizeRow?s.heights:s.widths;
      int i=resizeRow?resizeRow:resizeCol;
      if(i<=int(sizes.size()))sizes[i-1]=(std::max)(10,original+MulDiv((resizeRow?y:x)-origin,25400,*zoom*96));
      InvalidateRect(h,nullptr,TRUE);
      if(msg==WM_LBUTTONUP){
        auto cb=events[resizeRow?3:4];resizeRow=resizeCol=0;ReleaseCapture();
        if(cb)((void(*)(HWND,int))cb)(form,i);
      }
      return;
    }
    if(msg==WM_LBUTTONUP)ReleaseCapture();
    if(!r||!c)return;
    if(!options[2]){anchorRow=r;anchorCol=c;}
    int prevRow=row,prevCol=col,prevRows=rows,prevCols=cols;
    row=(std::min)(anchorRow,r);col=(std::min)(anchorCol,c);
    rows=abs(r-anchorRow)+1;cols=abs(c-anchorCol)+1;
    s.row=row;InvalidateRect(h,nullptr,TRUE);
    auto callback=events[1],selection=events[2];auto owner=form;
    if(callback&&(row!=prevRow||col!=prevCol))((void(*)(HWND))callback)(owner);
    if(selection&&IsWindow(h)&&(rows!=prevRows||cols!=prevCols))((void(*)(HWND))selection)(owner);
  }
  int row=1,col=1,rows=1,cols=1;
  struct Clipboard {
    HWND owner=nullptr;
    bool opened=false;
    Clipboard(){
      owner=CreateWindowExW(0,L"STATIC",L"",0,0,0,0,0,HWND_MESSAGE,nullptr,nullptr,nullptr);
      if(owner)opened=OpenClipboard(owner)!=0;
    }
    ~Clipboard(){if(opened)CloseClipboard();if(owner)DestroyWindow(owner);}
    static UINT format(){return RegisterClipboardFormatW(L"ycIDE.Grid.1");}
    bool put(UINT type,const void* bytes,size_t n){
      if(!opened||!n||!type)return false;
      auto block=GlobalAlloc(GMEM_MOVEABLE,n);
      if(!block)return false;
      auto data=GlobalLock(block);
      if(data){
        memcpy(data,bytes,n);GlobalUnlock(block);
        if(SetClipboardData(type,block))return true;
      }
      GlobalFree(block);return false;
    }
    Bytes get(UINT type){
      if(!opened||!type)return {};
      auto block=GetClipboardData(type);
      size_t size=block?GlobalSize(block):0;
      if(!size||size>128*1024*1024)return {};
      Bytes data(size);
      void* p=GlobalLock(block);
      if(!p)return {};
      memcpy(data.data(),p,size);GlobalUnlock(block);return data;
    }
  };
  bool copy(int r,int c,int h,int w){
    auto& s=*数据源.state;
    if(!s.has(r,c,h,w))return false;
    auto encoded=s.encode(r,c,h,w);
    unsigned size=unsigned(encoded.size());
    auto length=(unsigned char*)&size;
    encoded.insert(encoded.begin(),length,length+4);
    std::wstring text;
    for(int i=0;i<h;i++){
      if(i)text+=L"\r\n";
      for(int j=0;j<w;j++){
        if(j)text+=L"\t";
        text+=s.cell(r+i,c+j).text;
      }
    }
    Clipboard clip;
    if(!clip.opened||!EmptyClipboard())return false;
    clip.put(Clipboard::format(),encoded.data(),encoded.size());
    return clip.put(CF_UNICODETEXT,text.c_str(),(text.size()+1)*sizeof(wchar_t));
  }
  bool paste(int r,int c){
    Clipboard clip;
    auto b=clip.get(Clipboard::format());
    Grid::State block;
    if(b.size()>=4){
      unsigned n=0;memcpy(&n,b.data(),4);
      if(n>b.size()-4||!block.decode(Bytes(b.begin()+4,b.begin()+4+n)))return false;
    }else{
      auto raw=clip.get(CF_UNICODETEXT);
      if(raw.empty()||raw.size()%2)return false;
      std::wstring text(raw.size()/2,L'\0');
      memcpy(text.data(),raw.data(),raw.size());
      auto end=text.find(L'\0');if(end!=std::wstring::npos)text.resize(end);
      if(!text.empty()&&text.back()==L'\n')text.pop_back();
      if(!text.empty()&&text.back()==L'\r')text.pop_back();
      int h=1,w=1,x=1;
      for(auto ch:text){
        if(ch==L'\n'){h++;x=1;}
        if(ch==L'\t')w=(std::max)(w,++x);
      }
      if(!block.reset(h,w))return false;
      int i=1,j=1;
      for(auto ch:text){
        if(ch==L'\n'){i++;j=1;}
        else if(ch==L'\t')j++;
        else if(ch!=L'\r')block.cell(i,j).text+=ch;
      }
    }
    if(clip.opened){CloseClipboard();clip.opened=false;}
    return pasteBlock(block,r,c);
  }
  bool pasteBlock(Grid::State& block,int r,int c){
    const auto state=数据源.state;
    const int oldRows=state->rows(),oldCols=state->cols();
    if(!state->paste(block,r,c,options[7]!=0))return false;
    const auto expanded=events[5],changed=events[0];
    const auto owner=form;
    const int height=block.rows(),width=block.cols();
    for(auto h:state->views)if(IsWindow(h))InvalidateRect(h,nullptr,TRUE);
    if(expanded&&(oldRows!=state->rows()||oldCols!=state->cols()))
      ((void(*)(HWND))expanded)(owner);
    if(changed&&(!owner||IsWindow(owner)))((void(*)(HWND,int,int,int,int))changed)(owner,r,c,height,width);
    return true;
  }
  int page=0;
  bool fitWidth=false;
  int lines()const{
    auto& s=*数据源.state;
    int n=s.settings.每页打印行数;
    return n>0?(std::min)(s.rows(),n):(std::max)(1,s.settings.dimension(false)/60);
  }
  void render(HDC dc,RECT area,int number){
    auto& s=*数据源.state;
    int start=number*lines();
    int end=(std::min)(start+lines(),s.rows());
    int width=area.right-area.left,height=area.bottom-area.top;
    if(width<1||height<1)return;
    auto old=SaveDC(dc);
    IntersectClipRect(dc,area.left,area.top,area.right,area.bottom);
    double total=0;
    for(int v:s.widths)total+=(std::max)(1,v);
    double scale=fitWidth?width/total:double(width)*s.settings.打印缩放比/100/s.settings.dimension(true);
    const int lineHeight=(std::max)(1,height/lines());
    HFONT font=CreateFontW(-((std::max)(1,lineHeight*2/3)),0,0,0,FW_NORMAL,0,0,0,DEFAULT_CHARSET,0,0,0,0,L"宋体");
    if(font)SelectObject(dc,font);
    SetBkMode(dc,TRANSPARENT);
    for(int i=start;i<end;i++){
      double x=area.left;
      for(int j=0;j<s.cols()&&x<area.right;j++){
        auto& item=s.cell(i+1,j+1);
        double next=x+scale*(std::max)(1,s.widths[j]);
        RECT rc{LONG(x),area.top+(i-start)*lineHeight,LONG((std::min)(next,double(area.right))),area.top+(i-start+1)*lineHeight};
        if(item.style[2]>=0){
          auto brush=CreateSolidBrush(item.style[2]);FillRect(dc,&rc,brush);DeleteObject(brush);
        }
        if(item.borders||s.settings.自动添加表格线)FrameRect(dc,&rc,(HBRUSH)GetStockObject(BLACK_BRUSH));
        SetTextColor(dc,item.style[1]);
        auto str=item.style[9]?std::wstring(item.text.size(),L'*'):item.text;
        DrawTextW(dc,str.c_str(),int(str.size()),&rc,DT_SINGLELINE|DT_VCENTER|DT_NOPREFIX|DT_END_ELLIPSIS);
        x=next;
      }
    }
    RestoreDC(dc,old);if(font)DeleteObject(font);
  }
  static LRESULT CALLBACK proc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    if(msg==WM_NCCREATE)SetWindowLongPtrW(hwnd,GWLP_USERDATA,(LONG_PTR)((CREATESTRUCTW*)lp)->lpCreateParams);
    auto self=(Table*)GetWindowLongPtrW(hwnd,GWLP_USERDATA);
    if(!self)return DefWindowProcW(hwnd,msg,wp,lp);
    if(msg==WM_KEYDOWN&&wp==VK_ESCAPE){DestroyWindow(hwnd);return 0;}
    if(msg==WM_KEYDOWN||msg==WM_MOUSEWHEEL){
      int change=msg==WM_MOUSEWHEEL?(short(HIWORD(wp))<0?1:-1):wp==VK_NEXT?1:wp==VK_PRIOR?-1:0;
      if(change){
        self->page=std::clamp(self->page+change,0,(self->数据源.state->rows()-1)/self->lines());
        InvalidateRect(hwnd,nullptr,TRUE);return 0;
      }
    }
    if(msg==WM_PAINT){
      PAINTSTRUCT ps{};auto dc=BeginPaint(hwnd,&ps);
      RECT rc{};GetClientRect(hwnd,&rc);InflateRect(&rc,-15,-15);
      self->render(dc,rc,self->page);
      EndPaint(hwnd,&ps);return 0;
    }
    return DefWindowProcW(hwnd,msg,wp,lp);
  }
  void preview(){
    HINSTANCE instance=GetModuleHandleW(nullptr);
    WNDCLASSW wc{};wc.style=CS_HREDRAW|CS_VREDRAW;wc.lpfnWndProc=proc;wc.hInstance=instance;
    wc.hCursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    wc.lpszClassName=L"ycIDE.Core.TablePreview";
    if(!RegisterClassW(&wc)&&GetLastError()!=ERROR_CLASS_ALREADY_EXISTS)return;
    page=0;
    auto hwnd=CreateWindowExW(0,wc.lpszClassName,L"打印预览   PgUp / PgDn 翻页",WS_OVERLAPPEDWINDOW,
      CW_USEDEFAULT,CW_USEDEFAULT,700,850,GetActiveWindow(),nullptr,instance,this);
    if(!hwnd)return;
    auto state=数据源.state;
    state->views.push_back(hwnd);
    ShowWindow(hwnd,SW_SHOW);
    MSG msg{};
    while(IsWindow(hwnd)){
      int result=GetMessageW(&msg,nullptr,0,0);
      if(result<=0){if(result==0)PostQuitMessage(int(msg.wParam));break;}
      TranslateMessage(&msg);DispatchMessageW(&msg);
    }
    if(IsWindow(hwnd))DestroyWindow(hwnd);
    state->views.erase(std::remove(state->views.begin(),state->views.end(),hwnd),state->views.end());
  }
  Value print(const std::wstring& title){
    auto& settings=数据源.state->settings;
    Printer::Job job;
    if(!job.start(false,settings.纸张类型,settings.纸张方向,settings.paperWidth,settings.paperHeight,
        title.empty()?L"报表":title.c_str(),settings.是否打印到文件?settings.打印文件名.c_str():nullptr))return L"不能启动打印作业";
    HDC dc=job.dc;
    auto x=[&](int v){return MulDiv(v,GetDeviceCaps(dc,LOGPIXELSX),254);};
    auto y=[&](int v){return MulDiv(v,GetDeviceCaps(dc,LOGPIXELSY),254);};
    int left=x(settings.左边距)-GetDeviceCaps(dc,PHYSICALOFFSETX);
    int top=y(settings.上边距)-GetDeviceCaps(dc,PHYSICALOFFSETY);
    RECT rc{left,top,left+x(settings.dimension(true)),top+y(settings.dimension(false))};
    for(int i=0;i<settings.打印份数;i++)for(int n=0;n*lines()<数据源.state->rows();n++){
      if((i||n)&&!job.next(!n))return L"打印换页失败";
      render(dc,rc,n);
    }
    job.close(false);return L"";
  }
  Value call(int op,const std::vector<Value>& args) try {
    auto& target=active();
    if(&target!=this){
      if(viewHandle)InvalidateRect(viewHandle,nullptr,TRUE);
      return target.call(op,args);
    }
    auto& s=*数据源.state;
    auto num=[&](size_t i){return i<args.size()&&args[i].v.vt!=VT_EMPTY?args[i].integer():1;};
    int r=num(0),c=num(1),h=num(2),w=num(3);
    if(!s.has(row,col,rows,cols))row=col=rows=cols=1;
    switch(op){
      case 525:case 526:
        if(s.has(r,c,h,w)){row=r;col=c;rows=h;cols=w;}
        break;
      case 527:row=col=1;rows=s.rows();cols=s.cols();break;
      case 528:return row;
      case 529:return col;
      case 530:return rows;
      case 531:return cols;
      case 532:fitWidth=true;数据源.call(518,{});break;
      case 537:return print(args.size()>1?args[1].text():L"");
      case 538:preview();break;
      case 533:copy(1,1,s.rows(),s.cols());break;
      case 534:copy(r,c,h,w);break;
      case 535:paste(row,col);break;
      case 536:paste(r,c);break;
    }
    return {};
  }catch(const std::exception&){return false;}
};
}
