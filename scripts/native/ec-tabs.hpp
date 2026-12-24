#pragma once
namespace yc_controls {
inline HWND localClass(int id,const wchar_t* type){
    HWND h=owned(id);
    wchar_t real[128]{};
    if(!h||GetWindowThreadProcessId(h,nullptr)!=GetCurrentThreadId()||!named(h,type)||
       !RealGetWindowClassW(h,real,128)||_wcsicmp(type,real))return nullptr;
    return h;
}
inline Word status(Frame& f,bool get){
    HWND h=localClass(int(f.raw(0)),L"msctls_statusbar32");
    if(!h)return get?f.text(L""):0;
    int index=int(f.raw(1));
    if(index==-1&&!get)return 1;
    if(index<0||index>=256||index>=SendMessageW(h,SB_GETPARTS,0,0))return get?f.text(L""):0;
    auto meta=SendMessageW(h,SB_GETTEXTLENGTHW,index,0);
    if(HIWORD(meta)&SBT_OWNERDRAW)return get?f.text(L""):0;
    if(!get){
        Text value=wide((void*)f.raw(2));
        return value.size()<65535&&SendMessageW(h,SB_SETTEXTW,index,LPARAM(value.c_str()))!=0;
    }
    Text result(65536,0);
    auto copied=SendMessageW(h,SB_GETTEXTW,index,LPARAM(result.data()));
    result.resize(LOWORD(copied));
    return f.text(result);
}
inline int CALLBACK addFont(const LOGFONTW* font,const TEXTMETRICW*,DWORD,LPARAM context){
    auto& block=*reinterpret_cast<Bytes*>(context);
    auto len=wcsnlen(font->lfFaceName,LF_FACESIZE);
    if(len==LF_FACESIZE)return 1;
    if(block.size()>8*1024*1024)return 0;
    const auto p=reinterpret_cast<const unsigned char*>(font->lfFaceName);
    size_t size=(len+1)*sizeof(wchar_t);
    block.push_back(static_cast<unsigned char>(size));
    block.insert(block.end(),p,p+size);
    return 1;
}
inline Bytes fontNames(){
    Bytes names;
    HDC dc=GetDC(nullptr);
    if(!dc)return names;
    LOGFONTW font{};
    font.lfCharSet=DEFAULT_CHARSET;
    EnumFontFamiliesExW(dc,&font,addFont,LPARAM(&names),0);
    ReleaseDC(nullptr,dc);
    return names;
}
inline bool quickEdit(bool disable){
    HANDLE input=GetStdHandle(STD_INPUT_HANDLE);
    DWORD mode=0;
    if(!GetConsoleMode(input,&mode))return false;
    constexpr DWORD flags=ENABLE_QUICK_EDIT_MODE|ENABLE_INSERT_MODE;
    return SetConsoleMode(input,(disable?mode&~flags:mode|flags)|ENABLE_EXTENDED_FLAGS)!=0;
}
inline bool closeMenu(int handle,bool disable){
    HWND h=owned(handle);
    if(!h||GetWindowThreadProcessId(h,nullptr)!=GetCurrentThreadId())return false;
    auto menu=GetSystemMenu(h,FALSE);
    if(!menu||EnableMenuItem(menu,SC_CLOSE,MF_BYCOMMAND|(disable?MF_GRAYED:MF_ENABLED))==UINT(-1))return false;
    return DrawMenuBar(h)!=0;
}
inline bool blur(int handle){
    HWND h=owned(handle);
    if(!h||GetWindowThreadProcessId(h,nullptr)!=GetCurrentThreadId())return false;
    struct Accent { int state,flags,gradient,animation; } blurBehind{3,0,0,0};
    struct Attr { int key;void* value;size_t bytes; } attr{19,&blurBehind,sizeof blurBehind};
    using Apply=BOOL (WINAPI*)(HWND,Attr*);
    auto apply=reinterpret_cast<Apply>(GetProcAddress(GetModuleHandleW(L"user32.dll"),"SetWindowCompositionAttribute"));
    return apply&&apply(h,&attr);
}
inline Word tab(Frame& f,bool title){
    HWND h=localClass(int(f.raw(0)),L"SysTabControl32");
    if(!h)return title?f.text(L""):int(f.raw(1))==0?-1:0;
    int count=int(SendMessageW(h,TCM_GETITEMCOUNT,0,0));
    int index=int(f.raw(title?1:2));
    TCITEMW item{};
    if(title){
        Text buf(32768,0);
        item.mask=TCIF_TEXT;
        item.pszText=buf.data();
        item.cchTextMax=int(buf.size());
        if(index==-1)index=count-1;
        if(index<0||index>=count||!SendMessageW(h,TCM_GETITEMW,index,LPARAM(&item)))return f.text(L"");
        buf.resize(wcslen(buf.c_str()));
        return f.text(buf);
    }
    int op=int(f.raw(1));
    auto text=wide((void*)f.raw(3));
    item.pszText=text.data();
    item.lParam=int(f.raw(4));
    item.iImage=int(f.raw(5));
    if(op==0){
        if(index<0||index>count)index=count;
        item.mask=TCIF_TEXT|TCIF_PARAM|TCIF_IMAGE;
        return SendMessageW(h,TCM_INSERTITEMW,index,LPARAM(&item));
    }
    if(index==-1)index=count-1;
    if(index<0||index>=count)return 0;
    if(op==1){
        item.mask=TCIF_PARAM;
        return SendMessageW(h,TCM_GETITEMW,index,LPARAM(&item))?item.lParam:0;
    }
    item.mask=op==2?TCIF_TEXT:op==3?TCIF_PARAM:TCIF_IMAGE;
    return SendMessageW(h,TCM_SETITEMW,index,LPARAM(&item))!=0;
}
inline Word edit(Frame& f,bool text){
    HWND h=localClass(int(f.raw(0)),L"Edit");
    if(!h)return text?f.text(L""):0;
    int mode=int(f.raw(1));
    if(text){
        if((GetWindowLongW(h,GWL_STYLE)&ES_PASSWORD)||mode<0)return f.text(L"");
        Text line(65536,0);
        line[0]=65535;
        int len=int(SendMessageW(h,EM_GETLINE,mode,LPARAM(line.data())));
        if(len<0||len>65535)return f.text(L"");
        line.resize(len);
        return f.text(line);
    }
    if(mode==1){
        RECT r{};
        if(!GetClientRect(h,&r))return 0;
        int margin=int(f.raw(2));
        if(margin<0||margin>32767)return 0;
        InflateRect(&r,-margin,-margin);
        SendMessageW(h,EM_SETRECT,0,LPARAM(&r));
        return 1;
    }
    if(mode==2){
        // A legacy ANSI edit can index DBCS bytes even when queried with
        // GetWindowTextLengthW. Let the control clamp to its own end.
        SendMessageW(h,EM_SETSEL,0x7fffffff,0x7fffffff);
        return 1;
    }
    DWORD index=0;
    if(mode==3)SendMessageA(h,EM_GETSEL,WPARAM(&index),0);
    else SendMessageW(h,EM_GETSEL,WPARAM(&index),0);
    return index;
}
inline bool setZone(const Text& id){
    if(id.empty()||id.size()>=128||id.find(L'\0')!=Text::npos)return false;
    DYNAMIC_TIME_ZONE_INFORMATION current{},candidate{};
    if(GetDynamicTimeZoneInformation(&current)==TIME_ZONE_ID_INVALID)return false;
    if(!_wcsicmp(current.TimeZoneKeyName,id.c_str()))return true;
    for(DWORD i=0;EnumDynamicTimeZoneInformation(i,&candidate)==ERROR_SUCCESS;++i){
        if(!_wcsicmp(candidate.TimeZoneKeyName,id.c_str()))
            return SetDynamicTimeZoneInformation(&candidate)!=FALSE;
    }
    return false;
}
inline Text timeZone(int i,int field){
    DYNAMIC_TIME_ZONE_INFORMATION z{};
    if(i<0||EnumDynamicTimeZoneInformation(i,&z)!=ERROR_SUCCESS)return {};
    if(field==0)return Text(z.TimeZoneKeyName);
    if(field==1)return Text(z.StandardName);
    int mins=abs(int(z.Bias));
    if(mins==0)return L"UTC";
    wchar_t buf[32]{};
    swprintf(buf,32,L"UTC%lc%02d:%02d",z.Bias<0?L'+':L'-',mins/60,mins%60);
    return buf;
}
}
