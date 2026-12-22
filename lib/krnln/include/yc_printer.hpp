#pragma once
#include <commdlg.h>
#include <winspool.h>
extern "C" const wchar_t* yc_core_picture_path(int handle);
namespace yc_automation {
struct PrintSettings {
  int 纸张类型=DMPAPER_A4,纸张方向=0,左边距=100,上边距=100,右边距=100,下边距=100;
  int 页号位置=0,打印份数=1,奇偶页方式=0,打印范围方式=0,起始打印位置=1,结束打印位置=0,每页打印行数=0,打印缩放比=100;
  bool 首页打印页号=false,是否打印到文件=false,自动填充=false,自动添加表格线=false;
  std::wstring 打印文件名;
  int paperWidth=2100,paperHeight=2970;
  bool setup(){
    PRINTDLGW cfg{sizeof(PRINTDLGW)};
    cfg.hwndOwner=GetActiveWindow();cfg.Flags=PD_PRINTSETUP;
    bool ok=PrintDlgW(&cfg)!=FALSE;
    if(ok&&cfg.hDevMode){
      auto mode=(DEVMODEW*)GlobalLock(cfg.hDevMode);
      if(mode){
        纸张类型=mode->dmPaperSize;纸张方向=mode->dmOrientation==DMORIENT_LANDSCAPE;
        if(mode->dmPaperWidth>0&&mode->dmPaperLength>0){paperWidth=mode->dmPaperWidth;paperHeight=mode->dmPaperLength;}
        GlobalUnlock(cfg.hDevMode);
      }
    }
    if(cfg.hDevMode)GlobalFree(cfg.hDevMode);
    if(cfg.hDevNames)GlobalFree(cfg.hDevNames);
    return ok;
  }
  int dimension(bool width)const{
    int x=paperWidth,y=paperHeight;
    switch(纸张类型){
      case DMPAPER_A3:x=2970;y=4200;break;
      case DMPAPER_A4:x=2100;y=2970;break;
      case DMPAPER_A5:x=1480;y=2100;break;
      case DMPAPER_LETTER:x=2159;y=2794;break;
      case DMPAPER_LEGAL:x=2159;y=3556;break;
    }
    if(纸张方向)std::swap(x,y);
    return width?x-左边距-右边距:y-上边距-下边距;
  }
  bool valid()const{
    for(int m:{左边距,右边距,上边距,下边距})if(m<0||m>100000)return false;
    return 打印份数>=1&&打印份数<=999&&打印缩放比>0&&打印缩放比<=1000&&dimension(true)>0&&dimension(false)>0;
  }
};
struct Printer {
  struct Job {
    HDC dc=nullptr;
    int page=0,copy=0,x=0,y=0;
    std::wstring device,title=L"ycIDE";
    int units=0,leftMargin=0,rightMargin=0,topMargin=0,bottomMargin=0;
    Font font;
    int perInch(int axis)const{
      static constexpr int scales[]={0,254,2540,100,1000,1440};
      return units>=1&&units<=5?scales[units]:GetDeviceCaps(dc,axis);
    }
    void applyUnits(){
      if(!dc)return;
      SetMapMode(dc,MM_ANISOTROPIC);
      SetWindowExtEx(dc,perInch(LOGPIXELSX),perInch(LOGPIXELSY),nullptr);
      SetViewportExtEx(dc,GetDeviceCaps(dc,LOGPIXELSX),GetDeviceCaps(dc,LOGPIXELSY),nullptr);
    }
    void close(bool abort){
      if(!dc)return;
      if(abort||EndPage(dc)<=0)AbortDoc(dc);
      else EndDoc(dc);
      DeleteDC(dc);dc=nullptr;device.clear();
    }
    ~Job(){close(true);}
    bool start(bool dialog,int paper,int landscape,int w,int h,const wchar_t* title=L"ycIDE",const wchar_t* output=nullptr){
      if(dc)return false;
      PRINTDLGW cfg{sizeof(PRINTDLGW)};
      cfg.hwndOwner=GetActiveWindow();
      cfg.Flags=PD_RETURNDC|PD_NOPAGENUMS|PD_NOSELECTION|(dialog?0:PD_RETURNDEFAULT);
      bool ok=PrintDlgW(&cfg)!=0;
      if(ok&&cfg.hDevNames){
        auto names=(DEVNAMES*)GlobalLock(cfg.hDevNames);
        if(names){device=(wchar_t*)names+names->wDeviceOffset;GlobalUnlock(cfg.hDevNames);}
      }
      if(ok&&!dialog&&cfg.hDevMode&&(paper||landscape>=0)){
        auto mode=(DEVMODEW*)GlobalLock(cfg.hDevMode);
        if(mode){
          if(landscape>=0){
            mode->dmFields|=DM_ORIENTATION;
            mode->dmOrientation=landscape?DMORIENT_LANDSCAPE:DMORIENT_PORTRAIT;
          }
          if(paper>0){mode->dmFields|=DM_PAPERSIZE;mode->dmPaperSize=short(paper);}
          if(paper==-1){
            ok=w>0&&w<=32767&&h>0&&h<=32767;
            mode->dmFields|=DM_PAPERWIDTH|DM_PAPERLENGTH;
            mode->dmFields&=~DM_PAPERSIZE;
            mode->dmPaperWidth=short(w);mode->dmPaperLength=short(h);
          }
          if(ok)ok=ResetDCW(cfg.hDC,mode)!=nullptr;
          GlobalUnlock(cfg.hDevMode);
        }
      }
      if(cfg.hDevNames)GlobalFree(cfg.hDevNames);
      if(cfg.hDevMode)GlobalFree(cfg.hDevMode);
      DOCINFOW doc{sizeof(DOCINFOW)};doc.lpszDocName=title;doc.lpszOutput=output;
      if(ok&&cfg.hDC&&StartDocW(cfg.hDC,&doc)>0){
        if(StartPage(cfg.hDC)>0){
          dc=cfg.hDC;page=copy=1;x=y=0;applyUnits();return true;
        }
        AbortDoc(cfg.hDC);
      }
      if(cfg.hDC)DeleteDC(cfg.hDC);
      device.clear();return false;
    }
    bool next(bool newCopy){
      if(!dc)return false;
      if(EndPage(dc)<=0||StartPage(dc)<=0){close(true);return false;}
      applyUnits();
      if(newCopy){++copy;page=1;}else ++page;
      x=y=0;return true;
    }
  };
  std::shared_ptr<Job> job=std::make_shared<Job>();
  template<class Numbers> void polygon(const Numbers& numbers,int count=-1){
    if(!job->dc)return;
    if(count==-1)count=int(numbers.size()/2);
    if(count<3||size_t(count)>numbers.size()/2)return;
    std::vector<POINT> points(count);
    for(int i=0;i<count;i++)points[i]={LONG(numbers[2*i]),LONG(numbers[2*i+1])};
    Polygon(job->dc,points.data(),count);
  }
  static std::vector<std::wstring> papers(std::wstring filter=L"",std::array<int*,6> outputs={}){
    std::vector<std::wstring> result;
    DWORD count=0;GetDefaultPrinterW(nullptr,&count);
    if(!count)return result;
    std::vector<wchar_t> name(count);
    if(!GetDefaultPrinterW(name.data(),&count))return result;
    HANDLE printer=nullptr;
    if(!OpenPrinterW(name.data(),&printer,nullptr))return result;
    DWORD bytes=0,n=0;
    EnumFormsW(printer,1,nullptr,0,&bytes,&n);
    Bytes storage(bytes);
    auto ok=EnumFormsW(printer,1,storage.data(),bytes,&bytes,&n);
    ClosePrinter(printer);
    if(ok)for(DWORD i=0;i<n;i++){
      auto& item=((FORM_INFO_1W*)storage.data())[i];
      if(!item.pName||(!filter.empty()&&_wcsicmp(filter.c_str(),item.pName)))continue;
      result.emplace_back(item.pName);
      auto& rect=item.ImageableArea;
      LONG v[]={item.Size.cx,item.Size.cy,rect.top,item.Size.cy-rect.bottom,rect.left,item.Size.cx-rect.right};
      for(int j=0;j<6;j++)if(outputs[j])*outputs[j]=v[j]/100;
    }
    return result;
  }
  static bool paper(bool remove,std::wstring name,int width,int height,int top,int bottom,int left,int right){
    if(name.empty()||name.size()>=CCHFORMNAME)return false;
    if(!remove&&(width<=0||height<=0||width>1000000||height>1000000||top<0||bottom<0||left<0||right<0||
        top>=height||bottom>=height-top||left>=width||right>=width-left))return false;
    DWORD count=0;GetDefaultPrinterW(nullptr,&count);
    if(!count)return false;
    std::vector<wchar_t> buffer(count);
    if(!GetDefaultPrinterW(buffer.data(),&count))return false;
    HANDLE printer=nullptr;
    PRINTER_DEFAULTSW defaults{};defaults.DesiredAccess=PRINTER_ACCESS_ADMINISTER|PRINTER_ACCESS_USE;
    if(!OpenPrinterW(buffer.data(),&printer,&defaults))return false;
    BOOL ok=FALSE;
    if(remove)ok=DeleteFormW(printer,name.data());
    else{
      FORM_INFO_1W form{};
      form.pName=name.data();form.Size={width*100,height*100};
      form.ImageableArea={left*100,top*100,(width-right)*100,(height-bottom)*100};
      ok=AddFormW(printer,1,(BYTE*)&form);
      if(!ok&&GetLastError()==ERROR_FILE_EXISTS)ok=SetFormW(printer,name.data(),1,(BYTE*)&form);
    }
    ClosePrinter(printer);return ok!=FALSE;
  }
  Value call(int op,const std::vector<Value>& args){
    auto has=[&](size_t i){return i<args.size()&&args[i].v.vt!=VT_EMPTY;};
    auto num=[&](size_t i,int fallback=0){return has(i)?args[i].integer():fallback;};
    auto& j=*job;
    HDC dc=j.dc;
    int a=num(0),b=num(1),c=num(2),d=num(3),e=num(4),f=num(5),g=num(6),h=num(7);
    switch(op){
      case 306:return int(INT_PTR(dc));
      case 307:return j.start(num(0,1)!=0,c,num(3,-1),e,f,j.title.c_str());
      case 308:case 309:j.close(op==309);return {};
      case 310:case 311:return j.next(op==311);
      case 634:case 635:return has(0)&&paper(op==635,args[0].text(),b,c,d,e,f,g);
      case 657:return j.device.c_str();
      case 649:{
        if(!dc||b<1||b>4)return a;
        POINT p{a,a};
        if(b<=2)LPtoDP(dc,&p,1);else DPtoLP(dc,&p,1);
        return int(b%2?p.x:p.y);
      }
      case 329:case 330:case 331:{
        init();
        auto path=yc_core_picture_path(a);
        IPicture* pic=nullptr;
        if(!path||FAILED(OleLoadPicturePath(const_cast<wchar_t*>(path),nullptr,0,0,IID_IPicture,(void**)&pic)))return 0;
        LONG w=0,height=0;pic->get_Width(&w);pic->get_Height(&height);
        HDC measure=dc?dc:GetDC(nullptr);
        int px=MulDiv(w,GetDeviceCaps(measure,LOGPIXELSX),2540),py=MulDiv(height,GetDeviceCaps(measure,LOGPIXELSY),2540);
        if(!dc)ReleaseDC(nullptr,measure);
        if(op==329&&dc)pic->Render(dc,b,c,num(3,px),num(4,py),0,height,w,-height,nullptr);
        pic->Release();return op==330?px:py;
      }
    }
    if(!dc)return {};
    switch(op){
      case 312:SetPixelV(dc,a,b,c);break;
      case 313:MoveToEx(dc,a,b,nullptr);LineTo(dc,c,d);break;
      case 314:Ellipse(dc,a,b,c,d);break;
      case 315:Arc(dc,a,b,c,d,e,f,g,h);break;
      case 316:Chord(dc,a,b,c,d,e,f,g,h);break;
      case 317:Pie(dc,a,b,c,d,e,f,g,h);break;
      case 318:Rectangle(dc,a,b,c,d);break;
      case 319:{
        if(c<=0||d<=0||args.size()<7)break;
        int stops=int(args.size())-6;
        auto vertex=[](int x,int y,COLORREF color)->TRIVERTEX{
          return {x,y,COLOR16(GetRValue(color)*257),COLOR16(GetGValue(color)*257),COLOR16(GetBValue(color)*257),0xffff};
        };
        for(int i=0;i<stops;i++){
          bool vertical=e==2;
          TRIVERTEX v[]={vertex(a+(vertical?0:MulDiv(c,i,stops)),b+(vertical?MulDiv(d,i,stops):0),num(5+i)),
                         vertex(a+(vertical?c:MulDiv(c,i+1,stops)),b+(vertical?MulDiv(d,i+1,stops):d),num(6+i))};
          GRADIENT_RECT rect{0,1};
          GradientFill(dc,v,2,&rect,1,vertical?GRADIENT_FILL_RECT_V:GRADIENT_FILL_RECT_H);
        }
        break;
      }
      case 320:{RECT rect{a,b,c,d};FillRect(dc,&rect,(HBRUSH)GetCurrentObject(dc,OBJ_BRUSH));break;}
      case 321:RoundRect(dc,a,b,c,d,e,num(5,e));break;
      case 323:j.x=num(0,j.x);j.y=num(1,j.y);break;
      case 324:case 325:case 326:case 327:case 328:{
        if(op==326){j.x=num(0,j.x);j.y=num(1,j.y);}
        std::wstring text;
        for(size_t i=op==326?2:0;i<args.size();i++)text+=args[i].text();
        const auto& font=j.font;
        auto face=CreateFontW(-MulDiv(font.字体大小,j.perInch(LOGPIXELSY),72),0,font.角度,font.角度,
          font.加粗?FW_BOLD:FW_NORMAL,font.倾斜,font.下划线,font.删除线,DEFAULT_CHARSET,0,0,0,0,font.字体名称.c_str());
        struct RestoreFont {
          HDC dc;HFONT face;HGDIOBJ old;
          ~RestoreFont(){if(face){if(old)SelectObject(dc,old);DeleteObject(face);}}
        } restore{dc,face,face?SelectObject(dc,face):nullptr};
        SIZE size{};GetTextExtentPoint32W(dc,text.c_str(),int(text.size()),&size);
        if(op==327)return int(size.cx);
        if(op==328)return int(size.cy);
        if(j.leftMargin||j.rightMargin||j.topMargin||j.bottomMargin){
          RECT box{j.x+j.leftMargin,j.y+j.topMargin,
            MulDiv(GetDeviceCaps(dc,HORZRES),j.perInch(LOGPIXELSX),GetDeviceCaps(dc,LOGPIXELSX))-j.rightMargin,
            MulDiv(GetDeviceCaps(dc,VERTRES),j.perInch(LOGPIXELSY),GetDeviceCaps(dc,LOGPIXELSY))-j.bottomMargin};
          size.cy=DrawTextW(dc,text.c_str(),int(text.size()),&box,DT_WORDBREAK|DT_NOPREFIX);
        }else TextOutW(dc,j.x,j.y,text.c_str(),int(text.size()));
        if(op==324){TEXTMETRICW tm{};GetTextMetricsW(dc,&tm);j.y+=tm.tmHeight+tm.tmExternalLeading;j.x=0;}
        else j.x+=size.cx;
        break;
      }
    }
    return {};
  }
};
}
