// eimgconverter 原生实现探针：生成合法 24 位 BMP，验证 BMP 复制与 PPM/PGM 真实转换。
#include <cstdio>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <string>

extern "C" {
int eimgconverter_ConvertToBMP(const char*, const char*);
int eimgconverter_ConvertToPNG(const char*, const char*, int);
int eimgconverter_ConvertToPPM(const char*, const char*, int);
int eimgconverter_ConvertToPGM(const char*, const char*, int);
}

static void put32(std::string& s, size_t off, uint32_t v) {
    s[off]=(char)(v&0xFF); s[off+1]=(char)((v>>8)&0xFF); s[off+2]=(char)((v>>16)&0xFF); s[off+3]=(char)((v>>24)&0xFF);
}
static void writeBMP(const char* path) {
    const int W=2,H=2,row=((W*3+3)/4)*4;
    std::string d(54 + row*H, 0);
    d[0]='B'; d[1]='M';
    put32(d,2,54+row*H); put32(d,10,54); put32(d,14,40);
    put32(d,18,W); put32(d,22,H);
    d[26]=1; d[28]=24; put32(d,34,row*H);
    for(int y=0;y<H;++y) for(int x=0;x<W;++x){ char* p=&d[54+y*row+x*3]; p[0]=0;p[1]=0;p[2]=(char)255; }
    FILE* f=fopen(path,"wb"); assert(f); fwrite(d.data(),1,d.size(),f); fclose(f);
}
static bool readHead(const char* path, std::string& h, size_t n=16) {
    FILE* f=fopen(path,"rb"); if(!f) return false;
    h.resize(n,0); size_t got=fread(&h[0],1,n,f); fclose(f); h.resize(got); return got>0;
}
int main(){
    const char* src="probe_src.bmp";
    writeBMP(src);
    assert(eimgconverter_ConvertToBMP(src,"copy.bmp")==0);
    assert(eimgconverter_ConvertToPPM(src,"out.ppm",0)==0);
    std::string h; assert(readHead("out.ppm",h)); assert(h.rfind("P6",0)==0);
    assert(eimgconverter_ConvertToPGM(src,"out.pgm",0)==0);
    assert(readHead("out.pgm",h)); assert(h.rfind("P5",0)==0);
    // PNG 走 BMP 兼容降级，仍返回成功并写出非空文件
    assert(eimgconverter_ConvertToPNG(src,"out.png",24)==0);
    assert(readHead("out.png",h)); assert(h.size()>0);
    // 源不存在 -> 失败
    assert(eimgconverter_ConvertToBMP("no_such.bmp","x.bmp")==-1);
    return 0;
}
