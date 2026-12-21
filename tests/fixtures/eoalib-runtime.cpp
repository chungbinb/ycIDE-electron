#include "../../lib/eoalib/include/yc_eoalib.hpp"
#include <windows.h>
#include <cassert>
int main(){
    ycoa::Document d;auto t=d.share();d.run(24,{21});
    assert(t.run(283,{L"表格1",1,1,L"金额"}).truth());
    t.run(191,{L"金额",42.5});t.run(153,{1});
    assert(t.run(177,{L"金额"}).integer()==2);t.run(145,{});
    assert(t.run(177,{L"金额"}).integer()==1);
    auto b=d.run(7,{}).bytes;assert(!b.empty());d.run(2,{});auto tmp=d.run(8,{b}).text;assert(!tmp.empty());DeleteFileW(tmp.c_str());b.pop_back();
    assert(!d.run(8,{b}).truth());assert(t.run(180,{L"金额"}).number==42.5);
    assert(d.run(50,{L"page.bmp",1,50,0}).truth());
    assert(d.run(54,{0,L"第二张"}).truth());assert(t.run(67,{}).integer()==2);
    t.run(261,{1});d.run(216,{L"",0,L"修订"});assert(t.run(61,{}).text==L"修订");
    t.run(271,{});assert(t.run(61,{}).text.empty());
}
