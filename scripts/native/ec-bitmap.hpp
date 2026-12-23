#pragma once

// Legacy BITMAPINFO + bottom-up pixels. No address is exposed to the caller:
// the only value that crosses the module boundary is a GDI handle.
namespace yc_bitmap {
struct Info {
    BITMAPINFOHEADER header{};
    RGBQUAD palette[256]{};
    size_t offset=0;
    size_t size=0;

    bool parse(const Bytes& dib) {
        if (dib.size()<sizeof(header)) return false;
        memcpy(&header,dib.data(),sizeof(header));
        const unsigned depth=header.biBitCount;
        if (header.biSize!=sizeof(header)||header.biPlanes!=1||header.biCompression!=BI_RGB||
            header.biWidth<1||header.biHeight<1||
            (depth!=1&&depth!=4&&depth!=8&&depth!=16&&depth!=24&&depth!=32)) return false;
        const unsigned colors=depth<=8?1u<<depth:0;
        if (header.biClrUsed&&header.biClrUsed!=colors) return false;
        if (header.biClrImportant>colors) return false;
        offset=sizeof(header)+colors*sizeof(RGBQUAD);
        const auto stride=((uint64_t(header.biWidth)*depth+31)/32)*4;
        if (offset>dib.size()||stride>(dib.size()-offset)/header.biHeight) return false;
        size=size_t(stride)*header.biHeight;
        if (header.biSizeImage&&header.biSizeImage!=size) return false;
        if (colors) memcpy(palette,dib.data()+sizeof(header),colors*sizeof(RGBQUAD));
        return true;
    }
};

inline HBITMAP create(const Bytes& dib) {
    Info info;
    if (!info.parse(dib)) return nullptr;
    void* pixels=nullptr;
    auto bitmap=CreateDIBSection(nullptr,reinterpret_cast<BITMAPINFO*>(&info),
        DIB_RGB_COLORS,&pixels,nullptr,0);
    if (!bitmap||!pixels) {
        if (bitmap) DeleteObject(bitmap);
        return nullptr;
    }
    memcpy(pixels,dib.data()+info.offset,info.size);
    return bitmap;
}

// The caller deselects the bitmap before reading and reselects it afterwards.
inline Bytes read(HBITMAP bitmap,Bytes dib) {
    Info info;
    BITMAP actual{};
    if (!info.parse(dib)||!bitmap||GetObjectW(bitmap,sizeof(actual),&actual)!=sizeof(actual)||
        actual.bmWidth!=info.header.biWidth||actual.bmHeight!=info.header.biHeight||
        actual.bmBitsPixel!=info.header.biBitCount) return {};
    const auto dc=CreateCompatibleDC(nullptr);
    if (!dc) return {};
    GdiFlush();
    int rows=GetDIBits(dc,bitmap,0,actual.bmHeight,dib.data()+info.offset,
        reinterpret_cast<BITMAPINFO*>(&info),DIB_RGB_COLORS);
    DeleteDC(dc);
    if (rows!=actual.bmHeight) return {};
    if (info.offset>sizeof(info.header))
        memcpy(dib.data()+sizeof(info.header),info.palette,info.offset-sizeof(info.header));
    return dib;
}
}

// HIMAGELIST and GpImage are pointers, not the 32-bit GDI handles used
// above. Keep private references local to the owning thread, and never
// reinterpret an arbitrary integer supplied by a module as a pointer.
namespace yc_bitmap {
struct Stream {
    IStream* p=nullptr;
    Stream() { CreateStreamOnHGlobal(nullptr,TRUE,&p); }
    ~Stream() { if(p)p->Release(); }
    bool load(const Bytes& data) {
        ULONG written=0;
        return p&&!data.empty()&&SUCCEEDED(p->Write(data.data(),ULONG(data.size()),&written))&&
            written==data.size()&&SUCCEEDED(p->Seek({},STREAM_SEEK_SET,nullptr));
    }
    Bytes data() {
        STATSTG st{};
        if(!p||FAILED(p->Stat(&st,STATFLAG_NONAME))||st.cbSize.QuadPart>INT_MAX||
            FAILED(p->Seek({},STREAM_SEEK_SET,nullptr)))return {};
        Bytes result(st.cbSize.LowPart);
        ULONG count=0;
        if(FAILED(p->Read(result.data(),st.cbSize.LowPart,&count))||count!=result.size())return {};
        return result;
    }
};

struct Picture {
    Stream input;
    ULONG_PTR token=0;
    Gdiplus::Bitmap* bitmap=nullptr;
    HIMAGELIST list=nullptr;
    ~Picture(){
        if(list) ImageList_Destroy(list);
        delete bitmap;
        if(token) Gdiplus::GdiplusShutdown(token);
    }
    bool decode(const Bytes& data) {
        Gdiplus::GdiplusStartupInput options;
        if(!input.load(data)||Gdiplus::GdiplusStartup(&token,&options,nullptr)!=Gdiplus::Ok)return false;
        bitmap=Gdiplus::Bitmap::FromStream(input.p);
        return bitmap&&bitmap->GetLastStatus()==Gdiplus::Ok&&bitmap->GetWidth()&&bitmap->GetHeight();
    }
};

struct Pictures {
    std::unordered_map<int,std::unique_ptr<Picture>> items;
    unsigned next=1;
    int put(std::unique_ptr<Picture> item){
        while(items.count(next))next=next==INT_MAX?1:next+1;
        int key=int(next);
        items.emplace(key,std::move(item));
        next=next==INT_MAX?1:next+1;
        return key;
    }
};

inline Pictures& pictures(){static thread_local Pictures table;return table;}
inline int open(int mode,const Bytes& data) {
    auto item=std::make_unique<Picture>();
    if(mode==1) {
        if(!item->decode(data))return 0;
    }else if(mode==2) {
        if(!item->input.load(data)||!(item->list=ImageList_Read(item->input.p)))return 0;
    }else return 0;
    return pictures().put(std::move(item));
}
inline int call(int op,int id,int a,int b,int c,int d) {
    auto& table=pictures();
    if(op==10){
        if(a<=0||b<=0)return 0;
        auto item=std::make_unique<Picture>();
        if(!(item->list=ImageList_Create(a,b,c,0,0)))return 0;
        ImageList_SetBkColor(item->list,COLORREF(d));
        return table.put(std::move(item));
    }
    auto found=table.items.find(id);
    if(found==table.items.end())return op==22||op==23?-1:0;
    Picture& item=*found->second;
    if(op==0){table.items.erase(found);return 1;}
    if(item.bitmap)return op==1?int(item.bitmap->GetWidth()):op==2?int(item.bitmap->GetHeight()):0;
    auto list=item.list;
    if(!list)return 0;
    int w=0,h=0;
    switch(op){
    case 11:return ImageList_Remove(list,a);
    case 12:return ImageList_GetIconSize(list,&w,&h)?w:0;
    case 13:return ImageList_GetIconSize(list,&w,&h)?h:0;
    case 14:return ImageList_GetImageCount(list);
    case 15:return a>0&&b>0&&ImageList_SetIconSize(list,a,b);
    case 16:return a>=0&&ImageList_SetImageCount(list,UINT(a));
    case 17:return int(ImageList_GetBkColor(list));
    case 18:ImageList_SetBkColor(list,COLORREF(a));return ImageList_GetBkColor(list)==COLORREF(a);
    case 19:return ImageList_ReplaceIcon(list,a,(HICON)(INT_PTR)b)!=-1;
    case 20:return ImageList_Replace(list,a,(HBITMAP)(INT_PTR)b,nullptr);
    case 21:return 1;
    case 22:return ImageList_Add(list,(HBITMAP)(INT_PTR)a,nullptr);
    case 23:return ImageList_ReplaceIcon(list,-1,(HICON)(INT_PTR)a);
    }
    return 0;
}

inline Bytes save(int mode,int id,int format,int quality,int backdrop) {
    auto& table=pictures();
    auto found=table.items.find(id);
    if(found==table.items.end())return {};
    auto& item=*found->second;
    Stream output;
    if(!output.p)return {};
    if(mode==2){
        if(item.list&&ImageList_Write(item.list,output.p))return output.data();
        return {};
    }
    if(mode!=1||!item.bitmap||format<1||format>5)return {};
    const wchar_t* types[]={L"",L"image/bmp",L"image/jpeg",L"image/gif",L"image/tiff",L"image/png"};
    UINT count=0,size=0;
    if(Gdiplus::GetImageEncodersSize(&count,&size)!=Gdiplus::Ok||!size)return {};
    Bytes buffer(size);
    auto codecs=reinterpret_cast<Gdiplus::ImageCodecInfo*>(buffer.data());
    if(Gdiplus::GetImageEncoders(count,size,codecs)!=Gdiplus::Ok)return {};
    Gdiplus::Bitmap* bitmap=item.bitmap;
    std::unique_ptr<Gdiplus::Bitmap> flattened;
    if(backdrop>0){
        int w=int(bitmap->GetWidth()),h=int(bitmap->GetHeight());
        flattened.reset(new Gdiplus::Bitmap(w,h,PixelFormat32bppARGB));
        if(!flattened||flattened->GetLastStatus()!=Gdiplus::Ok)return {};
        Gdiplus::Graphics g(flattened.get());
        Gdiplus::Color color;
        color.SetFromCOLORREF(COLORREF(backdrop-1));
        if(g.Clear(color)!=Gdiplus::Ok||g.DrawImage(bitmap,0,0,w,h)!=Gdiplus::Ok)return {};
        bitmap=flattened.get();
    }
    Gdiplus::EncoderParameters settings{};
    if(format==2) {
        if(quality<0||quality>100)return {};
        settings.Count=1;
        settings.Parameter[0].Guid=Gdiplus::EncoderQuality;
        settings.Parameter[0].Type=Gdiplus::EncoderParameterValueTypeLong;
        settings.Parameter[0].NumberOfValues=1;
        settings.Parameter[0].Value=&quality;
    }
    for(UINT i=0;i<count;i++){
        if(wcscmp(codecs[i].MimeType,types[format]))continue;
        if(bitmap->Save(output.p,&codecs[i].Clsid,format==2?&settings:nullptr)==Gdiplus::Ok)
            return output.data();
        break;
    }
    return {};
}
}
