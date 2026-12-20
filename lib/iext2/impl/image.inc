namespace gd=Gdiplus;
struct Stream {
    IStream* p=nullptr;
    Stream(){CreateStreamOnHGlobal(nullptr,TRUE,&p);}
    Stream(const Bytes& b):Stream(){
        if(p){p->Write(b.data(),ULONG(b.size()),nullptr);p->Seek({},STREAM_SEEK_SET,nullptr);}
    }
    Bytes data(){
        STATSTG stat{};if(!p||FAILED(p->Stat(&stat,STATFLAG_NONAME))||stat.cbSize.QuadPart>67108864)return {};
        Bytes b(stat.cbSize.LowPart);p->Seek({},STREAM_SEEK_SET,nullptr);
        return SUCCEEDED(p->Read(b.data(),ULONG(b.size()),nullptr))?b:Bytes();
    }
    ~Stream(){if(p)p->Release();}
};
struct List {
    HIMAGELIST h=nullptr;
    List(int w,int y){if(w>0&&y>0&&w<=4096&&y<=4096)h=ImageList_Create(w,y,ILC_COLOR32|ILC_MASK,1,1);}
    List(const Bytes& b){Stream s(b);if(s.p&&!b.empty())h=ImageList_Read(s.p);}
    ~List(){if(h)ImageList_Destroy(h);}
    Bytes save(){Stream s;return h&&s.p&&ImageList_Write(h,s.p)?s.data():Bytes();}
    int size(){return h?ImageList_GetImageCount(h):0;}
};
static Bytes bitmap(HBITMAP bmp){
    BITMAP bm{};if(!GetObjectW(bmp,sizeof bm,&bm))return {};
    int w=bm.bmWidth,h=bm.bmHeight;
    if(w<=0||h<=0||double(w)*h>16000000)return {};
    BITMAPINFO info{};auto& bi=info.bmiHeader;bi.biSize=sizeof bi;bi.biWidth=w;bi.biHeight=h;bi.biPlanes=1;bi.biBitCount=32;
    BITMAPFILEHEADER f{};f.bfType=0x4d42;f.bfOffBits=sizeof f+sizeof bi;f.bfSize=f.bfOffBits+w*h*4;
    Bytes out(f.bfSize);memcpy(out.data(),&f,sizeof f);memcpy(out.data()+sizeof f,&bi,sizeof bi);
    HDC dc=GetDC(nullptr);int lines=GetDIBits(dc,bmp,0,h,out.data()+f.bfOffBits,&info,DIB_RGB_COLORS);ReleaseDC(nullptr,dc);
    return lines==h?out:Bytes();
}
Bytes group(int w,int h){return List(w,h).save();}
int count(const Bytes& b){return List(b).size();}
int append(Bytes& b,const Bytes& data,int key){
    init();List l(b);if(!l.h||data.empty())return -1;
    Stream s(data);gd::Bitmap src(s.p);if(src.GetLastStatus()!=gd::Ok)return -1;
    int w,h;ImageList_GetIconSize(l.h,&w,&h);
    int n=src.GetHeight()==unsigned(h)&&src.GetWidth()%w==0?src.GetWidth()/w:1;
    if(n<1||double(n)*w*h>16000000)return -1;
    gd::Bitmap dest(w*n,h);
    {gd::Graphics g(&dest);g.DrawImage(&src,0,0,w*n,h);}
    HBITMAP bmp=nullptr;if(dest.GetHBITMAP(gd::Color(0,0,0,0),&bmp)!=gd::Ok)return -1;
    int i=key<0?ImageList_Add(l.h,bmp,nullptr):ImageList_AddMasked(l.h,bmp,key);
    DeleteObject(bmp);if(i>=0)b=l.save();return i;
}
Bytes merge(const Bytes& a,const Bytes& b){
    List first(a),second(b);if(!first.h||!second.h)return {};
    for(int i=0;i<second.size();i++){
        HICON h=ImageList_GetIcon(second.h,i,ILD_NORMAL);if(!h)return {};
        int n=ImageList_AddIcon(first.h,h);DestroyIcon(h);if(n<0)return {};
    }
    return first.save();
}
int icons(const wchar_t* file){return ExtractIconExW(file,-1,nullptr,nullptr,0);}
int icon(Bytes& b,const wchar_t* file,int i,bool small){
    List l(b);HICON h=nullptr;
    if(!l.h||!ExtractIconExW(file,i,small?nullptr:&h,small?&h:nullptr,1)||!h)return -1;
    int n=ImageList_AddIcon(l.h,h);DestroyIcon(h);if(n>=0)b=l.save();return n;
}
bool erase(Bytes& b,int i,int n){
    List l(b);if(i<0||n<=0||n>l.size()-i)return false;
    while(n-->0)if(!ImageList_Remove(l.h,i))return false;
    b=l.save();return true;
}
Bytes extract(const Bytes& b,int i,int key){
    List l(b);if(i<0||i>=l.size())return {};
    int w,h;ImageList_GetIconSize(l.h,&w,&h);
    HDC screen=GetDC(nullptr),dc=CreateCompatibleDC(screen);HBITMAP bmp=CreateCompatibleBitmap(screen,w,h);ReleaseDC(nullptr,screen);
    auto old=SelectObject(dc,bmp);RECT r{0,0,w,h};auto brush=CreateSolidBrush(key<0?RGB(255,255,255):key);
    FillRect(dc,&r,brush);DeleteObject(brush);ImageList_Draw(l.h,i,dc,0,0,ILD_TRANSPARENT);
    SelectObject(dc,old);DeleteDC(dc);auto data=bitmap(bmp);DeleteObject(bmp);return data;
}
