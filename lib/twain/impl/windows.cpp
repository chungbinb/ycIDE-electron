#include "../include/yc_twain.hpp"
#include <windows.h>
#include <vfw.h>
#include <map>
#include <wincodec.h>
#include <oleauto.h>
#include <cstdio>
namespace ycvideo {
Video& object(const wchar_t* name) {
    static thread_local std::map<std::wstring,Video> devices;
    return devices[name ? name : L""];
}
struct Video::State {
    HWND window=nullptr;
    HWND display=nullptr;
    HBITMAP image=nullptr;
    ~State() {
        if(IsWindow(display)) DestroyWindow(display);
        if(image) DeleteObject(image);
        if (IsWindow(window)) {
            capCaptureStop(window);
            capPreview(window,FALSE);
            capDriverDisconnect(window);
            DestroyWindow(window);
        }
    }
};
bool Video::open() {
    if (state && IsWindow(state->window)) return true;
    auto next=state ? state : std::make_shared<State>();
    HWND w=capCreateCaptureWindowW(L"视频预览",WS_OVERLAPPEDWINDOW,100,100,640,480,nullptr,0);
    if (!w || !capDriverConnect(w,0)) {
        if (w) DestroyWindow(w);
        return false;
    }
    next->window=w;
    state=next;
    return true;
}
bool Video::dialog(int kind) {
    if (!open()) return false;
    HWND w=state->window;
    switch (kind) {
        case 4: return capDlgVideoSource(w);
        case 5: return capDlgVideoFormat(w);
        case 6: return capDlgVideoDisplay(w);
        case 10: return capDlgVideoCompression(w);
        default: return false;
    }
}
bool Video::preview(bool enable,int rate) {
    if (!enable) return stop();
    if (rate==0 || rate < -1 || !open()) return false;
    HWND w=state->window;
    if (!capPreviewRate(w,rate<0 ? 66 : rate) || !capPreview(w,TRUE)) { stop(); return false; }
    ShowWindow(w,SW_SHOW);
    return true;
}
bool Video::overlay(bool enable) {
    if (enable && !open()) return false;
    return state && IsWindow(state->window) && capOverlay(state->window,enable);
}
bool Video::save(const wchar_t* path) {
    if (!path || !*path || !open()) return false;
    HWND w=state->window;
    return capGrabFrameNoStop(w) && SendMessageW(w,WM_CAP_FILE_SAVEDIBW,0,(LPARAM)path);
}
bool Video::stop() {
    if (!state) return false;
    if (IsWindow(state->window)) capCaptureStop(state->window);
    state.reset();
    return true;
}
}

#include "pictures.inc"
#include "acquire.inc"
