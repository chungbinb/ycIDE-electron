// 拖放支持库（edroptarget）Windows 原生实现。
//
// 命令层提供 OLE 拖放目标的实际注册/撤销：RegisterDropTarget(hwnd) 用 RegisterDragDrop
// 注册一个最小 IDropTarget，接收 CF_UNICODETEXT / CF_HDROP 并把内容缓存到全局槽；
// UnRegisterDropTarget(hwnd) 用 RevokeDragDrop 撤销。
// 【框架限制】将拖放内容回调到易语言“得到文本/得到文件”等事件，需要 IDE 运行时的
// 窗口单元事件桥接；当前框架版本尚未提供该桥接，故事件不会被触发——命令层本身完整可用。
#include <windows.h>
#include <ole2.h>
#include <shlobj.h>
#include <string>
#include <vector>

namespace {

std::wstring g_text;                 // 最近一次拖入的文本/URL
std::vector<std::wstring> g_files;   // 最近一次拖入的文件路径

// 最小 IDropTarget：只实现拖入数据的接收与缓存，不负责事件回调。
class DropTarget : public IDropTarget {
    LONG refs = 1;
public:
    STDMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (riid == IID_IUnknown || riid == IID_IDropTarget) { *ppv = static_cast<IDropTarget*>(this); AddRef(); return S_OK; }
        *ppv = nullptr; return E_NOINTERFACE;
    }
    STDMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&refs); }
    STDMETHODIMP_(ULONG) Release() override { ULONG r = InterlockedDecrement(&refs); if (!r) delete this; return r; }

    STDMETHODIMP DragEnter(IDataObject* pData, DWORD, POINTL, DWORD* pdwEffect) override {
        *pdwEffect = DROPEFFECT_COPY; return S_OK;
    }
    STDMETHODIMP DragOver(DWORD, POINTL, DWORD* pdwEffect) override {
        *pdwEffect = DROPEFFECT_COPY; return S_OK;
    }
    STDMETHODIMP DragLeave() override { return S_OK; }
    STDMETHODIMP Drop(IDataObject* pData, DWORD, POINTL, DWORD* pdwEffect) override {
        g_text.clear(); g_files.clear();
        // 文本/URL
        FORMATETC fe{ CF_UNICODETEXT, nullptr, DVASPECT_CONTENT, -1, TYMED_HGLOBAL };
        STGMEDIUM stm{};
        if (SUCCEEDED(pData->GetData(&fe, &stm))) {
            auto* p = (wchar_t*)GlobalLock(stm.hGlobal);
            if (p) { g_text = p; GlobalUnlock(stm.hGlobal); }
            ReleaseStgMedium(&stm);
        }
        // 文件列表
        FORMATETC fh{ CF_HDROP, nullptr, DVASPECT_CONTENT, -1, TYMED_HGLOBAL };
        STGMEDIUM sh{};
        if (SUCCEEDED(pData->GetData(&fh, &sh))) {
            HDROP hdrop = (HDROP)sh.hGlobal;
            UINT n = DragQueryFileW(hdrop, 0xFFFFFFFF, nullptr, 0);
            for (UINT i = 0; i < n; ++i) {
                wchar_t buf[MAX_PATH]{};
                DragQueryFileW(hdrop, i, buf, MAX_PATH);
                g_files.push_back(buf);
            }
            ReleaseStgMedium(&sh);
        }
        *pdwEffect = DROPEFFECT_COPY;
        return S_OK;
    }
};

std::vector<std::pair<HWND, DropTarget*>> g_targets;

} // namespace

namespace ycedrop {

void construct() { OleInitialize(nullptr); }
void release() {
    for (auto& kv : g_targets) { RevokeDragDrop(kv.first); kv.second->Release(); }
    g_targets.clear();
    OleUninitialize();
}

// 注册拖放控件：HWND 有效且未被注册时返回 1。
int registerDropTarget(long long hwnd) {
    HWND h = reinterpret_cast<HWND>(hwnd);
    if (!h || !IsWindow(h)) return 0;
    for (auto& kv : g_targets) if (kv.first == h) return 1; // 已注册视为成功（原库一控件仅一实例）
    auto* target = new DropTarget();
    HRESULT hr = RegisterDragDrop(h, target);
    if (FAILED(hr)) { target->Release(); return 0; }
    g_targets.push_back({ h, target });
    return 1;
}

// 撤销拖放控件。
void unregisterDropTarget(long long hwnd) {
    HWND h = reinterpret_cast<HWND>(hwnd);
    for (auto it = g_targets.begin(); it != g_targets.end(); ++it) {
        if (it->first == h) { RevokeDragDrop(h); it->second->Release(); g_targets.erase(it); return; }
    }
}

const std::wstring& lastText() { return g_text; }

} // namespace ycedrop

// ---- 全局导出（probe 用）----
extern "C" int edroptarget_RegisterDropTarget(long long hwnd) { return ycedrop::registerDropTarget(hwnd); }
extern "C" void edroptarget_UnRegisterDropTarget(long long hwnd) { ycedrop::unregisterDropTarget(hwnd); }
