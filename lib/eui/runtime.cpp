#include "runtime.h"
#include "theme-tokens.h"
#include "eui/platform.h"
#include "core/render/image_source.h"
#include "core/render/image_stream.h"
#include <algorithm>
#include <stdexcept>
#include <iostream>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <htmlhelp.h>
#include <objidl.h>
#include <propidl.h>
#include <gdiplus.h>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <cwchar>
#define GLFW_EXPOSE_NATIVE_WIN32
#include <GLFW/glfw3native.h>
#ifdef small
#undef small
#endif

#if defined(YC_EUI_HAS_WEBVIEW2)
extern "C" void webview2_register_window_units(HINSTANCE);
#endif

namespace yc_eui {
std::vector<Form>& forms() {
    static std::vector<Form> value;
    return value;
}
[[noreturn]] void fail(const std::string& message) {
    std::cerr << "EUI runtime error: " << message << '\n';
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, message.c_str(), -1, nullptr, 0);
    std::wstring wide(size > 0 ? size : 0, L'\0');
    if (size > 0) MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, message.c_str(), -1, wide.data(), size);
    MessageBoxW(nullptr, size > 0 ? wide.c_str() : L"EUI runtime error; see the run output.", L"ycIDE EUI runtime error", MB_OK | MB_ICONERROR);
    throw std::runtime_error(message);
}
bool isOpen(Form& form) {
    const auto window = static_cast<HWND>(form.nativeWindow);
    if (window && IsWindow(window) && GetPropW(window, L"ycIDE.EUI.form") == &form && !glfwWindowShouldClose(form.handle)) return true;
    form.handle = nullptr;
    form.nativeWindow = nullptr;
    return false;
}
static float captionHeight(const Form& form) {
    return form.options.border == 0 ? 0 : form.options.toolWindow() ? 22 : titlebarHeight;
}
int outerHeight(const Form& form) {
    return form.height + static_cast<int>(captionHeight(form));
}
static int captionCount(const Form& form) {
    if (form.options.border == 0 || !form.caption.controlBox) return 0;
    return form.options.toolWindow() ? form.caption.close : form.caption.count();
}
static void updateWindowRegion(const Form& form, HWND window) {
    if (!form.options.shape || IsIconic(window)) return;
    if (IsZoomed(window)) {
        SetWindowRgn(window, nullptr, TRUE);
        return;
    }
    RECT bounds{};
    if (!GetClientRect(window, &bounds)) return;
    const int diameter = static_cast<int>(std::round(2 * form.options.cornerRadius * form.windowScale));
    HRGN region = form.options.shape == 2 ? CreateEllipticRgn(0, 0, bounds.right, bounds.bottom) :
        CreateRoundRectRgn(0, 0, bounds.right, bounds.bottom, diameter, diameter);
    if (region && !SetWindowRgn(window, region, TRUE)) DeleteObject(region);
}
static bool overControl(const Form& form, float x, float y) {
    return std::any_of(form.controls.begin(), form.controls.end(), [x, y](const Control& item) {
        return item.visible && item.type != "EuiScript" && x >= item.left && x < item.left + item.width &&
            y >= item.top && y < item.top + item.height;
    });
}
static bool handleNativeControlMessage(Form& form, UINT message, WPARAM wparam, LPARAM lparam);
static void openWindowHelp(const Form& form);
static LRESULT CALLBACK windowChromeProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam, UINT_PTR id, DWORD_PTR data) {
    auto& form = *reinterpret_cast<Form*>(data);
    const auto& caption = form.caption;
    const auto& options = form.options;
    if (handleNativeControlMessage(form, message, wparam, lparam)) return 0;
    if (message == WM_NCCALCSIZE) return 0;
    if (message == WM_ACTIVATE) app::requestUpdate();
    if (options.f1Help && (message == WM_HELP || (message == WM_KEYDOWN && wparam == VK_F1))) {
        if (message == WM_HELP || !(lparam & (1u << 30))) openWindowHelp(form);
        return 0;
    }
    if (message == WM_WINDOWPOSCHANGING && !options.visible) {
        reinterpret_cast<WINDOWPOS*>(lparam)->flags &= ~SWP_SHOWWINDOW;
    }
    if (message == WM_SETCURSOR && LOWORD(lparam) == HTCLIENT && options.cursor != 0) {
        static const WORD cursors[] = { 32512, 32512, 32515, 32513, 32514, 32651, 32650, 32648, 32646, 32645, 32645, 32644, 32642, 32643, 32649 };
        if (const auto cursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(cursors[options.cursor]))) {
            SetCursor(cursor);
            return TRUE;
        }
    }
    if (message == WM_KEYDOWN && wparam == VK_ESCAPE && options.escClose) {
        SendMessageW(window, WM_CLOSE, 0, 0);
        return 0;
    }
    if (options.enterAsTab && wparam == VK_RETURN) {
        if (message == WM_CHAR) return 0;
        if (message == WM_KEYDOWN || message == WM_KEYUP) {
            const auto scan = static_cast<LPARAM>(MapVirtualKeyW(VK_TAB, MAPVK_VK_TO_VSC)) << 16;
            return DefSubclassProc(window, message, VK_TAB, (lparam & ~0x1ff0000) | scan);
        }
    }
    if (message == WM_NCHITTEST || message == WM_SYSCOMMAND || message == WM_CLOSE) {
        const bool blocked = std::any_of(forms().begin(), forms().end(), [&](Form& child) {
            return child.owner == &form && child.modal && (child.pending || isOpen(child));
        });
        if (blocked) return message == WM_NCHITTEST ? HTCLIENT : 0;
    }
    const auto command = wparam & 0xfff0;
    if (message == WM_SYSCOMMAND && command == SC_MOVE && !options.movable) return 0;
    if (message == WM_CLOSE || (message == WM_SYSCOMMAND && command == SC_CLOSE)) {
        if (!caption.controlBox || !caption.close || caption.disableClose) return 0;
    }
    if (message == WM_SYSCOMMAND && command == SC_MINIMIZE &&
        (!caption.controlBox || !caption.minimize || caption.disableMinimize || options.toolWindow() || !options.border)) return 0;
    if ((message == WM_SYSCOMMAND && command == SC_MAXIMIZE) || (message == WM_NCLBUTTONDBLCLK && wparam == HTCAPTION)) {
        if (!caption.controlBox || !caption.maximize || caption.disableMaximize || options.toolWindow() || !options.border) return 0;
    }
    if (message == WM_LBUTTONDOWN && options.movable && options.dragMove) {
        const float x = GET_X_LPARAM(lparam) / form.windowScale, y = GET_Y_LPARAM(lparam) / form.windowScale - captionHeight(form);
        if (y >= 0 && !overControl(form, x, y)) {
            ReleaseCapture();
            SendMessageW(window, WM_SYSCOMMAND, SC_MOVE | HTCAPTION, 0);
            return 0;
        }
    }
    if (message == WM_NCHITTEST) {
        RECT bounds{};
        if (!GetWindowRect(window, &bounds)) return DefSubclassProc(window, message, wparam, lparam);
        const int x = GET_X_LPARAM(lparam) - bounds.left;
        const int y = GET_Y_LPARAM(lparam) - bounds.top;
        const int width = bounds.right - bounds.left, height = bounds.bottom - bounds.top;
        const int grip = static_cast<int>(std::ceil(4 * form.windowScale));
        if (options.resizable() && !IsZoomed(window)) {
            const bool left = x < grip, right = x >= width - grip, top = y < grip, bottom = y >= height - grip;
            if (top && left) return HTTOPLEFT;
            if (top && right) return HTTOPRIGHT;
            if (bottom && left) return HTBOTTOMLEFT;
            if (bottom && right) return HTBOTTOMRIGHT;
            if (left) return HTLEFT;
            if (right) return HTRIGHT;
            if (top) return HTTOP;
            if (bottom) return HTBOTTOM;
        }
        if (options.movable && y < captionHeight(form) * form.windowScale && x < width - captionCount(form) * captionButtonWidth * form.windowScale) return HTCAPTION;
        return HTCLIENT;
    }
    if (message == WM_GETMINMAXINFO) {
        const auto result = DefSubclassProc(window, message, wparam, lparam);
        auto& limits = *reinterpret_cast<MINMAXINFO*>(lparam);
        MONITORINFO monitor{sizeof(MONITORINFO)};
        if (GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor)) {
            limits.ptMaxPosition = {monitor.rcWork.left - monitor.rcMonitor.left, monitor.rcWork.top - monitor.rcMonitor.top};
            limits.ptMaxSize = {monitor.rcWork.right - monitor.rcWork.left, monitor.rcWork.bottom - monitor.rcWork.top};
        }
        limits.ptMinTrackSize = {static_cast<LONG>((captionCount(form) * captionButtonWidth + 48) * form.windowScale), static_cast<LONG>((captionHeight(form) + 32) * form.windowScale)};
        return result;
    }
    if (message == WM_SIZE && options.shape) {
        const auto result = DefSubclassProc(window, message, wparam, lparam);
        updateWindowRegion(form, window);
        return result;
    }
    if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, windowChromeProc, id);
        if (form.nativeWindow == window) {
            if (form.nativeIcon) DestroyIcon(static_cast<HICON>(form.nativeIcon));
            form.nativeIcon = nullptr;
            form.iconStream.reset();
            form.backgroundStream.reset();
            for (auto& item : form.controls) {
                if (item.dispose) item.dispose();
                if (item.nativeBitmap) DeleteObject(static_cast<HBITMAP>(item.nativeBitmap));
                item.nativeWindow = nullptr;
                item.nativeBitmap = nullptr;
            }
            form.handle = nullptr;
            form.nativeWindow = nullptr;
        }
    }
    return DefSubclassProc(window, message, wparam, lparam);
}
static void updateCaptionStyle(const Form& form) {
    const auto window = static_cast<HWND>(form.nativeWindow);
    const auto& caption = form.caption;
    auto style = GetWindowLongPtrW(window, GWL_STYLE) & ~(WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_THICKFRAME);
    if (form.options.resizable()) style |= WS_THICKFRAME;
    if (caption.controlBox && form.options.border) {
        style |= WS_SYSMENU;
        if (!form.options.toolWindow() && caption.minimize && !caption.disableMinimize) style |= WS_MINIMIZEBOX;
        if (!form.options.toolWindow() && caption.maximize && !caption.disableMaximize) style |= WS_MAXIMIZEBOX;
    }
    SetLastError(0);
    if (!SetWindowLongPtrW(window, GWL_STYLE, style) && GetLastError()) fail("Cannot update EUI window style");
    if (!SetWindowPos(window, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED)) fail("Cannot update EUI window frame");
    const auto menu = caption.controlBox && form.options.border ? GetSystemMenu(window, FALSE) : nullptr;
    if (menu) {
        EnableMenuItem(menu, SC_CLOSE, MF_BYCOMMAND | (caption.close && !caption.disableClose ? MF_ENABLED : MF_GRAYED));
    }
}
static void applyWindowPresentation(const Form& form) {
    const auto window = static_cast<HWND>(form.nativeWindow);
    auto style = GetWindowLongPtrW(window, GWL_EXSTYLE) & ~(WS_EX_APPWINDOW | WS_EX_TOOLWINDOW);
    style |= form.options.showInTaskbar && !form.options.toolWindow() ? WS_EX_APPWINDOW : WS_EX_TOOLWINDOW;
    SetWindowLongPtrW(window, GWL_EXSTYLE, style);
    SetWindowPos(window, form.options.topmost ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0,
        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);
    EnableWindow(window, !form.options.disabled);
}
static void initializeWindowIcon(Form& form);
static void initializeChrome(Form& form) {
    const auto window = static_cast<HWND>(form.nativeWindow);
    if (GetPropW(window, L"ycIDE.EUI.form") == &form) return;
    int width = 0, height = 0;
    glfwGetWindowSize(form.handle, &width, &height);
    if (!SetPropW(window, L"ycIDE.EUI.form", &form) ||
        !SetWindowSubclass(window, windowChromeProc, 1, reinterpret_cast<DWORD_PTR>(&form))) fail("Cannot register EUI window chrome");
    // Child windows have no decorated option in the SDK; change them before their first visible frame.
    glfwSetWindowAttrib(form.handle, GLFW_DECORATED, GLFW_FALSE);
    updateCaptionStyle(form);
    glfwSetWindowSize(form.handle, width, height);
    applyWindowPresentation(form);
    if (form.options.startPosition == 0) glfwSetWindowPos(form.handle, form.options.left, form.options.top);
    if (form.options.startPosition == 1) {
        MONITORINFO monitor{sizeof(MONITORINFO)};
        if (GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor)) {
            const auto& area = monitor.rcWork;
            glfwSetWindowPos(form.handle, area.left + (area.right - area.left - width) / 2,
                area.top + (area.bottom - area.top - height) / 2);
        }
    }
    updateWindowRegion(form, window);
    initializeWindowIcon(form);
}
static Control& control(const char* name) {
    Control* found = nullptr;
    for (auto& form : forms()) for (auto& item : form.controls) if (item.name == name) {
        if (found) fail("Ambiguous EUI control name: " + std::string(name));
        found = &item;
    }
    if (!found) fail("Unknown EUI control: " + std::string(name));
    if (found->type == "EuiScript") fail("Nonvisual script components require their library property/method API: " + std::string(name));
    return *found;
}
static Form* form(const char* name) {
    for (auto& item : forms()) if (item.name == name) return &item;
    return nullptr;
}
static bool* captionProperty(Form::Caption& caption, const std::string& key) {
    if (key == "controlBox") return &caption.controlBox;
    if (key == "minimizeButton") return &caption.minimize;
    if (key == "maximizeButton") return &caption.maximize;
    if (key == "closeButton") return &caption.close;
    if (key == "disableMinimizeButton") return &caption.disableMinimize;
    if (key == "disableMaximizeButton") return &caption.disableMaximize;
    if (key == "disableCloseButton") return &caption.disableClose;
    return nullptr;
}
static bool* windowFlag(Form::Options& options, const std::string& key) {
    if (key == "visible") return &options.visible;
    if (key == "disabled") return &options.disabled;
    if (key == "movable") return &options.movable;
    if (key == "enterAsTab") return &options.enterAsTab;
    if (key == "escClose") return &options.escClose;
    if (key == "showInTaskbar") return &options.showInTaskbar;
    if (key == "dragMove") return &options.dragMove;
    if (key == "topmost") return &options.topmost;
    if (key == "keepCaptionActive") return &options.keepCaptionActive;
    return nullptr;
}
static std::wstring toWide(const std::string& value) {
    if (value.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.c_str(), -1, nullptr, 0);
    if (size <= 0) fail("Invalid UTF-8 in EUI control text");
    std::wstring wide(size, L'\0');
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.c_str(), -1, wide.data(), size)) fail("Cannot convert EUI control text");
    wide.pop_back();
    return wide;
}
static void openWindowHelp(const Form& form) {
    std::filesystem::path file;
    if (form.options.helpFile.empty()) {
        std::wstring executable(32768, L'\0');
        const auto length = GetModuleFileNameW(nullptr, executable.data(), static_cast<DWORD>(executable.size()));
        if (!length || length == executable.size()) return;
        executable.resize(length);
        file = std::move(executable);
        file.replace_extension(L".chm");
        if (GetFileAttributesW(file.c_str()) == INVALID_FILE_ATTRIBUTES) file.replace_extension(L".hlp");
    } else {
        file = toWide(eui::platform::resolveResourcePath(form.options.helpFile));
    }
    const auto window = static_cast<HWND>(form.nativeWindow);
    const auto context = static_cast<DWORD_PTR>(form.options.helpContext);
    if (file.extension() == L".chm") {
        static const auto module = LoadLibraryExW(L"hhctrl.ocx", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
        static const auto htmlHelp = module ? reinterpret_cast<decltype(&HtmlHelpW)>(GetProcAddress(module, "HtmlHelpW")) : nullptr;
        if (htmlHelp && htmlHelp(window, file.c_str(), context ? HH_HELP_CONTEXT : HH_DISPLAY_TOC, context)) return;
    } else if (GetFileAttributesW(file.c_str()) != INVALID_FILE_ATTRIBUTES &&
        WinHelpW(window, file.c_str(), context ? HELP_CONTEXT : HELP_FINDER, context)) return;
    MessageBoxW(window, L"无法打开帮助文件。请检查文件和 Windows 帮助查看器。", L"帮助", MB_OK | MB_ICONINFORMATION);
}
static std::string toUtf8(const wchar_t* value) {
    if (!value || !*value) return {};
    const int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value, -1, nullptr, 0, nullptr, nullptr);
    if (size <= 0) fail("Cannot convert native control text to UTF-8");
    std::string result(size, '\0');
    if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value, -1, result.data(), size, nullptr, nullptr))
        fail("Cannot convert native control text to UTF-8");
    result.pop_back();
    return result;
}
static bool isWin32Control(const Control& item) {
    return item.type.rfind("Win32", 0) == 0;
}
static const wchar_t* nativeControlClass(const Control& item) {
    if (item.type == "Win32Button" || item.type == "Win32Checkbox" ||
        item.type == "Win32Radio" || item.type == "Win32Group") return L"BUTTON";
    if (item.type == "Win32Edit") return L"EDIT";
    if (item.type == "Win32Label" || item.type == "Win32Image") return L"STATIC";
    if (item.type == "Win32Slider") return TRACKBAR_CLASSW;
    if (item.type == "Win32Progress") return PROGRESS_CLASSW;
    return nullptr;
}
static DWORD nativeControlStyle(const Control& item) {
    DWORD style = WS_CHILD | WS_CLIPSIBLINGS;
    if (item.type == "Win32Button") return style | WS_TABSTOP | BS_PUSHBUTTON;
    if (item.type == "Win32Checkbox") return style | WS_TABSTOP | BS_AUTOCHECKBOX;
    if (item.type == "Win32Radio") return style | WS_TABSTOP | BS_AUTORADIOBUTTON;
    if (item.type == "Win32Group") return style | BS_GROUPBOX;
    if (item.type == "Win32Edit")
        return style | WS_TABSTOP | ES_LEFT | ES_AUTOHSCROLL |
            (item.multiline ? ES_MULTILINE | ES_AUTOVSCROLL | WS_VSCROLL : 0);
    if (item.type == "Win32Label") return style | SS_LEFT;
    if (item.type == "Win32Image") return style | SS_BITMAP | SS_CENTERIMAGE;
    if (item.type == "Win32Slider") return style | WS_TABSTOP | TBS_AUTOTICKS;
    if (item.type == "Win32Progress") return style;
    return style;
}
static ULONG_PTR gdiplusToken = 0;
static void ensureGdiplus() {
    if (gdiplusToken) return;
    Gdiplus::GdiplusStartupInput input;
    if (Gdiplus::GdiplusStartup(&gdiplusToken, &input, nullptr) != Gdiplus::Ok)
        fail("Cannot initialize GDI+ for the native image control");
}
static void initializeWindowIcon(Form& form) {
    if (form.options.iconImage.empty()) return;
    const auto path = toWide(eui::platform::resolveResourcePath(form.options.iconImage));
    ensureGdiplus();
    HICON icon = nullptr;
    if (form.options.iconImage.size() >= 4 && form.options.iconImage.substr(form.options.iconImage.size() - 4) == ".ico") {
        icon = static_cast<HICON>(LoadImageW(nullptr, path.c_str(), IMAGE_ICON, 32, 32, LR_LOADFROMFILE));
    } else {
        Gdiplus::Bitmap source(path.c_str());
        if (source.GetLastStatus() != Gdiplus::Ok) fail("Cannot decode EUI window icon: " + form.name);
        Gdiplus::Bitmap resized(32, 32, PixelFormat32bppARGB);
        {
            Gdiplus::Graphics graphics(&resized);
            graphics.DrawImage(&source, 0, 0, 32, 32);
        }
        resized.GetHICON(&icon);
    }
    if (!icon) fail("Cannot load EUI window icon: " + form.name);
    form.nativeIcon = icon;
    const auto window = static_cast<HWND>(form.nativeWindow);
    SendMessageW(window, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(icon));
    SendMessageW(window, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(icon));
    Gdiplus::Bitmap bitmap(icon);
    auto pixels = std::make_shared<std::vector<std::uint8_t>>(32 * 32 * 4);
    for (int y = 0; y < 32; ++y) for (int x = 0; x < 32; ++x) {
        Gdiplus::Color pixel;
        bitmap.GetPixel(x, y, &pixel);
        const int offset = (y * 32 + x) * 4;
        (*pixels)[offset] = pixel.GetR();
        (*pixels)[offset + 1] = pixel.GetG();
        (*pixels)[offset + 2] = pixel.GetB();
        (*pixels)[offset + 3] = pixel.GetA();
    }
    form.iconStream = std::make_shared<core::render::ImageStream>();
    form.iconStream->submit({pixels, 32, 32, 128});
}

static void composeBackground(Form& form, eui::Ui& ui, float width, float height) {
    const auto& options = form.options;
    if (options.backgroundImage.empty() || width <= 0 || height <= 0) return;
    const auto path = eui::platform::resolveResourcePath(options.backgroundImage);
    const auto id = form.name + ".backgroundImage";
    if (options.backgroundMode == 3) {
        ui.image(id).size(width, height).source(path).stretch().build();
        return;
    }
    const auto image = core::render::image::loadStaticImageFromPath(path, false);
    if (!image || image->width <= 0 || image->height <= 0) return;
    if (options.backgroundMode != 1) {
        const bool centered = options.backgroundMode == 2;
        ui.image(id).position(centered ? (width - image->width) / 2 : 0, centered ? (height - image->height) / 2 : 0)
            .size(image->width, image->height).source(path).stretch().build();
        return;
    }
    const auto tileWidth = static_cast<std::uint32_t>(std::clamp(std::ceil(width), 1.0f, 8192.0f));
    const auto tileHeight = static_cast<std::uint32_t>(std::clamp(std::ceil(height), 1.0f, 8192.0f));
    if (!form.backgroundStream || form.backgroundPixelWidth != static_cast<int>(tileWidth) || form.backgroundPixelHeight != static_cast<int>(tileHeight)) {
        const size_t stride = tileWidth * 4;
        const size_t sourceStride = static_cast<size_t>(image->width) * 4;
        auto pixels = std::make_shared<std::vector<std::uint8_t>>(stride * tileHeight);
        for (std::uint32_t y = 0; y < tileHeight; ++y) {
            auto* row = pixels->data() + stride * y;
            const auto* source = image->pixels.get() + sourceStride * (y % image->height);
            auto copied = std::min(stride, sourceStride);
            std::memcpy(row, source, copied);
            while (copied < stride) {
                const auto count = std::min(copied, stride - copied);
                std::memcpy(row + copied, row, count);
                copied += count;
            }
        }
        form.backgroundStream = std::make_shared<core::render::ImageStream>();
        form.backgroundStream->submit({pixels, tileWidth, tileHeight, static_cast<std::uint32_t>(stride)});
        form.backgroundPixelWidth = static_cast<int>(tileWidth);
        form.backgroundPixelHeight = static_cast<int>(tileHeight);
    }
    ui.image(id).size(width, height).stream(form.backgroundStream).stretch().build();
}
static void syncNativeImage(Control& item) {
    if (item.type != "Win32Image" || !item.nativeWindow || !IsWindow(static_cast<HWND>(item.nativeWindow)) ||
        item.nativeText == item.text) return;
    if (item.nativeBitmap) {
        SendMessageW(static_cast<HWND>(item.nativeWindow), STM_SETIMAGE, IMAGE_BITMAP, 0);
        DeleteObject(static_cast<HBITMAP>(item.nativeBitmap));
        item.nativeBitmap = nullptr;
    }
    if (!item.text.empty()) {
        ensureGdiplus();
        const auto path = toWide(eui::platform::resolveResourcePath(item.text));
        Gdiplus::Bitmap image(path.c_str());
        if (image.GetLastStatus() != Gdiplus::Ok) fail("Cannot load image for native control: " + item.name);
        HBITMAP bitmap = nullptr;
        if (image.GetHBITMAP(Gdiplus::Color(0, 0, 0, 0), &bitmap) != Gdiplus::Ok || !bitmap)
            fail("Cannot create native bitmap for control: " + item.name);
        item.nativeBitmap = bitmap;
        SendMessageW(static_cast<HWND>(item.nativeWindow), STM_SETIMAGE, IMAGE_BITMAP, reinterpret_cast<LPARAM>(bitmap));
    }
    item.nativeText = item.text;
}
static bool handleNativeControlMessage(Form& form, UINT message, WPARAM wparam, LPARAM lparam) {
    Control* item = nullptr;
    if (message == WM_COMMAND && lparam) {
        const auto child = reinterpret_cast<HWND>(lparam);
        const auto code = HIWORD(wparam);
        const auto found = std::find_if(form.controls.begin(), form.controls.end(), [child](const Control& control) {
            return control.nativeWindow == child && isWin32Control(control);
        });
        if (found == form.controls.end()) return false;
        item = &*found;
        if ((item->type == "Win32Edit" && code != EN_CHANGE) ||
            (item->type != "Win32Edit" && code != BN_CLICKED)) return false;
        if (item->type == "Win32Edit") {
            const int length = GetWindowTextLengthW(child);
            std::wstring text(static_cast<std::size_t>(length) + 1, L'\0');
            GetWindowTextW(child, text.data(), length + 1);
            item->nativeText = toUtf8(text.c_str());
        } else if (item->type == "Win32Checkbox" || item->type == "Win32Radio") {
            item->checked = SendMessageW(child, BM_GETCHECK, 0, 0) == BST_CHECKED;
            if (item->type == "Win32Radio" && item->checked) {
                for (auto& owner : forms()) for (auto& candidate : owner.controls) {
                    if (&candidate != item && candidate.type == "Win32Radio" && candidate.radioGroup == item->radioGroup) {
                        candidate.checked = false;
                        if (candidate.nativeWindow) SendMessageW(static_cast<HWND>(candidate.nativeWindow), BM_SETCHECK, BST_UNCHECKED, 0);
                    }
                }
            }
        }
    } else if (message == WM_HSCROLL && lparam) {
        const auto child = reinterpret_cast<HWND>(lparam);
        const auto found = std::find_if(form.controls.begin(), form.controls.end(), [child](const Control& control) {
            return control.nativeWindow == child && control.type == "Win32Slider";
        });
        if (found == form.controls.end()) return false;
        item = &*found;
        item->value = static_cast<int>(SendMessageW(child, TBM_GETPOS, 0, 0));
    } else {
        return false;
    }
    if (item->event) item->event();
    app::requestUpdate();
    return true;
}
static void composeNativeControl(Form& form, Control& item) {
    if (isWin32Control(item)) {
        static bool initialized = false;
        if (!initialized) {
            INITCOMMONCONTROLSEX controls{sizeof(INITCOMMONCONTROLSEX), ICC_BAR_CLASSES};
            if (!InitCommonControlsEx(&controls)) fail("Cannot initialize native common controls");
            initialized = true;
        }
        auto window = static_cast<HWND>(item.nativeWindow);
        if (!window || !IsWindow(window)) {
            const auto* controlClass = nativeControlClass(item);
            if (!controlClass) fail("Unregistered Win32 control adapter: " + item.type);
            const std::wstring text = item.type == "Win32Image" ? L"" : toWide(item.text);
            window = CreateWindowExW(0, controlClass, text.c_str(), nativeControlStyle(item),
                0, 0, 0, 0, static_cast<HWND>(form.nativeWindow),
                reinterpret_cast<HMENU>(static_cast<INT_PTR>(item.nativeId)), GetModuleHandleW(nullptr), nullptr);
            if (!window) fail("Cannot create Win32 child control: " + item.name);
            item.nativeWindow = window;
            item.nativeText = item.type == "Win32Image" ? std::string() : item.text;
            if (item.type == "Win32Checkbox" || item.type == "Win32Radio")
                SendMessageW(window, BM_SETCHECK, item.checked ? BST_CHECKED : BST_UNCHECKED, 0);
        }
        if (item.type != "Win32Image" && item.nativeText != item.text) {
            if (!SetWindowTextW(window, toWide(item.text).c_str())) fail("Cannot update Win32 control: " + item.name);
            item.nativeText = item.text;
        }
        if (item.type == "Win32Image") syncNativeImage(item);
        if (item.type == "Win32Slider") {
            SendMessageW(window, TBM_SETRANGE, TRUE, MAKELPARAM(item.minimum, item.maximum));
            SendMessageW(window, TBM_SETPOS, TRUE, item.value);
        } else if (item.type == "Win32Progress") {
            SendMessageW(window, PBM_SETRANGE32, item.minimum, item.maximum);
            SendMessageW(window, PBM_SETPOS, item.value, 0);
        }
        if (item.type == "Win32Checkbox" || item.type == "Win32Radio")
            SendMessageW(window, BM_SETCHECK, item.checked ? BST_CHECKED : BST_UNCHECKED, 0);
        const float scale = form.windowScale > 0 ? form.windowScale : 1;
        const int left = static_cast<int>(std::round(item.left * scale));
        const int top = static_cast<int>(std::round((item.top + captionHeight(form)) * scale));
        const int width = static_cast<int>(std::round(item.width * scale));
        const int height = static_cast<int>(std::round(item.height * scale));
        if (!SetWindowPos(window, nullptr, left, top, width, height, SWP_NOZORDER | SWP_NOACTIVATE))
            fail("Cannot position Win32 child control: " + item.name);
        ShowWindow(window, item.visible ? SW_SHOWNA : SW_HIDE);
        EnableWindow(window, !item.disabled);
        return;
    }
    if (item.type != "EuiWebView") return;
#if defined(YC_EUI_HAS_WEBVIEW2)
    static bool registered = false;
    if (!registered) {
        webview2_register_window_units(GetModuleHandleW(nullptr));
        registered = true;
    }
    auto window = static_cast<HWND>(item.nativeWindow);
    if (!window || !IsWindow(window)) {
        const std::wstring text = toWide(item.text);
        window = CreateWindowExW(0, L"YcWebView2Host", text.c_str(),
            WS_CHILD | WS_CLIPSIBLINGS | WS_TABSTOP | (item.visible ? WS_VISIBLE : 0),
            0, 0, 0, 0, static_cast<HWND>(form.nativeWindow),
            reinterpret_cast<HMENU>(static_cast<INT_PTR>(item.nativeId)), GetModuleHandleW(nullptr), nullptr);
        if (!window) fail("Cannot create WebView2 child window for EUI control: " + item.name);
        item.nativeWindow = window;
        item.nativeText = item.text;
    }
    if (item.nativeText != item.text) {
        if (!SetWindowTextW(window, toWide(item.text).c_str())) fail("Cannot update WebView2 control: " + item.name);
        item.nativeText = item.text;
    }
    const float scale = form.windowScale > 0 ? form.windowScale : 1;
    const int left = static_cast<int>(std::round(item.left * scale));
    const int top = static_cast<int>(std::round((item.top + captionHeight(form)) * scale));
    const int width = static_cast<int>(std::round(item.width * scale));
    const int height = static_cast<int>(std::round(item.height * scale));
    if (!SetWindowPos(window, nullptr, left, top, width, height, SWP_NOZORDER | SWP_NOACTIVATE)) fail("Cannot position WebView2 child window: " + item.name);
    ShowWindow(window, item.visible ? SW_SHOWNA : SW_HIDE);
    EnableWindow(window, !item.disabled);
#else
    fail("WebView2 browser control was compiled without its support-library implementation");
#endif
}
void composeForm(std::size_t index, eui::Ui& ui, const eui::Screen& screen) {
    auto& form = forms().at(index);
    form.handle = glfwGetCurrentContext();
    form.nativeWindow = glfwGetWin32Window(form.handle);
    int nativeWidth = 0, nativeHeight = 0;
    glfwGetWindowSize(form.handle, &nativeWidth, &nativeHeight);
    form.windowScale = screen.width > 0 ? nativeWidth / screen.width : 1;
    initializeChrome(form);
    form.pending = false;
    if (!form.created) {
        form.created = true;
        for (auto& item : form.controls) {
            if (item.initialize) item.initialize();
            if (item.type == "EuiWebView" || isWin32Control(item)) composeNativeControl(form, item);
        }
        if (form.onCreated) form.onCreated();
    }
    const auto theme = projectTheme(form.dark);
    const auto height = captionHeight(form);
    const auto color = static_cast<COLORREF>(form.options.backgroundColor);
    const core::Color background = color ? core::Color{GetRValue(color) / 255.0f, GetGValue(color) / 255.0f, GetBValue(color) / 255.0f, 1} : theme.background;
    ui.stack(form.name).size(screen.width, screen.height).content([&] {
        ui.rect(form.name + ".background").fill().color(background).build();
        if (height > 0) ui.stack(form.name + ".titlebar").size(screen.width, height).clip().content([&] {
            ui.rect(form.name + ".titlebar.background").fill().color(theme.surface).build();
            auto titleColor = theme.text;
            if (!form.options.keepCaptionActive && GetActiveWindow() != static_cast<HWND>(form.nativeWindow)) titleColor.a *= 0.6f;
            const auto& buttons = form.caption;
            float nextButton = screen.width - captionCount(form) * captionButtonWidth;
            const bool showIcon = form.iconStream && !form.options.toolWindow();
            if (showIcon) ui.image(form.name + ".icon").position(12, (height - 16) / 2).size(16, 16).stream(form.iconStream).contain().build();
            const float titleLeft = showIcon ? 34 : 12;
            ui.text(form.name + ".title").position(titleLeft, 0).size(std::max(0.0f, nextButton - titleLeft - 12), height)
                .text(form.title).fontSize(titleFontSize).fontWeight(400).verticalAlign(core::VerticalAlign::Center).color(titleColor).build();
            const auto caption = [&](bool visible, bool disabled, const char* id, const char* iconPath, const char* label, std::function<void()> action) {
                if (!buttons.controlBox || !visible) return;
                auto style = components::ButtonStyle(theme, false);
                style.normal = theme.surface;
                style.hover = theme.surfaceHover;
                style.pressed = theme.surfaceActive;
                style.shadow.enabled = false;
                style.border.width = 0;
                style.radius = 0;
                style.pressScale = 1;
                const auto key = form.name + id;
                components::button(ui, key).position(nextButton, 0)
                    .size(captionButtonWidth, height).theme(theme, false).style(style)
                    .text("").accessibleName(label).disabled(disabled)
                    .onClick([action] { action(); app::requestUpdate(); }).build();
                const auto channel = [](float value) { return std::to_string(static_cast<int>(std::round(value * 255))); };
                const auto svg = std::string("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 12 12\"><path d=\"")
                    + iconPath + "\" fill=\"none\" stroke=\"rgb(" + channel(titleColor.r) + "," + channel(titleColor.g) + "," + channel(titleColor.b)
                    + ")\" stroke-opacity=\"" + std::to_string(titleColor.a * (disabled ? 0.35f : 1.0f)) + "\"/></svg>";
                ui.svg(key + ".captionIcon").source(svg).position(nextButton + (captionButtonWidth - captionIconSize) / 2, (height - captionIconSize) / 2)
                    .size(captionIconSize, captionIconSize).build();
                nextButton += captionButtonWidth;
            };
            caption(!form.options.toolWindow() && buttons.minimize, buttons.disableMinimize, ".minimize", captionIconPaths::minimize, "最小化", [&form] { glfwIconifyWindow(form.handle); });
            const bool maximized = IsZoomed(static_cast<HWND>(form.nativeWindow));
            caption(!form.options.toolWindow() && buttons.maximize, buttons.disableMaximize, ".maximize", maximized ? captionIconPaths::restore : captionIconPaths::maximize, maximized ? "还原" : "最大化", [&form] {
                if (IsZoomed(static_cast<HWND>(form.nativeWindow))) glfwRestoreWindow(form.handle);
                else glfwMaximizeWindow(form.handle);
            });
            caption(buttons.close, buttons.disableClose, ".close", captionIconPaths::close, "关闭", [&form] { glfwSetWindowShouldClose(form.handle, GLFW_TRUE); });
            ui.rect(form.name + ".titlebar.separator").position(0, height - windowBorderWidth)
                .size(screen.width, windowBorderWidth).color(theme.border).build();
        }).build();
        ui.stack(form.name + ".client").position(0, height)
            .size(screen.width, std::max(0.0f, screen.height - height)).clip().content([&] {
                composeBackground(form, ui, screen.width, screen.height - height);
                for (auto& item : form.controls) {
                    if (item.type == "EuiScript") continue;
                    if (item.type == "EuiWebView" || isWin32Control(item)) {
                        composeNativeControl(form, item);
                        continue;
                    }
                    if (!item.visible) continue;
                    auto* control = &item;
                    if (item.type == "EuiButton") {
                        components::button(ui, item.name).position(item.left, item.top).size(item.width, item.height)
                            .theme(theme).fontSize(theme.metrics.typography.body).text(item.text)
                            .textColor(project_buttonText(form.dark)).colors(theme.primary, project_buttonHover(form.dark), project_buttonPressed(form.dark))
                            .accessibleName(item.text.empty() ? item.name : item.text).disabled(item.disabled)
                            .onClick([control] { if (control->event) control->event(); app::requestUpdate(); }).build();
                    } else if (item.type == "EuiWebButton") {
                        components::button(ui, item.name).position(item.left, item.top).size(item.width, item.height)
                            .theme(theme).fontSize(theme.metrics.typography.body).text(item.text)
                            .textColor(project_buttonText(form.dark)).colors(theme.primary, project_buttonHover(form.dark), project_buttonPressed(form.dark))
                            .accessibleName(item.text.empty() ? item.name : item.text).disabled(item.disabled)
                            .onClick([control] { if (control->event) control->event(); app::requestUpdate(); }).build();
                    } else if (item.type == "EuiInput") {
                        if (item.disabled) {
                            ui.rect(item.name + ".disabled").position(item.left, item.top).size(item.width, item.height)
                                .color(theme.surfaceHover).border(1, theme.border).radius(theme.metrics.radius.control).build();
                            ui.text(item.name + ".disabledText").position(item.left + theme.metrics.spacing.control, item.top + theme.metrics.spacing.small)
                                .size(std::max(0.0f, item.width - theme.metrics.spacing.large), item.height)
                                .text(item.text).color(theme.text).fontSize(theme.metrics.typography.body).build();
                            continue;
                        }
                        ui.stack(item.name + ".enabled").position(item.left, item.top).size(item.width, item.height)
                            .disabled(item.disabled).content([&] {
                                components::input(ui, item.name).size(item.width, item.height).theme(theme)
                                    .multiline(item.multiline).scrollbar(item.multiline).accessibleName(item.name)
                                    .value(item.text).onChange([control](const std::string& value) {
                                        control->text = value;
                                        if (control->event) control->event();
                                        app::requestUpdate();
                                    }).build();
                            }).build();
                    } else if (item.type == "EuiWebEdit") {
                        if (item.disabled) {
                            ui.rect(item.name + ".disabled").position(item.left, item.top).size(item.width, item.height)
                                .color(theme.surfaceHover).border(1, theme.border).radius(theme.metrics.radius.control).build();
                            ui.text(item.name + ".disabledText").position(item.left + theme.metrics.spacing.control, item.top + theme.metrics.spacing.small)
                                .size(std::max(0.0f, item.width - theme.metrics.spacing.large), item.height)
                                .text(item.text).color(theme.text).fontSize(theme.metrics.typography.body).build();
                            continue;
                        }
                        ui.stack(item.name + ".enabled").position(item.left, item.top).size(item.width, item.height)
                            .content([&] {
                                components::input(ui, item.name).size(item.width, item.height).theme(theme)
                                    .accessibleName(item.name).value(item.text).onChange([control](const std::string& value) {
                                        control->text = value;
                                        if (control->event) control->event();
                                        app::requestUpdate();
                                    }).build();
                            }).build();
                    } else if (item.type == "EuiLabel") {
                        ui.text(item.name).position(item.left, item.top).size(item.width, item.height)
                            .text(item.text).color(theme.text).fontSize(theme.metrics.typography.body).build();
                    } else if (item.type == "EuiImage") {
                        if (item.text.empty()) continue;
                        components::image(ui, item.name, theme).position(item.left, item.top).size(item.width, item.height)
                            .source(eui::platform::resolveResourcePath(item.text)).contain().build();
                    } else if (item.type == "EuiCheckbox") {
                        ui.stack(item.name + ".placement").position(item.left, item.top).size(item.width, item.height).content([&] {
                            components::checkbox(ui, item.name).size(item.width, item.height)
                                .theme(theme).text(item.text).accessibleName(item.text.empty() ? item.name : item.text)
                                .checked(item.checked).disabled(item.disabled)
                                .onChange([control](bool checked) {
                                    control->checked = checked;
                                    if (control->event) control->event();
                                    app::requestUpdate();
                                }).build();
                        }).build();
                    } else if (item.type == "EuiRadio") {
                        ui.stack(item.name + ".placement").position(item.left, item.top).size(item.width, item.height).content([&] {
                            components::radio(ui, item.name).size(item.width, item.height)
                                .theme(theme).text(item.text).accessibleName(item.text.empty() ? item.name : item.text)
                                .group(item.radioGroup).selected(item.checked).disabled(item.disabled)
                                .onChange([control](bool selected) {
                                    if (!selected) return;
                                    for (auto& owner : forms()) for (auto& candidate : owner.controls)
                                        if (candidate.type == "EuiRadio" && candidate.radioGroup == control->radioGroup)
                                            candidate.checked = &candidate == control;
                                    if (control->event) control->event();
                                    app::requestUpdate();
                                }).build();
                        }).build();
                    } else if (item.type == "EuiSlider") {
                        const float range = static_cast<float>(control->maximum) - control->minimum;
                        const float normalized = std::clamp((static_cast<float>(control->value) - control->minimum) / range, 0.0f, 1.0f);
                        ui.stack(item.name + ".placement").position(item.left, item.top).size(item.width, item.height).content([&] {
                            components::slider(ui, item.name).size(item.width, item.height)
                                .theme(theme).accessibleName(item.text.empty() ? item.name : item.text).value(normalized).disabled(item.disabled)
                                .onChange([control](float value) {
                                    const double range = static_cast<double>(control->maximum) - control->minimum;
                                    control->value = static_cast<int>(control->minimum + std::round(value * range));
                                    if (control->event) control->event();
                                    app::requestUpdate();
                                }).build();
                        }).build();
                    } else if (item.type == "EuiProgress") {
                        const float range = static_cast<float>(control->maximum) - control->minimum;
                        const float normalized = std::clamp((static_cast<float>(control->value) - control->minimum) / range, 0.0f, 1.0f);
                        ui.stack(item.name + ".placement").position(item.left, item.top).size(item.width, item.height).content([&] {
                            components::progress(ui, item.name).size(item.width, item.height)
                                .theme(theme).value(normalized).build();
                        }).build();
                    } else if (item.type == "EuiGroup") {
                        ui.stack(item.name).position(item.left, item.top).size(item.width, item.height).content([&] {
                            ui.rect(item.name + ".outline").fill().color(theme.background)
                                .border(1, theme.border).build();
                            if (!item.text.empty()) {
                                const float labelWidth = std::min(std::max(0.0f, item.width - theme.metrics.spacing.large),
                                    core::TextPrimitive::measureTextWidth(item.text, {}, theme.metrics.typography.body, 400) + theme.metrics.spacing.control);
                                ui.rect(item.name + ".labelBackground").position(theme.metrics.spacing.control, 0)
                                    .size(labelWidth, theme.metrics.typography.body + theme.metrics.spacing.small)
                                    .color(theme.background).build();
                                ui.text(item.name + ".label").position(theme.metrics.spacing.large, 0)
                                    .size(std::max(0.0f, labelWidth - theme.metrics.spacing.control), theme.metrics.typography.body + theme.metrics.spacing.small)
                                    .text(item.text).fontSize(theme.metrics.typography.body).color(theme.text).build();
                            }
                        }).build();
                    } else fail("Unregistered EUI component: " + item.type);
                }
        }).build();
        if (form.options.border) ui.rect(form.name + ".border").fill().color(core::Color{0, 0, 0, 0}).border(windowBorderWidth, theme.border).build();
    }).build();
}
}

extern "C" const char* eui_GetText(const char* name) {
    if (auto* form = yc_eui::form(name)) return form->title.c_str();
    auto& item = yc_eui::control(name);
    if (yc_eui::isWin32Control(item) && item.type != "Win32Image" && item.nativeWindow && IsWindow(static_cast<HWND>(item.nativeWindow))) {
        const int length = GetWindowTextLengthW(static_cast<HWND>(item.nativeWindow));
        std::wstring text(static_cast<std::size_t>(length) + 1, L'\0');
        GetWindowTextW(static_cast<HWND>(item.nativeWindow), text.data(), length + 1);
        item.nativeText = yc_eui::toUtf8(text.c_str());
    }
    return (yc_eui::isWin32Control(item) ? item.nativeText : item.text).c_str();
}
extern "C" void eui_SetText(const char* name, const char* text) {
    if (auto* form = yc_eui::form(name)) {
        form->title = text;
        // GLFW is the explicitly selected backend, not a control HWND.
        if (yc_eui::isOpen(*form)) glfwSetWindowTitle(form->handle, text);
    } else {
        auto& control = yc_eui::control(name);
        const bool changed = control.text != text;
        control.text = text;
        if (yc_eui::isWin32Control(control)) {
            if (control.type == "Win32Image") {
                yc_eui::syncNativeImage(control);
            } else if (control.nativeWindow && IsWindow(static_cast<HWND>(control.nativeWindow)) &&
                !SetWindowTextW(static_cast<HWND>(control.nativeWindow), yc_eui::toWide(control.text).c_str())) {
                yc_eui::fail("Cannot update Win32 control text: " + control.name);
            }
            control.nativeText = control.text;
        }
        if (changed && control.type == "EuiInput" && control.event) control.event();
    }
    app::requestUpdate();
}
extern "C" int eui_GetNumber(const char* name, const char* property) {
    const std::string key(property);
    if (auto* form = yc_eui::form(name)) {
        if (key == "dark") return form->dark;
        if (const auto enabled = yc_eui::captionProperty(form->caption, key)) return *enabled;
        if (const auto enabled = yc_eui::windowFlag(form->options, key)) return *enabled;
        if (key == "left" || key == "top") {
            int left = form->options.left, top = form->options.top;
            if (yc_eui::isOpen(*form)) glfwGetWindowPos(form->handle, &left, &top);
            return key == "left" ? left : top;
        }
        if (key == "width" || key == "height") {
            int width = form->width, height = form->height;
            if (yc_eui::isOpen(*form)) {
                glfwGetWindowSize(form->handle, &width, &height);
                width = static_cast<int>(std::round(width / form->windowScale));
                height = static_cast<int>(std::round(height / form->windowScale)) - static_cast<int>(yc_eui::captionHeight(*form));
            }
            return key == "width" ? width : height;
        }
        yc_eui::fail("Unsupported EUI window property: " + key);
    }
    const auto& item = yc_eui::control(name);
    if (key == "left") return static_cast<int>(item.left);
    if (key == "top") return static_cast<int>(item.top);
    if (key == "width") return static_cast<int>(item.width);
    if (key == "height") return static_cast<int>(item.height);
    if (key == "visible") return item.visible;
    if (key == "disabled") return item.disabled;
    if (key == "multiline") return item.multiline;
    if (key == "checked" && (item.type == "EuiCheckbox" || item.type == "EuiRadio" || item.type == "Win32Checkbox" || item.type == "Win32Radio")) return item.checked;
    if (key == "value" && (item.type == "EuiSlider" || item.type == "EuiProgress" || item.type == "Win32Slider" || item.type == "Win32Progress")) return item.value;
    if (key == "min" && (item.type == "EuiSlider" || item.type == "EuiProgress" || item.type == "Win32Slider" || item.type == "Win32Progress")) return item.minimum;
    if (key == "max" && (item.type == "EuiSlider" || item.type == "EuiProgress" || item.type == "Win32Slider" || item.type == "Win32Progress")) return item.maximum;
    yc_eui::fail("Unsupported EUI control property: " + key);
}
extern "C" void eui_SetNumber(const char* name, const char* property, int value) {
    const std::string key(property);
    if (auto* form = yc_eui::form(name)) {
        if (key == "dark") form->dark = value != 0;
        else if (const auto enabled = yc_eui::captionProperty(form->caption, key)) {
            *enabled = value != 0;
            if (yc_eui::isOpen(*form)) yc_eui::updateCaptionStyle(*form);
        }
        else if (const auto enabled = yc_eui::windowFlag(form->options, key)) {
            *enabled = value != 0;
            if (yc_eui::isOpen(*form)) {
                if (key == "visible") {
                    if (*enabled) glfwShowWindow(form->handle);
                    else glfwHideWindow(form->handle);
                } else if (key == "disabled" || key == "showInTaskbar" || key == "topmost") {
                    yc_eui::applyWindowPresentation(*form);
                }
            }
        }
        else if (key == "left" || key == "top") {
            form->options.left = key == "left" ? value : eui_GetNumber(name, "left");
            form->options.top = key == "top" ? value : eui_GetNumber(name, "top");
            form->options.startPosition = 0;
            if (yc_eui::isOpen(*form)) glfwSetWindowPos(form->handle, form->options.left, form->options.top);
        }
        else if ((key == "width" || key == "height") && value > 0) {
            form->width = eui_GetNumber(name, "width");
            form->height = eui_GetNumber(name, "height");
            if (key == "width") form->width = value;
            else form->height = value;
            if (yc_eui::isOpen(*form)) glfwSetWindowSize(form->handle, static_cast<int>(std::round(form->width * form->windowScale)), static_cast<int>(std::round(yc_eui::outerHeight(*form) * form->windowScale)));
        }
        else yc_eui::fail("Unsupported mutable EUI window property: " + key);
    } else {
        auto& item = yc_eui::control(name);
        if (key == "left") item.left = static_cast<float>(value);
        else if (key == "top") item.top = static_cast<float>(value);
        else if (key == "width" && value > 0) item.width = static_cast<float>(value);
        else if (key == "height" && value > 0) item.height = static_cast<float>(value);
        else if (key == "visible") item.visible = value != 0;
        else if (key == "disabled") item.disabled = value != 0;
        else if (key == "multiline" && (item.type == "EuiInput" || item.type == "Win32Edit")) item.multiline = value != 0;
        else if (key == "checked" && (item.type == "EuiCheckbox" || item.type == "EuiRadio" || item.type == "Win32Checkbox" || item.type == "Win32Radio")) {
            item.checked = value != 0;
            if ((item.type == "EuiRadio" || item.type == "Win32Radio") && item.checked)
                for (auto& owner : yc_eui::forms()) for (auto& candidate : owner.controls)
                    if (&candidate != &item && candidate.type == item.type && candidate.radioGroup == item.radioGroup) {
                        candidate.checked = false;
                        if (candidate.nativeWindow) SendMessageW(static_cast<HWND>(candidate.nativeWindow), BM_SETCHECK, BST_UNCHECKED, 0);
                    }
        }
        else if ((key == "value" || key == "min" || key == "max") &&
            (item.type == "EuiSlider" || item.type == "EuiProgress" || item.type == "Win32Slider" || item.type == "Win32Progress")) {
            if (key == "min") item.minimum = value;
            else if (key == "max") item.maximum = value;
            else item.value = value;
            if (item.minimum >= item.maximum) yc_eui::fail("Invalid EUI control range: " + item.name);
            item.value = std::clamp(item.value, item.minimum, item.maximum);
        }
        else yc_eui::fail("Unsupported or invalid EUI property: " + key);
    }
    app::requestUpdate();
}
extern "C" const char* eui_GetTag(const char* name) {
    if (const auto form = yc_eui::form(name)) return form->options.tag.c_str();
    yc_eui::fail("Unknown EUI window for tag");
}
extern "C" void eui_SetTag(const char* name, const char* tag) {
    if (const auto form = yc_eui::form(name)) form->options.tag = tag ? tag : "";
    else yc_eui::fail("Unknown EUI window for tag");
}
