#include "../../lib/iext2/include/yc_iext2.hpp"
#include <windows.h>
#include <cassert>
int main(){
    using namespace ycmedia;
    Editor edit;
    SetWindowTextW((HWND)edit.handle(),L"中文\r\nSample");
    assert(edit.op(1)==2&&edit.line(0)==L"中文"&&edit.line(1)==L"Sample");
    assert(edit.search(0,false,false,L"sample")>0&&edit.search(0,true,false,L"sample")==-1);
    assert(plain(L"{\\rtf1\\ansi Hello}")==L"Hello");
    Scene scene;
    scene.op(98,2,3,RGB(21,45,66));
    Bytes bmp=scene.capture(0,0,16,16,-1);
    assert(bmp.size()==1078&&bmp[54+(12*16+2)*4]==66);
    auto list=group(16,16);
    assert(!list.empty()&&append(list,bmp,-1)==0&&count(list)==1);
    assert(!extract(list,0,-1).empty()&&count(merge(list,list))==2);
    assert(erase(list,0,1)&&count(list)==0);
    int first=scene.add(nullptr,2,3,true,L"a");
    scene.picture(first,bmp,-1,10,false);
    int second=scene.copy(first,9,5,true,L"b");
    assert(scene.op(79,first,second)&&scene.op(78,10,10)==second);
    scene.op(68,second,40);
    assert(!scene.op(79,first,second)&&scene.op(57,second)==49);
    auto data=scene.save();scene.op(37);
    assert(scene.restore(data)&&scene.op(38)==2);
    data.pop_back();assert(!scene.restore(data)&&scene.op(38)==2);
}
