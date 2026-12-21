#include "../../lib/exmlparser/include/yc_exmlparser.hpp"
#include <windows.h>
#include <cassert>
int main(){
    ycxml::Tree t;ycxml::Bytes b{0,255,128,2};
    assert(t.create(L"目录")&&t.insert(L"目录",L"资料",L"",false));
    assert(t.putBinary(L"目录/资料",b));bool ok=false;
    auto data=t.data(L"gb18030",L"\r\n",L"\t",&ok);assert(ok);t.reset();
    assert(t.load(data));assert(t.bytes(L"目录/资料",&ok)==b&&ok);
    std::string xml="<!DOCTYPE doc [<!ENTITY x 'test'>]><doc>&x;</doc>";
    assert(!t.load(ycxml::Bytes(xml.begin(),xml.end())));
}
