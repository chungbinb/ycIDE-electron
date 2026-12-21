// Windows x64 ABI v1. Input points to borrowed bytes with a 32-bit length at -4.
// Output stays in this DLL until the next conversion on the same thread.
// The native caller copies it into its own reference-counted object.
#include "../../lib/iconv/impl/windows.cpp"
#include <memory>
struct Result { const unsigned char* data; int length; };

static Bin input(const unsigned char* bytes) {
    int length = 0;
    std::memcpy(&length, bytes - 4, sizeof(length));
    return Bin(bytes, bytes + length);
}

static const Result* output(void* raw) {
    static thread_local std::unique_ptr<Bin> bytes;
    static thread_local Result result;
    bytes.reset(static_cast<Bin*>(raw));
    if (bytes->size() > INT_MAX) return nullptr;
    result = {bytes->data(), static_cast<int>(bytes->size())};
    return &result;
}

extern "C" {
__declspec(dllexport) const Result* yc_convert(const unsigned char* data, const char* from, const char* to, int* ok) {
    auto bytes = input(data);
    return output(iconv_iconv(&bytes, from, to, ok));
}
__declspec(dllexport) int yc_open(const char* from, const char* to) {
    return iconv_iconv_open(from, to);
}
__declspec(dllexport) const Result* yc_run(int handle, const unsigned char* data, int* ok) {
    auto bytes = input(data);
    return output(iconv_iconv_iconv(handle, &bytes, ok));
}
__declspec(dllexport) int yc_close(int handle) { return iconv_iconv_close(handle); }
}
