// The static backend uses the same conversion implementation as the DLL,
// with the regular bridge allocation protocol for both Windows architectures.
#include "bridge.hpp"
#include "../../lib/iconv/impl/windows.cpp"

extern "C" ycbridge::Word yc_static_iconv(int op, ycbridge::Arg* args, ycbridge::Hooks* hooks) noexcept {
    using namespace ycbridge;
    Frame f{args, hooks};
    auto text = [&](int i) { return f.raw(i) ? reinterpret_cast<const char*>(f.raw(i)) : ""; };
    if (op == 2) return iconv_iconv_open(text(0), text(1));
    if (op == 4) return iconv_iconv_close(int(f.raw(0)));
    auto input = bytes(f.raw(op == 1 ? 0 : 1));
    int ok = 0;
    auto result = takeBytes(op == 1
        ? iconv_iconv(&input, text(1), text(2), &ok)
        : iconv_iconv_iconv(int(f.raw(0)), &input, &ok));
    auto output = reinterpret_cast<Word*>(f.raw(op == 1 ? 3 : 2));
    if (output) *output = ok;
    return f.bin(result);
}
