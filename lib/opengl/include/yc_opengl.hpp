#pragma once
#include <windows.h>
#include <GL/gl.h>
#include <GL/glu.h>
#include <vector>
#include <string>
namespace ycgl{
using A=std::vector<long long>;using B=std::vector<unsigned char>;using H=long long;
struct Format{
    int 大小=40,版本=1,标志=37,像素类型=0,色彩深度=32,红色位=0,红色转换位=0,绿色位=0,绿色转换位=0,蓝色位=0,蓝色转换位=0,通道缓存=8,通道转换位=0,累计缓存位=0,红色累计位=0,绿色累计位=0,蓝色累计位=0,通道累计位=0,cDepthBits=24,cStencilBits=8,辅助缓存位=0,层类型=0,保留位=0,遮罩层=0,可视遮罩层=0,衰减遮罩层=0;
    PIXELFORMATDESCRIPTOR native()const;
};
int choose(H,Format);
bool set(H,int,Format);
inline H create(H dc){return (H)wglCreateContext((HDC)dc);}
inline bool current(H dc,H rc){return wglMakeCurrent((HDC)dc,(HGLRC)rc);}
inline bool destroy(H rc){return wglDeleteContext((HGLRC)rc);}
inline H dc(H window){return (H)GetDC((HWND)window);}
inline int release(H w,H h){return ReleaseDC((HWND)w,(HDC)h);}
inline bool swap(H dc){return SwapBuffers((HDC)dc);}
void load(const A&);void multiply(const A&);void clip(int,const A&);void stipple(const A&);
bool tex1(int,int,int,int,const B&);bool tex2(int,int,int,int,int,const B&);
void textures(int,A&);void lists(const A&);int remove(int,const A&);
void bits(int,int,float,float,float,float,const B&);void align(int);
bool lead(const wchar_t*,int);bool font(H,int,int,int,float,float,bool);
void solid(int,double=1,double=1,double=1,int=12,int=12);std::wstring error();
int curve(double,double,const A&);int surface(double,double,int,double,double,const A&);
int pick(int,int,int,int,void(*)(),A&);
bool project(double,double,double,double&,double&,double&);
bool unproject(double,double,double,double&,double&,double&);
bool bitmap(const wchar_t*,int);bool tga(const wchar_t*,int,int&,int&);bool model(const wchar_t*,int,A&);
}
