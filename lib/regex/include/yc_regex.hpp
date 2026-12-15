#pragma once
#include <memory>
#include <string>
#include <utility>
#include <vector>

namespace ycregex {
struct Pattern;
inline int* out(int& number) { return &number; }
inline int* out(std::nullptr_t) { return nullptr; }

// 普通版只记录范围，取匹配文本时由调用方再次提供原文。
class Result {
public:
    bool IsEmpty() const { return ranges.empty(); }
    std::wstring GetMatchText(const wchar_t* text, int* start) const;
    std::wstring GetSubMatchText(const wchar_t* text, int group, int* start) const;

private:
    friend struct Pattern;
    std::wstring extract(const wchar_t* text, int group, int* start) const;
    std::vector<std::pair<size_t, size_t>> ranges;
};

class Regex {
public:
    bool 多行模式 = true;
    bool Create(const wchar_t* text, bool caseSensitive = true);
    bool IsEmpty() const { return !pattern; }
    std::wstring GetText() const;
    int GetSubExpCount() const;
    bool Match(const wchar_t* text) const;
    Result Search(const wchar_t* text, long long start = 1, long long length = -1) const;
    std::vector<Result> SearchAll(const wchar_t* text) const;
    std::wstring Replace(const wchar_t* text, const wchar_t* format, long long start = 1, long long length = -1,
                         bool unmatched = true, bool all = true) const;
    std::vector<long long> GetGroupNameIndex(const wchar_t* name) const;
private:
    std::shared_ptr<const Pattern> pattern;
};
}
