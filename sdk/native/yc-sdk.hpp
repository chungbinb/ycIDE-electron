#pragma once
#include "bridge.hpp"

static_assert(sizeof(void*) == 8, "ycIDE ABI v1 requires Windows x64");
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
