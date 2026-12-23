#pragma once
#include "bridge.hpp"

#if !defined(_WIN32) || !(defined(_M_IX86) || defined(__i386__) || defined(_M_X64) || defined(__x86_64__))
#error ycIDE ABI v1 requires Windows x86 or x64
#endif
#define YC_EXPORT extern "C" __declspec(dllexport)

// Include this entry point header in exactly one translation unit.
// Never unwind a C++ exception into a generated program.
YC_EXPORT unsigned yc_abi_v1() noexcept { return 1; }
ycbridge::Word yc_dispatch(int op, ycbridge::Frame& f);
YC_EXPORT ycbridge::Word yc_invoke(int op, ycbridge::Arg* args, ycbridge::Hooks* hooks) noexcept {
    try {
        ycbridge::Frame frame{args,hooks};
        return yc_dispatch(op,frame);
    } catch (...) {
        ExitProcess(1);
    }
}
