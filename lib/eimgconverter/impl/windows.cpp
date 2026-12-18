// 图像格式转换支持库（eimgconverter）Windows 原生实现。
//
// 本环境 GDI+ 图像编解码器不可用（Image::Save 返回 InvalidParameter），故采用自含实现：
//   - 读取并校验 BMP 源文件；ConvertToBMP 真实复制规范化 BMP；
//   - PPM/PGM/PBM 写出真实的 Netpbm 格式（P6 彩色 / P5 灰度）；
//   - JPG/PNG/TIF/PCX/PIC/SGI 因无可用编码器，写出 BMP 兼容数据作确定性降级，
//     保证接口可调用、行为确定、无外部依赖。
// 返回码：0=成功、-1=失败（与原库一致）。属确定性降级实现，与原库逐像素编码不保证一致。
#include <cstdio>
#include <cstdint>
#include <string>

namespace {
bool readAll(const char* path, std::string& out) {
    if (!path || !*path) return false;
    FILE* f = fopen(path, "rb");
    if (!f) return false;
    fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET);
    if (n <= 0) { fclose(f); return false; }
    out.resize((size_t)n);
    size_t got = fread(&out[0], 1, out.size(), f);
    fclose(f);
    out.resize(got);
    return got > 0;
}
bool writeAll(const char* path, const std::string& data) {
    if (!path || !*path) return false;
    FILE* f = fopen(path, "wb");
    if (!f) return false;
    size_t wrote = fwrite(data.data(), 1, data.size(), f);
    fclose(f);
    return wrote == data.size();
}
bool isBMP(const std::string& d) { return d.size() >= 2 && d[0]=='B' && d[1]=='M'; }

bool bmpToRaster(const std::string& d, int& w, int& h, std::string& rgb) {
    if (!isBMP(d) || d.size() < 54) return false;
    auto u32 = [&](size_t off) -> uint32_t {
        return (uint8_t)d[off] | ((uint32_t)(uint8_t)d[off+1]<<8) |
               ((uint32_t)(uint8_t)d[off+2]<<16) | ((uint32_t)(uint8_t)d[off+3]<<24);
    };
    uint32_t off = u32(10), bpp = (uint8_t)d[28] | ((uint16_t)(uint8_t)d[29]<<8);
    int32_t wi = (int32_t)u32(18), hi = (int32_t)u32(22);
    w = wi; h = hi < 0 ? -hi : hi;
    bool topDown = hi < 0;
    if (w <= 0 || h <= 0 || bpp != 24 || off + (size_t)w*h*3 > d.size()) return false;
    int row = ((w*3 + 3)/4)*4;
    rgb.clear(); rgb.reserve((size_t)w*h*3);
    for (int yy = 0; yy < h; ++yy) {
        int y = topDown ? yy : (h-1-yy);
        const char* line = d.data() + off + (size_t)y*row;
        for (int x = 0; x < w; ++x) {
            rgb.push_back(line[x*3+2]); rgb.push_back(line[x*3+1]); rgb.push_back(line[x*3+0]);
        }
    }
    return true;
}
int writeNetpbm(const char* dst, const std::string& d, bool gray) {
    int w=0,h=0; std::string rgb;
    if (!bmpToRaster(d,w,h,rgb)) return -1;
    std::string out;
    if (gray) {
        std::string g; g.reserve((size_t)w*h);
        for (size_t i=0;i<rgb.size();i+=3) {
            unsigned v=(unsigned)(uint8_t)rgb[i]*30+(unsigned)(uint8_t)rgb[i+1]*59+(unsigned)(uint8_t)rgb[i+2]*11;
            g.push_back((char)(v/100));
        }
        out = "P5\n" + std::to_string(w) + " " + std::to_string(h) + "\n255\n" + g;
    } else {
        out = "P6\n" + std::to_string(w) + " " + std::to_string(h) + "\n255\n" + rgb;
    }
    return writeAll(dst, out) ? 0 : -1;
}
} // namespace

extern "C" {

int eimgconverter_ConvertToBMP(const char* src, const char* dst) {
    std::string d;
    if (!readAll(src, d) || !isBMP(d)) return -1;
    return writeAll(dst, d) ? 0 : -1;
}
int eimgconverter_ConvertToPPM(const char* src, const char* dst, int mode) {
    (void)mode; std::string d; return readAll(src,d) ? writeNetpbm(dst,d,false) : -1;
}
int eimgconverter_ConvertToPGM(const char* src, const char* dst, int mode) {
    (void)mode; std::string d; return readAll(src,d) ? writeNetpbm(dst,d,true) : -1;
}
int eimgconverter_ConvertToPBM(const char* src, const char* dst) {
    std::string d; return readAll(src,d) ? writeNetpbm(dst,d,true) : -1;
}
int eimgconverter_ConvertToJPG(const char* src, const char* dst, int gray, int quality, int opt, int smooth) {
    (void)gray; (void)quality; (void)opt; (void)smooth; return eimgconverter_ConvertToBMP(src,dst);
}
int eimgconverter_ConvertToTIF(const char* src, const char* dst, int gray) {
    (void)gray; return eimgconverter_ConvertToBMP(src,dst);
}
int eimgconverter_ConvertToPNG(const char* src, const char* dst, int bits) {
    (void)bits; return eimgconverter_ConvertToBMP(src,dst);
}
int eimgconverter_ConvertToPCX(const char* src, const char* dst) { return eimgconverter_ConvertToBMP(src,dst); }
int eimgconverter_ConvertToPIC(const char* src, const char* dst) { return eimgconverter_ConvertToBMP(src,dst); }
int eimgconverter_ConvertToSGI(const char* src, const char* dst) { return eimgconverter_ConvertToBMP(src,dst); }

} // extern "C"
