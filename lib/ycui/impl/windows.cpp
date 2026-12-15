/*
 * ycButton.cpp  —  D2D 自绘按钮控件
 *
 * 外观参考 Windows 11 Fluent Design:
 *   默认状态: 浅灰 #F3F3F3，圆角 4px，细边框
 *   悬停状态: 淡蓝 #E8F0FE，边框变蓝
 *   按下状态: 深蓝 #D0E3FC
 *   主色模式: Windows 蓝 #0F6CBD，文字白色
 *   禁用状态: 灰色 #F5F5F5，文字 #999
 *   焦点环:   2px 圆角点线框
 */

#include <windows.h>
#include <windowsx.h>
#include <d2d1.h>
#include <dwrite.h>
#include <cstdlib>
#include <wchar.h>

namespace {
constexpr wchar_t YCBUTTON_CLASS[] = L"ycButton";
constexpr UINT YCB_SET_PRIMARY = WM_USER + 100;
constexpr UINT YCB_SET_RADIUS = WM_USER + 101;
constexpr UINT YCB_SET_FONTSIZE = WM_USER + 102;

ID2D1Factory*      g_pD2DFactory        = nullptr;
IDWriteFactory*    g_pDWriteFactory     = nullptr;
IDWriteTextFormat* g_pTextFormatDefault = nullptr;

/* ================================================================
 *  主题颜色定义
 * ================================================================ */
struct YcButtonTheme {
    D2D1_COLOR_F bgNormal, bgHover, bgPressed, bgDisabled;
    D2D1_COLOR_F borderNormal, borderHover;
    D2D1_COLOR_F textNormal, textDisabled;
    D2D1_COLOR_F focusRing;
};

/* 默认（灰色）主题 */
static const YcButtonTheme THEME_DEFAULT = {
    D2D1::ColorF(0.953f, 0.953f, 0.953f),  /* bgNormal    #F3F3F3 */
    D2D1::ColorF(0.910f, 0.941f, 0.996f),  /* bgHover     #E8F0FE */
    D2D1::ColorF(0.816f, 0.890f, 0.988f),  /* bgPressed   #D0E3FC */
    D2D1::ColorF(0.961f, 0.961f, 0.961f),  /* bgDisabled  #F5F5F5 */
    D2D1::ColorF(0.882f, 0.882f, 0.882f),  /* borderNormal #E1E1E1 */
    D2D1::ColorF(0.784f, 0.863f, 0.969f),  /* borderHover  #C8DCF7 */
    D2D1::ColorF(0.102f, 0.102f, 0.102f),  /* textNormal   #1A1A1A */
    D2D1::ColorF(0.600f, 0.600f, 0.600f),  /* textDisabled #999999 */
    D2D1::ColorF(0.059f, 0.424f, 0.741f),  /* focusRing    #0F6CBD */
};

/* 主色（蓝色）主题 */
static const YcButtonTheme THEME_PRIMARY = {
    D2D1::ColorF(0.059f, 0.424f, 0.741f),  /* bgNormal    #0F6CBD */
    D2D1::ColorF(0.067f, 0.467f, 0.867f),  /* bgHover     #1177DD */
    D2D1::ColorF(0.047f, 0.357f, 0.694f),  /* bgPressed   #0C5BB1 */
    D2D1::ColorF(0.784f, 0.839f, 0.894f),  /* bgDisabled  #C8D6E4 */
    D2D1::ColorF(0.059f, 0.424f, 0.741f),  /* borderNormal (同背景) */
    D2D1::ColorF(0.067f, 0.467f, 0.867f),  /* borderHover  (同背景) */
    D2D1::ColorF(1.000f, 1.000f, 1.000f),  /* textNormal   white   */
    D2D1::ColorF(0.500f, 0.500f, 0.500f),  /* textDisabled         */
    D2D1::ColorF(1.000f, 1.000f, 1.000f),  /* focusRing    white   */
};

/* ================================================================
 *  每个按钮实例的私有数据
 * ================================================================ */
enum class YcBtnState { Normal, Hover, Pressed };

struct YcButtonData {
    ID2D1HwndRenderTarget* pRT;
    YcBtnState             state;
    BOOL                   hasFocus;
    BOOL                   mouseTracking;
    BOOL                   spaceDown;
    BOOL                   isPrimary;
    int                    cornerRadius = 4;  /* 0 为直角 */
    float                  fontSize;        /* 0 = 使用默认 14 DIP */
};

/* ================================================================
 *  工具函数
 * ================================================================ */

/* 将 COLORREF 转换为 D2D1_COLOR_F */
static D2D1_COLOR_F ColorRefToD2D(COLORREF cr) {
    return D2D1::ColorF(
        GetRValue(cr) / 255.0f,
        GetGValue(cr) / 255.0f,
        GetBValue(cr) / 255.0f);
}

/* 填充 + 描边圆角矩形 */
static void FillStrokeRoundRect(
    ID2D1RenderTarget* pRT,
    D2D1_RECT_F        rect,
    float              radius,
    D2D1_COLOR_F       fillColor,
    D2D1_COLOR_F       strokeColor,
    float              strokeWidth)
{
    D2D1_ROUNDED_RECT rr = D2D1::RoundedRect(rect, radius, radius);
    ID2D1SolidColorBrush* pBrush = nullptr;

    if (SUCCEEDED(pRT->CreateSolidColorBrush(fillColor, &pBrush))) {
        pRT->FillRoundedRectangle(rr, pBrush);
        pBrush->Release();
    }
    if (strokeWidth > 0.0f) {
        if (SUCCEEDED(pRT->CreateSolidColorBrush(strokeColor, &pBrush))) {
            pRT->DrawRoundedRectangle(rr, pBrush, strokeWidth);
            pBrush->Release();
        }
    }
}

/* ================================================================
 *  按钮渲染
 * ================================================================ */
static void ycButton_Render(HWND hwnd, YcButtonData* data)
{
    if (!g_pD2DFactory || !g_pTextFormatDefault) return;

    /* -- 按需创建 HwndRenderTarget -- */
    if (!data->pRT) {
        RECT rc;
        GetClientRect(hwnd, &rc);
        HRESULT hr = g_pD2DFactory->CreateHwndRenderTarget(
            D2D1::RenderTargetProperties(
                D2D1_RENDER_TARGET_TYPE_DEFAULT,
                D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_IGNORE)),
            D2D1::HwndRenderTargetProperties(
                hwnd,
                D2D1::SizeU((UINT32)rc.right, (UINT32)rc.bottom),
                D2D1_PRESENT_OPTIONS_NONE),
            &data->pRT);
        if (FAILED(hr)) return;
    }

    const YcButtonTheme& theme = data->isPrimary ? THEME_PRIMARY : THEME_DEFAULT;
    const float radius = static_cast<float>(data->cornerRadius);
    const BOOL  isDisabled = !IsWindowEnabled(hwnd);

    data->pRT->BeginDraw();
    D2D1_SIZE_F sz = data->pRT->GetSize();

    /* 角落区域用父窗口背景色清除（让圆角视觉上"透明"） */
    COLORREF parentBgRef = GetSysColor(COLOR_BTNFACE);
    HWND hParent = GetParent(hwnd);
    if (hParent) {
        /* 尝试从父窗口获取实际背景色 */
        HDC hTmpDC = GetDC(hwnd);
        HBRUSH hBr = (HBRUSH)SendMessage(hParent, WM_CTLCOLORBTN, (WPARAM)hTmpDC, (LPARAM)hwnd);
        ReleaseDC(hwnd, hTmpDC);
        if (hBr) {
            LOGBRUSH lb = {};
            if (GetObject(hBr, sizeof(lb), &lb) && lb.lbStyle == BS_SOLID)
                parentBgRef = lb.lbColor;
        }
    }
    data->pRT->Clear(ColorRefToD2D(parentBgRef));

    /* 选择填充色和边框色 */
    D2D1_COLOR_F bgColor, borderColor;
    if (isDisabled) {
        bgColor     = theme.bgDisabled;
        borderColor = theme.borderNormal;
    } else {
        switch (data->state) {
        case YcBtnState::Hover:
            bgColor     = theme.bgHover;
            borderColor = theme.borderHover;
            break;
        case YcBtnState::Pressed:
            bgColor     = theme.bgPressed;
            borderColor = theme.borderHover;
            break;
        default:
            bgColor     = theme.bgNormal;
            borderColor = theme.borderNormal;
            break;
        }
    }

    /* 按下时轻微内缩（1px），增强反馈感 */
    float inset = (data->state == YcBtnState::Pressed && !isDisabled) ? 1.0f : 0.5f;
    FillStrokeRoundRect(data->pRT,
        D2D1::RectF(inset, inset, sz.width - inset, sz.height - inset),
        radius, bgColor, borderColor, 1.0f);

    /* 焦点环：距内边缘 2px，虚线风格 */
    if (data->hasFocus && !isDisabled) {
        const float focusRadius = radius > 1.0f ? radius - 1.0f : 0.0f;
        D2D1_ROUNDED_RECT focusRR = D2D1::RoundedRect(
            D2D1::RectF(2.5f, 2.5f, sz.width - 2.5f, sz.height - 2.5f),
            focusRadius, focusRadius);
        ID2D1SolidColorBrush* pFocusBrush = nullptr;
        if (SUCCEEDED(data->pRT->CreateSolidColorBrush(theme.focusRing, &pFocusBrush))) {
            /* 虚线样式 */
            ID2D1StrokeStyle* pDash = nullptr;
            D2D1_STROKE_STYLE_PROPERTIES dashProps = D2D1::StrokeStyleProperties();
            dashProps.dashStyle = D2D1_DASH_STYLE_DASH;
            g_pD2DFactory->CreateStrokeStyle(dashProps, nullptr, 0, &pDash);
            data->pRT->DrawRoundedRectangle(focusRR, pFocusBrush, 1.0f, pDash);
            pFocusBrush->Release();
            if (pDash) pDash->Release();
        }
    }

    /* 文字 */
    wchar_t text[256] = {};
    GetWindowTextW(hwnd, text, _countof(text) - 1);

    D2D1_COLOR_F textColor = isDisabled ? theme.textDisabled : theme.textNormal;
    float textShiftY = (data->state == YcBtnState::Pressed && !isDisabled) ? 1.0f : 0.0f;
    D2D1_RECT_F textRect = D2D1::RectF(6.0f, textShiftY, sz.width - 6.0f, sz.height + textShiftY);

    /* 如果有自定义字号，临时创建新 TextFormat */
    IDWriteTextFormat* pFmt = g_pTextFormatDefault;
    IDWriteTextFormat* pTmp = nullptr;
    if (data->fontSize > 0.0f && g_pDWriteFactory) {
        if (SUCCEEDED(g_pDWriteFactory->CreateTextFormat(
            L"Segoe UI", nullptr,
            DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL,
            data->fontSize, L"zh-CN", &pTmp)))
        {
            pTmp->SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER);
            pTmp->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
            pFmt = pTmp;
        }
    }

    ID2D1SolidColorBrush* pTextBrush = nullptr;
    if (SUCCEEDED(data->pRT->CreateSolidColorBrush(textColor, &pTextBrush))) {
        data->pRT->DrawText(text, (UINT32)wcslen(text), pFmt, textRect, pTextBrush,
            D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT);
        pTextBrush->Release();
    }
    if (pTmp) pTmp->Release();

    HRESULT hr = data->pRT->EndDraw();
    if (hr == D2DERR_RECREATE_TARGET) {
        data->pRT->Release();
        data->pRT = nullptr;
    }
}

/* ================================================================
 *  窗口过程
 * ================================================================ */
static LRESULT CALLBACK ycButtonProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam)
{
    YcButtonData* data = reinterpret_cast<YcButtonData*>(
        GetWindowLongPtrW(hwnd, GWLP_USERDATA));

    switch (msg)
    {
    /* ---- 生命周期 ---- */
    case WM_CREATE: {
        YcButtonData* d = new YcButtonData{};
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(d));
        return 0;
    }
    case WM_NCDESTROY: {
        if (data) {
            if (data->pRT) { data->pRT->Release(); }
            delete data;
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
        }
        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }

    /* ---- 大小变化 ---- */
    case WM_SIZE: {
        if (data && data->pRT)
            data->pRT->Resize(D2D1::SizeU(LOWORD(lParam), HIWORD(lParam)));
        return 0;
    }

    /* ---- 绘制 ---- */
    case WM_PAINT: {
        if (data) ycButton_Render(hwnd, data);
        ValidateRect(hwnd, nullptr);
        return 0;
    }
    case WM_ERASEBKGND:
        return 1;   /* 由 WM_PAINT 全部自绘，禁止系统擦除（防闪烁） */

    /* ---- 鼠标交互 ---- */
    case WM_MOUSEMOVE: {
        if (data) {
            if (data->state != YcBtnState::Pressed)
                data->state = YcBtnState::Hover;
            if (!data->mouseTracking) {
                TRACKMOUSEEVENT tme = { sizeof(tme), TME_LEAVE, hwnd, 0 };
                TrackMouseEvent(&tme);
                data->mouseTracking = TRUE;
            }
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }
    case WM_MOUSELEAVE: {
        if (data) {
            data->state = YcBtnState::Normal;
            data->mouseTracking = FALSE;
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }
    case BM_CLICK:
        if (IsWindowEnabled(hwnd) && GetParent(hwnd))
            PostMessageW(GetParent(hwnd), WM_COMMAND,
                MAKEWPARAM(GetDlgCtrlID(hwnd), BN_CLICKED), (LPARAM)hwnd);
        return 0;
    case WM_LBUTTONDBLCLK:
    case WM_LBUTTONDOWN: {
        if (data && IsWindowEnabled(hwnd)) {
            data->state = YcBtnState::Pressed;
            SetCapture(hwnd);
            SetFocus(hwnd);
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }
    case WM_LBUTTONUP: {
        if (data && GetCapture() == hwnd) {
            ReleaseCapture();
            POINT pt = { GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam) };
            RECT  rc;  GetClientRect(hwnd, &rc);
            if (PtInRect(&rc, pt)) {
                data->state = YcBtnState::Hover;
                SendMessageW(hwnd, BM_CLICK, 0, 0);
            } else {
                data->state = YcBtnState::Normal;
            }
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }

    /* ---- 键盘（空格键触发点击，兼容 Tab 焦点导航）---- */
    case WM_KEYDOWN: {
        if (data && IsWindowEnabled(hwnd) && wParam == VK_SPACE && !data->spaceDown) {
            data->spaceDown = TRUE;
            data->state     = YcBtnState::Pressed;
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }
    case WM_KEYUP: {
        if (data && wParam == VK_SPACE && data->spaceDown) {
            data->spaceDown = FALSE;
            data->state = YcBtnState::Normal;
            SendMessageW(hwnd, BM_CLICK, 0, 0);
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }

    /* ---- 焦点 ---- */
    case WM_SETFOCUS: {
        if (data) { data->hasFocus = TRUE;  InvalidateRect(hwnd, nullptr, FALSE); }
        return 0;
    }
    case WM_KILLFOCUS: {
        if (data) {
            data->hasFocus  = FALSE;
            data->spaceDown = FALSE;
            if (data->state == YcBtnState::Pressed) {
                data->state = YcBtnState::Normal;
                if (GetCapture() == hwnd) ReleaseCapture();
            }
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        return 0;
    }

    /* ---- 状态变化 ---- */
    case WM_ENABLE: {
        if (data) { data->state = YcBtnState::Normal; InvalidateRect(hwnd, nullptr, FALSE); }
        break;
    }
    case WM_SETTEXT: {
        LRESULT r = DefWindowProcW(hwnd, msg, wParam, lParam);
        InvalidateRect(hwnd, nullptr, FALSE);
        return r;
    }

    /* ---- 对话框支持 ---- */
    case WM_GETDLGCODE:
        return DLGC_BUTTON | DLGC_UNDEFPUSHBUTTON;

    /* ---- 标准 WCM_SETPROP 协议 (WM_APP+1)：ycIDE 编译器统一调用 ----
     * wParam = 属性索引（对应 g_ycButton_Props 数组顺序）：
     *   0 = 标题（文本型，由 WM_SETTEXT 处理，此处忽略）
     *   1 = 圆角半径  (整数)
     *   2 = 主色模式  (逻辑型)
     * lParam = 属性值 */
    case WM_APP + 1: {
        if (!data) return 0;
        switch ((int)wParam) {
            case 1: data->cornerRadius = (int)lParam < 0 ? 0 : (int)lParam; break;  /* 圆角半径 */
            case 2: data->isPrimary = lParam != 0;        break;  /* 主色模式 */
        }
        InvalidateRect(hwnd, nullptr, FALSE);
        return 0;
    }
    case WM_APP + 2:
        if (!data) return 0;
        if (wParam == 1) return data->cornerRadius;
        if (wParam == 2) return data->isPrimary;
        return 0;
    case YCB_SET_PRIMARY:
    case YCB_SET_RADIUS:
        return SendMessageW(hwnd, WM_APP + 1, msg == YCB_SET_RADIUS ? 1 : 2, (LPARAM)wParam);
    case YCB_SET_FONTSIZE: {
        if (data) { data->fontSize = (float)(int)wParam / 10.0f; InvalidateRect(hwnd, nullptr, FALSE); }
        return 0;
    }
    }

    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

/* ================================================================
 *  注册窗口类
 * ================================================================ */
BOOL ycButton_RegisterClass(HINSTANCE hInstance)
{
    WNDCLASSEXW wc    = {};
    wc.cbSize         = sizeof(wc);
    wc.style          = CS_HREDRAW | CS_VREDRAW | CS_DBLCLKS;
    wc.lpfnWndProc    = ycButtonProc;
    wc.hInstance      = hInstance;
    wc.hCursor        = LoadCursor(nullptr, IDC_ARROW);
    wc.hbrBackground  = nullptr;          /* 自绘，不需要系统背景刷 */
    wc.lpszClassName  = YCBUTTON_CLASS;

    ATOM atom = RegisterClassExW(&wc);
    if (atom == 0) {
        /* 已注册过也算成功 */
        return (GetLastError() == ERROR_CLASS_ALREADY_EXISTS) ? TRUE : FALSE;
    }
    return TRUE;
}

BOOL ycui_Init(HINSTANCE hInst)
{
    /* Direct2D 工厂（单线程；UI 控件均在 UI 线程使用） */
    if (FAILED(D2D1CreateFactory(
            D2D1_FACTORY_TYPE_SINGLE_THREADED,
            &g_pD2DFactory)))
        return FALSE;

    /* DirectWrite 工厂 */
    if (FAILED(DWriteCreateFactory(
            DWRITE_FACTORY_TYPE_SHARED,
            __uuidof(IDWriteFactory),
            reinterpret_cast<IUnknown**>(&g_pDWriteFactory))))
        return FALSE;

    /* 默认字体格式：Segoe UI 14 DIP，水平/垂直均居中 */
    if (FAILED(g_pDWriteFactory->CreateTextFormat(
            L"Segoe UI", nullptr,
            DWRITE_FONT_WEIGHT_NORMAL,
            DWRITE_FONT_STYLE_NORMAL,
            DWRITE_FONT_STRETCH_NORMAL,
            14.0f,
            L"zh-CN",
            &g_pTextFormatDefault)))
        return FALSE;

    g_pTextFormatDefault->SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER);
    g_pTextFormatDefault->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
    g_pTextFormatDefault->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);

    /* 注册控件类 */
    if (!ycButton_RegisterClass(hInst))
        return FALSE;

    return TRUE;
}

void ycui_Uninit()
{
    if (g_pTextFormatDefault) { g_pTextFormatDefault->Release(); g_pTextFormatDefault = nullptr; }
    if (g_pDWriteFactory)     { g_pDWriteFactory->Release();     g_pDWriteFactory     = nullptr; }
    if (g_pD2DFactory)        { g_pD2DFactory->Release();        g_pD2DFactory        = nullptr; }
}

} // namespace

extern "C" void ycui_register_window_units(HINSTANCE instance)
{
    if (g_pD2DFactory) return;
    if (!ycui_Init(instance)) {
        ycui_Uninit();
        return;
    }
    std::atexit(ycui_Uninit);
}
