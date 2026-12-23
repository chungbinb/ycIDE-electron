#pragma once

namespace yc_bitmap {
// A module may save/crop only a bitmap returned by this runtime. The
// caller owns each HBITMAP and releases it via DeleteObject. Drop stale
// entries lazily and check the live GDI object before using it again.
inline std::unordered_map<int,SIZE>& issued(){
    static thread_local std::unordered_map<int,SIZE> records;
    return records;
}
inline int remember(HBITMAP bitmap){
    if(!bitmap)return 0;
    BITMAP info{};
    if(GetObjectW(bitmap,sizeof(info),&info)!=sizeof(info)){
        DeleteObject(bitmap);
        return 0;
    }
    auto& records=issued();
    if(records.size()>=64&&records.size()%64==0){
        for(auto i=records.begin();i!=records.end();){
            if(GetObjectType((HBITMAP)(INT_PTR)i->first)!=OBJ_BITMAP)i=records.erase(i);
            else ++i;
        }
    }
    const int key=int(INT_PTR(bitmap));
    records[key]={info.bmWidth,info.bmHeight};
    return key;
}
inline int loadBitmap(const Bytes& data){
    Picture input;
    HBITMAP bitmap=nullptr;
    if(!input.decode(data)||input.bitmap->GetHBITMAP(Gdiplus::Color(255,255,255),&bitmap)!=Gdiplus::Ok)return 0;
    return remember(bitmap);
}
inline std::wstring localPath(const Bytes& data){
    if(data.empty()||data.size()%2||data.size()>65536)return {};
    std::wstring path(data.size()/2,0);
    memcpy(path.data(),data.data(),data.size());
    while(!path.empty()&&path.back()==0)path.pop_back();
    if(path.find(wchar_t(0))!=std::wstring::npos||
       (path.size()>=2&&(path[0]==L'/'||path[0]==92)&&(path[1]==L'/'||path[1]==92)))return {};
    return path;
}
struct Snapshot {
    SIZE size{};
    HBITMAP copy=nullptr;
    explicit Snapshot(int handle){
        const auto& records=issued();
        const auto pos=records.find(handle);
        if(pos==records.end())return;
        BITMAP bitmap{};
        const auto src=(HBITMAP)(INT_PTR)handle;
        if(GetObjectType(src)!=OBJ_BITMAP||GetObjectW(src,sizeof(bitmap),&bitmap)!=sizeof(bitmap)||
            bitmap.bmWidth!=pos->second.cx||bitmap.bmHeight!=pos->second.cy)return;
        size=pos->second;
        GdiFlush();
        copy=(HBITMAP)CopyImage(src,IMAGE_BITMAP,0,0,LR_CREATEDIBSECTION);
    }
    ~Snapshot(){if(copy)DeleteObject(copy);}
};
inline int crop(int handle,int x,int y,int w,int h){
    Snapshot input(handle);
    if(!input.copy)return 0;
    if(w==-1)w=input.size.cx;
    if(h==-1)h=input.size.cy;
    if(w<=0||h<=0||int64_t(w)*h>INT_MAX/4)return 0;
    BITMAPINFO info{};
    info.bmiHeader.biSize=sizeof(info.bmiHeader);
    info.bmiHeader.biWidth=w;info.bmiHeader.biHeight=h;
    info.bmiHeader.biPlanes=1;info.bmiHeader.biBitCount=32;
    void* pixels=nullptr;
    auto out=CreateDIBSection(nullptr,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    if(!out)return 0;
    HDC src=CreateCompatibleDC(nullptr),dst=CreateCompatibleDC(nullptr);
    HGDIOBJ previous=src?SelectObject(src,input.copy):nullptr;
    HGDIOBJ previousOut=dst?SelectObject(dst,out):nullptr;
    bool ok=previous&&previousOut&&BitBlt(dst,0,0,w,h,src,x,y,SRCCOPY);
    if(previous)SelectObject(src,previous);
    if(previousOut)SelectObject(dst,previousOut);
    if(src)DeleteDC(src);
    if(dst)DeleteDC(dst);
    if(!ok){DeleteObject(out);return 0;}
    return remember(out);
}
inline Bytes bmpFile(int handle){
    Snapshot input(handle);
    if(!input.copy)return {};
    const auto stride=((int64_t(input.size.cx)*24+31)/32)*4;
    if(stride<1||input.size.cy<1||input.size.cy>(INT_MAX-54)/stride)return {};
    BITMAPINFO info{};
    auto& header=info.bmiHeader;
    header.biSize=sizeof(header);header.biWidth=input.size.cx;header.biHeight=input.size.cy;
    header.biPlanes=1;header.biBitCount=24;header.biSizeImage=DWORD(stride*input.size.cy);
    BITMAPFILEHEADER file{};
    file.bfType=0x4d42;file.bfOffBits=sizeof(file)+sizeof(header);
    file.bfSize=file.bfOffBits+header.biSizeImage;
    Bytes result(file.bfSize);
    memcpy(result.data(),&file,sizeof(file));
    memcpy(result.data()+sizeof(file),&header,sizeof(header));
    auto dc=CreateCompatibleDC(nullptr);
    if(!dc)return {};
    auto n=GetDIBits(dc,input.copy,0,input.size.cy,result.data()+file.bfOffBits,&info,DIB_RGB_COLORS);
    DeleteDC(dc);
    if(n!=input.size.cy)return {};
    return result;
}

// The caller owns the resulting HICON. Validate the selected ICO resource
// against the supplied bytes before handing its payload to Windows.
inline int icon(const Bytes& source,int index,int width,int height) {
    if(source.size()<22||index<0||width<0||height<0)return 0;
    WORD dir[3]{};
    memcpy(dir,source.data(),sizeof dir);
    if(dir[0]!=0||dir[1]!=1||index>=dir[2]||size_t(dir[2])>(source.size()-6)/16)return 0;
    const auto entry=source.data()+6+index*16;
    DWORD size=0,start=0;
    memcpy(&size,entry+8,4);
    memcpy(&start,entry+12,4);
    if(size<8||start<6u+unsigned(dir[2])*16u||start>source.size()||size>source.size()-start)return 0;
    if(!width)width=entry[0]?entry[0]:256;
    if(!height)height=entry[1]?entry[1]:256;
    if(int64_t(width)*height>INT_MAX/4)return 0;
    Bytes payload(source.begin()+start,source.begin()+start+size);
    return int(INT_PTR(CreateIconFromResourceEx(payload.data(),size,TRUE,0x00030000,width,height,0)));
}

inline Bytes scale(const Bytes& source,int width,int height) {
    Picture input;
    if(!input.decode(source))return {};
    if(width<1)width=int(input.bitmap->GetWidth());
    if(height<1)height=int(input.bitmap->GetHeight());
    if(width<1||height<1||int64_t(width)*height>INT_MAX/4)return {};
    Gdiplus::Bitmap raster(width,height,PixelFormat32bppARGB);
    if(raster.GetLastStatus()!=Gdiplus::Ok)return {};
    {
        Gdiplus::Graphics graphics(&raster);
        graphics.SetCompositingMode(Gdiplus::CompositingModeSourceCopy);
        graphics.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
        graphics.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);
        Gdiplus::ImageAttributes border;
        border.SetWrapMode(Gdiplus::WrapModeTileFlipXY);
        if(graphics.DrawImage(input.bitmap,Gdiplus::Rect(0,0,width,height),0,0,
            int(input.bitmap->GetWidth()),int(input.bitmap->GetHeight()),Gdiplus::UnitPixel,&border)!=Gdiplus::Ok)return {};
    }
    const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0,0,0xf8,0x1e,0xf3,0x2e}};
    Stream output;
    if(!output.p||raster.Save(output.p,&png,nullptr)!=Gdiplus::Ok)return {};
    return output.data();
}
}
