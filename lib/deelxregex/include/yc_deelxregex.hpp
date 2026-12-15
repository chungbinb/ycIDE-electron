#pragma once
#include <memory>
#include <string>
#include <utility>
#include <vector>

namespace ycdeelx {
using Bytes = std::vector<unsigned char>;
using Text = std::shared_ptr<const std::wstring>;
struct Pattern;

// nullptr 表示省略。显式传入空文本和空字节集时，仍然要对空串执行匹配。
struct Input {
    Text text;
    bool valid = true;
    explicit Input(const wchar_t* value = nullptr);
    explicit Input(const Bytes& value);
};

struct Result {
    bool IsEmpty() const { return ranges.empty(); }
    int IsMatched() const { return !IsEmpty(); }
    int GetStart() const { return GetGroupStart(0); }
    int GetEnd() const { return GetGroupEnd(0); }
    int GetGroupStart(long long group) const;
    int GetGroupEnd(long long group) const;
    int MaxGroupNumber() const { return ranges.empty() ? 0 : int(ranges.size()) - 1; }
    std::wstring GetMatchText() const { return GetSubMatchText(0); }
    std::wstring GetSubMatchText(long long group) const;
    std::wstring GetSubMatchText(Input name) const;

private:
    friend class Regex;
    std::shared_ptr<const Pattern> pattern;
    Text source;
    std::vector<std::pair<int, int>> ranges;
};

inline Input group(const wchar_t* name) { return Input(name); }
inline Input group(const Bytes& name) { return Input(name); }
// 通用型实参中的 { 字节... } 由编译器按普通整数数组传入。
inline Input group(const std::vector<long long>& name) {
    Bytes data;
    data.reserve(name.size());
    for (auto n : name) {
        if (n < 0 || n > 255) return Input{};
        data.push_back(static_cast<unsigned char>(n));
    }
    return Input(data);
}
template<class T> inline auto group(T n) -> decltype(static_cast<long long>(+n)) {
    return static_cast<long long>(n);
}

Bytes encode(const std::wstring& text);
std::vector<Bytes> encode(const std::vector<std::wstring>& strings);

class Regex {
public:
    bool Create(Input expression, int flags = 0, bool expand = false);
    int GetNamedGroupNumber(const wchar_t* name) const;
    std::wstring GetRegExText() const;
    std::wstring GetResultText(long long start, long long end) const;
    Result Match(Input input, int start = -1);
    Result MatchExact(Input input);
    Result SearchNext();
    std::vector<Result> SearchAll(Input input, int start = -1);
    std::wstring Replace(Input text, Input replacement, int start = -1, int count = -1) const;
    std::vector<std::wstring> Split(Input text, int limit = 0);
    std::vector<std::wstring> GetAllMatchText(Input text, int limit = 0);

private:
    std::shared_ptr<const Pattern> pattern;
    Text source;
    int next = -2;
    bool select(Input input);
    Result find(int start, bool exact);
};
}
