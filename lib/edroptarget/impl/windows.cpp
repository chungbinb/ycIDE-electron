#include "../include/yc_edroptarget.hpp"
#include <windows.h>
#include <ole2.h>
#include <shlobj.h>
#include <string>
#include <vector>

namespace {

std::wstring g_text;                 // 最近一次拖入的文本/URL
std::vector<std::wstring> g_files;   // 最近一次拖入的文件路径

class OleTarget : public IDropTarget {
    LONG refs = 1;
public:
    ycedrop::DropTarget* owner = nullptr;
    ycedrop::DropTarget::Handler handler;
    static std::wstring read(IDataObject* data, CLIPFORMAT type, bool narrow=false) {
        FORMATETC format{type,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
        STGMEDIUM m{};
        if(!type || FAILED(data->GetData(&format,&m))) return {};
        struct Medium {
            STGMEDIUM& value;
            void* ptr;
            ~Medium(){if(ptr)GlobalUnlock(value.hGlobal);ReleaseStgMedium(&value);}
        } mem{m,GlobalLock(m.hGlobal)};
        if(!mem.ptr)return {};
        size_t n=GlobalSize(m.hGlobal);
        if(!narrow){
            auto p=static_cast<const wchar_t*>(mem.ptr);
            return std::wstring(p,wcsnlen(p,n/sizeof(wchar_t)));
        }
        auto p=static_cast<const char*>(mem.ptr);
        size_t length=strnlen(p,n);
        if(!length||length>INT_MAX)return {};
        int count=MultiByteToWideChar(CP_UTF8,0,p,int(length),nullptr,0);
        std::wstring result(count,0);
        MultiByteToWideChar(CP_UTF8,0,p,int(length),result.data(),count);
        return result;
    }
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
        *pdwEffect=DROPEFFECT_NONE;
        if(!pData)return E_INVALIDARG;
        AddRef();
        struct Guard { OleTarget* p; ~Guard(){p->Release();} } guard{this};
        try {
            std::wstring values[4];
            values[0]=read(pData,CF_UNICODETEXT);
            values[1]=read(pData,RegisterClipboardFormatW(L"HTML Format"),true);
            values[2]=read(pData,RegisterClipboardFormatW(L"UniformResourceLocatorW"));
            if(values[2].empty())values[2]=read(pData,RegisterClipboardFormatW(L"UniformResourceLocator"),true);
            g_text=values[0];
            g_files.clear();
            FORMATETC format{CF_HDROP,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
            STGMEDIUM medium{};
            if(SUCCEEDED(pData->GetData(&format,&medium))){
                struct ReleaseMedium { STGMEDIUM* m; ~ReleaseMedium(){ReleaseStgMedium(m);} } release{&medium};
                HDROP files=(HDROP)medium.hGlobal;
                UINT count=DragQueryFileW(files,0xFFFFFFFF,nullptr,0);
                for(UINT i=0;i<count;i++){
                    auto size=DragQueryFileW(files,i,nullptr,0);
                    std::vector<wchar_t> name(size+1);
                    if(!DragQueryFileW(files,i,name.data(),size+1))continue;
                    if(!values[3].empty())values[3]+=L"\r\n";
                    values[3]+=name.data();
                    g_files.emplace_back(name.data());
                }
            }
            for(int i=0;i<4;i++){
                if(values[i].empty()||(owner&&!owner->enabled[i]))continue;
                if(handler&&!owner)break;
                *pdwEffect=DROPEFFECT_COPY;
                if(handler)handler(i,values[i].c_str());
            }
            return S_OK;
        } catch(...){return E_FAIL;}
    }
};

std::vector<std::pair<HWND, OleTarget*>> g_targets;

} // namespace

namespace ycedrop {

DropTarget::~DropTarget(){
    detach(window);
    if(initialized)OleUninitialize();
}
bool DropTarget::attach(long long hwnd, Handler handler){
    if(!initialized)initialized=SUCCEEDED(OleInitialize(nullptr));
    if(!initialized||!IsWindow((HWND)hwnd))return false;
    if(window==hwnd)return true;
    for(auto& pair:g_targets)if(pair.first==(HWND)hwnd)return false;
    if(!registerDropTarget(hwnd))return false;
    auto target=g_targets.back().second;
    target->owner=this;
    target->handler=std::move(handler);
    detach(window);
    window=hwnd;
    return true;
}
void DropTarget::detach(long long hwnd){
    if(!window||window!=hwnd)return;
    unregisterDropTarget(window);
    window=0;
}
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
    auto* target = new OleTarget();
    HRESULT hr = RegisterDragDrop(h, target);
    if (FAILED(hr)) { target->Release(); return 0; }
    g_targets.push_back({ h, target });
    return 1;
}

// 撤销拖放控件。
void unregisterDropTarget(long long hwnd) {
    HWND h = reinterpret_cast<HWND>(hwnd);
    for (auto it = g_targets.begin(); it != g_targets.end(); ++it) {
        if (it->first == h) { it->second->owner=nullptr; RevokeDragDrop(h); it->second->Release(); g_targets.erase(it); return; }
    }
}

const std::wstring& lastText() { return g_text; }

} // namespace ycedrop

// ---- 全局导出（probe 用）----
extern "C" int edroptarget_RegisterDropTarget(long long hwnd) { return ycedrop::registerDropTarget(hwnd); }
extern "C" void edroptarget_UnRegisterDropTarget(long long hwnd) { ycedrop::unregisterDropTarget(hwnd); }
