#pragma once
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace ycspeech {
using Feedback = std::function<void(int)>;
using Recognized = std::function<void(const wchar_t*)>;

class Voice {
    struct State;
    std::shared_ptr<State> state;
public:
    Voice();
    bool available() const;
    bool reset();
    bool speak(int kind, const wchar_t* data, int timeout = 0, Feedback callback = nullptr);
    bool save(int kind, const wchar_t* data, const wchar_t* file);
    bool stop();
    bool pause();
    bool resume();
    bool volume(int value);
    bool rate(int value);
    std::vector<std::wstring> voices() const;
    bool select(const wchar_t* name);
};

class Recognizer {
    struct State;
    std::shared_ptr<State> state;
public:
    // IDE 的“创建”使用默认设备。原生测试可改用 WAV 流，绝不回退到麦克风。
    bool start(int language, int scope, Recognized callback, const wchar_t* wave = nullptr);
    bool stop();
    bool train();
    bool phrases(const std::vector<std::wstring>& words);
};
inline Recognizer& object(Recognizer& obj) { return obj; }
Recognizer& object(const wchar_t* name);
}
