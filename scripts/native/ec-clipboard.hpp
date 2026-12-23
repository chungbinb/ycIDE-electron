#pragma once
#include <shellapi.h>
#include <shlobj.h>

namespace yc_clip {
// Clipboard ownership and locking never escape a single native call.
struct Lock {
    HWND window=nullptr;
    bool opened=false;
    Lock(bool writing,int handle=0){
        if(writing){
            window=CreateWindowExW(0,L"STATIC",L"",0,0,0,0,0,HWND_MESSAGE,nullptr,nullptr,nullptr);
            if(window)opened=OpenClipboard(window)!=FALSE;
        }else{
            auto owner=yc_windows::local(handle);
            if(!handle||owner)opened=OpenClipboard(owner)!=FALSE;
        }
    }
    ~Lock(){
        if(opened)CloseClipboard();
        if(window)DestroyWindow(window);
    }
};
struct Entry {UINT format;Text name;Bytes data;};
struct Contents {
    std::vector<Text> files;
    std::vector<Entry> entries;
    bool cut=false;
};
inline thread_local Contents state;
inline bool supported(UINT f){
    // Bitmaps, palettes, owner-rendered messages and metafiles aren't HGLOBALs.
    return f==CF_TEXT||f==CF_OEMTEXT||f==CF_UNICODETEXT||f==CF_LOCALE||f==CF_DIB||
           f==CF_DIBV5||f==CF_HDROP||f==CF_TIFF||f==CF_RIFF||f==CF_WAVE||
           (f>=0xc000&&f<=0xffff);
}
inline bool copy(UINT format,Bytes& data,size_t limit){
    auto h=GetClipboardData(format);
    if(!h)return false;
    size_t n=GlobalSize(h);
    if(!n||n>limit)return false;
    auto p=reinterpret_cast<const BYTE*>(GlobalLock(h));
    if(!p)return false;
    data.assign(p,p+n);
    GlobalUnlock(h);
    return true;
}
inline Bytes picture(int handle){
    Lock lock(false,handle);
    if(!lock.opened)return {};
    auto bitmap=HBITMAP(GetClipboardData(CF_BITMAP));
    BITMAP b{};
    if(!bitmap||!GetObjectW(bitmap,sizeof b,&b)||b.bmWidth<=0||b.bmHeight<=0)return {};
    uint64_t n=((uint64_t(b.bmWidth)*3+3)&~uint64_t(3))*b.bmHeight;
    if(n>256*1024*1024)return {};
    BITMAPINFO info{};
    auto& header=info.bmiHeader;
    header.biSize=sizeof header;header.biWidth=b.bmWidth;header.biHeight=b.bmHeight;
    header.biPlanes=1;header.biBitCount=24;header.biCompression=BI_RGB;header.biSizeImage=DWORD(n);
    DWORD offset=sizeof(BITMAPFILEHEADER)+sizeof header;
    BITMAPFILEHEADER bmp{0x4d42,DWORD(offset+n),0,0,offset};
    Bytes out(offset+n);
    auto dc=CreateCompatibleDC(nullptr);
    if(!dc)return {};
    auto count=GetDIBits(dc,bitmap,0,b.bmHeight,out.data()+offset,&info,DIB_RGB_COLORS);
    DeleteDC(dc);
    if(count!=b.bmHeight)return {};
    memcpy(out.data(),&bmp,sizeof bmp);
    memcpy(out.data()+sizeof bmp,&header,sizeof header);
    return out;
}
inline int read(bool files){
    state={};
    Lock lock(false);
    if(!lock.opened)return -1;
    if(files){
        auto drop=HDROP(GetClipboardData(CF_HDROP));
        if(!drop)return 0;
        UINT count=DragQueryFileW(drop,UINT(-1),nullptr,0);
        if(count>65535)return -1;
        for(UINT i=0;i<count;i++){
            UINT n=DragQueryFileW(drop,i,nullptr,0);
            if(!n||n>=32768)return -1;
            Text name(n+1,0);
            if(!DragQueryFileW(drop,i,name.data(),n+1))return -1;
            name.resize(n);
            state.files.push_back(std::move(name));
        }
        Bytes effect;
        if(copy(RegisterClipboardFormatW(L"Preferred DropEffect"),effect,256)&&effect.size()>=4)
            state.cut=(effect[0]&DROPEFFECT_MOVE)!=0;
        return int(state.files.size());
    }
    size_t left=256u*1024u*1024u;
    for(UINT f=EnumClipboardFormats(0);f;f=EnumClipboardFormats(f)){
        if(!supported(f))continue;
        Entry row{f,{},{}};
        if(!copy(f,row.data,left))continue;
        left-=row.data.size();
        wchar_t name[256]{};
        if(GetClipboardFormatNameW(f,name,256))row.name=name;
        state.entries.push_back(std::move(row));
        if(state.entries.size()>=101)break;
    }
    return int(state.entries.size());
}
inline const Entry& entry(int i){
    static const Entry empty{};
    return i>0&&size_t(i)<=state.entries.size()?state.entries[i-1]:empty;
}
inline bool add(int format,const Text& name,const Bytes& data,int size){
    if(!format&&data.empty()){
        if(name.empty())return false;
        state.files.push_back(name);
        return true;
    }
    if(size<=0||size_t(size)>data.size()||!supported(format))return false;
    if(!name.empty()){
        format=RegisterClipboardFormatW(name.c_str());
        if(!format)return false;
    }
    state.entries.push_back({UINT(format),name,Bytes(data.begin(),data.begin()+size)});
    return true;
}
inline bool write(bool files,bool cut){
    Contents out=std::move(state);
    state={};
    if(files){
        if(out.files.empty())return false;
        DROPFILES header{};header.fWide=TRUE;header.pFiles=sizeof header;
        Bytes paths(sizeof header);
        memcpy(paths.data(),&header,sizeof header);
        for(auto& name:out.files){
            auto bytes=yc_ec::utf16(name);
            paths.insert(paths.end(),bytes.begin(),bytes.end());
        }
        paths.resize(paths.size()+2);
        out.entries.push_back({CF_HDROP,{},std::move(paths)});
        UINT effect=RegisterClipboardFormatW(L"Preferred DropEffect");
        if(!effect)return false;
        out.entries.push_back({effect,{},Bytes{BYTE(cut?DROPEFFECT_MOVE:DROPEFFECT_COPY),0,0,0}});
    }
    if(out.entries.empty())return false;
    struct Buffers {
        std::vector<HGLOBAL> owned;
        ~Buffers(){for(auto h:owned)if(h)GlobalFree(h);}
    } buffers;
    for(auto& row:out.entries){
        auto h=GlobalAlloc(GMEM_MOVEABLE,row.data.size());
        if(!h)return false;
        buffers.owned.push_back(h);
        auto p=GlobalLock(h);
        if(!p)return false;
        memcpy(p,row.data.data(),row.data.size());
        GlobalUnlock(h);
    }
    Lock lock(true);
    if(!lock.opened||!EmptyClipboard())return false;
    for(size_t i=0;i<out.entries.size();i++){
        if(!SetClipboardData(out.entries[i].format,buffers.owned[i]))return false;
        buffers.owned[i]=nullptr;
    }
    return true;
}
}
