#include "../../lib/edirectx/include/yc_edirectx.hpp"
#include <windows.h>
#include <cassert>
int main(){
    ycdx::Object screen,src,dst,a,b;
    assert(src.run(110,{screen,8,8}).ok()&&dst.run(110,{screen,8,8}).ok());
    src.run(124,{0});src.run(112,{1,2,255});src.run(156,{0});
    dst.run(124,{65535});assert(src.run(137,{dst,0,0}).ok());
    assert(dst.run(114,{6,2}).integer()==255&&dst.run(114,{1,2}).integer()==65535);
    assert(src.run(128,{L"demo.bmp"}).ok());
    for(auto p:{&a,&b})assert(p->run(247,{screen,L"demo.bmp",8,8,1}).ok());
    assert(a.run(281,{b}).ok());b.run(248,{2,0});assert(a.run(280,{b}).ok()&&!a.run(281,{b}).ok());
}
