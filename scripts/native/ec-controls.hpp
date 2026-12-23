#pragma once
namespace yc_controls {
inline HWND owned(int handle){
    auto h=HWND(INT_PTR(handle));
    DWORD pid=0;
    if(!GetWindowThreadProcessId(h,&pid)||pid!=GetCurrentProcessId())return nullptr;
    return h;
}
inline bool named(HWND h,const wchar_t* wanted){
    wchar_t name[128]{};
    return GetClassNameW(h,name,128)&&!_wcsicmp(name,wanted);
}
inline int send(int handle,int msg,int index,const Text& text){
    HWND h=owned(handle);
    if(!h)return -1;
    switch(msg){
    case CB_ADDSTRING:case CB_INSERTSTRING:case CB_FINDSTRINGEXACT:case CB_FINDSTRING:
        if(!named(h,L"ComboBox"))return -1;
        break;
    case LB_ADDSTRING:case LB_INSERTSTRING:case LB_FINDSTRING:case LB_FINDSTRINGEXACT:
        if(!named(h,L"ListBox"))return -1;
        break;
    case WM_SETTEXT:case EM_REPLACESEL:
        if(!named(h,L"Edit"))return -1;
        break;
    default:return -1;
    }
    return int(SendMessageW(h,msg,index,LPARAM(text.c_str())));
}
inline Text item(int handle,int index,bool combo){
    HWND h=owned(handle);
    if(!h||GetWindowThreadProcessId(h,nullptr)!=GetCurrentThreadId()||index<0||!named(h,combo?L"ComboBox":L"ListBox"))return {};
    auto flags=GetWindowLongW(h,GWL_STYLE);
    if(combo?((flags&(CBS_OWNERDRAWFIXED|CBS_OWNERDRAWVARIABLE))&&!(flags&CBS_HASSTRINGS)):
             ((flags&(LBS_OWNERDRAWFIXED|LBS_OWNERDRAWVARIABLE))&&!(flags&LBS_HASSTRINGS)))return {};
    auto n=SendMessageW(h,combo?CB_GETLBTEXTLEN:LB_GETTEXTLEN,index,0);
    if(n<=0||n>1048576)return {};
    Text value(n+1,0);
    auto count=SendMessageW(h,combo?CB_GETLBTEXT:LB_GETTEXT,index,LPARAM(value.data()));
    if(count<0||count>n)return {};
    value.resize(count);
    return value;
}
inline Bytes placement(int handle){
    HWND h=owned(handle);
    WINDOWPLACEMENT pos{};pos.length=sizeof pos;
    if(!h||!GetWindowPlacement(h,&pos))return {};
    Bytes out(sizeof pos);memcpy(out.data(),&pos,sizeof pos);return out;
}
inline bool restore(int handle,const Bytes& data,int state){
    HWND h=owned(handle);
    WINDOWPLACEMENT pos{};
    if(!h||data.size()!=sizeof pos)return false;
    memcpy(&pos,data.data(),sizeof pos);
    pos.length=sizeof pos;
    if(state>=0)pos.showCmd=state;
    return pos.showCmd<=SW_MAX&&SetWindowPlacement(h,&pos);
}
}
