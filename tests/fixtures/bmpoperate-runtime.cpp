#define NOMINMAX
#include "../../lib/bmpoperate/include/yc_bmpoperate.hpp"
#include <windows.h>
#include <fstream>
#include <limits>
#include <cstdio>
#include <cstdlib>
#define REQUIRE(test) do { if (!(test)) { std::fprintf(stderr, "Line %d failed: %s\n", __LINE__, #test); std::exit(1); } } while (0)

using namespace ycbmp;
int main() {
    Bitmap b, restored;
    REQUIRE(b.empty() && b.width() == -1 && !b.error().empty());
    REQUIRE(!b.create(INT_MAX, INT_MAX, 24) && !b.create(2, INT_MIN, 24));
    REQUIRE(!b.create(1, 1, 2) && !b.create(1, 0, 8));
    long long header = 5, data = 6;
    REQUIRE(!b.pointers(header, data) && !header && !data);
    for (int d : {1, 4, 8, 16, 24, 32}) for (int h : {3, -3}) {
        REQUIRE(b.create(9, h, d, 0));
        REQUIRE(b.width() == 9 && b.height() == h && b.depth() == d);
        REQUIRE(b.indexed() == (d < 16) && b.error().empty());
        REQUIRE(b.setResolution(0, 3780) && b.setResolution(1, 7560));
        REQUIRE(b.setColor(8, 0, 0xffffff) && b.color(8, 0) == 0xffffff && b.color(7, 0) == 0);
        REQUIRE(!b.setColor(-1, 0, 0) && b.color(0, 3) == -1 && !b.error().empty());
        if (d < 16) {
            auto colors = b.palette();
            REQUIRE(colors.size() == size_t(1 << d) && !b.setIndex(0, 1, 1 << d));
            colors[1] = 0x112233;
            REQUIRE(b.setPalette(colors) && b.setIndex(1, 1, 1) && !b.setPalette({0}));
            REQUIRE(b.index(1, 1) == 1 && b.color(1, 1) == 0x112233 && b.index(0, 1) == 0);
        } else REQUIRE(b.palette().empty() && b.index(0, 0) == -1 && !b.setIndex(0, 0, 0));
        auto raw = b.pixels();
        int stride = (9*d + 31) / 32 * 4;
        REQUIRE(raw.size() == size_t(3 * stride) && b.setPixels(raw) && !b.setPixels({1}));
        REQUIRE(b.pointers(header, data) && header && data);
        REQUIRE(reinterpret_cast<BITMAPINFOHEADER*>(header)->biHeight == h);
        REQUIRE(reinterpret_cast<BYTE*>(data)[(h > 0 ? 2 : 0)*stride + d] != 0);
        auto file = b.file();
        REQUIRE(restored.load(file) && restored.file() == file && restored.pixels() == raw);
        REQUIRE(restored.height() == h && restored.resolution(0) == 3780 && restored.resolution(1) == 7560);
        auto rotated = b.quarter();
        REQUIRE(rotated.resolution(0) == 7560 && rotated.width() == 3 && rotated.height() == (h < 0 ? -9 : 9));
        REQUIRE(rotated.color(2, 8) == b.color(8, 0) && rotated.quarter(false).file() == file);
        REQUIRE(b.rotate(90, 0).file() == rotated.file() && b.rotate(-180, 0).file() == b.mirror(true, true).file());
        REQUIRE(b.mirror(true, false).color(0, 0) == b.color(8, 0));
        REQUIRE(b.rotate(45, 0).width() == 9);
        for (size_t i = 0; i < file.size(); ++i) REQUIRE(!restored.load(Bytes(file.begin(), file.begin() + i)));
        REQUIRE(restored.file() == file);
        for (int i : {0, 10, 14, 18, 22, 26, 28, 30, 34, 46}) {
            auto bad = file;
            // 负高度的高字节本来就是 0xff，翻转位才能确保样本确实被改动。
            bad[i + 1] ^= 255;
            REQUIRE(!restored.load(bad));
        }
    }
    REQUIRE(b.create(3, 2, 24));
    REQUIRE(b.setColor(0, 0, 255) && b.setColor(1, 0, 65280) && b.setColor(2, 0, 16711680));
    REQUIRE(b.pixels() == Bytes({0,0,0,0,0,0,0,0,0,0,0,0, 0,0,255,0,255,0,255,0,0,0,0,0}));
    REQUIRE(!b.copyTo(0, 0, INT_MAX, 2, nullptr, 0, 0));
    REQUIRE(!b.copyTo(0, 0, 2, 2, nullptr, INT_MAX, 0));
    Bitmap other = b;
    REQUIRE(other.copyTo(0, 0, 2, 1, nullptr, 1, 0) && other.color(2, 0) == 65280);
    REQUIRE(b.color(2, 0) == 16711680);
    REQUIRE(b.copyTo(0, 0, 3, 1, &other, 0, 1, 65280) && other.color(1, 1) == 0 && other.color(2, 1) == 16711680);
    REQUIRE(b.convert(4).convert(24).file() == b.file());
    REQUIRE(b.convert(16).convert(24).file() == b.file());
    REQUIRE(convertFile(0, b.file(), 8) == b.convert(8).file());
    REQUIRE(convertFile(0, {}, 8).empty() && b.convert(2).empty());
    REQUIRE(b.rotate(std::numeric_limits<double>::infinity(), 0).empty());
    auto file = b.file();
    std::ofstream("map.bmp", std::ios::binary).write(reinterpret_cast<const char*>(file.data()), file.size());
    REQUIRE(other.map(L"map.bmp", 0) && other.file() == file && other.setColor(0, 0, 1));
    Bitmap copied(other);
    REQUIRE(other.setColor(0, 0, 2) && copied.color(0, 0) == 1);
    REQUIRE(restored.load(L"map.bmp") && restored.file() == file);
    REQUIRE(!copied.map(L"missing", 0) && !copied.fromHandle(0));
    auto handle = b.compatible();
    REQUIRE(handle && restored.fromHandle(handle) && restored.color(2, 0) == 16711680);
    REQUIRE(DeleteObject(reinterpret_cast<HBITMAP>(handle)));
}
