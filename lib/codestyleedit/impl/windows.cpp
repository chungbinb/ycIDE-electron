#include "../include/yc_codestyleedit.hpp"
#include <windows.h>
#include "../scintilla/include/Scintilla.h"
#include <algorithm>
extern "C" void codestyleedit_register_window_units(HINSTANCE h){
    static int registered=Scintilla_RegisterClasses(h);
    (void)registered;
}
namespace ycsci {
std::string utf8(const wchar_t* t){
    if(!t||!*t)return {};
    int n=WideCharToMultiByte(CP_UTF8,0,t,-1,nullptr,0,nullptr,nullptr);
    std::string b(n,0);
    if(n){WideCharToMultiByte(CP_UTF8,0,t,-1,b.data(),n,nullptr,nullptr);b.pop_back();}
    return b;
}
static Text wide(const std::string& s){
    int n=MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),nullptr,0);
    Text t(n,0);if(n)MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),t.data(),n);return t;
}
Editor& editor(void* h){
    static thread_local Editor e;e.window=h;return e;
}
intptr_t Editor::handle(){
    if(!window){
        auto h=GetModuleHandleW(nullptr);codestyleedit_register_window_units(h);
        window=CreateWindowExW(0,L"Scintilla",L"",WS_POPUP,0,0,640,480,nullptr,nullptr,h,nullptr);
        if(window)owned.reset(window,[](void* w){DestroyWindow((HWND)w);});
    }
    return (intptr_t)window;
}
intptr_t Editor::send(int k,intptr_t w,intptr_t l){
    return SendMessageW((HWND)handle(),k,w,l);
}
intptr_t Editor::sendText(int k,intptr_t w,const wchar_t* s){
    auto b=utf8(s);return send(k,w,(intptr_t)b.c_str());
}
void Editor::add(int k,const wchar_t* t,int n){
    auto b=utf8(t);send(k,n<0?b.size():std::min(size_t(n),b.size()),(intptr_t)b.data());
}
void Editor::styles(int k,const Bytes& b,int n){
    size_t len=n<0?b.size():std::min(size_t(n),b.size());
    if(k==SCI_ADDSTYLEDTEXT)len-=len%2;
    if(len)send(k,len,(intptr_t)b.data());
}
Text Editor::range(int a,int b){
    int len=send(SCI_GETLENGTH);if(b<0)b=len;
    b=std::min(b,len);if(a<0||a>=b)return {};
    std::string data(b-a+1,0);Sci_TextRange r{{a,b},data.data()};
    send(SCI_GETTEXTRANGE,0,(intptr_t)&r);data.pop_back();return wide(data);
}
Text Editor::text(int n){return range(0,n);}
Text Editor::line(int i){
    if(i<0||i>=send(SCI_GETLINECOUNT))return {};
    return range(send(SCI_POSITIONFROMLINE,i),send(SCI_GETLINEENDPOSITION,i));
}
Text Editor::character(int p){return range(p,send(SCI_POSITIONAFTER,p));}
Bytes Editor::styled(int a,int b){
    int len=send(SCI_GETLENGTH);if(b<0)b=len;b=std::min(b,len);
    if(a<0||a>=b)return {};
    Bytes bytes(2*size_t(b-a)+2);Sci_TextRange r{{a,b},(char*)bytes.data()};
    send(SCI_GETSTYLEDTEXT,0,(intptr_t)&r);bytes.resize(bytes.size()-2);return bytes;
}
bool Editor::find(int flags,int a,int b,const wchar_t* t,int* start,int* end){
    auto key=utf8(t);Sci_TextToFind q{{a,b},key.data(),{-1,-1}};
    auto pos=send(SCI_FINDTEXT,flags,(intptr_t)&q);
    if(start)*start=q.chrgText.cpMin;if(end)*end=q.chrgText.cpMax;return pos>=0;
}
void Editor::selection(int* a,int* b){
    if(a)*a=send(SCI_GETSELECTIONSTART);if(b)*b=send(SCI_GETSELECTIONEND);
}
void Editor::separator(const wchar_t* t){send(SCI_AUTOCSETSEPARATOR,*t);}
void Editor::property(const wchar_t* name,const wchar_t* value){
    auto k=utf8(name);sendText(SCI_SETPROPERTY,(intptr_t)k.c_str(),value);
}
Text Editor::property(const wchar_t* name){
    auto key=utf8(name);auto ptr=(intptr_t)key.c_str();int n=send(SCI_GETPROPERTY,ptr);
    if(n<=0)return {};std::string v(n+1,0);send(SCI_GETPROPERTY,ptr,(intptr_t)v.data());v.pop_back();return wide(v);
}
Text Editor::toggle(int i){send(SCI_TOGGLEFOLD,i);return line(i);}
int Editor::bytePos(int i){
    if(i<0||i>send(SCI_COUNTCHARACTERS,0,send(SCI_GETLENGTH)))return 0;
    return send(SCI_POSITIONRELATIVE,0,i);
}
int Editor::charPos(int i){return i<0||i>send(SCI_GETLENGTH)?0:send(SCI_COUNTCHARACTERS,0,i);}
void Editor::underline(int style,int color){
    send(SCI_SETCARETLINEVISIBLE,style!=0);send(SCI_SETCARETLINEFRAME,std::max(0,style));send(SCI_SETCARETLINEBACK,color);
}
}
