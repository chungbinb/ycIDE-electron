#include "../../lib/opengl/include/yc_opengl.hpp"
#include <windows.h>
#include <cassert>
int main(){
    auto w=CreateWindowW(L"STATIC",L"",WS_POPUP,0,0,64,64,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    assert(w);auto d=ycgl::dc((long long)w);ycgl::Format f;
    int i=ycgl::choose(d,f);assert(i&&ycgl::set(d,i,f));auto rc=ycgl::create(d);assert(rc&&ycgl::current(d,rc));
    glViewport(0,0,64,64);glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);glColor3d(1,0,0);ycgl::solid(85,1);
    unsigned char px[4]{};glReadPixels(32,32,1,1,GL_RGBA,GL_UNSIGNED_BYTE,px);assert(px[0]==255&&px[1]==0);
    double a,b,c,x,y,z;assert(ycgl::project(0,0,0,a,b,c));assert(ycgl::unproject(a,b,c,x,y,z)&&x==0&&y==0);
    ycgl::current(0,0);ycgl::destroy(rc);ycgl::release((long long)w,d);DestroyWindow(w);
}
