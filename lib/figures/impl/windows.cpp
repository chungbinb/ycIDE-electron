// Windows 图形窗口。图形以文档坐标保存，缩放和滚动仅在显示与命中测试时换算。
#include "../include/yc_figures.hpp"
#include <windowsx.h>
#include <commctrl.h>
#include <gdiplus.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <set>
#include <utility>

namespace ycfig {
using namespace Gdiplus;
using std::wstring;
using std::vector;
constexpr wchar_t className[] = L"YcFigureWindow";
constexpr int maxDepth = 32;
constexpr int maxItems = 100000;
constexpr size_t maxBytes = 64 * 1024 * 1024;
constexpr int coordLimit = 10000000;
constexpr UINT firstNotify = 0x5700;

struct Shape {
    int kind = 3;
    double x = 0, y = 0, w = 100, h = 60;
    int line = 1, stroke = 0, penWidth = 0;
    int horizontal = 0, vertical = 0, color = 0;
    int angle = 0, shadow = 0, shadowColor = 0x888888, shadowWidth = 3;
    int fill = 0, brush = 0, foreground = 0xffffff, background = 0xffffff, layout = 0;
    bool selected = false, locked = false, flipX = false, flipY = false;
    FontSpec font;
    wstring text, link;
    Bytes custom, picture;
    vector<Item> children;
    Item clone() const {
        auto copy = std::make_shared<Shape>(*this);
        copy->children.clear();
        for (auto& child : children) copy->children.push_back(child->clone());
        return copy;
    }
};
struct Document {
    HWND hwnd;
    wstring name;
    vector<Item> shapes;
    int sx = 0, sy = 0;
    Document(HWND h, wstring title) : hwnd(h), name(std::move(title)) {}
};
using Doc = std::shared_ptr<Document>;

struct Canvas {
    HWND hwnd;
    vector<Doc> docs;
    int index = 0, bg = 0xffffff, border = 0, zoom = 100;
    bool scroll = false, edit = false, menu = false, scrolling = false;
    std::weak_ptr<Shape> hover, dragging, editing;
    POINT anchor = {};
    HWND editor = nullptr;
    explicit Canvas(HWND h) : hwnd(h) { docs.push_back(std::make_shared<Document>(h, L"文档1")); }
    Doc current() const {
        return index >= 0 && index < (int)docs.size() ? docs[index] : nullptr;
    }
    double scale() const { return zoom / 100.0; }
};

static Canvas* canvas(HWND h) {
    return h ? reinterpret_cast<Canvas*>(GetPropW(h, className)) : nullptr;
}
static Doc document(HWND h) {
    auto c = canvas(h);
    return c ? c->current() : nullptr;
}
static double dpi(HWND h) {
    HDC dc = GetDC(h);
    int value = dc ? GetDeviceCaps(dc, LOGPIXELSX) : 96;
    if (dc) ReleaseDC(h, dc);
    return value > 0 ? value : 96;
}
static void scrollbars(Canvas& c) {
    if (c.scrolling) return;
    c.scrolling = true;
    auto doc = c.current();
    if (!doc || !c.scroll) {
        ShowScrollBar(c.hwnd, SB_BOTH, FALSE);
        if (doc) doc->sx = doc->sy = 0;
    } else {
        double width = 0, height = 0;
        for (const auto& p : doc->shapes) {
            width = (std::max)(width, p->x + p->w);
            height = (std::max)(height, p->y + p->h);
        }
        for (int pass = 0; pass < 2; ++pass) {
            RECT r = {};
            GetClientRect(c.hwnd, &r);
            for (int axis : {SB_HORZ, SB_VERT}) {
                int& offset = axis == SB_HORZ ? doc->sx : doc->sy;
                int size = (int)std::ceil((axis == SB_HORZ ? width : height) * c.scale());
                SCROLLINFO si = {sizeof(si), SIF_RANGE | SIF_PAGE | SIF_POS, 0, size > 0 ? size - 1 : 0,
                    (UINT)(axis == SB_HORZ ? r.right : r.bottom), offset};
                offset = SetScrollInfo(c.hwnd, axis, &si, TRUE);
            }
        }
    }
    c.scrolling = false;
}
static void dirty(HWND h) {
    if (auto c = canvas(h)) {
        if (c->scroll) scrollbars(*c);
        InvalidateRect(h, nullptr, FALSE);
    }
}
static void finishEdit(Canvas&, bool);
static void switchTo(Canvas& c, int index) {
    finishEdit(c, true);
    c.hover.reset();
    c.dragging.reset();
    c.index = index;
    scrollbars(c);
    InvalidateRect(c.hwnd, nullptr, FALSE);
}
int addDocument(HWND h, const wchar_t* name, int position) {
    auto c = canvas(h);
    if (!c || c->docs.size() >= maxItems) return -1;
    if (position < 0 || position > (int)c->docs.size()) position = 0;
    wstring title = name ? name : L"文档" + std::to_wstring(c->docs.size() + 1);
    c->docs.insert(c->docs.begin() + position, std::make_shared<Document>(h, title));
    switchTo(*c, position);
    return position;
}
bool deleteDocument(HWND h, int index) {
    auto c = canvas(h);
    if (!c || index < 0 || index >= (int)c->docs.size()) return false;
    int next = c->index - (index < c->index ? 1 : 0);
    c->docs.erase(c->docs.begin() + index);
    switchTo(*c, (std::min)(next, (int)c->docs.size() - 1));
    return true;
}
int add(HWND h, int kind) {
    auto d = document(h);
    if (!d || kind < 0 || kind > 110 || d->shapes.size() >= maxItems) return -1;
    auto p = std::make_shared<Shape>();
    p->kind = kind;
    if (kind == 1) { p->line = 0; p->fill = 4; }
    d->shapes.push_back(p);
    dirty(h);
    return (int)d->shapes.size() - 1;
}
int extent(HWND h, bool width) {
    RECT r = {};
    return canvas(h) && GetClientRect(h, &r) ? (int)std::lround((width ? r.right : r.bottom) * 254.0 / dpi(h)) : 0;
}
Indices indices(HWND h, bool picked) {
    Indices a;
    if (auto d = document(h)) {
        for (size_t i = 0; i < d->shapes.size(); ++i)
            if (!picked || d->shapes[i]->selected) a.push_back((long long)i);
    }
    return a;
}
void refresh(HWND h) { if (canvas(h)) { dirty(h); UpdateWindow(h); } }
int get(HWND h, int prop) {
    auto c = canvas(h);
    if (!c) return 0;
    switch (prop) {
        case 1: return c->index;
        case 2: return (int)c->docs.size();
        case 3: return c->current() ? (int)c->current()->shapes.size() : 0;
        case 4: return c->bg;
        case 5: return c->border;
        case 6: return c->scroll;
        case 7: return c->zoom;
        case 8: return c->edit;
        case 9: return c->menu;
        default: return 0;
    }
}
void set(HWND h, int prop, int value) {
    auto c = canvas(h);
    if (!c) return;
    switch (prop) {
        case 1:
            if (value >= 0 && value < (int)c->docs.size()) switchTo(*c, value);
            return;
        case 4: c->bg = value; break;
        case 5: if (value >= 0 && value <= 5) c->border = value; break;
        case 6: c->scroll = !!value; scrollbars(*c); break;
        case 7: if (value > 0 && value <= 6400) c->zoom = value; break;
        case 8: c->edit = !!value; if (!c->edit) finishEdit(*c, true); break;
        case 9: c->menu = !!value; break;
        default: return;
    }
    dirty(h);
}

Ref::Ref(const Doc& d, const Indices& ids) : doc(d) {
    if (!d) return;
    std::set<long long> seen;
    for (auto id : ids) {
        if (id < 0 || id >= (long long)d->shapes.size()) { refs.clear(); return; }
        if (seen.insert(id).second) refs.push_back(d->shapes[(size_t)id]);
    }
}
Ref select(HWND h, int id) { return Ref(document(h), {id}); }
Ref select(HWND h, const Indices& ids) { return Ref(document(h), ids); }
vector<Item> Ref::items() const {
    vector<Item> selected;
    if (doc.expired()) return selected;
    for (const auto& ref : refs) if (auto p = ref.lock()) selected.push_back(p);
    return selected;
}
Item Ref::first() const {
    if (!doc.expired()) for (const auto& ref : refs) if (auto p = ref.lock()) return p;
    return {};
}
void Ref::changed() const { if (auto d = doc.lock()) dirty(d->hwnd); }
void Ref::UpdateCom() const { if (auto d = doc.lock()) refresh(d->hwnd); }
void Ref::Refresh() const { UpdateCom(); }
template<class Fn> bool Ref::modify(Fn fn) {
    auto targets = items();
    if (targets.empty()) return false;
    for (auto& s : targets) fn(*s);
    changed();
    return true;
}
static void moveTo(Shape& s, double x, double y, double w, double h) {
    for (auto& ch : s.children) {
        double fx = s.w ? w / s.w : 1, fy = s.h ? h / s.h : 1;
        moveTo(*ch, x + (ch->x - s.x) * fx, y + (ch->y - s.y) * fy, ch->w * fx, ch->h * fy);
    }
    s.x = x; s.y = y; s.w = w; s.h = h;
}
static bool valid(int n, int lo, int hi) { return n == skip || (n >= lo && n <= hi); }
static void assign(int& field, int v) { if (v != skip) field = v; }
static void assign(bool& field, int v) { if (v != skip) field = v != 0; }
template<class T> static void put(T* ptr, const T& value) { if (ptr) *ptr = value; }
bool Ref::rect(bool mm, int x,int y,int w,int h) {
    auto d = doc.lock();
    if (!d || !valid(x,-coordLimit,coordLimit) || !valid(y,-coordLimit,coordLimit)
        || !valid(w,0,coordLimit) || !valid(h,0,coordLimit)) return false;
    double factor = mm ? dpi(d->hwnd) / 254.0 : 1.0;
    return modify([&](Shape& s) { moveTo(s,x == skip ? s.x : x*factor, y == skip ? s.y : y*factor,
        w == skip ? s.w : w*factor, h == skip ? s.h : h*factor); });
}
bool Ref::readRect(bool mm, int* x,int* y,int* w,int* h) const {
    auto s = first();
    auto d = doc.lock();
    if (!s || !d) return false;
    double factor = mm ? 254.0 / dpi(d->hwnd) : 1.0;
    auto round = [factor](double z) { return (int)std::lround(z * factor); };
    put(x, round(s->x)); put(y, round(s->y)); put(w, round(s->w)); put(h, round(s->h));
    return true;
}

bool Ref::SetLine(int type, int color, int width) {
    if (!valid(type,0,6) || !valid(width,0,10000)) return false;
    return modify([&](Shape& s){ assign(s.line,type); assign(s.stroke,color); assign(s.penWidth,width); });
}
bool Ref::GetLine(int* type, int* color, int* width) const {
    auto p = first(); if (!p) return false;
    put(type,p->line); put(color,p->stroke); put(width,p->penWidth);
    return true;
}
bool Ref::SetTextAlign(int h, int v) {
    if (!valid(h,0,3) || !valid(v,0,3)) return false;
    return modify([&](Shape& s){ assign(s.horizontal,h); assign(s.vertical,v); });
}
bool Ref::GetTextAlign(int* h,int* v) const {
    auto p = first(); if (!p) return false;
    put(h,p->horizontal); put(v,p->vertical);
    return true;
}
bool Ref::SetText(const wchar_t* text) {
    return modify([&](Shape& s){ s.text = text ? text : L""; });
}
wstring Ref::GetText() const {
    auto p = first();
    return p ? p->text : L"";
}
bool Ref::SetFont(const FontSpec& font,int color) {
    if (font.字体大小 < 1 || font.字体大小 > 4096) return false;
    return modify([&](Shape& s){ s.font = font; assign(s.color,color); });
}
bool Ref::SetFont(std::nullptr_t,int color) {
    return modify([&](Shape& s){ assign(s.color,color); });
}
bool Ref::SetFontProperty(const wchar_t* face,int size,int color,int bold,int italic,int underline,int strike) {
    if (!valid(size,1,4096)) return false;
    return modify([&](Shape& s){
        if (face) s.font.字体名称 = face;
        assign(s.font.字体大小,size); assign(s.color,color);
        assign(s.font.加粗,bold); assign(s.font.倾斜,italic);
        assign(s.font.下划线,underline); assign(s.font.删除线,strike);
    });
}
bool Ref::GetFont(wstring* face,int* size,int* color,bool* bold,bool* italic,bool* underline,bool* strike) const {
    auto p = first(); if (!p) return false;
    put(face,p->font.字体名称); put(size,p->font.字体大小); put(color,p->color);
    put(bold,p->font.加粗); put(italic,p->font.倾斜); put(underline,p->font.下划线); put(strike,p->font.删除线);
    return true;
}
bool Ref::SetAngle(int angle) { return modify([&](Shape& s){ assign(s.angle,angle); }); }
bool Ref::GetAngle(int* angle) const {
    auto p = first(); if (!p) return false;
    put(angle,p->angle);
    return true;
}
bool Ref::SetShadow(int direction,int color,int width) {
    if (!valid(direction,0,8) || !valid(width,0,10000)) return false;
    return modify([&](Shape& s){ assign(s.shadow,direction); assign(s.shadowColor,color); assign(s.shadowWidth,width); });
}
bool Ref::GetShadow(int* direction,int* color,int* width) const {
    auto p = first(); if (!p) return false;
    put(direction,p->shadow); put(color,p->shadowColor); put(width,p->shadowWidth);
    return true;
}
bool Ref::SetFillType(int style) {
    return valid(style,0,4) && modify([&](Shape& s){ assign(s.fill,style); });
}
bool Ref::SetFillBrushType(int brush) {
    return valid(brush,0,53) && modify([&](Shape& s){ assign(s.brush,brush); });
}
bool Ref::SetFillColor(int color,int bg) {
    return modify([&](Shape& s){ assign(s.foreground,color); assign(s.background,bg); });
}
struct ImageData {
    IStream* stream = nullptr;
    std::unique_ptr<Image> image;
    explicit ImageData(const Bytes& bytes) {
        if (bytes.empty() || bytes.size() > maxBytes) return;
        auto mem = GlobalAlloc(GMEM_MOVEABLE, bytes.size());
        if (!mem) return;
        void* p = GlobalLock(mem);
        if (!p) { GlobalFree(mem); return; }
        std::memcpy(p,bytes.data(),bytes.size());
        GlobalUnlock(mem);
        if (FAILED(CreateStreamOnHGlobal(mem, TRUE, &stream))) { GlobalFree(mem); return; }
        image.reset(Image::FromStream(stream));
        if (image && (image->GetLastStatus() != Ok || !image->GetWidth() || !image->GetHeight())) image.reset();
    }
    ~ImageData() { image.reset(); if (stream) stream->Release(); }
};
bool Ref::SetFillPic(int mode,const wchar_t* path) {
    if (!valid(mode,0,12)) return false;
    if (!path) return modify([&](Shape& s){ assign(s.layout,mode); });
    if (!*path) return SetFillPic(mode,Bytes{});
    FILE* fp = _wfopen(path,L"rb");
    if (!fp) return false;
    std::fseek(fp,0,SEEK_END);
    long n = std::ftell(fp);
    std::rewind(fp);
    if (n < 1 || (size_t)n > maxBytes) { std::fclose(fp); return false; }
    Bytes bytes((size_t)n);
    size_t count = std::fread(bytes.data(),1,bytes.size(),fp);
    std::fclose(fp);
    return count == bytes.size() && SetFillPic(mode,bytes);
}
bool Ref::SetFillPic(int mode,const Bytes& bytes) {
    if (!valid(mode,0,12) || (!bytes.empty() && !ImageData(bytes).image)) return false;
    return modify([&](Shape& s){ assign(s.layout,mode); s.picture = bytes; });
}
bool Ref::SetFillPic(int mode,const Indices& bytes) {
    if (std::any_of(bytes.begin(),bytes.end(),[](long long v){return v < 0 || v > 255;})) return false;
    return SetFillPic(mode,Bytes(bytes.begin(),bytes.end()));
}
bool Ref::GetFill(int* style,int* color,int* brush,int* bg,int* mode) const {
    auto p = first(); if (!p) return false;
    put(style,p->fill); put(color,p->foreground); put(brush,p->brush);
    put(bg,p->background); put(mode,p->layout);
    return true;
}
bool Ref::SetFigureType(int kind) {
    if (kind < 0 || kind > 110) return false;
    for (const auto& s : items()) if (!s->children.empty()) return false;
    return modify([&](Shape& s){ s.kind = kind; if (kind != 0) s.custom.clear(); });
}
int Ref::GetFigureType() const { auto p = first(); return p ? p->kind : -1; }

// 自定义轮廓用 YCP1 标记，后面是至少三个点，每个点两个 0..255 的相对坐标。
static bool validPath(const Bytes& data) {
    return data.size() >= 10 && data.size() <= 65536 && !(data.size() % 2)
        && std::memcmp(data.data(),"YCP1",4) == 0;
}
bool Ref::SetDrawData(const Bytes& data) {
    if (!validPath(data)) return false;
    for (const auto& s : items()) if (!s->children.empty()) return false;
    return modify([&](Shape& s){ s.kind = 0; s.custom = data; });
}
bool Ref::SetDrawData(const Indices& data) {
    if (std::any_of(data.begin(),data.end(),[](long long v){return v < 0 || v > 255;})) return false;
    return SetDrawData(Bytes(data.begin(), data.end()));
}
Bytes Ref::GetDrawData() const { auto p = first(); return p ? p->custom : Bytes{}; }

void Ref::Pick() {
    auto d = doc.lock(); if (!d) return;
    if (!first()) return;
    for (auto& p : d->shapes) p->selected = false;
    modify([](Shape& s){ s.selected = true; });
}
bool Ref::IsPicked() const { auto p = first(); return p && p->selected; }
void Ref::Lock() { modify([](Shape& s){ s.locked = true; }); }
void Ref::Unlock() { modify([](Shape& s){ s.locked = false; }); }
// 图形剪贴板只在同一 UI 线程内共享，复制时递归复制分组，不持有源文档。
static thread_local vector<Item> copied;
void Ref::Copy() const {
    auto source = items();
    if (source.empty()) return;
    copied.clear();
    for (const auto& p : source) copied.push_back(p->clone());
}
void Ref::Paste() {
    auto d = doc.lock();
    if (!d || copied.empty() || d->shapes.size() + copied.size() > maxItems) return;
    for (auto& p : d->shapes) p->selected = false;
    for (const auto& p : copied) {
        auto copy = p->clone();
        moveTo(*copy, copy->x + 10, copy->y + 10, copy->w,copy->h);
        copy->selected = true;
        d->shapes.push_back(copy);
    }
    changed();
}
void Ref::Delete() {
    auto d = doc.lock(); if (!d) return;
    auto targets = items();
    std::set<Item> selected(targets.begin(),targets.end());
    auto& shapes = d->shapes;
    shapes.erase(std::remove_if(shapes.begin(),shapes.end(),[&](const Item& p){
        return !p->locked && selected.count(p);
    }),shapes.end());
    changed();
}
void Ref::Cut() { if (first()) { Copy(); Delete(); } }
void Ref::ZOrder(int order) {
    auto d = doc.lock();
    if (!d || (order != 1 && order != 2)) return;
    auto targets = items();
    std::set<Item> selected(targets.begin(), targets.end());
    std::stable_partition(d->shapes.begin(),d->shapes.end(),[&](const Item& p){
        return (order == 2) == (selected.count(p) != 0);
    });
    changed();
}
void Ref::Align(int how) {
    auto ref = first(); if (!ref) return;
    modify([&](Shape& s){
        if (s.locked) return;
        double x = s.x, y = s.y, w = s.w, h = s.h;
        switch (how) {
            case 1: y = ref->y; break;
            case 2: y = ref->y+ref->h-h; break;
            case 3: x = ref->x; break;
            case 4: x = ref->x+ref->w-w; break;
            case 5: w = ref->w; break;
            case 6: h = ref->h; break;
            default: return;
        }
        moveTo(s,x,y,w,h);
    });
}
void Ref::Position(int how) {
    if (how < 1 || how > 8) return;
    modify([&](Shape& s){
        if (s.locked) return;
        int delta = how % 2 ? -1 : 1;
        moveTo(s,s.x + ((how == 3 || how == 4) ? delta : 0), s.y + (how <= 2 ? delta : 0),
            (std::max)(0.,s.w + (how >= 7 ? delta : 0)),
            (std::max)(0.,s.h + ((how == 5 || how == 6) ? delta : 0)));
    });
}
void Ref::Overturn(int mode) {
    modify([&](Shape& s){ if (mode == 1) s.flipX = !s.flipX; if (mode == 2) s.flipY = !s.flipY; });
}
void Ref::Jump() {
    auto p = first(); auto d = doc.lock();
    if (!p || !d || p->link.empty()) return;
    if (auto c = canvas(d->hwnd)) {
        for (size_t i = 0; i < c->docs.size(); ++i)
            if (c->docs[i]->name == p->link) { switchTo(*c,(int)i); break; }
    }
}
static int depth(const Shape& s) {
    int n = 0;
    for (auto& p : s.children) n = (std::max)(n,1 + depth(*p));
    return n;
}
void Ref::Group() {
    auto d = doc.lock(); if (!d) return;
    auto source = items(); if (source.size() < 2) return;
    std::set<Item> selected(source.begin(),source.end());
    auto group = std::make_shared<Shape>();
    group->kind = -1; group->selected = true;
    double left = INFINITY, top = INFINITY, right = -INFINITY, bottom = -INFINITY;
    for (const auto& p : d->shapes) if (selected.count(p)) {
        if (p->locked || depth(*p) >= maxDepth) return;
        left = (std::min)(left,p->x); top = (std::min)(top,p->y);
        right = (std::max)(right,p->x+p->w); bottom = (std::max)(bottom,p->y+p->h);
        group->children.push_back(p);
    }
    if (group->children.size() != source.size()) return;
    group->x = left; group->y = top; group->w = right-left; group->h = bottom-top;
    Delete();
    d->shapes.push_back(group);
    refs = {group};
    changed();
}
void Ref::UnGroup() {
    auto d = doc.lock(); if (!d) return;
    auto source = items();
    std::set<Item> selected(source.begin(),source.end());
    vector<Item> flat;
    refs.clear();
    for (auto& p : d->shapes) {
        if (selected.count(p) && !p->locked && !p->children.empty()) {
            for (auto& child : p->children) {
                // 分解后每个子图形独立绘制，将父图形的变换保留在子图形上。
                if (p->flipX || p->flipY || p->angle) {
                    double cx = p->x + p->w / 2, cy = p->y + p->h / 2;
                    double dx = (child->x + child->w / 2 - cx) * (p->flipX ? -1 : 1);
                    double dy = (child->y + child->h / 2 - cy) * (p->flipY ? -1 : 1);
                    double a = p->angle * 3.141592653589793 / 1800.;
                    moveTo(*child, cx + dx*std::cos(a) - dy*std::sin(a) - child->w/2,
                           cy + dx*std::sin(a) + dy*std::cos(a) - child->h/2, child->w, child->h);
                    int turn = child->angle % 3600;
                    child->angle = (p->angle % 3600 + (p->flipX == p->flipY ? turn : -turn)) % 3600;
                    child->flipX ^= p->flipX;
                    child->flipY ^= p->flipY;
                }
                child->selected = true;
                flat.push_back(child);
                refs.push_back(child);
            }
        } else {
            flat.push_back(p);
            if (selected.count(p)) refs.push_back(p);
        }
    }
    d->shapes.swap(flat);
    changed();
}

// 文档字节集使用独立的版本标记。读完并通过全部检查后才替换窗口内容。
struct Writer {
    Bytes b;
    template<class T> void number(T n) {
        auto p = reinterpret_cast<const unsigned char*>(&n);
        b.insert(b.end(),p,p+sizeof(T));
    }
    void bytes(const Bytes& data) {
        number((uint32_t)data.size());
        b.insert(b.end(),data.begin(),data.end());
    }
    void text(const wstring& s) {
        number((uint32_t)s.size());
        auto p = reinterpret_cast<const unsigned char*>(s.data());
        b.insert(b.end(),p,p+s.size()*sizeof(wchar_t));
    }
    void shape(const Shape& s) {
        for (auto v : {s.x,s.y,s.w,s.h}) number(v);
        for (auto n : {s.kind,s.line,s.stroke,s.penWidth,s.horizontal,s.vertical,s.color,s.angle,
                       s.shadow,s.shadowColor,s.shadowWidth,s.fill,s.brush,s.foreground,s.background,s.layout,
                       s.font.角度,s.font.字体大小}) number(n);
        number((int)s.selected | s.locked<<1 | s.flipX<<2 | s.flipY<<3 | s.font.加粗<<4 |
               s.font.倾斜<<5 | s.font.下划线<<6 | s.font.删除线<<7);
        text(s.font.字体名称); text(s.text); text(s.link); bytes(s.custom); bytes(s.picture);
        number((int)s.children.size());
        for (auto& ch : s.children) shape(*ch);
    }
};
struct Reader {
    const Bytes& b;
    size_t offset = 0;
    int remaining = maxItems;
    bool ok = true;
    template<class T> T number() {
        T n = {};
        if (sizeof(T) > b.size()-offset) { ok = false; return n; }
        std::memcpy(&n,b.data()+offset,sizeof(T));
        offset += sizeof(T);
        return n;
    }
    int integer() { return number<int>(); }
    int count() {
        int n = integer();
        if (n < 0 || n > remaining) { ok = false; return 0; }
        remaining -= n;
        return n;
    }
    Bytes bytes() {
        size_t len = number<uint32_t>();
        if (len > b.size()-offset) { ok = false; return {}; }
        offset += len;
        return Bytes(b.begin()+offset-len,b.begin()+offset);
    }
    wstring text() {
        size_t n = number<uint32_t>();
        if (n > (b.size()-offset)/sizeof(wchar_t)) { ok = false; return {}; }
        wstring s(n,L'\0');
        if (n) std::memcpy(&s[0],b.data()+offset,n*sizeof(wchar_t));
        offset += n*sizeof(wchar_t);
        return s;
    }
    Item shape(int level = 0) {
        if (level > maxDepth) { ok = false; return {}; }
        auto p = std::make_shared<Shape>();
        auto& s = *p;
        for (auto v : {&s.x,&s.y,&s.w,&s.h}) {
            *v = number<double>();
            if (!std::isfinite(*v) || std::abs(*v) > coordLimit) ok = false;
        }
        for (auto v : {&s.kind,&s.line,&s.stroke,&s.penWidth,&s.horizontal,&s.vertical,&s.color,&s.angle,
                       &s.shadow,&s.shadowColor,&s.shadowWidth,&s.fill,&s.brush,&s.foreground,&s.background,&s.layout,
                       &s.font.角度,&s.font.字体大小}) *v = integer();
        if (s.w < 0 || s.h < 0 || s.kind < -1 || s.kind > 110 || s.line < 0 || s.line > 6 ||
            s.shadow < 0 || s.shadow > 8 || s.brush < 0 || s.brush > 53 || s.layout < 0 || s.layout > 12 ||
            s.fill < 0 || s.fill > 4 || s.penWidth < 0 || s.penWidth > 10000 || s.shadowWidth < 0 ||
            s.shadowWidth > 10000 || s.font.字体大小 < 1 || s.font.字体大小 > 4096) ok = false;
        int f = integer();
        s.selected = f&1; s.locked = f&2; s.flipX = f&4; s.flipY = f&8;
        s.font.加粗 = f&16; s.font.倾斜 = f&32; s.font.下划线 = f&64; s.font.删除线 = f&128;
        s.font.字体名称 = text(); s.text = text(); s.link = text();
        s.custom = bytes(); s.picture = bytes();
        if (!s.custom.empty() && !validPath(s.custom)) ok = false;
        int n = count();
        if ((s.kind == -1) != (n > 0)) ok = false;
        for (int i=0; ok && i<n; ++i) s.children.push_back(shape(level+1));
        return p;
    }
};
Bytes save(HWND h) {
    auto c = canvas(h); if (!c) return {};
    Writer w;
    w.number(0x31464359); // YCF1
    w.number(c->index);
    w.number((int)c->docs.size());
    for (const auto& d : c->docs) {
        w.text(d->name);
        w.number((int)d->shapes.size());
        for (auto& p : d->shapes) {
            w.shape(*p);
            if (w.b.size() > maxBytes) return {};
        }
    }
    return std::move(w.b);
}
bool load(HWND h,const Bytes& bytes) {
    auto c = canvas(h);
    if (!c || bytes.size() > maxBytes) return false;
    Reader r{bytes};
    if (r.integer() != 0x31464359) return false;
    int index = r.integer(), n = r.count();
    if (n == 0 ? index != -1 : (index < 0 || index >= n)) return false;
    vector<Doc> docs;
    for (int i=0; r.ok && i<n; ++i) {
        auto d = std::make_shared<Document>(h,r.text());
        int count = r.count();
        for (int j=0; r.ok && j<count; ++j) d->shapes.push_back(r.shape());
        docs.push_back(d);
    }
    if (!r.ok || r.offset != bytes.size()) return false;
    c->docs.swap(docs);
    switchTo(*c,index);
    return true;
}

static Color rgb(int n) { return Color(255,GetRValue(n),GetGValue(n),GetBValue(n)); }
// 路径以 0..100 为坐标，绘制与鼠标命中共用同一轮廓。
static void outline(const Shape& s,GraphicsPath& path) {
    auto poly = [&](std::initializer_list<PointF> pts) {
        path.AddPolygon(pts.begin(),(int)pts.size());
    };
    auto lines = [&](std::initializer_list<PointF> pts) {
        path.AddLines(pts.begin(),(int)pts.size());
        path.StartFigure();
    };
    auto star = [&](int tips, float inner, float start = -1.57079633f) {
        vector<PointF> points;
        const int n = tips * (inner ? 2 : 1);
        for (int i=0; i<n; ++i) {
            float a = start + i*6.28318531f/n, r = inner && i%2 ? inner : 50;
            points.emplace_back(50+r*std::cos(a),50+r*std::sin(a));
        }
        path.AddPolygon(points.data(),n);
    };
    auto roundRect = [&](int d) {
        path.AddArc(0,0,d,d,180,90); path.AddArc(100-d,0,d,d,270,90);
        path.AddArc(100-d,100-d,d,d,0,90); path.AddArc(0,100-d,d,d,90,90);
        path.CloseFigure();
    };
    auto arrow = [&](float x,float y,float dx,float dy) {
        lines({{x-9*dx-6*dy,y-9*dy+6*dx},{x,y},{x-9*dx+6*dy,y-9*dy-6*dx}});
    };
    const int k = s.kind;
    switch (k) {
    case 0: {
        if (!validPath(s.custom)) break;
        vector<PointF> pts;
        for (size_t i=4; i<s.custom.size(); i+=2)
            pts.emplace_back(s.custom[i]*100.f/255,s.custom[i+1]*100.f/255);
        path.AddPolygon(pts.data(),(int)pts.size());
        break;
    }
    case 1: case 3: case 29: path.AddRectangle(Rect(0,0,100,100)); break;
    case 2: path.AddBezier(0,90,30,-160,70,260,100,10); break;
    case 4: case 32: poly({{20,0},{100,0},{80,100},{0,100}}); break;
    case 5: poly({{20,0},{80,0},{100,100},{0,100}}); break;
    case 6: case 31: case 48:
        poly({{50,0},{100,50},{50,100},{0,50}});
        if (k==48) lines({{0,50},{100,50}});
        break;
    case 7: case 30: roundRect(22); break;
    case 8: poly({{25,0},{75,0},{100,25},{100,75},{75,100},{25,100},{0,75},{0,25}}); break;
    case 9: case 49: poly({{50,0},{100,100},{0,100}}); break;
    case 10: poly({{0,0},{100,100},{0,100}}); break;
    case 11: case 41: path.AddEllipse(0,0,100,100); break;
    case 12: case 38: poly({{20,0},{80,0},{100,50},{80,100},{20,100},{0,50}}); break;
    case 13: poly({{35,0},{65,0},{65,35},{100,35},{100,65},{65,65},{65,100},{35,100},{35,65},{0,65},{0,35},{35,35}}); break;
    case 14: star(5,0); break;
    case 15: case 54: case 55: {
        path.AddArc(0,0,100,26,180,180);
        path.AddArc(0,74,100,26,0,180); path.CloseFigure();
        path.AddArc(0,0,100,26,0,180); path.StartFigure();
        if (k==55) { Matrix rot; rot.RotateAt(90,PointF(50,50)); path.Transform(&rot); }
        break;
    }
    case 16: path.AddLine(50,0,100,86); path.AddArc(0,72,100,28,0,180); path.CloseFigure();
        path.AddArc(0,72,100,28,180,180); break;
    case 17: poly({{0,20},{20,0},{100,0},{100,80},{80,100},{0,100}});
        lines({{0,20},{80,20},{80,100}}); lines({{80,20},{100,0}}); break;
    case 18: poly({{0,100},{22,20},{40,0},{78,0},{100,76},{80,100}});
        lines({{22,20},{63,20},{78,0}}); lines({{63,20},{80,100}}); break;
    case 19: poly({{0,0},{100,0},{100,75},{75,100},{0,100}});
        lines({{75,100},{75,75},{100,75}}); break;
    case 20: path.AddEllipse(0,0,100,100); path.AddEllipse(25,26,11,15); path.AddEllipse(64,26,11,15);
        path.AddArc(20,30,60,50,20,140); break;
    case 21: case 22: path.AddEllipse(0,0,100,100); path.AddEllipse(10,10,80,80);
        if (k==22) poly({{16,24},{24,16},{84,76},{76,84}});
        break;
    case 23: poly({{55,0},{18,58},{46,58},{31,100},{85,37},{56,37},{76,0}}); break;
    case 24: case 43: poly({{0,20},{20,0},{100,0},{100,100},{0,100}}); break;
    case 25: path.AddArc(0,0,100,100,180,210); break;
    case 26: path.AddPie(0,0,100,100,-90,275); break;
    case 27: path.AddArc(0,0,100,100,-65,265); path.CloseFigure(); break;
    case 28: lines({{0,15},{0,85}}); lines({{100,15},{100,85}}); lines({{0,50},{100,50}});
        arrow(0,50,-1,0); arrow(100,50,1,0); break;
    case 33: case 34: path.AddRectangle(Rect(0,0,100,100)); lines({{12,0},{12,100}});
        if (k==33) lines({{88,0},{88,100}}); else lines({{0,15},{100,15}});
        break;
    case 35: case 36:
        if (k==36) { lines({{10,12},{10,6},{94,6},{94,78}}); lines({{20,6},{20,0},{100,0},{100,70}}); }
        path.AddLines(std::array<Point,3>{Point(0,12),Point(89,12),Point(89,85)}.data(),3);
        path.AddBezier(89,85,60,55,30,120,0,87); path.CloseFigure(); break;
    case 37: roundRect(85); break;
    case 39: poly({{0,25},{100,0},{100,100},{0,100}}); break;
    case 40: poly({{0,0},{100,0},{80,100},{20,100}}); break;
    case 42: poly({{0,0},{100,0},{100,72},{50,100},{0,72}}); break;
    case 44: path.AddBezier(0,14,35,46,65,-18,100,14); path.AddLine(100,14,100,86);
        path.AddBezier(100,86,65,54,35,118,0,86); path.CloseFigure(); break;
    case 45: case 46: path.AddEllipse(0,0,100,100);
        if (k==45) { lines({{15,15},{85,85}}); lines({{85,15},{15,85}}); }
        else { lines({{0,50},{100,50}}); lines({{50,0},{50,100}}); }
        break;
    case 47: poly({{0,0},{100,0},{0,100},{100,100}}); break;
    case 50: poly({{0,0},{100,0},{50,100}}); break;
    case 51: path.AddArc(0,0,35,100,90,180); path.AddLine(18,0,100,0);
        path.AddArc(82,0,36,100,270,-180); path.CloseFigure(); break;
    case 52: path.AddLine(0,0,50,0); path.AddArc(0,0,100,100,270,180); path.AddLine(50,100,0,100); path.CloseFigure(); break;
    case 53: path.AddEllipse(0,0,94,100); lines({{47,100},{100,100}}); break;
    case 56: path.AddLine(0,50,23,0); path.AddArc(58,0,42,100,270,180); path.AddLine(78,100,23,100); path.CloseFigure(); break;
    case 57: case 58:
        if (k==58) { path.AddArc(0,0,20,20,180,90); path.AddArc(80,0,20,20,270,90); path.AddArc(80,55,20,20,0,90); }
        else { path.AddLine(0,0,100,0); path.AddLine(100,0,100,75); }
        path.AddLine(50,75,20,100); path.AddLine(20,100,30,75);
        if (k==58) path.AddArc(0,55,20,20,90,90); else path.AddLine(30,75,0,75);
        path.CloseFigure(); break;
    case 59: star(12,31); break;
    case 60: star(18,35,0); break;
    case 61: star(4,12); break;
    case 62: star(5,20); break;
    case 63: star(8,25); break;
    case 64: case 65: case 66: case 67: case 68: case 69: {
        if (k>=68) poly({{0,50},{25,0},{25,30},{75,30},{75,0},{100,50},{75,100},{75,70},{25,70},{25,100}});
        else poly({{0,30},{60,30},{60,0},{100,50},{60,100},{60,70},{0,70}});
        int degrees[] = {180,0,-90,90,0,90};
        Matrix rot; rot.RotateAt((float)degrees[k-64],PointF(50,50)); path.Transform(&rot);
        break;
    }
    case 70: case 71:
        poly({{0,50},{20,30},{20,40},{40,40},{40,20},{30,20},{50,0},{70,20},{60,20},{60,40},
              {80,40},{80,30},{100,50},{80,70},{80,60},{60,60},{60,80},{70,80},{50,100},{30,80},
              {40,80},{40,60},{20,60},{20,70}});
        if (k==71) {
            path.Reset();
            poly({{0,40},{20,10},{20,25},{80,25},{80,10},{100,40},{80,70},{80,55},{60,55},
                  {60,80},{70,80},{50,100},{30,80},{40,80},{40,55},{20,55},{20,70}});
        }
        break;
    case 72:
        path.AddArc(0,30,40,40,90,180);
        path.AddLine(20,30,60,30); path.AddLine(60,30,60,0); path.AddLine(60,0,100,50);
        path.AddLine(100,50,60,100); path.AddLine(60,100,60,70); path.CloseFigure(); break;
    case 73: poly({{0,65},{50,65},{50,30},{33,30},{66,0},{100,30},{83,30},{83,100},{0,100}}); break;
    case 74: path.AddRectangle(Rect(0,30,4,40)); path.AddRectangle(Rect(8,30,9,40));
        poly({{22,30},{60,30},{60,0},{100,50},{60,100},{60,70},{22,70}}); break;
    case 75: poly({{0,30},{60,30},{60,0},{100,50},{60,100},{60,70},{0,70},{20,50}}); break;
    case 76: poly({{0,0},{63,0},{100,50},{63,100},{0,100}}); break;
    case 77: poly({{0,0},{65,0},{100,50},{65,100},{0,100},{35,50}}); break;
    case 78: lines({{0,0},{100,100}}); break;
    case 79: case 81: case 82: case 83:
        lines({{0,50},{100,50}});
        if (k==81 || k==83) arrow(0,50,-1,0);
        if (k==82 || k==83) arrow(100,50,1,0);
        break;
    case 80: case 84: case 85: case 86:
        lines({{50,0},{50,100}});
        if (k==84 || k==86) arrow(50,0,0,-1);
        if (k==85 || k==86) arrow(50,100,0,1);
        break;
    default: { // 87..110，直角线、环线和折线的四个方向
        int variant = (k-87)%4;
        if (k<95) {
            lines({{100,100},{100,0},{0,0}});
            if (k>=91) arrow(0,0,-1,0);
        } else if (k<103) {
            lines({{0,100},{100,100},{100,0},{0,0}}); arrow(0,0,-1,0);
        } else {
            lines({{100,100},{50,100},{50,0},{0,0}}); arrow(0,0,-1,0);
        }
        Matrix m;
        m.Translate(50,50);
        m.Scale(variant&2 ? -1.f : 1.f, variant&1 ? -1.f : 1.f);
        if ((k>=99 && k<103) || k>=107) { m.Rotate(90); m.Scale(1,-1); }
        m.Translate(-50,-50);
        path.Transform(&m);
        break;
    }
    }
    Matrix size;
    size.Scale((REAL)(s.w/100.),(REAL)(s.h/100.));
    path.Transform(&size);
}
static bool openPath(int k) { return k==2 || k==25 || k==28 || k>=78; }

static void fillImage(Graphics& g,const Shape& s,GraphicsPath& path) {
    ImageData source(s.picture);
    auto image = source.image.get();
    if (!image) return;
    REAL iw = (REAL)image->GetWidth(), ih = (REAL)image->GetHeight();
    REAL w = (REAL)s.w, h = (REAL)s.h;
    auto before = g.Save();
    g.SetClip(&path,CombineModeIntersect);
    if (s.layout == 10 || s.layout == 11) {
        TextureBrush tile(image, WrapModeTile);
        if (s.layout == 11) {
            REAL scale = (std::min)(w/iw,h/ih);
            tile.ScaleTransform(scale,scale);
        }
        g.FillPath(&tile,&path);
    } else {
        REAL x = 0, y = 0;
        if (s.layout == 12) {
            REAL scale = (std::min)(w/iw,h/ih);
            iw *= scale; ih *= scale;
            x = (w-iw)/2; y = (h-ih)/2;
        } else if (s.layout > 0) {
            x = (w-iw)*((s.layout-1)%3)/2;
            y = (h-ih)*((s.layout-1)/3)/2;
        } else { iw = w; ih = h; }
        g.DrawImage(image,RectF(x,y,iw,ih));
    }
    g.Restore(before);
}
static void draw(Graphics& g,const Shape& s,float pixelsPerPoint,bool showSelection) {
    auto before = g.Save();
    const REAL w = (REAL)s.w, h = (REAL)s.h;
    g.TranslateTransform((REAL)s.x+w/2,(REAL)s.y+h/2);
    g.RotateTransform(s.angle/10.f);
    g.ScaleTransform(s.flipX ? -1.f : 1.f,s.flipY ? -1.f : 1.f);
    g.TranslateTransform(-w/2,-h/2);
    if (!s.children.empty()) {
        auto sub = g.Save();
        g.TranslateTransform(-(REAL)s.x,-(REAL)s.y);
        for (const auto& child : s.children) draw(g,*child,pixelsPerPoint,false);
        g.Restore(sub);
    } else {
        GraphicsPath path;
        outline(s,path);
        bool open = openPath(s.kind);
        if (s.shadow) {
            constexpr int dx[] = {0,-1,0,1,1,1,0,-1,-1};
            constexpr int dy[] = {0,-1,-1,-1,0,1,1,1,0};
            auto orig = g.Save();
            g.TranslateTransform((REAL)(s.shadowWidth*dx[s.shadow]),(REAL)(s.shadowWidth*dy[s.shadow]));
            SolidBrush shade(rgb(s.shadowColor));
            if (!open) g.FillPath(&shade,&path);
            else { Pen pen(&shade,(std::max)(1.f,s.penWidth*pixelsPerPoint)); g.DrawPath(&pen,&path); }
            g.Restore(orig);
        }
        if (!open && s.fill != 4) {
            if (s.fill == 2) {
                constexpr int styles[] = {2,4,5,3,0,1,6,7,8,9,10,11,12,13,14,15,16,17,
                    18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,
                    40,41,42,43,44,45,46,47,48,4,49,50,51,52};
                HatchBrush brush((HatchStyle)styles[s.brush],rgb(s.foreground),rgb(s.background));
                g.FillPath(&brush,&path);
            } else if (s.fill==3 && !s.picture.empty()) fillImage(g,s,path);
            else {
                SolidBrush brush(rgb(s.foreground));
                g.FillPath(&brush,&path);
            }
        }
        if (s.line) {
            Pen pen(rgb(s.stroke),s.penWidth ? s.penWidth*pixelsPerPoint : 1.f);
            if (s.line==1) { pen.SetLineCap(LineCapRound,LineCapRound,DashCapRound); pen.SetLineJoin(LineJoinRound); }
            if (s.line==2) pen.SetLineCap(LineCapSquare,LineCapSquare,DashCapFlat);
            if (s.line>=3) pen.SetDashStyle((DashStyle)(s.line-2));
            g.DrawPath(&pen,&path);
        }
    }
    if (!s.text.empty() && w>0 && h>0) {
        const auto& f = s.font;
        const int style = (f.加粗?FontStyleBold:0) | (f.倾斜?FontStyleItalic:0) |
            (f.下划线?FontStyleUnderline:0) | (f.删除线?FontStyleStrikeout:0);
        auto font = std::make_unique<Font>(f.字体名称.c_str(), f.字体大小*pixelsPerPoint,style,UnitPixel);
        if (font->GetLastStatus()!=Ok)
            font = std::make_unique<Font>(L"Microsoft YaHei UI",f.字体大小*pixelsPerPoint,style,UnitPixel);
        auto align = [](int i){ return i==1 ? StringAlignmentNear : i==3 ? StringAlignmentFar : StringAlignmentCenter; };
        StringFormat fmt;
        fmt.SetAlignment(align(s.horizontal)); fmt.SetLineAlignment(align(s.vertical));
        SolidBrush brush(rgb(s.color));
        auto textState = g.Save();
        if (f.角度) {
            g.TranslateTransform(w/2,h/2);
            g.RotateTransform(f.角度/10.f);
            g.TranslateTransform(-w/2,-h/2);
        }
        g.DrawString(s.text.c_str(),(int)s.text.size(),font.get(),RectF(0,0,w,h),&fmt,&brush);
        g.Restore(textState);
    }
    if (s.selected && showSelection) {
        Pen edge(rgb(s.locked ? 0x787878 : 0xd07012),1);
        edge.SetDashStyle(DashStyleDash);
        g.DrawRectangle(&edge,RectF(-2,-2,w+4,h+4));
    }
    g.Restore(before);
}

static void paint(Canvas& c,HDC dc) {
    RECT rect = {};
    GetClientRect(c.hwnd,&rect);
    if (!dc || rect.right<=0 || rect.bottom<=0) return;
    HDC buffer = CreateCompatibleDC(dc);
    HBITMAP bmp = CreateCompatibleBitmap(dc,rect.right,rect.bottom);
    if (!buffer || !bmp) { if (buffer) DeleteDC(buffer); if (bmp) DeleteObject(bmp); return; }
    auto original = SelectObject(buffer,bmp);
    {
        Graphics g(buffer);
        g.SetSmoothingMode(SmoothingModeAntiAlias);
        g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
        g.Clear(rgb(c.bg < 0 ? GetSysColor(COLOR_WINDOW) : c.bg));
        if (auto d = c.current()) {
            g.TranslateTransform((REAL)-d->sx,(REAL)-d->sy);
            g.ScaleTransform((REAL)c.scale(),(REAL)c.scale());
            float factor = (float)(dpi(c.hwnd)/72.);
            for (const auto& p : d->shapes) draw(g,*p,factor,true);
        }
    }
    if (c.border==5) FrameRect(buffer,&rect,GetSysColorBrush(COLOR_WINDOWFRAME));
    else if (c.border) {
        UINT borders[] = {0,EDGE_SUNKEN,EDGE_RAISED,BDR_SUNKENOUTER,EDGE_ETCHED};
        DrawEdge(buffer,&rect,borders[c.border],BF_RECT);
    }
    BitBlt(dc,0,0,rect.right,rect.bottom,buffer,0,0,SRCCOPY);
    SelectObject(buffer,original);
    DeleteObject(bmp);
    DeleteDC(buffer);
}
static int hit(Canvas& c,int x,int y) {
    auto d = c.current(); if (!d) return -1;
    double px = (x+d->sx)/c.scale(), py = (y+d->sy)/c.scale();
    for (int i=(int)d->shapes.size()-1; i>=0; --i) {
        auto& s = *d->shapes[i];
        double a = s.angle*3.141592653589793/1800.;
        double dx = px-s.x-s.w/2, dy = py-s.y-s.h/2;
        REAL u = (REAL)((dx*std::cos(a)+dy*std::sin(a))*(s.flipX?-1:1)+s.w/2);
        REAL v = (REAL)((dy*std::cos(a)-dx*std::sin(a))*(s.flipY?-1:1)+s.h/2);
        if (u < -5 || v < -5 || u > s.w+5 || v > s.h+5) continue;
        if (s.kind==-1 || s.kind==1) return i;
        GraphicsPath path;
        outline(s,path);
        if (!openPath(s.kind) && path.IsVisible(u,v)) return i;
        Pen stroke(Color(255,0,0,0),(std::max)(5.f,(REAL)s.penWidth));
        if (path.IsOutlineVisible(u,v,&stroke)) return i;
    }
    return -1;
}

static void notify(HWND h,int event,int index) {
    if (index<0) return;
    NMITEMACTIVATE n = {};
    n.hdr.hwndFrom = h;
    n.hdr.idFrom = GetDlgCtrlID(h);
    n.hdr.code = firstNotify + event;
    n.iItem = index;
    SendMessageW(GetParent(h),WM_NOTIFY,n.hdr.idFrom,(LPARAM)&n);
}
static void finishEdit(Canvas& c,bool commit) {
    HWND editor = c.editor;
    if (!editor) return;
    c.editor = nullptr;
    if (auto p = c.editing.lock(); p && commit) {
        wstring text(GetWindowTextLengthW(editor)+1,L'\0');
        text.resize(GetWindowTextW(editor,text.data(),(int)text.size()));
        p->text = std::move(text);
    }
    c.editing.reset();
    DestroyWindow(editor);
    dirty(c.hwnd);
}
static LRESULT CALLBACK editProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR) {
    if (msg == WM_KEYDOWN && (w == VK_ESCAPE || w == VK_RETURN)) {
        if (auto c = canvas(GetParent(h))) finishEdit(*c,w==VK_RETURN);
        return 0;
    }
    if (msg == WM_NCDESTROY) RemoveWindowSubclass(h,editProc,1);
    return DefSubclassProc(h,msg,w,l);
}
static void startEdit(Canvas& c,int i) {
    auto d = c.current();
    if (!d || i < 0 || !c.edit) return;
    auto p = d->shapes[i];
    if (p->locked) return;
    finishEdit(c,true);
    c.editing = p;
    c.editor = CreateWindowExW(WS_EX_CLIENTEDGE,L"EDIT",p->text.c_str(),WS_CHILD|WS_VISIBLE|ES_AUTOHSCROLL,
        (int)(p->x*c.scale()) - d->sx,(int)(p->y*c.scale()) - d->sy,
        (std::max)(48,(int)(p->w*c.scale())),(std::max)(24,(int)(p->h*c.scale())),
        c.hwnd,nullptr,GetModuleHandleW(nullptr),nullptr);
    if (c.editor) {
        SetWindowSubclass(c.editor,editProc,1,0);
        SendMessageW(c.editor,EM_SETSEL,0,-1);
        SetFocus(c.editor);
    }
}

static void popup(Canvas& c,POINT pt) {
    HWND h = c.hwnd;
    if (pt.x == -1 && pt.y == -1) { pt = {20,20}; ClientToScreen(h,&pt); }
    POINT local = pt; ScreenToClient(h,&local);
    int index = hit(c,local.x,local.y);
    if (index>=0 && !select(h,index).IsPicked()) select(h,index).Pick();
    auto ids = indices(h,true);
    auto ref = select(h,ids);
    HMENU menu = CreatePopupMenu();
    if (!menu) return;
    UINT flags = MF_STRING | (ids.empty() ? MF_GRAYED : 0);
    AppendMenuW(menu,flags,1,L"复制");
    AppendMenuW(menu,flags,2,L"剪切");
    AppendMenuW(menu,MF_STRING | (copied.empty()?MF_GRAYED:0),3,L"粘贴");
    AppendMenuW(menu,flags,4,L"删除");
    AppendMenuW(menu,MF_SEPARATOR,0,nullptr);
    AppendMenuW(menu,flags,5,L"置顶");
    AppendMenuW(menu,flags,6,L"置底");
    AppendMenuW(menu,flags,7,L"锁定");
    AppendMenuW(menu,flags,8,L"取消锁定");
    AppendMenuW(menu,ids.size()<2 ? MF_GRAYED : MF_STRING,9,L"组合");
    AppendMenuW(menu,flags,10,L"分解");
    auto d = c.current();
    if (d && ids.size()==1 && c.docs.size()>1) {
        HMENU links = CreatePopupMenu();
        AppendMenuW(links,MF_STRING,100,L"取消链接");
        for (size_t i=0;i<c.docs.size() && i<60000;++i)
            if (c.docs[i]!=d) AppendMenuW(links,MF_STRING,101+i,c.docs[i]->name.c_str());
        AppendMenuW(menu,MF_POPUP,(UINT_PTR)links,L"链接到文档");
        AppendMenuW(menu,flags,11,L"跳转");
    }
    int cmd = TrackPopupMenu(menu,TPM_RETURNCMD|TPM_RIGHTBUTTON,pt.x,pt.y,0,h,nullptr);
    DestroyMenu(menu);
    if (canvas(h)!=&c || d!=c.current()) return;
    switch (cmd) {
        case 1: ref.Copy(); break;
        case 2: ref.Cut(); break;
        case 3: ref.Paste(); break;
        case 4: ref.Delete(); break;
        case 5: ref.ZOrder(1); break;
        case 6: ref.ZOrder(2); break;
        case 7: ref.Lock(); break;
        case 8: ref.Unlock(); break;
        case 9: ref.Group(); break;
        case 10: ref.UnGroup(); break;
        case 11: ref.Jump(); break;
        default:
            if (cmd >= 100 && d && !ids.empty() && ids.front() < (int)d->shapes.size() && cmd-101 < (int)c.docs.size())
                d->shapes[ids.front()]->link = cmd==100 ? L"" : c.docs[cmd-101]->name;
    }
}
static int hoverIndex(Canvas& c) {
    auto doc = c.current(); auto hovered = c.hover.lock();
    if (!doc || !hovered) return -1;
    auto pos = std::find(doc->shapes.begin(),doc->shapes.end(),hovered);
    return pos==doc->shapes.end() ? -1 : (int)(pos-doc->shapes.begin());
}
static LRESULT CALLBACK wndProc(HWND h,UINT msg,WPARAM w,LPARAM l) {
    if (msg==WM_NCCREATE) {
        auto ptr = std::make_unique<Canvas>(h);
        if (!SetPropW(h,className,ptr.get())) return FALSE;
        ptr.release();
        return TRUE;
    }
    auto c = canvas(h);
    if (!c) return DefWindowProcW(h,msg,w,l);
    switch(msg) {
    case WM_NCDESTROY:
        RemovePropW(h,className);
        delete c;
        return DefWindowProcW(h,msg,w,l);
    case WM_APP+1: set(h,(int)w,(int)l); return 0;
    case WM_APP+2: return get(h,(int)w);
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: {
        PAINTSTRUCT ps = {};
        auto dc = BeginPaint(h,&ps);
        paint(*c,dc);
        EndPaint(h,&ps);
        return 0;
    }
    case WM_PRINTCLIENT: paint(*c,(HDC)w); return 0;
    case WM_SIZE: if (c->scroll) scrollbars(*c); return 0;
    case WM_HSCROLL: case WM_VSCROLL: case WM_MOUSEWHEEL: {
        auto d = c->current(); if (!d || !c->scroll) break;
        int bar = msg==WM_HSCROLL ? SB_HORZ : SB_VERT;
        SCROLLINFO si = {}; si.cbSize = sizeof(si); si.fMask = SIF_ALL;
        GetScrollInfo(h,bar,&si);
        if (msg==WM_MOUSEWHEEL) si.nPos -= GET_WHEEL_DELTA_WPARAM(w)*48/WHEEL_DELTA;
        else switch (LOWORD(w)) {
            case SB_LINEUP: si.nPos-=16; break;
            case SB_LINEDOWN: si.nPos+=16; break;
            case SB_PAGEUP: si.nPos-=(int)si.nPage; break;
            case SB_PAGEDOWN: si.nPos+=(int)si.nPage; break;
            case SB_THUMBTRACK: case SB_THUMBPOSITION: si.nPos=si.nTrackPos; break;
            case SB_TOP: si.nPos=si.nMin; break;
            case SB_BOTTOM: si.nPos=si.nMax; break;
        }
        si.fMask = SIF_POS;
        (bar==SB_HORZ ? d->sx : d->sy) = SetScrollInfo(h,bar,&si,TRUE);
        InvalidateRect(h,nullptr,FALSE);
        return 0;
    }
    case WM_MOUSEMOVE: {
        TRACKMOUSEEVENT t = {sizeof(t),TME_LEAVE,h,0};
        TrackMouseEvent(&t);
        POINT pt = {GET_X_LPARAM(l),GET_Y_LPARAM(l)};
        if (GetCapture()==h && !c->dragging.expired()) {
            if (auto d = c->current()) for (auto& s : d->shapes) if (s->selected && !s->locked)
                moveTo(*s,s->x+(pt.x-c->anchor.x)/c->scale(),s->y+(pt.y-c->anchor.y)/c->scale(),s->w,s->h);
            c->anchor = pt;
            dirty(h);
        }
        int previous = hoverIndex(*c);
        int next = hit(*c,pt.x,pt.y);
        if (next!=previous) {
            c->hover.reset();
            notify(h,2,previous);
            if (canvas(h)!=c) return 0;
            next = hit(*c,pt.x,pt.y);
            if (next>=0) {
                c->hover = c->current()->shapes[next];
                notify(h,1,next);
            }
        }
        if (canvas(h)==c) notify(h,0,hoverIndex(*c));
        return 0;
    }
    case WM_MOUSELEAVE: {
        int previous = hoverIndex(*c);
        c->hover.reset();
        notify(h,2,previous);
        return 0;
    }
    case WM_LBUTTONDOWN: {
        SetFocus(h);
        if (canvas(h)!=c) return 0;
        auto d = c->current(); if (!d) return 0;
        POINT pt = {GET_X_LPARAM(l),GET_Y_LPARAM(l)};
        int index = hit(*c,pt.x,pt.y);
        if (!(w&MK_CONTROL) && (index<0 || !d->shapes[index]->selected))
            for (auto& p : d->shapes) p->selected = false;
        if (index>=0) {
            auto& p = d->shapes[index];
            p->selected = !(w&MK_CONTROL) || !p->selected;
            if (p->selected && !p->locked) {
                c->anchor = pt;
                c->dragging = p;
                SetCapture(h);
            }
        }
        dirty(h);
        notify(h,3,index);
        return 0;
    }
    case WM_LBUTTONUP: if (GetCapture()==h) ReleaseCapture(); c->dragging.reset(); return 0;
    case WM_CAPTURECHANGED: c->dragging.reset(); return 0;
    case WM_LBUTTONDBLCLK: startEdit(*c,hit(*c,GET_X_LPARAM(l),GET_Y_LPARAM(l))); return 0;
    case WM_COMMAND:
        if (c->editor && (HWND)l==c->editor && HIWORD(w)==EN_KILLFOCUS) finishEdit(*c,true);
        return 0;
    case WM_CONTEXTMENU:
        if (c->menu) popup(*c,{GET_X_LPARAM(l),GET_Y_LPARAM(l)});
        return 0;
    case WM_KEYDOWN: {
        auto ref = select(h,indices(h,true));
        if (w==VK_DELETE) ref.Delete();
        else if (GetKeyState(VK_CONTROL)<0) {
            if (w=='C') ref.Copy(); if (w=='X') ref.Cut(); if (w=='V') ref.Paste();
            if (w=='A') select(h,indices(h,false)).Pick();
        }
        return 0;
    }
    }
    return DefWindowProcW(h,msg,w,l);
}
} // namespace ycfig

extern "C" void figures_register_window_units(HINSTANCE instance) {
    static ULONG_PTR token = 0;
    if (!token) {
        Gdiplus::GdiplusStartupInput input;
        if (Gdiplus::GdiplusStartup(&token,&input,nullptr)!=Gdiplus::Ok) return;
        std::atexit([]{ Gdiplus::GdiplusShutdown(token); });
    }
    WNDCLASSEXW wc = {};
    wc.cbSize = sizeof(wc);
    wc.style = CS_HREDRAW|CS_VREDRAW|CS_DBLCLKS;
    wc.lpfnWndProc = ycfig::wndProc;
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
    wc.lpszClassName = ycfig::className;
    RegisterClassExW(&wc);
}
