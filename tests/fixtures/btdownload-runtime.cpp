#include "../../lib/btdownload/include/yc_btdownload.hpp"
#include <windows.h>
#include <cassert>
#include <filesystem>
#include <fstream>
int main(){
    std::filesystem::create_directory("files");
    std::ofstream("files/1.txt",std::ios::binary)<<std::string(16000,'a');
    std::ofstream("files/2.txt",std::ios::binary)<<std::string(24000,'b');
    assert(!ycbt::make(1,L"files",L"http://localhost/test",L"files.torrent",1,L"测试",L"作者"));
    auto info=ycbt::inspect(L"files.torrent");
    assert(info.文件总长度==40000&&info.块数==2&&info.注释==L"测试"&&info.效验码.size()==40);
    ycbt::Bytes bits;long long n=0;int pct=0;
    assert(ycbt::verify(L"files.torrent",L".",L"",pct,n,bits,{}));
    assert(pct==100&&n==40000&&bits.size()==2&&bits[0]&&bits[1]);
    std::ofstream("files/1.txt",std::ios::binary)<<"x";
    assert(ycbt::verify(L"files.torrent",L".",L"",pct,n,bits,{}));
    assert(n==7232&&bits.size()==2&&!bits[0]&&bits[1]);
    std::ofstream("bad.torrent")<<"d4:infod6:lengthi0e4:name2:..12:piece lengthi32e6:pieces0:ee";
    assert(!ycbt::verify(L"bad.torrent",L".",L"",pct,n,bits,{}));
}
