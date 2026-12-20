#pragma once
#include <memory>
#include <string>
#include <vector>

namespace ycbmp {
using Bytes = std::vector<unsigned char>;
using Colors = std::vector<long long>;

class Bitmap {
    struct Image;
    std::shared_ptr<Image> image;
    mutable std::wstring last;
    bool fail(const wchar_t*) const;
    bool ready() const;
    bool point(int x, int y) const;
    bool decode(const unsigned char*, size_t, std::shared_ptr<unsigned char> view = {});
    Bitmap transform(int width, int height, int depth) const;
public:
    Bitmap() = default;
    Bitmap(const Bitmap&);
    Bitmap& operator=(const Bitmap&);
    Bitmap(Bitmap&&) noexcept = default;
    Bitmap& operator=(Bitmap&&) noexcept = default;
    bool empty() const { last.clear(); return !image; }
    const std::wstring& error() const { return last; }
    bool create(int width, int height, int depth, int color = -1);
    bool load(const wchar_t* path);
    bool load(const Bytes& data) { return decode(data.data(), data.size()); }
    bool map(const wchar_t* path, long long dc);
    Bytes file() const;
    int width() const;
    int height() const;
    int depth() const;
    bool indexed() const;
    int color(int x, int y) const;
    int index(int x, int y) const;
    bool setColor(int x, int y, int value);
    bool setIndex(int x, int y, int value);
    Colors palette() const;
    bool setPalette(const Colors&);
    Bytes pixels() const;
    bool setPixels(const Bytes&);
    bool pointers(long long& info, long long& data);
    int resolution(int axis) const;
    bool setResolution(int axis, int value);
    Bitmap convert(int depth) const;
    bool copyTo(int x, int y, int w, int h, Bitmap* dst, int dx, int dy, int transparent = -1);
    Bitmap quarter(bool clockwise = true) const;
    Bitmap mirror(bool horizontal, bool vertical) const;
    Bitmap rotate(double angle, int background) const;
    long long compatible(long long window = 0) const;
    bool fromHandle(long long bitmap);
};
inline Bitmap* out(Bitmap& b) { return &b; }
inline Bitmap* out(std::nullptr_t) { return nullptr; }
Bytes convertFile(long long dc, const Bytes&, int depth);
}
