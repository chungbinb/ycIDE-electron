#pragma once
#include <commctrl.h>

// Synchronous access to an actual Win32 list-view owned by this GUI thread.
// Validate again at each message boundary because notifications are reentrant.
// Never expose an LVITEM, LVCOLUMN or buffer address to the caller.
namespace yc_list_view {
inline bool local(HWND h,const wchar_t* cls=L"SysListView32"){
    if(!h||GetWindowThreadProcessId(h,nullptr)!=GetCurrentThreadId())return false;
    wchar_t name[128]{};
    return yc_controls::named(h,cls)&&RealGetWindowClassW(h,name,128)&&!_wcsicmp(name,cls);
}
inline HWND view(int handle){
    HWND h=yc_controls::owned(handle);
    return local(h)?h:nullptr;
}
inline LRESULT send(HWND h,UINT m,WPARAM w=0,LPARAM l=0){
    return local(h)?SendMessageW(h,m,w,l):0;
}
// LVBKIF_SOURCE_URL also accepts network URLs. Resolve regular local files
// only and reject device paths, streams and links before sending the message.
inline Text backgroundFile(const Text& path){
    if(path.empty()||path.size()>=MAX_PATH||path.find(wchar_t(0))!=Text::npos||
       path.find_first_of(L"?#%")!=Text::npos||path.find(L':',2)!=Text::npos||
       (path.size()>1&&path.find_first_not_of(L"\\/")>=2))return {};
    wchar_t resolved[MAX_PATH]{};
    DWORD n=GetFullPathNameW(path.c_str(),MAX_PATH,resolved,nullptr);
    if(n<4||n>=MAX_PATH||resolved[1]!=L':'||resolved[2]!=L'\\')return {};
    wchar_t root[]={resolved[0],L':',L'\\',0};
    if(GetDriveTypeW(root)!=DRIVE_FIXED)return {};
    for(DWORD p=3;p<=n;++p){
        if(p<n&&resolved[p]!=L'\\')continue;
        auto flags=GetFileAttributesW(Text(resolved,p).c_str());
        if(flags==INVALID_FILE_ATTRIBUTES||(flags&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DEVICE))||
           (p==n&&(flags&FILE_ATTRIBUTE_DIRECTORY)))return {};
    }
    return Text(resolved,n);
}
inline bool setBackground(int handle,const Text& path,bool tiled){
    HWND h=view(handle);
    if(!h)return false;
    LVBKIMAGEW info{};
    Text file=backgroundFile(path);
    if(!path.empty()&&file.empty())return false;
    if(!file.empty()){
        info.ulFlags=LVBKIF_SOURCE_URL|(tiled?LVBKIF_STYLE_TILE:LVBKIF_STYLE_NORMAL);
        info.pszImage=file.data();
        info.cchImageMax=UINT(file.size()+1);
        info.xOffsetPercent=info.yOffsetPercent=100;
    }
    HRESULT hr=OleInitialize(nullptr);
    send(h,LVM_SETTEXTBKCOLOR,0,CLR_NONE);
    bool ok=send(h,LVM_SETBKIMAGEW,0,LPARAM(&info))!=0;
    if(SUCCEEDED(hr))OleUninitialize();
    return ok;
}
inline Text background(int handle){
    wchar_t buf[MAX_PATH]{};
    LVBKIMAGEW info{};
    info.ulFlags=LVBKIF_SOURCE_URL;
    info.pszImage=buf;
    info.cchImageMax=MAX_PATH;
    if(!send(view(handle),LVM_GETBKIMAGEW,0,LPARAM(&info))||
       (info.ulFlags&LVBKIF_SOURCE_MASK)!=LVBKIF_SOURCE_URL)return {};
    buf[MAX_PATH-1]=0;
    return Text(buf);
}
inline int columns(HWND h){
    HWND head=(HWND)send(h,LVM_GETHEADER);
    return local(head,L"SysHeader32")&&GetParent(head)==h?int(SendMessageW(head,HDM_GETITEMCOUNT,0,0)):0;
}
inline Text title(int handle,bool column,int row,int sub,int maxChars){
    HWND h=view(handle);
    if(!h||row<0||sub<0)return {};
    int cap=maxChars>0?maxChars:260;
    if(cap>65536)cap=65536;
    std::vector<wchar_t> buf(size_t(cap)+1);
    if(column){
        LVCOLUMNW c{};c.mask=LVCF_TEXT;c.pszText=buf.data();c.cchTextMax=cap;
        if(!send(h,LVM_GETCOLUMNW,row,(LPARAM)&c))return {};
    }else{
        LVITEMW i{};i.iSubItem=sub;i.pszText=buf.data();i.cchTextMax=cap;
        if(!send(h,LVM_GETITEMTEXTW,row,(LPARAM)&i))return {};
    }
    return Text(buf.data());
}
inline bool setTitle(int handle,bool column,int row,int sub,const Text& text){
    HWND h=view(handle);
    if(!h||row<0||sub<0)return false;
    if(column){
        LVCOLUMNW c{};c.mask=LVCF_TEXT;c.pszText=const_cast<wchar_t*>(text.c_str());
        return send(h,LVM_SETCOLUMNW,row,(LPARAM)&c)!=0;
    }
    LVITEMW i{};i.iSubItem=sub;i.pszText=const_cast<wchar_t*>(text.c_str());
    return send(h,LVM_SETITEMTEXTW,row,(LPARAM)&i)!=0;
}
inline int insert(int handle,int at,const Text& text,int image,int state,int indent,int data){
    HWND h=view(handle);
    if(!h||at< -1||state< -1||state>14)return -1;
    LVITEMW i{};i.iItem=at<0?int(send(h,LVM_GETITEMCOUNT)):at;
    i.mask=LVIF_TEXT|LVIF_PARAM|LVIF_INDENT;
    i.pszText=const_cast<wchar_t*>(text.c_str());i.lParam=data;i.iIndent=indent;
    if(image>=0){i.mask|=LVIF_IMAGE;i.iImage=image;}
    if(state>=0){i.mask|=LVIF_STATE;i.stateMask=LVIS_STATEIMAGEMASK;i.state=INDEXTOSTATEIMAGEMASK(state+1);}
    return local(h)?int(SendMessageW(h,LVM_INSERTITEMW,0,(LPARAM)&i)):-1;
}
inline int insertColumn(int handle,int at,const Text& text,int width,int align,int image,bool right){
    HWND h=view(handle);
    if(!h||at< -1)return -1;
    LVCOLUMNW c{};c.mask=LVCF_FMT|LVCF_WIDTH|LVCF_TEXT;
    c.fmt=align&LVCFMT_JUSTIFYMASK;c.cx=width;c.pszText=const_cast<wchar_t*>(text.c_str());
    if(image>=0){c.mask|=LVCF_IMAGE;c.fmt|=LVCFMT_IMAGE;c.iImage=image;}
    if(right)c.fmt|=LVCFMT_BITMAP_ON_RIGHT;
    if(at<0)at=columns(h);
    return local(h)?int(SendMessageW(h,LVM_INSERTCOLUMNW,at,(LPARAM)&c)):-1;
}
inline int find(int handle,int start,const Text& text,bool exact,bool wrap,bool byValue,int data){
    HWND h=view(handle);
    if(!h||start<0)return -1;
    LVFINDINFOW f{};f.flags=byValue?LVFI_PARAM:LVFI_STRING|(exact?0:LVFI_PARTIAL);
    if(wrap)f.flags|=LVFI_WRAP;
    f.psz=text.c_str();f.lParam=data;
    return int(send(h,LVM_FINDITEMW,start-1,(LPARAM)&f));
}
inline Bytes hit(int handle){
    HWND h=view(handle);
    LVHITTESTINFO info{};
    int pair[2]={-1,-1};
    if(h&&GetCursorPos(&info.pt)&&ScreenToClient(h,&info.pt)&&
       send(h,LVM_SUBITEMHITTEST,0,LPARAM(&info))>=0){
        pair[0]=info.iItem;
        pair[1]=info.iSubItem;
    }
    Bytes data(sizeof pair);memcpy(data.data(),pair,sizeof pair);return data;
}
inline Bytes position(int handle,int row){
    POINT p{};
    if(row<0||!send(view(handle),LVM_GETITEMPOSITION,row,(LPARAM)&p))return {};
    Bytes data(sizeof p);memcpy(data.data(),&p,sizeof p);return data;
}
// Selector IDs are internal, never caller-provided window message numbers.
inline int operation(int handle,int id,int a,int b,int v){
    HWND h=view(handle);
    if(!h)return id==0||id==1||id==2||id==3||id==4||id==5?0:-1;
    LVITEMW i{};i.iItem=a;i.iSubItem=b;
    LVCOLUMNW c{};
    switch(id){
    case 0:return 1;
    case 1:return int(send(h,LVM_GETITEMCOUNT));
    case 2:return columns(h);
    case 3:return int(send(h,LVM_GETSELECTEDCOUNT));
    case 4:return (send(h,LVM_GETITEMSTATE,a,LVIS_SELECTED)&LVIS_SELECTED)!=0;
    case 5:return int(send(h,LVM_GETCOLUMNWIDTH,a));
    case 6:return int(send(h,LVM_GETITEMSTATE,a,LVIS_STATEIMAGEMASK)>>12)-1;
    case 7:i.mask=LVIF_IMAGE;return send(h,LVM_GETITEMW,0,(LPARAM)&i)?i.iImage:-1;
    case 8:i.mask=LVIF_INDENT;return send(h,LVM_GETITEMW,0,(LPARAM)&i)?i.iIndent:-1;
    case 9:i.mask=LVIF_PARAM;return send(h,LVM_GETITEMW,0,(LPARAM)&i)?int(i.lParam):0;
    case 10:i.mask=LVIF_IMAGE;i.iImage=v<0?I_IMAGENONE:v;return int(send(h,LVM_SETITEMW,0,(LPARAM)&i));
    case 11:
        if(v< -1||v>14)return 0;
        i.stateMask=LVIS_STATEIMAGEMASK;i.state=INDEXTOSTATEIMAGEMASK(v+1);
        return int(send(h,LVM_SETITEMSTATE,a,(LPARAM)&i));
    case 12:i.mask=LVIF_INDENT;i.iIndent=v;return int(send(h,LVM_SETITEMW,0,(LPARAM)&i));
    case 13:i.mask=LVIF_PARAM;i.lParam=v;return int(send(h,LVM_SETITEMW,0,(LPARAM)&i));
    case 14:i.stateMask=LVIS_SELECTED;i.state=v?LVIS_SELECTED:0;return int(send(h,LVM_SETITEMSTATE,a,(LPARAM)&i));
    case 15:return int(send(h,LVM_DELETEITEM,a));
    case 16:return int(send(h,LVM_DELETEALLITEMS));
    case 17:return int(send(h,LVM_ENSUREVISIBLE,a,FALSE));
    case 18:return int(send(h,LVM_ARRANGE,LVA_DEFAULT));
    case 19:return int(send(h,LVM_SETCOLUMNWIDTH,a,v));
    case 20:return int(send(h,LVM_DELETECOLUMN,a));
    case 21:c.mask=LVCF_FMT;return send(h,LVM_GETCOLUMNW,a,(LPARAM)&c)?c.fmt&LVCFMT_JUSTIFYMASK:-1;
    case 22:c.mask=LVCF_IMAGE|LVCF_FMT;return send(h,LVM_GETCOLUMNW,a,(LPARAM)&c)&&(c.fmt&LVCFMT_IMAGE)?c.iImage:-1;
    case 23:c.mask=LVCF_FMT;return send(h,LVM_GETCOLUMNW,a,(LPARAM)&c)&&(c.fmt&LVCFMT_BITMAP_ON_RIGHT);
    case 24:
        c.mask=LVCF_FMT;
        if(!send(h,LVM_GETCOLUMNW,a,(LPARAM)&c))return 0;
        if(v<0)c.fmt&=~LVCFMT_IMAGE;
        else{c.mask|=LVCF_IMAGE;c.iImage=v;c.fmt|=LVCFMT_IMAGE;}
        return int(send(h,LVM_SETCOLUMNW,a,(LPARAM)&c));
    case 25:return int(send(h,LVM_EDITLABELW,a));
    case 26:return int(send(h,LVM_GETTEXTCOLOR));
    case 27:return int(send(h,LVM_SETTEXTCOLOR,0,a));
    case 28:return InvalidateRect(h,nullptr,TRUE);
    case 29:return int(send(h,LVM_GETTOPINDEX));
    case 30:return int(send(h,LVM_GETCOUNTPERPAGE));
    case 31:return int(send(h,LVM_GETTEXTBKCOLOR));
    case 32:return int(send(h,LVM_SETTEXTBKCOLOR,0,a));
    case 33:return int(send(h,LVM_GETBKCOLOR));
    case 34:return int(send(h,LVM_SETBKCOLOR,0,a));
    case 35:{int n=int(send(h,LVM_GETVIEW));const int map[]={0,3,1,2,4};return n>=0&&n<5?map[n]:-1;}
    case 36:{const int map[]={0,2,3,1,4};return a>=0&&a<5?int(send(h,LVM_SETVIEW,map[a])):-1;}
    case 37:{LVHITTESTINFO hit{};if(!GetCursorPos(&hit.pt)||!ScreenToClient(h,&hit.pt))return -1;return int(send(h,LVM_HITTEST,0,(LPARAM)&hit));}
    case 38:return int(send(h,LVM_GETITEMSPACING,a));
    case 39:return int(send(h,LVM_GETEDITCONTROL));
    case 40:{
        LONG_PTR style=GetWindowLongPtrW(h,GWL_STYLE);
        if(a>=0)SetWindowLongPtrW(h,GWL_STYLE,a?style|LVS_SINGLESEL:style&~LVS_SINGLESEL);
        return local(h)&&(GetWindowLongPtrW(h,GWL_STYLE)&LVS_SINGLESEL)!=0;
    }
    case 41:return int(send(h,LVM_GETNEXTITEM,WPARAM(-1),LVNI_SELECTED));
    case 42:
        i.stateMask=LVIS_SELECTED|LVIS_FOCUSED;
        send(h,LVM_SETITEMSTATE,WPARAM(-1),(LPARAM)&i);
        if(a<0)return 1;
        i.state=i.stateMask;
        return int(send(h,LVM_SETITEMSTATE,a,(LPARAM)&i));
    default:return -1;
    }
}
}
