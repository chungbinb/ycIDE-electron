#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../include/yc_espeechengine.hpp"
#include <windows.h>
#include <mmsystem.h>
#include <initguid.h>
#include <sapi.h>
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <map>
#include <utility>

namespace ycspeech {
using std::wstring;
namespace fs = std::filesystem;
namespace {
struct Apartment {
    HRESULT result = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    ~Apartment() { if (SUCCEEDED(result)) CoUninitialize(); }
    bool ready() const { return SUCCEEDED(result) || result == RPC_E_CHANGED_MODE; }
};
template<class T> struct Com {
    T* ptr = nullptr;
    Com() = default;
    Com(const Com&) = delete;
    Com& operator=(const Com&) = delete;
    ~Com() { clear(); }
    void clear() { if (ptr) ptr->Release(); ptr = nullptr; }
    T** put() { clear(); return &ptr; }
    T* operator->() const { return ptr; }
    bool create(REFCLSID clsid) {
        return SUCCEEDED(CoCreateInstance(clsid, nullptr, CLSCTX_INPROC_SERVER, __uuidof(T),
                                          reinterpret_cast<void**>(put())));
    }
};
bool tokens(const wchar_t* category, const wchar_t* filter, Com<IEnumSpObjectTokens>& all) {
    Com<ISpObjectTokenCategory> group;
    return group.create(CLSID_SpObjectTokenCategory) && SUCCEEDED(group->SetId(category, FALSE))
        && SUCCEEDED(group->EnumTokens(filter, nullptr, all.put()));
}
bool first(const wchar_t* category, const wchar_t* filter, Com<ISpObjectToken>& token) {
    Com<IEnumSpObjectTokens> all;
    return tokens(category, filter, all) && all->Next(1, token.put(), nullptr) == S_OK;
}
bool defaultInput(Com<ISpObjectToken>& token) {
    Com<ISpObjectTokenCategory> group;
    wchar_t* id = nullptr;
    if (!group.create(CLSID_SpObjectTokenCategory) || FAILED(group->SetId(SPCAT_AUDIOIN, FALSE))
        || FAILED(group->GetDefaultTokenId(&id)) || !id) return false;
    bool ok = token.create(CLSID_SpObjectToken) && SUCCEEDED(token->SetId(nullptr, id, FALSE));
    CoTaskMemFree(id);
    return ok;
}
wstring nameOf(ISpObjectToken* token) {
    wchar_t* name = nullptr;
    if (FAILED(token->GetStringValue(nullptr, &name)) || !name) return {};
    wstring result(name);
    CoTaskMemFree(name);
    return result;
}

// 消息只在对象所属线程分发。回调可以在事件中释放对象或重新创建引擎。
struct Notifications : std::enable_shared_from_this<Notifications> {
    Apartment apartment;
    DWORD thread = GetCurrentThreadId();
    HWND window = nullptr;
    static constexpr UINT notify = WM_APP + 23;
    virtual void drain() = 0;
    bool current() const { return GetCurrentThreadId() == thread; }
    static LRESULT CALLBACK dispatch(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
        if (msg == notify) {
            auto self = reinterpret_cast<Notifications*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
            if (self) {
                auto keep = self->weak_from_this().lock();
                if (keep) keep->drain();
            }
            return 0;
        }
        return DefWindowProcW(hwnd, msg, w, l);
    }
    bool listen(ISpEventSource* source, ULONGLONG mask) {
        if (window) return true;
        WNDCLASSW cls{};
        cls.lpfnWndProc = dispatch;
        cls.hInstance = GetModuleHandleW(nullptr);
        cls.lpszClassName = L"ycIDE.Speech.Notifications";
        if (!RegisterClassW(&cls) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return false;
        window = CreateWindowExW(0, cls.lpszClassName, L"", 0, 0, 0, 0, 0, HWND_MESSAGE,
                                 nullptr, cls.hInstance, nullptr);
        if (!window) return false;
        SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(this));
        if (SUCCEEDED(source->SetInterest(mask, mask))
            && SUCCEEDED(source->SetNotifyWindowMessage(window, notify, 0, 0))) return true;
        detach();
        return false;
    }
    void detach() {
        if (!window) return;
        SetWindowLongPtrW(window, GWLP_USERDATA, 0);
        DestroyWindow(window);
        window = nullptr;
    }
    virtual ~Notifications() { detach(); }
};
struct Event : SPEVENT {
    Event() : SPEVENT{} {}
    ~Event() {
        if (elParamType == SPET_LPARAM_IS_OBJECT || elParamType == SPET_LPARAM_IS_TOKEN) {
            if (lParam) reinterpret_cast<IUnknown*>(lParam)->Release();
        } else if (elParamType == SPET_LPARAM_IS_STRING || elParamType == SPET_LPARAM_IS_POINTER) {
            CoTaskMemFree(reinterpret_cast<void*>(lParam));
        }
    }
};

// 文本文件显式解码，避免系统 ANSI 代码页误读 UTF-8 或将文本当成 XML。
bool input(int kind, const wchar_t* data, wstring& text) {
    if (!data || !*data || kind < 0 || kind > 2) return false;
    if (!kind) { text = data; return true; }
    std::ifstream f(fs::path(data), std::ios::binary | std::ios::ate);
    auto size = f.tellg();
    if (size <= 0 || size > 16 * 1024 * 1024) return false;
    std::string bytes(static_cast<size_t>(size), '\0');
    if (!f.seekg(0).read(bytes.data(), bytes.size())) return false;
    if (bytes.compare(0, 2, "\xff\xfe") == 0 || bytes.compare(0, 2, "\xfe\xff") == 0) {
        if (bytes.size() % 2) return false;
        bool be = bytes[0] == char(0xfe);
        for (size_t i = 2; i < bytes.size(); i += 2)
            text += wchar_t(BYTE(bytes[i + be]) | (BYTE(bytes[i + !be]) << 8));
    } else {
        bool bom = bytes.compare(0, 3, "\xef\xbb\xbf") == 0;
        if (bom) bytes.erase(0, 3);
        UINT cp = CP_UTF8;
        int count = MultiByteToWideChar(cp, MB_ERR_INVALID_CHARS, bytes.data(), int(bytes.size()), nullptr, 0);
        if (!count && !bom) {
            cp = 936;
            count = MultiByteToWideChar(cp, MB_ERR_INVALID_CHARS, bytes.data(), int(bytes.size()), nullptr, 0);
        }
        if (!count) return false;
        text.resize(count);
        if (!MultiByteToWideChar(cp, MB_ERR_INVALID_CHARS, bytes.data(), int(bytes.size()), text.data(), count)) return false;
    }
    return !text.empty() && text.find(L'\0') == wstring::npos;
}
} // namespace

struct Voice::State : Notifications {
    Com<ISpVoice> engine;
    Feedback feedback = nullptr;
    bool paused = false;
    State() {
        if (!apartment.ready() || !engine.create(CLSID_SpVoice)) return;
        Com<ISpObjectToken> preferred;
        if (first(SPCAT_VOICES, L"Language=804", preferred)) engine->SetVoice(preferred.ptr);
        if (FAILED(engine->GetVoice(preferred.put())) || !preferred.ptr) engine.clear();
    }
    void drain() override {
        while (engine.ptr) {
            Event event;
            ULONG got = 0;
            if (engine->GetEvents(1, &event, &got) != S_OK || !got) return;
            if (feedback && (event.eEventId == SPEI_START_INPUT_STREAM || event.eEventId == SPEI_END_INPUT_STREAM))
                feedback(event.eEventId == SPEI_START_INPUT_STREAM ? 1 : 2);
        }
    }
    ~State() override {
        feedback = nullptr;
        if (engine.ptr) engine->Speak(nullptr, SPF_ASYNC | SPF_PURGEBEFORESPEAK, nullptr);
    }
};
Voice::Voice() { reset(); }
bool Voice::available() const { return state && state->current() && state->engine.ptr; }
bool Voice::reset() {
    state = std::make_shared<State>();
    return available();
}
bool Voice::volume(int v) { return v >= 0 && v <= 100 && available() && SUCCEEDED(state->engine->SetVolume(USHORT(v))); }
bool Voice::rate(int v) { return v >= -10 && v <= 10 && available() && SUCCEEDED(state->engine->SetRate(v)); }
bool Voice::stop() {
    if (!available()) return false;
    HRESULT result = state->engine->Speak(nullptr, SPF_ASYNC | SPF_PURGEBEFORESPEAK, nullptr);
    return SUCCEEDED(result) && (!state->paused || resume());
}
bool Voice::pause() {
    if (!available() || state->paused || FAILED(state->engine->Pause())) return false;
    state->paused = true;
    return true;
}
bool Voice::resume() {
    if (!available() || !state->paused || FAILED(state->engine->Resume())) return false;
    state->paused = false;
    return true;
}
std::vector<wstring> Voice::voices() const {
    std::vector<wstring> result;
    Com<IEnumSpObjectTokens> all;
    if (available() && tokens(SPCAT_VOICES, nullptr, all)) {
        Com<ISpObjectToken> token;
        while (all->Next(1, token.put(), nullptr) == S_OK) {
            auto name = nameOf(token.ptr);
            if (!name.empty()) result.push_back(name);
        }
    }
    return result;
}
bool Voice::select(const wchar_t* name) {
    Com<IEnumSpObjectTokens> all;
    if (!available() || !name || !*name || !tokens(SPCAT_VOICES, nullptr, all)) return false;
    Com<ISpObjectToken> token;
    while (all->Next(1, token.put(), nullptr) == S_OK)
        if (nameOf(token.ptr) == name) return SUCCEEDED(state->engine->SetVoice(token.ptr));
    return false;
}
bool Voice::speak(int kind, const wchar_t* data, int timeout, Feedback callback) {
    wstring text;
    if (!available() || !input(kind, data, text)) return false;
    auto current = state;
    if (callback && !current->listen(current->engine.ptr, SPFEI(SPEI_START_INPUT_STREAM) | SPFEI(SPEI_END_INPUT_STREAM))) return false;
    current->feedback = callback;
    if (FAILED(current->engine->Speak(text.c_str(), SPF_ASYNC | (kind == 2 ? SPF_IS_XML : SPF_IS_NOT_XML), nullptr))) return false;
    return !timeout || current->engine->WaitUntilDone(timeout < 0 ? INFINITE : DWORD(timeout)) == S_OK;
}
bool Voice::save(int kind, const wchar_t* data, const wchar_t* file) {
    wstring text;
    if (!available() || !file || !*file || !input(kind, data, text)) return false;
    std::error_code error;
    const fs::path target = fs::absolute(fs::path(file), error);
    if (error || target.filename().empty() || (kind && fs::equivalent(data, target, error))) return false;
    Com<ISpObjectToken> token;
    Com<ISpVoice> writer;
    Com<ISpStream> stream;
    USHORT vol = 0;
    LONG speed = 0;
    if (!writer.create(CLSID_SpVoice) || !stream.create(CLSID_SpStream)
        || FAILED(state->engine->GetVoice(token.put())) || FAILED(writer->SetVoice(token.ptr))
        || FAILED(state->engine->GetRate(&speed)) || FAILED(writer->SetRate(speed))
        || FAILED(state->engine->GetVolume(&vol)) || FAILED(writer->SetVolume(vol))) return false;
    // 先写临时文件，合成失败时保留目标文件。WAVEFORMATEX 是 SAPI 的标准 PCM 格式标识。
    wchar_t tmp[MAX_PATH]{};
    if (!GetTempFileNameW(target.parent_path().c_str(), L"ycs", 0, tmp)) return false;
    constexpr GUID wave = {0xc31adbae, 0x527f, 0x4ff5, {0xa2,0x30,0xf6,0x2b,0xb6,0x1f,0xf7,0x0c}};
    WAVEFORMATEX format{WAVE_FORMAT_PCM, 1, 22050, 44100, 2, 16, 0};
    bool ok = SUCCEEDED(stream->BindToFile(tmp, SPFM_CREATE_ALWAYS, &wave, &format, 0));
    if (ok) {
        ok = SUCCEEDED(writer->SetOutput(stream.ptr, TRUE))
            && writer->Speak(text.c_str(), kind == 2 ? SPF_IS_XML : SPF_IS_NOT_XML, nullptr) == S_OK;
        writer.clear();
        ok = SUCCEEDED(stream->Close()) && ok;
    }
    stream.clear();
    if (ok && MoveFileExW(tmp, target.c_str(), MOVEFILE_REPLACE_EXISTING)) return true;
    DeleteFileW(tmp);
    return false;
}

struct Recognizer::State : Notifications {
    Com<ISpRecognizer> engine;
    Com<ISpRecoContext> context;
    Com<ISpRecoGrammar> dictation, custom;
    Recognized callback = nullptr;
    bool local = false, active = false;
    WORD language = 0;
    ULONGLONG nextGrammar = 2;

    bool focused() const {
        if (!local) return true;
        DWORD pid = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), &pid);
        return pid == GetCurrentProcessId();
    }
    bool activate() {
        bool enable = focused();
        if (active == enable) return true;
        if (FAILED(engine->SetRecoState(enable ? SPRST_ACTIVE : SPRST_INACTIVE_WITH_PURGE))) return false;
        active = enable;
        return true;
    }
    static void CALLBACK checkFocus(HWND hwnd, UINT, UINT_PTR, DWORD) {
        auto self = reinterpret_cast<State*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
        if (self && self->engine.ptr) self->activate();
    }
    bool init(int lang, int scope, Recognized onText, const wchar_t* wave) {
        local = scope == 1;
        language = lang ? 0x409 : 0x804;
        callback = onText;
        Com<ISpObjectToken> token, audio;
        Com<ISpStream> stream;
        if (!apartment.ready() || !first(SPCAT_RECOGNIZERS, lang ? L"Language=409" : L"Language=804", token)
            || !engine.create(CLSID_SpInprocRecognizer) || FAILED(engine->SetRecognizer(token.ptr))) return false;
        if (wave) {
            if (!stream.create(CLSID_SpStream) || FAILED(stream->BindToFile(wave, SPFM_OPEN_READONLY, nullptr, nullptr, 0))
                || FAILED(engine->SetInput(stream.ptr, TRUE))) return false;
        } else if (!defaultInput(audio) || FAILED(engine->SetInput(audio.ptr, TRUE))) return false;
        if (FAILED(engine->CreateRecoContext(context.put()))
            || !listen(context.ptr, SPFEI(SPEI_RECOGNITION))
            || FAILED(context->CreateGrammar(1, dictation.put()))
            || FAILED(dictation->LoadDictation(nullptr, SPLO_STATIC))
            || FAILED(dictation->SetDictationState(SPRS_ACTIVE))) return false;
        if (local && !SetTimer(window, 1, 150, checkFocus)) return false;
        return activate();
    }
    void drain() override {
        while (context.ptr) {
            Event event;
            ULONG got = 0;
            if (context->GetEvents(1, &event, &got) != S_OK || !got) break;
            if (!focused() || !callback || event.eEventId != SPEI_RECOGNITION ||
                event.elParamType != SPET_LPARAM_IS_OBJECT || !event.lParam) continue;
            auto result = reinterpret_cast<ISpRecoResult*>(event.lParam);
            wchar_t* phrase = nullptr;
            if (SUCCEEDED(result->GetText(0, SP_GETWHOLEPHRASE, TRUE, &phrase, nullptr)) && phrase) {
                wstring text(phrase);
                CoTaskMemFree(phrase);
                if (!text.empty()) callback(text.c_str());
            }
        }
    }
    void close() {
        callback = nullptr;
        if (window && local) KillTimer(window, 1);
        if (engine.ptr) engine->SetRecoState(SPRST_INACTIVE_WITH_PURGE);
        custom.clear();
        dictation.clear();
        context.clear();
        engine.clear();
        detach();
    }
    ~State() override { close(); }
};
Recognizer& object(const wchar_t* name) {
    static thread_local std::map<wstring, Recognizer> components;
    return components[name ? name : L""];
}
bool Recognizer::start(int lang, int scope, Recognized fn, const wchar_t* wave) {
    if ((lang != 0 && lang != 1) || (scope != 0 && scope != 1)) return false;
    if (state && state->engine.ptr && !stop()) return false;
    auto next = std::make_shared<State>();
    if (!next->init(lang, scope, fn, wave)) return false;
    state = std::move(next);
    return true;
}
bool Recognizer::stop() {
    if (!state || !state->current() || !state->engine.ptr) return false;
    state->close();
    state.reset();
    return true;
}
bool Recognizer::train() {
    auto current = state;
    if (!current || !current->current() || !current->engine.ptr) return false;
    BOOL supported = FALSE;
    if (FAILED(current->engine->IsUISupported(SPDUI_UserTraining, nullptr, 0, &supported)) || !supported) return false;
    // 模态训练对话框会分发消息，允许窗口在训练结束前主动释放识别对象。
    Com<ISpRecognizer> dialog;
    dialog.ptr = current->engine.ptr;
    dialog->AddRef();
    return dialog->DisplayUI(GetActiveWindow(), L"语音识别训练", SPDUI_UserTraining, nullptr, 0) == S_OK;
}
bool Recognizer::phrases(const std::vector<wstring>& words) {
    if (!state || !state->current() || !state->context.ptr) return false;
    if (words.empty()) { state->custom.clear(); return true; }
    // 新规则成功启用后再替换旧规则，不改变用户的系统词典。
    Com<ISpRecoGrammar> grammar;
    SPSTATEHANDLE rule = nullptr;
    if (FAILED(state->context->CreateGrammar(state->nextGrammar++, grammar.put()))
        || FAILED(grammar->ResetGrammar(state->language))
        || FAILED(grammar->GetRule(L"ycPhrases", 1, SPRAF_TopLevel | SPRAF_Dynamic, TRUE, &rule))) return false;
    for (const auto& word : words)
        if (word.empty() || FAILED(grammar->AddWordTransition(rule, nullptr, word.c_str(), L" ",
                                                               SPWT_LEXICAL, 1, nullptr))) return false;
    if (FAILED(grammar->Commit(0)) || FAILED(grammar->SetRuleState(L"ycPhrases", nullptr, SPRS_ACTIVE))) return false;
    std::swap(grammar.ptr, state->custom.ptr);
    return true;
}
} // namespace ycspeech
