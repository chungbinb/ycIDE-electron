// Language slots are one payload pointer. Wide strings and vectors are adapters
// for Win32 and the existing support-library interface, never variable slots.
export const cppTextValue = String.raw`
#include <vector>
#include <string>
#include <type_traits>
#include <climits>
struct YC_TEXT {
    ycabi::Block bytes;
    YC_TEXT() = default;
    YC_TEXT(const wchar_t* p) : YC_TEXT(std::wstring(p ? p : L"")) {}
    YC_TEXT(const std::wstring& w) {
        if (w.empty()) return;
        if (w.size() > INT_MAX) throw std::bad_alloc();
        int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), nullptr, 0, nullptr, nullptr);
        if (!n) throw std::bad_alloc();
        init(n);
        WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), bytes.writable(), n, nullptr, nullptr);
    }
    // Keep a per-value UTF-16 scratch area beyond the terminators. Its address
    // remains valid until reassignment, even across nested Win32 calls.
    void init(int n) {
        if (n > (INT_MAX - 6) / 3) throw std::bad_alloc();
        bytes = ycabi::Block(3*n + 6);
        auto h = ycabi::header(bytes.writable());
        h->capacity = h->length = n;
    }
    YC_TEXT(const YC_TEXT& v) {
        if (int n = v.bytes.size()) {
            init(n);
            std::memcpy(bytes.writable(), v.bytes.data(), n);
        }
    }
    YC_TEXT(YC_TEXT&&) noexcept = default;
    YC_TEXT& operator=(YC_TEXT v) noexcept { bytes = std::move(v.bytes); return *this; }
    const ycabi::Block& utf8() const { return bytes; }
    const char* data_address() {
        if (!bytes.data()) return nullptr;
        if (ycabi::header((void*)bytes.data())->refs != 1) *this = YC_TEXT(*this);
        return bytes.data();
    }
    operator const wchar_t*() const { return c_str(); }
    const wchar_t* c_str() const {
        int n = bytes.size();
        if (!n) return L"";
        auto p = reinterpret_cast<wchar_t*>(const_cast<char*>(bytes.data()) + ((n+3)&~1));
        int len = MultiByteToWideChar(CP_UTF8, 0, bytes.data(), n, p, n);
        p[len] = 0;
        return p;
    }
    bool empty() const { return !bytes.size(); }
};
using YC_VECTOR = std::vector<unsigned char>;
struct YC_BYTES {
    ycabi::Block bytes;
    YC_BYTES() = default;
    YC_BYTES(const YC_VECTOR& v) { assign(v.data(),v.size()); }
    YC_BYTES(const YC_BYTES& v) { assign(v.data(),v.size()); }
    YC_BYTES(YC_BYTES&&) noexcept = default;
    YC_BYTES& operator=(YC_BYTES v) noexcept { bytes = std::move(v.bytes); return *this; }
    void assign(const unsigned char* p, size_t n) {
        if (n > INT_MAX) throw std::bad_alloc();
        if (!n) { bytes = {}; return; }
        if (size() != n) bytes = ycabi::Block(int(n));
        std::memcpy(bytes.writable(),p,n);
    }
    size_t size() const { return bytes.size(); }
    bool empty() const { return !size(); }
    const unsigned char* data() const { return (const unsigned char*)bytes.data(); }
    unsigned char* data() { return empty() ? nullptr : (unsigned char*)bytes.writable(); }
    unsigned char& operator[](size_t i) { return data()[i]; }
    operator YC_VECTOR() const { return empty() ? YC_VECTOR{} : YC_VECTOR(data(),data()+size()); }
};
static_assert(sizeof(YC_TEXT)==sizeof(void*) && sizeof(YC_BYTES)==sizeof(void*));
static_assert(std::is_standard_layout_v<YC_TEXT> && std::is_standard_layout_v<YC_BYTES>);
static bool operator==(const YC_BYTES& a, const YC_BYTES& b) {
    return a.size()==b.size() && (!a.size() || !std::memcmp(a.data(),b.data(),a.size()));
}
static bool operator!=(const YC_BYTES& a, const YC_BYTES& b) { return !(a==b); }
struct YC_TEXT_WRITE {
    YC_TEXT& target;
    std::wstring s;
    explicit YC_TEXT_WRITE(YC_TEXT& v) : target(v), s(v.c_str()) {}
    ~YC_TEXT_WRITE() noexcept(false) { if (s != target.c_str()) target = s; }
    YC_TEXT_WRITE& operator=(const wchar_t* p) { s = p ? p : L""; return *this; }
    YC_TEXT_WRITE& operator=(const std::wstring& text) { s = text; return *this; }
    YC_TEXT_WRITE& value() { return *this; }
    operator const wchar_t*() const { return s.c_str(); }
};
struct YC_BIN_INPUT {
    YC_VECTOR tmp;
    YC_VECTOR& value() { return tmp; }
};
struct YC_BIN_WRITE {
    YC_BYTES& target;
    YC_VECTOR tmp;
    explicit YC_BIN_WRITE(YC_BYTES& b) : target(b), tmp(b) {}
    ~YC_BIN_WRITE() noexcept(false) {
        if (tmp.size()!=target.size() || (!tmp.empty() && std::memcmp(tmp.data(),target.bytes.data(),tmp.size())))
            target.assign(tmp.data(),tmp.size());
    }
    YC_VECTOR& value() { return tmp; }
};
static YC_BIN_WRITE yc_bin_ref(YC_BYTES& v) { return YC_BIN_WRITE(v); }
// The legacy support library still accepts std::wstring and vector objects.
// Only these temporaries cross that boundary; never cast a language slot.
template<class T, class F> static void yc_var_bridge(T& a, T& b, F op) {
    if constexpr (std::is_same_v<T,YC_TEXT>) {
        std::wstring x(a.c_str()), y(b.c_str());
        op(x,y);
        a = x;
        b = y;
    } else if constexpr (std::is_same_v<T,YC_BYTES>) {
        YC_VECTOR x(a), y(b);
        op(x,y);
        a = x;
        b = y;
    } else op(a,b);
}
`
