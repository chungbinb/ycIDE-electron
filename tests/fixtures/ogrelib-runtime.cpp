#include "../../lib/ogrelib/include/yc_ogrelib.hpp"
#include <windows.h>
#include <cassert>
int main(){
    std::vector<yc3::V3> points{{-1,0,3},{1,5,-6},{2,4,7}};
    yc3::V3 low,high,center;float radius=0;
    assert(yc3::bounds(points,3,12,low,high));
    assert(low.X==-1&&low.Z==-6&&high.Y==5&&high.Z==7);
    assert(yc3::sphere(points,3,12,center,radius)&&radius>6);
    assert(!yc3::sphere(points,4,12,center,radius));
    if(yc3::adapters()>0){yc3::Mode mode;assert(yc3::display(0,mode)&&mode.宽度>0);}
}
