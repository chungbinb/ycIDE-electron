#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../include/yc_bmpoperate.hpp"
#include <windows.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <limits>
#include <unordered_map>

namespace ycbmp {
namespace {
constexpr size_t limit = 512u * 1024 * 1024;
constexpr size_t header = sizeof(BITMAPINFOHEADER);
constexpr size_t prefix = sizeof(BITMAPFILEHEADER);
bool validDepth(int n) { return n == 1 || n == 4 || n == 8 || n == 16 || n == 24 || n == 32; }
bool layout(int w, int h, int bpp, size_t& stride, size_t& length) {
    if (w <= 0 || !h || h == INT_MIN || !validDepth(bpp)) return false;
    auto bytes = ((uint64_t(w) * bpp + 31) / 32) * 4;
    if (bytes > (limit - 2048) / std::abs(h)) return false;
    stride = size_t(bytes);
    length = stride * std::abs(h);
    return true;
}
bool validDC(long long dc) {
    if (!dc) return true;
    auto kind = GetObjectType(reinterpret_cast<HGDIOBJ>(dc));
    return kind == OBJ_DC || kind == OBJ_MEMDC || kind == OBJ_ENHMETADC || kind == OBJ_METADC;
}
int swapRB(int c) { return ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255); }
int from555(unsigned int c) {
    auto channel = [](int v) { return ((v & 31) * 255 + 15) / 31; };
    return RGB(channel(c >> 10), channel(c >> 5), channel(c));
}
int to555(int c) {
    return ((c & 0xf8) << 7) | ((c & 0xf800) >> 6) | ((c & 0xf80000) >> 19);
}
struct DC {
    HWND window;
    HDC value;
    explicit DC(HWND w = nullptr) : window(w), value(GetDC(w)) {}
    ~DC() { if (value) ReleaseDC(window, value); }
};
}

// 用独立的几何信息限定像素范围。外部取得的 DIB 头指针不会改变内部寻址边界。
struct Bitmap::Image {
    int w = 0, h = 0, bpp = 0, colors = 0;
    size_t stride = 0, length = 0;
    Bytes info, owned;
    std::shared_ptr<unsigned char> mapped;
    unsigned char* bits() { return mapped ? mapped.get() : owned.data(); }
    const unsigned char* bits() const { return mapped ? mapped.get() : owned.data(); }
    int rows() const { return std::abs(h); }
    BITMAPINFOHEADER& meta() { return *reinterpret_cast<BITMAPINFOHEADER*>(info.data()); }
    BITMAPINFO* dib() { return reinterpret_cast<BITMAPINFO*>(info.data()); }
    bool init(int width, int height, int depth, int n) {
        w = width; h = height; bpp = depth; colors = n;
        if (!layout(w, h, bpp, stride, length)) return false;
        info.resize(header + size_t(colors) * 4);
        auto& m = meta();
        m.biSize = header;
        m.biWidth = w; m.biHeight = h;
        m.biPlanes = 1; m.biBitCount = WORD(bpp);
        m.biCompression = BI_RGB;
        m.biSizeImage = DWORD(length); m.biClrUsed = colors;
        return true;
    }
    size_t row(int y) const { return size_t(h < 0 ? y : h - y - 1) * stride; }
    int lookup(int i) const {
        if (i < 0 || i >= colors) return -1;
        auto p = info.data() + header + i * 4;
        return RGB(p[2], p[1], p[0]);
    }
    void entry(int i, int color) {
        auto p = info.data() + header + i * 4;
        p[0] = GetBValue(color); p[1] = GetGValue(color); p[2] = GetRValue(color); p[3] = 0;
    }
    int nearest(int color) const {
        int best = 0, distance = INT_MAX;
        for (int i = 0; i < colors; ++i) {
            int c = lookup(i);
            int r = GetRValue(c) - GetRValue(color), g = GetGValue(c) - GetGValue(color);
            int b = GetBValue(c) - GetBValue(color);
            int d = r*r + g*g + b*b;
            if (d < distance) { best = i; distance = d; }
            if (!d) break;
        }
        return best;
    }
    // 按 BMP 中实际位序读写，低位深保留相邻像素，32 位几何变换保留第 4 字节。
    uint32_t raw(int x, int y) const {
        auto p = bits() + row(y) + size_t(x) * bpp / 8;
        if (bpp < 8) return (*p >> (8 - bpp - ((x % 8) * bpp % 8))) & ((1 << bpp) - 1);
        uint32_t v = 0;
        std::memcpy(&v, p, bpp / 8);
        return v;
    }
    void put(int x, int y, uint32_t value) {
        auto p = bits() + row(y) + size_t(x) * bpp / 8;
        if (bpp < 8) {
            int shift = 8 - bpp - (x % 8) * bpp % 8;
            int mask = ((1 << bpp) - 1) << shift;
            *p = BYTE((*p & ~mask) | ((value << shift) & mask));
        } else std::memcpy(p, &value, bpp / 8);
    }
    int rgb(int x, int y) const {
        auto v = raw(x, y);
        if (colors) return lookup(int(v));
        return bpp == 16 ? from555(v) : swapRB(v);
    }
    uint32_t encode(int c) const {
        return colors ? nearest(c) : bpp == 16 ? to555(c) : swapRB(c);
    }
    void defaults() {
        if (colors == 2) { entry(0, 0); entry(1, 0xffffff); }
        else if (colors == 16) {
            for (int i = 0; i < colors; ++i) {
                int v = i < 8 ? 128 : 255;
                entry(i, i == 8 ? 0xc0c0c0 : RGB((i&1)*v, ((i>>1)&1)*v, ((i>>2)&1)*v));
            }
        } else if (colors == 256) {
            for (int i = 0; i < 216; ++i) entry(i, RGB((i%6)*51, ((i/6)%6)*51, (i/36)*51));
            for (int i = 216; i < 256; ++i) entry(i, (i - 216) * 255 / 39 * 0x010101);
        }
    }
};
Bitmap::Bitmap(const Bitmap& other) : last(other.last) {
    if (!other.image) return;
    image = std::make_shared<Image>(*other.image);
    if (image->mapped) {
        image->owned.assign(image->bits(), image->bits() + image->length);
        image->mapped.reset();
    }
}
Bitmap& Bitmap::operator=(const Bitmap& other) {
    if (this != &other) *this = Bitmap(other);
    return *this;
}
bool Bitmap::fail(const wchar_t* message) const { last = message; return false; }
bool Bitmap::ready() const { last.clear(); return image || fail(L"位图为空"); }
bool Bitmap::point(int x, int y) const {
    return ready() && ((x >= 0 && y >= 0 && x < image->w && y < image->rows()) || fail(L"像素坐标越界"));
}
int Bitmap::width() const { return ready() ? image->w : -1; }
int Bitmap::height() const { return ready() ? image->h : -1; }
int Bitmap::depth() const { return ready() ? image->bpp : -1; }
bool Bitmap::indexed() const { return ready() && image->colors > 0; }
bool Bitmap::create(int w, int h, int bpp, int color) try {
    auto dest = std::make_shared<Image>();
    if (!validDepth(bpp) || !dest->init(w, h, bpp, bpp < 16 ? 1 << bpp : 0))
        return fail(L"位图尺寸或位深度无效，图像数据上限为 512 MiB");
    dest->owned.resize(dest->length);
    dest->defaults();
    if (color != -1) {
        if (dest->colors && dest->lookup(dest->nearest(color)) != (color & 0xffffff))
            dest->entry(0, color);
        auto value = dest->encode(color);
        if (value) {
            for (int x = 0; x < w; ++x) dest->put(x, 0, value);
            for (int y = 1; y < dest->rows(); ++y)
                std::memcpy(dest->bits() + dest->row(y), dest->bits() + dest->row(0), dest->stride);
        }
    }
    image = std::move(dest);
    last.clear();
    return true;
} catch (const std::bad_alloc&) { return fail(L"创建位图时内存不足"); }

bool Bitmap::decode(const unsigned char* data, size_t size, std::shared_ptr<unsigned char> view) try {
    if (!data || size < prefix + header || size > limit) return fail(L"位图文件长度无效");
    BITMAPFILEHEADER file{};
    BITMAPINFOHEADER m{};
    std::memcpy(&file, data, prefix);
    std::memcpy(&m, data + prefix, header);
    if (file.bfType != 0x4d42 || file.bfOffBits > size || file.bfOffBits < prefix + header ||
        m.biSize < header || m.biSize > file.bfOffBits - prefix || m.biPlanes != 1 ||
        m.biCompression != BI_RGB || !validDepth(m.biBitCount)) return fail(L"需要未压缩的标准 BMP 文件");
    unsigned max = m.biBitCount < 16 ? 1u << m.biBitCount : 0;
    unsigned colors = m.biClrUsed ? m.biClrUsed : max;
    if ((max && colors > max) || colors > (file.bfOffBits - prefix - m.biSize) / 4)
        return fail(L"位图颜色表越界");
    auto dest = std::make_shared<Image>();
    if (!dest->init(m.biWidth, m.biHeight, m.biBitCount, max ? int(colors) : 0)
        || dest->length > size - file.bfOffBits
        || (file.bfSize && (file.bfSize > size || file.bfSize < file.bfOffBits + dest->length))
        || (m.biSizeImage && (m.biSizeImage < dest->length || m.biSizeImage > size - file.bfOffBits)))
        return fail(L"位图尺寸无效或像素数据不完整");
    dest->meta().biXPelsPerMeter = m.biXPelsPerMeter;
    dest->meta().biYPelsPerMeter = m.biYPelsPerMeter;
    if (max) std::memcpy(dest->info.data() + header, data + prefix + m.biSize, colors * 4);
    if (view) dest->mapped = std::shared_ptr<unsigned char>(view, view.get() + file.bfOffBits);
    else dest->owned.assign(data + file.bfOffBits, data + file.bfOffBits + dest->length);
    image = std::move(dest);
    last.clear();
    return true;
} catch (const std::bad_alloc&) { return fail(L"载入位图时内存不足"); }
bool Bitmap::load(const wchar_t* path) try {
    if (!path || !*path) return fail(L"文件名为空");
    std::ifstream input(std::filesystem::path(path), std::ios::binary | std::ios::ate);
    auto n = input.tellg();
    if (n <= 0 || n > limit) return fail(L"无法打开位图或文件长度无效");
    Bytes data(static_cast<size_t>(n));
    if (!input.seekg(0).read(reinterpret_cast<char*>(data.data()), data.size())) return fail(L"读取位图失败");
    return load(data);
} catch (const std::bad_alloc&) { return fail(L"载入位图时内存不足"); }
bool Bitmap::map(const wchar_t* path, long long dc) {
    if (!path || !*path || !validDC(dc)) return fail(L"文件名或 DC 句柄无效");
    HANDLE source = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (source == INVALID_HANDLE_VALUE) return fail(L"无法打开映射文件");
    LARGE_INTEGER n{};
    HANDLE section = nullptr;
    if (GetFileSizeEx(source, &n) && n.QuadPart > 0 && n.QuadPart <= limit)
        section = CreateFileMappingW(source, nullptr, PAGE_WRITECOPY, 0, 0, nullptr);
    if (!section) { CloseHandle(source); return fail(L"无法创建文件映射"); }
    auto address = static_cast<unsigned char*>(MapViewOfFile(section, FILE_MAP_COPY, 0, 0, 0));
    CloseHandle(section);
    if (!address) { CloseHandle(source); return fail(L"无法映射位图数据"); }
    std::shared_ptr<unsigned char> owner(address, [source](void* p) { UnmapViewOfFile(p); CloseHandle(source); });
    return decode(address, size_t(n.QuadPart), std::move(owner));
}
Bytes Bitmap::file() const {
    if (!ready()) return {};
    BITMAPFILEHEADER f{};
    f.bfType = 0x4d42;
    f.bfOffBits = DWORD(prefix + image->info.size());
    f.bfSize = DWORD(f.bfOffBits + image->length);
    Bytes bytes(f.bfSize);
    std::memcpy(bytes.data(), &f, prefix);
    std::memcpy(bytes.data() + prefix, image->info.data(), image->info.size());
    std::memcpy(bytes.data() + f.bfOffBits, image->bits(), image->length);
    return bytes;
}

int Bitmap::color(int x, int y) const {
    if (!point(x, y)) return -1;
    int c = image->rgb(x, y);
    if (c < 0) fail(L"像素索引超出颜色表");
    return c;
}
int Bitmap::index(int x, int y) const {
    if (!point(x, y)) return -1;
    if (!image->colors) { fail(L"该位图没有颜色表"); return -1; }
    int i = int(image->raw(x, y));
    if (i >= image->colors) { fail(L"像素索引超出颜色表"); return -1; }
    return i;
}
bool Bitmap::setColor(int x, int y, int value) {
    if (!point(x, y)) return false;
    auto n = image->encode(value);
    if (image->bpp == 32) n |= image->raw(x, y) & 0xff000000;
    image->put(x, y, n);
    return true;
}
bool Bitmap::setIndex(int x, int y, int value) {
    if (!point(x, y)) return false;
    if (value < 0 || value >= image->colors) return fail(L"颜色索引无效");
    image->put(x, y, value);
    return true;
}
Colors Bitmap::palette() const {
    if (!indexed()) { fail(L"没有可用的颜色表"); return {}; }
    Colors result(image->colors);
    for (int i = 0; i < image->colors; ++i) result[i] = image->lookup(i);
    return result;
}
bool Bitmap::setPalette(const Colors& values) {
    if (!indexed() || values.size() != size_t(image->colors)) return fail(L"颜色表长度无效");
    for (int i = 0; i < image->colors; ++i) image->entry(i, int(values[i]));
    return true;
}
Bytes Bitmap::pixels() const {
    if (!ready()) return {};
    return Bytes(image->bits(), image->bits() + image->length);
}
bool Bitmap::setPixels(const Bytes& bytes) {
    if (!ready()) return false;
    if (bytes.size() != image->length) return fail(L"点阵长度应包含每行对齐字节");
    std::memcpy(image->bits(), bytes.data(), bytes.size());
    return true;
}
bool Bitmap::pointers(long long& info, long long& data) {
    info = data = 0;
    if (!ready()) return false;
    if (&info == &data) return fail(L"请使用两个不同的长整数型变量");
    info = reinterpret_cast<long long>(image->info.data());
    data = reinterpret_cast<long long>(image->bits());
    return true;
}
int Bitmap::resolution(int axis) const {
    if (!ready()) return -1;
    return axis ? image->meta().biYPelsPerMeter : image->meta().biXPelsPerMeter;
}
bool Bitmap::setResolution(int axis, int value) {
    if (!ready()) return false;
    if (value < 0) return fail(L"分辨率不能为负数");
    (axis ? image->meta().biYPelsPerMeter : image->meta().biXPelsPerMeter) = value;
    return true;
}
Bitmap Bitmap::transform(int w, int h, int bpp) const {
    Bitmap out;
    if (!out.create(w, image->h < 0 ? -h : h, bpp)) { last = out.error(); return {}; }
    if (bpp == image->bpp && image->colors) {
        out.image->colors = image->colors;
        out.image->info.resize(header + size_t(image->colors) * 4);
        out.image->meta().biClrUsed = image->colors;
        std::copy(image->info.begin() + header, image->info.end(), out.image->info.begin() + header);
    }
    out.image->meta().biXPelsPerMeter = image->meta().biXPelsPerMeter;
    out.image->meta().biYPelsPerMeter = image->meta().biYPelsPerMeter;
    return out;
}
Bitmap Bitmap::convert(int bpp) const {
    if (!ready()) return {};
    if (bpp == image->bpp) return *this;
    auto dest = transform(image->w, image->rows(), bpp);
    if (!dest.image) return {};
    auto& output = *dest.image;
    // 颜色数足够时，保留原色。超出容量后换用固定色表和最接近的颜色。
    std::unordered_map<int, int> table;
    if (output.colors) {
        bool fits = true;
        for (int y = 0; fits && y < image->rows(); ++y) for (int x = 0; x < image->w; ++x) {
            auto col = image->rgb(x, y);
            if (table.count(col)) continue;
            if (int(table.size()) == output.colors) { fits = false; table.clear(); break; }
            table.emplace(col, int(table.size()));
        }
        for (auto item : table) output.entry(item.second, item.first);
    }
    for (int y = 0; y < image->rows(); ++y) for (int x = 0; x < image->w; ++x) {
        int col = image->rgb(x, y);
        if (col < 0) { fail(L"颜色索引超出范围"); return {}; }
        unsigned v;
        if (!output.colors) v = output.encode(col);
        else if (auto found = table.find(col); found != table.end()) v = found->second;
        else {
            v = output.encode(col);
            if (table.size() < 65536) table.emplace(col, v);
        }
        output.put(x, y, v);
    }
    return dest;
}
Bytes convertFile(long long dc, const Bytes& data, int depth) {
    Bitmap b;
    if (!validDC(dc) || !b.load(data)) return {};
    return b.convert(depth).file();
}
bool Bitmap::copyTo(int x, int y, int w, int h, Bitmap* dest, int dx, int dy, int transparent) {
    if (!ready()) return false;
    if (!dest) dest = this;
    if (!dest->image) return fail(L"目的位图为空");
    if (w == -1) w = image->w;
    if (h == -1) h = image->rows();
    auto& target = *dest->image;
    if (x < 0 || y < 0 || dx < 0 || dy < 0 || w <= 0 || h <= 0 ||
        x > image->w - w || y > image->rows() - h || dx > target.w - w || dy > target.rows() - h)
        return fail(L"复制区域越界");
    bool same = dest == this;
    bool raw = same || (image->bpp == target.bpp && image->colors == target.colors &&
        std::equal(image->info.begin() + header, image->info.end(), target.info.begin() + header));
    // 类似 memmove，覆盖源区域时从反方向读，避免额外分配整幅图。
    for (int j = 0; j < h; ++j) {
        int sy = same && dy > y ? h - 1 - j : j;
        for (int i = 0; i < w; ++i) {
            int sx = same && dx > x ? w - 1 - i : i;
            int c = image->rgb(x + sx, y + sy);
            if (c < 0) return fail(L"源颜色索引无效");
            if (c == transparent) continue;
            target.put(dx + sx, dy + sy, raw ? image->raw(x + sx, y + sy) : target.encode(c));
        }
    }
    return true;
}
Bitmap Bitmap::quarter(bool clockwise) const {
    if (!ready()) return {};
    auto out = transform(image->rows(), image->w, image->bpp);
    if (!out.image) return {};
    std::swap(out.image->meta().biXPelsPerMeter, out.image->meta().biYPelsPerMeter);
    for (int y = 0; y < image->rows(); ++y) for (int x = 0; x < image->w; ++x)
        out.image->put(clockwise ? image->rows() - 1 - y : y, clockwise ? x : image->w - 1 - x, image->raw(x, y));
    return out;
}
Bitmap Bitmap::mirror(bool horizontal, bool vertical) const {
    if (!ready()) return {};
    auto out = transform(image->w, image->rows(), image->bpp);
    if (!out.image) return {};
    for (int y = 0; y < image->rows(); ++y) for (int x = 0; x < image->w; ++x)
        out.image->put(horizontal ? image->w - 1 - x : x, vertical ? image->rows() - 1 - y : y, image->raw(x, y));
    return out;
}
Bitmap Bitmap::rotate(double angle, int background) const {
    if (!ready()) return {};
    if (!std::isfinite(angle)) { fail(L"旋转角度无效"); return {}; }
    angle = std::remainder(angle, 360.0);
    if (angle == 0) return *this;
    if (std::abs(angle) == 90) return quarter(angle > 0);
    if (std::abs(angle) == 180) return mirror(true, true);
    double a = angle * 3.14159265358979323846 / 180.0, s = std::sin(a), c = std::cos(a);
    int w = image->w, h = image->rows();
    double width = std::ceil(std::abs(w*c) + std::abs(h*s));
    double height = std::ceil(std::abs(w*s) + std::abs(h*c));
    if (width > INT_MAX || height > INT_MAX) { fail(L"旋转后尺寸过大"); return {}; }
    auto out = transform(int(width), int(height), image->bpp);
    if (!out.image) return {};
    auto fill = out.image->encode(background);
    for (int y = 0; y < int(height); ++y) for (int x = 0; x < int(width); ++x) {
        double u = x - (width - 1) / 2, v = y - (height - 1) / 2;
        auto sx = std::floor(c*u + s*v + w/2.0), sy = std::floor(-s*u + c*v + h/2.0);
        out.image->put(x, y, (sx >= 0 && sy >= 0 && sx < w && sy < h) ? image->raw(int(sx), int(sy)) : fill);
    }
    return out;
}

long long Bitmap::compatible(long long window) const {
    if (!ready()) return 0;
    HWND hwnd = reinterpret_cast<HWND>(window);
    if (hwnd && !IsWindow(hwnd)) { fail(L"窗口句柄无效"); return 0; }
    DC dc(hwnd);
    // 用可信的结构尺寸传给 GDI，避免由取指针修改过的头字段影响缓冲区长度。
    auto info = image->info;
    auto m = reinterpret_cast<BITMAPINFOHEADER*>(info.data());
    m->biSize = header; m->biWidth = image->w; m->biHeight = image->h; m->biPlanes = 1;
    m->biBitCount = WORD(image->bpp); m->biCompression = BI_RGB;
    m->biClrUsed = image->colors; m->biSizeImage = DWORD(image->length);
    auto bitmap = dc.value ? CreateDIBitmap(dc.value, m, CBM_INIT, image->bits(),
                                            reinterpret_cast<BITMAPINFO*>(m), DIB_RGB_COLORS) : nullptr;
    if (!bitmap) fail(L"创建兼容位图失败");
    return reinterpret_cast<long long>(bitmap);
}
bool Bitmap::fromHandle(long long value) {
    HBITMAP handle = reinterpret_cast<HBITMAP>(value);
    BITMAP b{};
    if (!handle || GetObjectType(handle) != OBJ_BITMAP || !GetObjectW(handle, sizeof(b), &b))
        return fail(L"位图句柄无效");
    Bitmap out;
    if (!out.create(b.bmWidth, b.bmHeight, 32)) return fail(L"创建位图失败");
    DC dc;
    if (!dc.value || GetDIBits(dc.value, handle, 0, b.bmHeight, out.image->bits(), out.image->dib(), DIB_RGB_COLORS) != b.bmHeight)
        return fail(L"读取位图句柄失败");
    *this = std::move(out);
    return true;
}
} // namespace ycbmp
