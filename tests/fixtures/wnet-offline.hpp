#pragma once
#include <windows.h>
#include <winnetwk.h>

// 仅强制包含在本机单测中。不枚举真实资源、改动系统映射或弹出交互式对话框。
inline bool testWnetDialogOpened=false, testWnetDialogClosed=false;
inline DWORD testWnetConnectDialog(CONNECTDLGSTRUCTW* dialog) {
    testWnetDialogOpened=dialog && dialog->cbStructure==sizeof(*dialog) && dialog->lpConnRes &&
        dialog->lpConnRes->dwType==RESOURCETYPE_DISK && (dialog->dwFlags & CONNDLG_NOT_PERSIST);
    return DWORD(-1);
}
inline DWORD testWnetDisconnectDialog(HWND owner, DWORD kind) {
    testWnetDialogClosed=owner==nullptr && kind==RESOURCETYPE_DISK;
    return DWORD(-1);
}
#define WNetOpenEnumW(...) ERROR_NO_NETWORK
#define WNetCancelConnection2W(...) ERROR_NOT_CONNECTED
#define WNetGetUniversalNameW(...) ERROR_NOT_CONNECTED
#define WNetConnectionDialog1W testWnetConnectDialog
#undef WNetDisconnectDialog
#define WNetDisconnectDialog testWnetDisconnectDialog
