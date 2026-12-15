#define NOMINMAX
#include "../../lib/ecompress/include/yc_ecompress.hpp"
#include <windows.h>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <string>

using namespace yczip;
namespace fs=std::filesystem;
#define REQUIRE(test) do { if (!(test)) { std::fprintf(stderr,"Line %d failed: %s\n",__LINE__,#test); std::exit(1); } } while(0)
static Bytes read(const fs::path& p) {
    std::ifstream f(p,std::ios::binary);
    REQUIRE(bool(f));
    return {std::istreambuf_iterator<char>(f),{}};
}
static void save(const fs::path& p,const Bytes& bytes) {
    std::ofstream f(p,std::ios::binary);
    f.write((const char*)bytes.data(),bytes.size());
    REQUIRE(bool(f));
}
static Archive zip;
static int stopAt=101,percent=-1,calls=0;
static bool update(int n) {
    REQUIRE(n>=percent && n<=100);
    REQUIRE(zip.message().find(L'%')!=std::wstring::npos);
    ++calls; percent=n;
    return n<stopAt;
}
static void reset(int stop=101) { calls=0; percent=-1; stopAt=stop; }
static void clean() {
    for (auto& e:fs::recursive_directory_iterator(fs::current_path()))
        REQUIRE(e.path().filename().wstring().rfind(L".yc-zip-",0)!=0);
}
int main() {
    Bytes raw(2*1024*1024+37), old{1,2,0,4,5};
    for (size_t i=0;i<raw.size();++i) raw[i]=(unsigned char)(i%47);
    fs::create_directories(L"样本/子目录/空目录");
    save(L"样本/子目录/大数据.bin",raw);
    save(L"样本/零字节.txt",{});
    save(L"样本/1.txt",old);
    useUtf8(false);
    reset();
    REQUIRE(zip.compress(L"样本\\",L"样本/目录.zip",update)==1);
    REQUIRE(percent==100 && calls>10 && fs::file_size(L"样本/目录.zip")<raw.size()/5);
    auto gbk=read(L"样本/目录.zip");
    REQUIRE(gbk.size()>10 && !(gbk[7]&8));
    reset();
    REQUIRE(zip.extract(L"样本/目录.zip",L"输出",update)==1);
    REQUIRE(calls>10 && percent==100);
    REQUIRE(read(L"输出/子目录/大数据.bin")==raw);
    REQUIRE(fs::is_directory(L"输出/子目录/空目录"));
    REQUIRE(fs::file_size(L"输出/零字节.txt")==0 && !fs::exists(L"输出/目录.zip"));
    REQUIRE(zip.compress(L"样本/子目录/大数据.bin",L"单文件.zip")==1);
    REQUIRE(zip.extract(L"单文件.zip",L"文件")==1 && read(L"文件/大数据.bin")==raw);
    REQUIRE(zip.compress(L"样本/子目录/空目录",L"空.zip")==1);
    REQUIRE(zip.extract(L"空.zip",L"空") == 1 && fs::is_empty(L"空"));
    REQUIRE(zip.compressBytes({},L"零字节.zip",L"空文件.bin")==1);
    REQUIRE(zip.extract(L"零字节.zip",L"零") == 1 && read(L"零/空文件.bin").empty());
    REQUIRE(zip.compressBytes(old,L"非法.zip",L"../无效.bin")==-1 && !fs::exists(L"非法.zip"));
    REQUIRE(zip.compress(L"样本/1.txt",L"样本/1.txt")==-1 && read(L"样本/1.txt")==old);
    REQUIRE(zip.compress(L"无文件",L"无.zip")==-1 && zip.extract(L"",L"路径")==-1);
    REQUIRE(zip.compressBytes(old,L"旧编码.zip",L"数据🐼.bin")==0 && !fs::exists(L"旧编码.zip"));
    useUtf8(true);
    REQUIRE(zip.compressBytes(raw,L"新编码.zip",L"资料\\数据🐼.bin")==1);
    REQUIRE((read(L"新编码.zip")[7]&8)!=0);
    useUtf8(false);
    REQUIRE(zip.extract(L"新编码.zip",L"还原")==1 && read(L"还原/资料/数据🐼.bin")==raw);
    // 接收进度时中止，并验证提交之前目标文件保持原样。
    save(L"保留.zip",old);
    reset(45);
    REQUIRE(zip.compressBytes(raw,L"保留.zip",L"数据.bin",update)==0);
    REQUIRE(percent>=45 && percent<80 && read(L"保留.zip")==old);
    REQUIRE(zip.message().find(L"取消")!=std::wstring::npos);
    save(L"输出/1.txt",raw);
    reset(40);
    REQUIRE(zip.extract(L"样本/目录.zip",L"输出",update)==0);
    REQUIRE(read(L"输出/1.txt")==raw && percent>=40 && percent<75);
    reset(100);
    REQUIRE(zip.extract(L"样本/目录.zip",L"全新",update)==0 && !fs::exists(L"全新"));
    // 已经写完第一个文件，第二个目标只读，归还先前的第一个文件。
    REQUIRE(SetFileAttributesW(L"输出/子目录/大数据.bin",FILE_ATTRIBUTE_READONLY));
    REQUIRE(zip.extract(L"样本/目录.zip",L"输出")==0);
    REQUIRE(read(L"输出/1.txt")==raw);
    REQUIRE(SetFileAttributesW(L"输出/子目录/大数据.bin",FILE_ATTRIBUTE_NORMAL));
    REQUIRE(zip.extract(L"样本/目录.zip",L"输出")==1 && read(L"输出/1.txt")==old);
    // 用修改过的数据模拟损坏的 ZIP，旧的输出数据必须保留。
    auto altered=read(L"单文件.zip");
    size_t start=30+altered[26]+(altered[27]<<8)+altered[28]+(altered[29]<<8);
    REQUIRE(start+64<altered.size());
    altered[start+40]^=9;
    save(L"损坏.zip",altered);
    save(L"文件/大数据.bin",old);
    REQUIRE(zip.extract(L"损坏.zip",L"文件")==0 && read(L"文件/大数据.bin")==old);
    REQUIRE(zip.extract(L"样本/1.txt",L"无效目录")==0 && !fs::exists(L"无效目录"));
    REQUIRE(&object(L"第一")!=&object(L"第二"));
    clean();
}
