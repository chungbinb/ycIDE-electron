#define NOMINMAX
#include <windows.h>
#include "../../lib/espeechengine/include/yc_espeechengine.hpp"
#include <algorithm>
#include <fstream>
#include <iterator>
#include <filesystem>
#include <cstdio>
#include <cstdlib>
#define REQUIRE(test) do { if (!(test)) { std::fprintf(stderr, "Line %d failed: %s\n", __LINE__, #test); std::exit(1); } } while (0)

using namespace ycspeech;
static std::wstring recognized;
static void receive(const wchar_t* text) { if (text) recognized += text; }

static void checkWave(const char* file) {
    std::ifstream f(file, std::ios::binary);
    std::string wave(std::istreambuf_iterator<char>(f), {});
    REQUIRE(wave.size() > 1000 && wave.substr(0, 4) == "RIFF" && wave.substr(8, 4) == "WAVE");
    auto offset = wave.find("data");
    REQUIRE(offset != std::string::npos && offset + 8 < wave.size());
    REQUIRE(std::any_of(wave.begin() + offset + 8, wave.end(), [](char b) { return b != 0; }));
}

int main() {
    Recognizer reco;
    REQUIRE(!reco.start(2, 0, nullptr) && !reco.start(0, -1, nullptr));
    REQUIRE(!reco.stop() && !reco.phrases({L"hello"}) && !reco.train());
    Voice voice;
    REQUIRE(!voice.volume(-1) && !voice.volume(101) && !voice.rate(-11) && !voice.rate(11));
    REQUIRE(!voice.select(L"not a real voice") && !voice.speak(3, L"invalid"));
    REQUIRE(!voice.save(0, L"", L"empty.wav") && !std::filesystem::exists("empty.wav"));
    if (!voice.available()) { REQUIRE(voice.voices().empty()); return 0; }
    REQUIRE(voice.reset());
    auto list = voice.voices();
    REQUIRE(!reco.start(0, 0, receive, L"missing.wav"));
    // 在装有中文语音引擎和中文识别器的系统上，用合成音频验证真实的 SAPI 回调。
    auto chinese = std::find_if(list.begin(), list.end(), [](const auto& n) {
        return n.find(L"Huihui") != std::wstring::npos;
    });
    if (chinese != list.end()) {
        REQUIRE(voice.select(chinese->c_str()));
        REQUIRE(voice.save(0, L"你好，欢迎使用语音识别。", L"speech.wav"));
        if (reco.start(0, 0, receive, L"speech.wav")) {
            REQUIRE(reco.phrases({L"你好", L"欢迎使用语音识别"}));
            auto start = GetTickCount64();
            while (recognized.empty() && GetTickCount64() - start < 8000) {
                MSG msg{};
                while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
                MsgWaitForMultipleObjects(0, nullptr, FALSE, 50, QS_ALLINPUT);
            }
            REQUIRE(!recognized.empty() && reco.stop());
        }
    }
    REQUIRE(voice.reset());
    REQUIRE(!list.empty() && voice.select(list.front().c_str()));
    REQUIRE(voice.volume(90) && voice.rate(-1));
    REQUIRE(voice.save(0, L"Hello world!", L"out.wav"));
    checkWave("out.wav");
    std::ofstream("input.txt") << "Hello world!";
    std::ofstream("input.xml") << "<sapi>Good morning!</sapi>";
    REQUIRE(voice.save(1, L"input.txt", L"out.wav"));
    checkWave("out.wav");
    REQUIRE(voice.save(2, L"input.xml", L"out.wav"));
    checkWave("out.wav");
    REQUIRE(!voice.save(1, L"input.txt", L"input.txt"));
    REQUIRE(!voice.save(1, L"missing.txt", L"out.wav"));
    checkWave("out.wav");
}
