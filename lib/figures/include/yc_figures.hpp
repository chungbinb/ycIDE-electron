#pragma once
#include <windows.h>
#include <climits>
#include <memory>
#include <string>
#include <vector>

// 两个库均可独立安装，同时启用时共享字体值类型。
#ifndef YC_WINDOW_FONT_SPEC
#define YC_WINDOW_FONT_SPEC
struct YC_WINDOW_FONT {
    int 角度 = 0;
    bool 加粗 = false, 倾斜 = false, 删除线 = false, 下划线 = false;
    int 字体大小 = 9;
    std::wstring 字体名称 = L"宋体";
};
#endif

namespace ycfig {
using Bytes = std::vector<unsigned char>;
using Indices = std::vector<long long>;
constexpr int skip = INT_MIN;
using FontSpec = YC_WINDOW_FONT;
struct Document;
struct Shape;
using Item = std::shared_ptr<Shape>;
template<class T> inline T* out(T& value) { return &value; }
inline std::wstring* out(std::wstring& value) { return &value; }
inline std::nullptr_t out(std::nullptr_t) { return nullptr; }
// ycIDE 的文本变量由 YC_TEXT 包装，写回它拥有的字符串。
template<class Text> inline auto textOut(Text& value) -> decltype(&value.s) { return &value.s; }
inline std::nullptr_t textOut(std::nullptr_t) { return nullptr; }

// 接口只引用原图形。切换文档不改变引用，删除图形或关闭窗口后引用失效。
class Ref {
    std::weak_ptr<Document> doc;
    std::vector<std::weak_ptr<Shape>> refs;
    std::vector<Item> items() const;
    Item first() const;
    void changed() const;
    bool rect(bool, int, int, int, int);
    bool readRect(bool, int*, int*, int*, int*) const;
    template<class Fn> bool modify(Fn fn);
public:
    Ref() = default;
    Ref(const std::shared_ptr<Document>&, const Indices&);
    void UpdateCom() const;
    void Refresh() const;
    bool SetRectMM(int x, int y, int w, int h) { return rect(true, x,y,w,h); }
    bool SetRectPixel(int x, int y, int w, int h) { return rect(false, x,y,w,h); }
    bool GetRectMM(int* x,int* y,int* w,int* h) const { return readRect(true,x,y,w,h); }
    bool GetRectPixel(int* x,int* y,int* w,int* h) const { return readRect(false,x,y,w,h); }
    bool SetLine(int,int,int);
    bool GetLine(int*,int*,int*) const;
    bool SetTextAlign(int,int);
    bool GetTextAlign(int*,int*) const;
    bool SetText(const wchar_t*);
    std::wstring GetText() const;
    bool SetFont(const FontSpec&,int);
    bool SetFont(std::nullptr_t,int);
    bool SetFontProperty(const wchar_t*,int,int,int,int,int,int);
    bool GetFont(std::wstring*,int*,int*,bool*,bool*,bool*,bool*) const;
    bool SetAngle(int);
    bool GetAngle(int*) const;
    bool SetShadow(int,int,int);
    bool GetShadow(int*,int*,int*) const;
    bool SetFillType(int);
    bool SetFillBrushType(int);
    bool SetFillColor(int,int);
    bool SetFillPic(int,const wchar_t*);
    bool SetFillPic(int,const Bytes&);
    bool SetFillPic(int,const Indices&);
    bool GetFill(int*,int*,int*,int*,int*) const;
    bool SetFigureType(int);
    int GetFigureType() const;
    bool SetDrawData(const Bytes&);
    bool SetDrawData(const Indices&);
    Bytes GetDrawData() const;
    void Pick();
    bool IsPicked() const;
    void Copy() const;
    void Paste();
    void Delete();
    void Cut();
    void Lock();
    void Unlock();
    void ZOrder(int);
    void Align(int);
    void Position(int);
    void Overturn(int);
    void Jump();
    void Group();
    void UnGroup();
};

int addDocument(HWND,const wchar_t*,int);
bool deleteDocument(HWND,int);
int add(HWND,int);
Ref select(HWND,int);
Ref select(HWND,const Indices&);
int extent(HWND,bool);
Indices indices(HWND,bool);
void refresh(HWND);
int get(HWND,int);
void set(HWND,int,int);
Bytes save(HWND);
bool load(HWND,const Bytes&);
}
