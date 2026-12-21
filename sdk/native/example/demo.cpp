#include "../yc-sdk.hpp"
using namespace ycbridge;

YC_EXPORT void yc_register(HINSTANCE instance) {
    WNDCLASSEXW wc{sizeof(wc)};
    if (!GetClassInfoExW(nullptr, L"BUTTON", &wc)) return;
    wc.hInstance = instance;
    wc.lpszClassName = L"yc_democalc_Button";
    RegisterClassExW(&wc);
}

struct Counter { int value = 0; };

Word yc_dispatch(int op, Frame& f) {
    switch (op) {
    case 1: return Word(int(f.raw(0)) + int(f.raw(1)));
    case 2: return f.text(L"你好，" + wide((void*)f.raw(0)));
    case 3: return f.create<Counter>();
    case 4: return f.object<Counter>(0).value;
    case 5: f.object<Counter>(0).value = int(f.raw(1)); return 0;
    case 6: return ++f.object<Counter>(0).value;
    case 7: f.out(0, Text(L"写回成功")); return 1;
    case 8: return GetWindowLongPtrW((HWND)f.raw(0), GWLP_USERDATA);
    case 9: SetWindowLongPtrW((HWND)f.raw(0), GWLP_USERDATA, int(f.raw(1))); return 0;
    default: throw "unknown operation";
    }
}
