// 数据图表支持库 2.0。显示、WM_PRINTCLIENT 与打印使用同一套布局。
#include "../include/yc_echartbar.hpp"
#include <windowsx.h>
#include <commctrl.h>
#include <commdlg.h>
#include <gdiplus.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <utility>

namespace ycchart {
using namespace Gdiplus;
using std::wstring;
using std::vector;

enum Kind { Bar, PieChart, Line };
static constexpr const wchar_t* classes[] = {L"YcBarChart", L"YcPieChart", L"YcLineChart"};
enum Prop {
    Border = 1, BorderColor, BackColor, Background, Stretch, Solid, TitleVisible, Title, TitleFont,
    TitleColor, XUnit, YUnit, AxisFont, AxisColor, MaxY, Ticks, ShowLegend, LegendFont, LegendColor,
    SeriesCount, SeriesIndex, SeriesName, SeriesColor, LabelCount, LabelIndex, LabelName, Data,
    Decimals, ShowData, Tip, SliceOutline, PieUnit, Thickness, Ratio, Count
};
static constexpr COLORREF colors[] = {
    RGB(43,125,197), RGB(25,165,136), RGB(245,162,65), RGB(124,102,192),
    RGB(216,96,114), RGB(63,175,200), RGB(86,112,137), RGB(144,172,80)
};
struct Series {
    wstring name;
    COLORREF color;
    vector<double> data;
};
struct Hit {
    RectF rect;
    double value;
};
struct Chart {
    Kind kind;
    std::array<int, Count> numbers{};
    std::array<wstring, Count> strings;
    std::array<FontSpec, 3> fonts;
    vector<Series> series;
    vector<wstring> labels;
    Bytes background;
    vector<Hit> hits;
    HWND tooltip = nullptr;
    wstring tipText;
    int selected = -1;
    Chart(Kind type) : kind(type) {
        numbers[BorderColor] = 0xbcb4ac;
        numbers[BackColor] = 0xffffff;
        numbers[Stretch] = 1;
        numbers[TitleVisible] = 1;
        numbers[TitleColor] = 0x382719;
        numbers[AxisColor] = 0x74604c;
        numbers[Ticks] = 5;
        numbers[ShowLegend] = 1;
        numbers[LegendColor] = 0x594332;
        numbers[ShowData] = 1;
        numbers[Ratio] = 2;
        numbers[LabelCount] = numbers[SeriesCount] = 1;
        for (auto& f : fonts) f.字体名称 = L"微软雅黑";
        fonts[0].字体大小 = 13;
        fonts[0].加粗 = true;
        resize();
    }
    void resize() {
        if (kind == PieChart) numbers[LabelCount] = 1;
        int n = numbers[SeriesCount], m = numbers[LabelCount];
        numbers[SeriesIndex] = std::min(numbers[SeriesIndex], n - 1);
        numbers[LabelIndex] = std::min(numbers[LabelIndex], m - 1);
        while (int(series.size()) < n) {
            auto i = series.size();
            series.push_back({L"图例" + std::to_wstring(i+1), colors[i % std::size(colors)], {}});
        }
        series.resize(n);
        for (auto& s : series) s.data.resize(m);
        while (int(labels.size()) < m) labels.push_back(std::to_wstring(labels.size() + 1));
        labels.resize(m);
    }
    Series& current() { return series[numbers[SeriesIndex]]; }
    double& data() { return current().data[numbers[LabelIndex]]; }
    wstring& string(int id) {
        if (id == SeriesName) return current().name;
        if (id == LabelName) return labels[numbers[LabelIndex]];
        return strings[id];
    }
    FontSpec& fontAt(int id) { return fonts[id == TitleFont ? 0 : id == LegendFont ? 1 : 2]; }
    wstring format(double v) const {
        wchar_t s[64]{};
        std::swprintf(s, std::size(s), L"%.*f", numbers[Decimals], v);
        return s;
    }
};

static Chart* chart(HWND h) {
    return h ? (Chart*)GetPropW(h,L"ycIDE.echartbar") : nullptr;
}
static void changed(HWND h, Chart& c) {
    c.hits.clear();
    c.selected = -1;
    if (c.tooltip) SendMessageW(c.tooltip, TTM_POP, 0, 0);
    InvalidateRect(h,nullptr,FALSE);
}

int number(HWND h, int id) {
    auto* c = chart(h);
    if (!c || id <= 0 || id >= Count) return 0;
    if (id == SeriesColor) return int(c->current().color);
    if (id == Data) return int(c->data());
    return c->numbers[id];
}

double value(HWND h) {
    auto* c = chart(h);
    return c ? c->data() : 0;
}

void setNumber(HWND h, int id, double v) {
    auto* c = chart(h);
    if (!c || id <= 0 || id >= Count || !std::isfinite(v)) return;
    int n = int(std::clamp(v, -2147483648.0, 2147483647.0));
    auto& p = c->numbers;
    switch (id) {
    case Data: c->data() = std::clamp(v, 0.0, 10000000.0); break;
    case MaxY: p[id] = std::clamp(n, 0, 10000000); break;
    case Ticks: p[id] = std::clamp(n, 0, 100); break;
    case SeriesCount: case LabelCount:
        p[id] = std::clamp(n, 1, 100);
        c->resize();
        break;
    case SeriesIndex: case LabelIndex:
        p[id] = std::clamp(n, 0, p[id == SeriesIndex ? SeriesCount : LabelCount]-1);
        return;
    case Decimals: p[id] = std::clamp(n, 0, 10); break;
    case Thickness: p[id] = std::clamp(n, 0, 1000); break;
    case Ratio: p[id] = std::clamp(n, 1, 100); break;
    case SeriesColor: c->current().color = n & 0xffffff; break;
    case BorderColor: case BackColor: case TitleColor: case AxisColor: case LegendColor:
        p[id] = n & 0xffffff;
        break;
    default: p[id] = n != 0;
    }
    changed(h,*c);
}

wstring text(HWND h, int id) {
    auto* c = chart(h);
    return c && id > 0 && id < Count ? c->string(id) : wstring();
}
void setText(HWND h, int id, const wchar_t* s) {
    auto* c = chart(h);
    if (!c || id <= 0 || id >= Count) return;
    c->string(id) = s ? s : L"";
    changed(h,*c);
}
FontSpec font(HWND h, int id) {
    auto* c = chart(h);
    return c ? c->fontAt(id) : FontSpec{};
}
void setFont(HWND h, int id, const FontSpec& f) {
    auto* c = chart(h);
    if (!c) return;
    c->fontAt(id) = f;
    c->fontAt(id).字体大小 = std::clamp(f.字体大小, 1, 1000);
    changed(h,*c);
}
Bytes background(HWND h) {
    auto* c = chart(h);
    return c ? c->background : Bytes{};
}
void setBackground(HWND h, const Bytes& data) {
    auto* c = chart(h);
    if (!c) return;
    c->background = data;
    changed(h,*c);
}

static Color rgb(COLORREF c, double shade = 1) {
    const auto channel = [shade](int n){ return BYTE(std::clamp(n*shade,0.0,255.0)); };
    return Color(255,channel(GetRValue(c)),channel(GetGValue(c)),channel(GetBValue(c)));
}

struct LabelStyle {
    std::unique_ptr<Font> font;
    SolidBrush brush;
    float line, angle;
    LabelStyle(const FontSpec& f, COLORREF color)
        : brush(rgb(color)), line(float(f.字体大小)*96/72+6), angle(float(f.角度 % 3600)*-0.1f) {
        int flags = (f.加粗 ? FontStyleBold : 0) | (f.倾斜 ? FontStyleItalic : 0) |
                    (f.下划线 ? FontStyleUnderline : 0) | (f.删除线 ? FontStyleStrikeout : 0);
        font.reset(new Font(f.字体名称.c_str(),line-6,flags,UnitPixel));
        if (font->GetLastStatus() != Ok) font.reset(new Font(L"Microsoft YaHei",line-6,flags,UnitPixel));
        if (font->GetLastStatus() != Ok) font.reset(new Font(FontFamily::GenericSansSerif(),line-6,0,UnitPixel));
    }
    void write(Graphics& g, const wstring& s, const RectF& rect, StringAlignment align = StringAlignmentCenter) {
        if (s.empty() || rect.Width < 1 || rect.Height < 1) return;
        StringFormat fmt;
        fmt.SetFormatFlags(StringFormatFlagsNoWrap);
        fmt.SetAlignment(align);
        fmt.SetLineAlignment(StringAlignmentCenter);
        fmt.SetTrimming(StringTrimmingEllipsisCharacter);
        const GraphicsState state = g.Save();
        RectF target = rect;
        if (angle != 0) {
            g.TranslateTransform(rect.X + rect.Width/2,rect.Y + rect.Height/2);
            g.RotateTransform(angle);
            target.X = -rect.Width/2;
            target.Y = -rect.Height/2;
        }
        g.DrawString(s.c_str(), -1, font.get(), target, &fmt, &brush);
        g.Restore(state);
    }
};

static void drawBackground(Graphics& g, Chart& c, float w, float h) {
    SolidBrush b(rgb(c.numbers[BackColor]));
    g.FillRectangle(&b,0.f,0.f,w,h);
    const auto& data = c.background;
    if (data.empty()) return;
    HGLOBAL mem = GlobalAlloc(GMEM_MOVEABLE,data.size());
    if (!mem) return;
    void* dst = GlobalLock(mem);
    if (!dst) { GlobalFree(mem); return; }
    std::memcpy(dst,data.data(),data.size());
    GlobalUnlock(mem);
    IStream* stream = nullptr;
    if (CreateStreamOnHGlobal(mem,TRUE,&stream) != S_OK) { GlobalFree(mem); return; }
    {
        Image image(stream,FALSE);
        if (image.GetLastStatus() == Ok) {
            float iw = c.numbers[Stretch] ? w : float(image.GetWidth());
            float ih = c.numbers[Stretch] ? h : float(image.GetHeight());
            ImageAttributes attributes;
            attributes.SetWrapMode(WrapModeTileFlipXY);
            g.DrawImage(&image,RectF(0,0,iw,ih),0.f,0.f,REAL(image.GetWidth()),REAL(image.GetHeight()),UnitPixel,&attributes);
        }
    }
    stream->Release();
}

static void pie(Graphics& g, Chart& c, RectF area, LabelStyle& label) {
    auto& p = c.numbers;
    const float depth = !p[Solid] ? 0 : std::min(area.Height * 0.3f,
        p[Thickness] > 0 ? p[Thickness]*96.f/2540 : area.Height * 0.08f);
    const float ratio = p[Solid] ? float(p[Ratio]) : 1;
    const float width = std::min(area.Width, (area.Height-depth)*ratio);
    const float height = width/ratio;
    if (width < 1 || height < 1) return;
    const float left = area.X + (area.Width-width)/2, top = area.Y + (area.Height-depth-height)/2;
    double total = 0;
    for (auto& s : c.series) total += s.data[0];
    if (total <= 0) {
        Pen outline(rgb(0xe5dfd5));
        g.DrawEllipse(&outline,left,top,width,height);
        return;
    }
    Pen edge(rgb(0),1);
    for (int d = int(std::ceil(depth)); d >= 0; --d) {
        double angle = -90;
        for (auto& s : c.series) {
            const double span = s.data[0] * 360 / total;
            if (span <= 0) continue;
            SolidBrush fill(rgb(s.color, d ? 0.7 : 1));
            RectF box(left,top+d,width,height);
            if (span >= 359.999999) {
                g.FillEllipse(&fill,box);
                if (!d && p[SliceOutline]) g.DrawEllipse(&edge,box);
            } else {
                g.FillPie(&fill,box,REAL(angle),REAL(span));
                if (!d && p[SliceOutline]) g.DrawPie(&edge,box,REAL(angle),REAL(span));
            }
            angle += span;
        }
    }
    double angle = -90;
    for (auto& s : c.series) {
        const double span = s.data[0] * 360 / total;
        if (span > 25 && width > 125 && height > 50) {
            double rad = (angle+span/2)*3.141592653589793/180;
            float x = left+width/2, y = top+height/2;
            if (span < 359.999999) {
                x += float(std::cos(rad)*width*.29);
                y += float(std::sin(rad)*height*.29);
            }
            const float labelWidth = std::min(width * .4f, 96.f);
            label.brush.SetColor(rgb(GetRValue(s.color)*3 + GetGValue(s.color)*6 + GetBValue(s.color) < 1520 ? 0xffffff : 0x221305));
            label.write(g, c.format(s.data[0]) + c.strings[PieUnit], {x-labelWidth/2,y-label.line/2,labelWidth,label.line});
        }
        angle += span;
    }
}

static void axes(Graphics& g, Chart& c, const RectF& area, LabelStyle& axis, vector<Hit>* hits) {
    auto& p = c.numbers;
    double maxValue = p[MaxY];
    if (!maxValue) {
        for (const auto& s : c.series) for (double v : s.data) maxValue = std::max(maxValue,v);
        if (maxValue <= 0) maxValue = 1;
        double step = std::pow(10.,std::floor(std::log10(maxValue))-1);
        if (step > 0) maxValue = std::ceil(maxValue*1.1/step)*step;
    }
    int ticks = p[Ticks];
    const float digits = float(std::max(1., std::floor(std::log10(maxValue))+1));
    const float margin = ticks ? std::min(area.Width*.35f, digits*axis.line*.46f+20) : 5;
    const float left = area.X+margin, right = area.GetRight()-6,
                top = area.Y+std::max(axis.line,c.strings[YUnit].empty() ? 0.f : axis.line+3),
                bottom = area.GetBottom()-axis.line-(c.strings[XUnit].empty() ? 3.f : axis.line+5);
    if (right <= left+4 || bottom <= top+4) return;
    const float dx = (right-left)/p[LabelCount], dy = bottom-top;
    Pen grid(rgb(0xeae5df),1), border(rgb(p[AxisColor]),1);
    axis.write(g,c.strings[YUnit],{area.X,area.Y,area.Width,axis.line},StringAlignmentNear);
    axis.write(g,c.strings[XUnit],{left+2,bottom+axis.line+5,right-left,axis.line},StringAlignmentFar);
    if (ticks) {
        const int skip = std::max(1,int(std::ceil(ticks*axis.line/dy)));
        for (int i = 0; i <= ticks; ++i) {
            const float y = bottom-dy*i/ticks;
            if (i) g.DrawLine(&grid,left,y,right,y);
            if (i%skip && i != ticks) continue;
            wchar_t buf[48];
            std::swprintf(buf,48,L"%.6g",maxValue*i/ticks);
            axis.write(g,buf,{area.X,y-axis.line/2,margin-5,axis.line},StringAlignmentFar);
        }
    }
    g.DrawLine(&border,left,top,left,bottom);
    g.DrawLine(&border,left,bottom,right,bottom);
    const int step = std::max(1, int(std::ceil(axis.line * 1.45f/dx)));
    for (int j = 0; j < p[LabelCount]; j += step) {
        const float mid = left + dx*(j+.5f);
        axis.write(g,c.labels[j],{mid-dx*step/2,bottom+3,dx*step,axis.line});
    }
    const float group = dx*.78f, bar = group/p[SeriesCount];
    for (int i = 0; i < p[SeriesCount]; ++i) {
        auto& s = c.series[i];
        SolidBrush fill(rgb(s.color)), light(rgb(s.color,1.15)), dark(rgb(s.color,.72));
        Pen line(rgb(s.color),2.4f);
        PointF last;
        for (int j = 0; j < p[LabelCount]; ++j) {
            const float mid = left + dx*(j+.5f);
            const float y = bottom - dy*float(std::min(1., s.data[j]/maxValue));
            float labelX = mid, labelWidth = dx, labelY = y-axis.line-3;
            if (c.kind == Line) {
                const PointF pt(mid,y);
                if (j) g.DrawLine(&line,last,pt);
                last = pt;
                g.FillEllipse(&fill,mid-3.5f,y-3.5f,7.f,7.f);
                if (hits) hits->push_back({{mid-6,y-6,12,12},s.data[j]});
            } else {
                const float start = mid-group/2 + bar*i;
                const float width = std::max(.3f,bar-std::min(3.f,bar*.14f));
                const float depth = p[Solid] ? std::min(6.f,width*.2f) : 0;
                labelX = start+width/2;
                labelWidth = bar;
                labelY -= depth;
                if (bottom > y) {
                    g.FillRectangle(&fill,start,y,width,bottom-y);
                    if (depth > 0) {
                        PointF upper[] = {{start,y},{start+depth,y-depth},{start+width+depth,y-depth},{start+width,y}};
                        PointF side[] = {{start+width,y},{start+width+depth,y-depth},{start+width+depth,bottom-depth},{start+width,bottom}};
                        g.FillPolygon(&light,upper,4);
                        g.FillPolygon(&dark,side,4);
                    }
                }
                if (hits) hits->push_back({{start,y-depth,width+depth,std::max(3.f,bottom-y+depth)},s.data[j]});
            }
            if (p[ShowData] && labelWidth > axis.line)
                axis.write(g,c.format(s.data[j]),{labelX-labelWidth/2,labelY,labelWidth,axis.line});
        }
    }
}

static void paint(Chart& c, Graphics& g, float w, float h, vector<Hit>* hits) {
    if (hits) hits->clear();
    if (w < 1 || h < 1) return;
    g.SetClip(RectF(0,0,w,h),CombineModeIntersect);
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
    drawBackground(g,c,w,h);
    const auto& p = c.numbers;
    if (p[Border]) {
        Pen border(rgb(p[BorderColor]));
        g.DrawRectangle(&border,.5f,.5f,w-1,h-1);
    }
    if (w < 16 || h < 16) return;
    RectF area(9,8,w-18,h-16);
    if (p[TitleVisible] && !c.strings[Title].empty()) {
        LabelStyle title(c.fonts[0],p[TitleColor]);
        title.write(g,c.strings[Title],{area.X,area.Y,area.Width,title.line});
        area.Y += title.line+5;
        area.Height -= title.line+5;
    }
    if (p[ShowLegend] && area.Width > 60 && area.Height > 42) {
        LabelStyle legend(c.fonts[1],p[LegendColor]);
        const int columns = std::min(p[SeriesCount],std::max(1,int(area.Width/(c.kind==PieChart ? 104 : 76))));
        const int rows = std::min(std::max(1,int(area.Height*.3f/legend.line)),(p[SeriesCount]+columns-1)/columns);
        const int visible = std::min(p[SeriesCount],columns*rows);
        const float cell = std::min(area.Width/columns,180.f);
        area.Height -= legend.line*rows;
        for (int i = 0; i < visible; ++i) {
            auto& s = c.series[i];
            float x = area.X+(area.Width-columns*cell)/2 + i%columns*cell;
            float y = area.GetBottom()+(i/columns)*legend.line;
            if (i == visible-1 && visible < p[SeriesCount]) {
                legend.write(g,L"+"+std::to_wstring(p[SeriesCount]-i),{x,y,cell,legend.line});
                break;
            }
            SolidBrush b(rgb(s.color));
            g.FillRectangle(&b,x+4,y+legend.line/2-4,9.f,9.f);
            wstring name = s.name;
            if (c.kind==PieChart) name += L" " + c.format(s.data[0]) + c.strings[PieUnit];
            legend.write(g,name,{x+18,y,cell-19,legend.line},StringAlignmentNear);
        }
        area.Height -= 5;
    }
    if (area.Width < 1 || area.Height < 1) return;
    LabelStyle axis(c.fonts[2],p[AxisColor]);
    if (c.kind == PieChart) pie(g,c,area,axis);
    else axes(g,c,area,axis,hits);
}

void draw(HWND h, HDC dc, int x, int y, int width, int height) {
    auto* c = chart(h);
    RECT rc{};
    if (!c || !dc || !GetClientRect(h,&rc) || rc.right <= 0 || rc.bottom <= 0) return;
    if (width < 0) width = rc.right;
    if (height < 0) height = rc.bottom;
    if (width == 0 || height == 0) return;
    Graphics g(dc);
    g.SetPageUnit(UnitPixel);
    g.TranslateTransform(REAL(x), REAL(y));
    g.ScaleTransform(float(width)/rc.right, float(height)/rc.bottom);
    paint(*c,g,REAL(rc.right),REAL(rc.bottom),nullptr);
}

void print(HWND h, const Printer& printer, int x, int y, int width, int height) {
    draw(h,(HDC)printer.handle(),x,y,width,height);
}

static void tooltip(HWND h, Chart& c, int x, int y) {
    auto& pattern = c.strings[Tip];
    if (pattern.empty() || c.kind == PieChart) return;
    int found = -1;
    for (int i = int(c.hits.size())-1; i >= 0; --i) {
        if (c.hits[i].rect.Contains(float(x),float(y))) { found = i; break; }
    }
    if (found == c.selected) return;
    c.selected = found;
    if (found < 0) {
        if (c.tooltip) SendMessageW(c.tooltip,TTM_ACTIVATE,FALSE,0);
        return;
    }
    TOOLINFOW info{};
    info.cbSize = sizeof(info);
    info.hwnd = h;
    info.uFlags = TTF_IDISHWND | TTF_SUBCLASS;
    info.uId = (UINT_PTR)h;
    c.tipText = pattern;
    wstring n = c.format(c.hits[found].value);
    for (size_t i = 0; (i = c.tipText.find(L"${v}",i)) != wstring::npos; i += n.size())
        c.tipText.replace(i,4,n);
    info.lpszText = c.tipText.data();
    if (!c.tooltip) {
        c.tooltip = CreateWindowExW(WS_EX_TOPMOST,TOOLTIPS_CLASSW,nullptr,WS_POPUP|TTS_ALWAYSTIP|TTS_NOPREFIX,
            CW_USEDEFAULT,CW_USEDEFAULT,CW_USEDEFAULT,CW_USEDEFAULT,h,nullptr,GetModuleHandleW(nullptr),nullptr);
        if (c.tooltip) SendMessageW(c.tooltip,TTM_ADDTOOLW,0,(LPARAM)&info);
    } else {
        SendMessageW(c.tooltip,TTM_UPDATETIPTEXTW,0,(LPARAM)&info);
        SendMessageW(c.tooltip,TTM_ACTIVATE,TRUE,0);
    }
    if (c.tooltip) {
        MSG move{h, WM_MOUSEMOVE, 0, MAKELPARAM(x,y), DWORD(GetMessageTime()), {x,y}};
        ClientToScreen(h, &move.pt);
        SendMessageW(c.tooltip,TTM_RELAYEVENT,0,(LPARAM)&move);
        TRACKMOUSEEVENT track{sizeof(track),TME_LEAVE,h,0};
        TrackMouseEvent(&track);
    }
}

static LRESULT CALLBACK wndProc(HWND h, UINT msg, WPARAM w, LPARAM l) {
    if (msg == WM_NCCREATE) {
        wchar_t name[64]{};
        GetClassNameW(h,name,64);
        const auto type = lstrcmpW(name,classes[PieChart])==0 ? PieChart : (lstrcmpW(name,classes[Line])==0 ? Line : Bar);
        std::unique_ptr<Chart> c(new Chart(type));
        if (!SetPropW(h,L"ycIDE.echartbar",c.get())) return FALSE;
        c.release();
        return TRUE;
    }
    auto* c = chart(h);
    if (!c) return DefWindowProcW(h,msg,w,l);
    switch (msg) {
    case WM_NCDESTROY:
        RemovePropW(h,L"ycIDE.echartbar");
        if (c->tooltip && IsWindow(c->tooltip)) DestroyWindow(c->tooltip);
        delete c;
        break;
    case WM_ERASEBKGND: return 1;
    case WM_APP+1:
        switch (w) {
        case Title: case XUnit: case YUnit: case LabelName: case SeriesName: case Tip: case PieUnit:
            setText(h,int(w),(const wchar_t*)l); break;
        case Background:
            if (l) setBackground(h,*reinterpret_cast<const Bytes*>(l));
            break;
        case TitleFont: case LegendFont: case AxisFont:
            if (l) {
                const auto& v = *reinterpret_cast<const LOGFONTW*>(l);
                setFont(h,int(w),{int(v.lfEscapement), v.lfWeight>=FW_BOLD, !!v.lfItalic,
                    !!v.lfStrikeOut, !!v.lfUnderline, int(-v.lfHeight), v.lfFaceName});
            }
            break;
        case Data:
            if (l) setNumber(h,int(w),*reinterpret_cast<const double*>(l));
            break;
        default: setNumber(h,int(w),double(l));
        }
        return 0;
    case WM_APP+2: return number(h,int(w));
    case WM_MOUSEMOVE: tooltip(h,*c,GET_X_LPARAM(l),GET_Y_LPARAM(l)); break;
    case WM_MOUSELEAVE:
        c->selected = -1;
        if (c->tooltip) SendMessageW(c->tooltip,TTM_ACTIVATE,FALSE,0);
        break;
    case WM_SIZE: changed(h,*c); break;
    case WM_PRINTCLIENT: draw(h,(HDC)w,0,0,-1,-1); return 0;
    case WM_PAINT: {
        PAINTSTRUCT ps{};
        HDC dc = BeginPaint(h,&ps);
        RECT rc{}; GetClientRect(h,&rc);
        if (dc && rc.right > 0 && rc.bottom > 0) {
            Bitmap buffer(rc.right,rc.bottom,PixelFormat32bppPARGB);
            if (buffer.GetLastStatus() == Ok) {
                {
                    Graphics g(&buffer);
                    g.SetPageUnit(UnitPixel);
                    paint(*c,g,float(rc.right),float(rc.bottom),&c->hits);
                }
                Graphics output(dc);
                output.DrawImage(&buffer,0,0,rc.right,rc.bottom);
            } else draw(h,dc,0,0,-1,-1);
        }
        EndPaint(h,&ps);
        return 0;
    }
    }
    return DefWindowProcW(h,msg,w,l);
}

// Windows 打印作业由所有副本共享。未显式结束的作业在最后一个副本释放时取消。
struct Printer::Job {
    HDC dc = nullptr;
    HWND status = nullptr;
    bool cancelled = false;
    static LRESULT CALLBACK statusProc(HWND h, UINT msg, WPARAM w, LPARAM l) {
        if (msg == WM_NCCREATE)
            SetWindowLongPtrW(h,GWLP_USERDATA,(LONG_PTR)((CREATESTRUCTW*)l)->lpCreateParams);
        auto* self = (Job*)GetWindowLongPtrW(h,GWLP_USERDATA);
        if (self && (msg == WM_CLOSE || (msg == WM_COMMAND && LOWORD(w) == IDCANCEL))) {
            self->cancelled = true;
            ShowWindow(h,SW_HIDE);
            return 0;
        }
        return DefWindowProcW(h,msg,w,l);
    }
    void showStatus() {
        WNDCLASSW wc{};
        wc.lpfnWndProc = statusProc;
        wc.hInstance = GetModuleHandleW(nullptr);
        wc.lpszClassName = L"YcChartPrinterStatus";
        wc.hCursor = LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
        wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE+1);
        RegisterClassW(&wc);
        status = CreateWindowExW(WS_EX_TOOLWINDOW,wc.lpszClassName,L"正在打印数据图表",
            WS_CAPTION|WS_SYSMENU|WS_VISIBLE,CW_USEDEFAULT,CW_USEDEFAULT,260,106,
            GetActiveWindow(),nullptr,wc.hInstance,this);
        if (status) {
            CreateWindowExW(0,L"BUTTON",L"取消打印",WS_CHILD|WS_VISIBLE,68,16,108,30,status,
                (HMENU)IDCANCEL,wc.hInstance,nullptr);
            UpdateWindow(status);
        }
    }
    bool active() {
        MSG msg{};
        while (status && PeekMessageW(&msg,status,0,0,PM_REMOVE)) {
            if (msg.message == WM_QUIT) { PostQuitMessage(int(msg.wParam)); cancelled = true; break; }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        return dc && !cancelled;
    }
    void close(bool finish) {
        if (dc) {
            if (finish && active() && EndPage(dc)>0) EndDoc(dc);
            else AbortDoc(dc);
            DeleteDC(dc);
            dc = nullptr;
        }
        if (status) DestroyWindow(status);
        status = nullptr;
    }
    ~Job() { close(false); }
};

static bool configurePaper(DEVMODEW& mode, const Paper& paper, int orientation, int width, int height) {
    mode.dmFields |= DM_ORIENTATION;
    mode.dmOrientation = orientation ? DMORIENT_LANDSCAPE : DMORIENT_PORTRAIT;
    if (!paper.name.empty()) {
        if (paper.name.size() >= CCHFORMNAME) return false;
        mode.dmFields &= ~(DM_PAPERSIZE|DM_PAPERWIDTH|DM_PAPERLENGTH);
        mode.dmFields |= DM_FORMNAME;
        lstrcpynW(mode.dmFormName,paper.name.c_str(),CCHFORMNAME);
        return true;
    }
    static constexpr short ids[] = {0,DMPAPER_A3,DMPAPER_A4,DMPAPER_A5,DMPAPER_B4,DMPAPER_B5,
        0,0,0,DMPAPER_LETTER,DMPAPER_LEGAL,DMPAPER_EXECUTIVE,DMPAPER_STATEMENT,DMPAPER_TABLOID,
        DMPAPER_NOTE,DMPAPER_LEDGER,DMPAPER_FOLIO};
    int id = paper.id;
    if (!id) return true;
    if (id >= 6 && id <= 8) {
        static constexpr int sizes[][2] = {{2150,2750},{1460,2150},{970,1510}};
        width = sizes[id-6][0]; height = sizes[id-6][1]; id = -1;
    }
    mode.dmFields &= ~(DM_PAPERSIZE|DM_PAPERWIDTH|DM_PAPERLENGTH|DM_FORMNAME);
    if (id == -1) {
        if (width < 1 || height < 1 || width > 32767 || height > 32767) return false;
        mode.dmFields |= DM_PAPERWIDTH|DM_PAPERLENGTH;
        mode.dmPaperSize = 0;
        mode.dmPaperWidth = short(width); mode.dmPaperLength = short(height);
    } else {
        if (id > 0 && id < int(std::size(ids))) id = ids[id];
        else if (id > 1000 && id <= 1119) id -= 1000;
        else return false;
        mode.dmFields |= DM_PAPERSIZE;
        mode.dmPaperSize = short(id);
    }
    return true;
}

bool Printer::begin(bool dialog, bool status, Paper paper, int orientation, int width, int height) {
    if (job && job->dc) return false;
    PRINTDLGW p{};
    p.lStructSize = sizeof(p);
    p.hwndOwner = GetActiveWindow();
    p.Flags = PD_RETURNDC|PD_NOPAGENUMS|PD_NOSELECTION|PD_HIDEPRINTTOFILE;
    bool ok = false;
    if (!dialog) {
        p.Flags |= PD_RETURNDEFAULT;
        ok = PrintDlgW(&p) != FALSE;
        p.Flags &= ~PD_RETURNDEFAULT;
    }
    if (!ok) ok = PrintDlgW(&p) != FALSE;
    if (ok && p.hDC && p.hDevMode) {
        auto* mode = (DEVMODEW*)GlobalLock(p.hDevMode);
        if (mode) {
            ok = configurePaper(*mode,paper,orientation,width,height);
            if (ok) {
                HDC reset = ResetDCW(p.hDC,mode);
                if (reset) p.hDC = reset;
                else ok = false;
            }
            GlobalUnlock(p.hDevMode);
        } else ok = false;
    }
    if (p.hDevMode) GlobalFree(p.hDevMode);
    if (p.hDevNames) GlobalFree(p.hDevNames);
    if (!ok || !p.hDC) { if (p.hDC) DeleteDC(p.hDC); return false; }
    DOCINFOW doc{};
    doc.cbSize = sizeof(doc);
    doc.lpszDocName = L"数据图表";
    if (StartDocW(p.hDC,&doc) <= 0) { DeleteDC(p.hDC); return false; }
    job = std::make_shared<Job>();
    job->dc = p.hDC;
    if (StartPage(job->dc)<=0) { cancel(); return false; }
    if (status) job->showStatus();
    return true;
}
bool Printer::nextPage() {
    if (!job || !job->dc) return false;
    if (!job->active() || EndPage(job->dc)<=0 || StartPage(job->dc)<=0) { cancel(); return false; }
    return true;
}
void Printer::end() { if (job) job->close(true); }
void Printer::cancel() { if (job) job->close(false); }
long long Printer::handle() const {
    return job && job->active() ? reinterpret_cast<long long>(job->dc) : 0;
}

} // namespace ycchart

extern "C" void echartbar_register_window_units(HINSTANCE instance) {
    static ULONG_PTR token = 0;
    if (!token) {
        Gdiplus::GdiplusStartupInput input;
        if (Gdiplus::GdiplusStartup(&token,&input,nullptr)!=Gdiplus::Ok) return;
        std::atexit([]{ Gdiplus::GdiplusShutdown(token); });
    }
    INITCOMMONCONTROLSEX icc{sizeof(icc),ICC_WIN95_CLASSES};
    InitCommonControlsEx(&icc);
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.style = CS_HREDRAW|CS_VREDRAW;
    wc.lpfnWndProc = ycchart::wndProc;
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
    for (auto name : ycchart::classes) {
        wc.lpszClassName = name;
        RegisterClassExW(&wc);
    }
}
