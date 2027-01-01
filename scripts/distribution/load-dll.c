// 在与目标程序相同位数、相同公共控件版本的独立进程里验证加载和导出。
// 仅由本地构建的验收流程调用。静态检查失败的包不得进入此步骤。
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>

int wmain(int argc, wchar_t **argv) {
    if (argc < 4) return 2;
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
    ACTCTXW context = { sizeof(ACTCTXW) };
    context.lpSource = argv[1];
    HANDLE h = CreateActCtxW(&context);
    ULONG_PTR cookie = 0;
    if (h == INVALID_HANDLE_VALUE || !ActivateActCtx(h, &cookie)) {
        fprintf(stderr, "Common-Controls 6: %lu\n", GetLastError());
        return 3;
    }
    HMODULE mod = LoadLibraryExW(argv[2], NULL, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!mod) {
        fprintf(stderr, "LoadLibraryExW: %lu\n", GetLastError());
        return 4;
    }
    for (int i = 3; i < argc; i++) {
        char symbol[128];
        if (!WideCharToMultiByte(CP_UTF8, 0, argv[i], -1, symbol, sizeof(symbol), NULL, NULL) ||
            !GetProcAddress(mod, symbol)) {
            fprintf(stderr, "GetProcAddress: %ls\n", argv[i]);
            return 5;
        }
    }
    FreeLibrary(mod);
    DeactivateActCtx(0, cookie);
    ReleaseActCtx(h);
    return 0;
}
