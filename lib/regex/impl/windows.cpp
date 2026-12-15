#include "../include/yc_regex.hpp"
#include <algorithm>
#include <cwchar>
#include <map>
#include <regex>

namespace ycregex {
namespace rc = std::regex_constants;
using MatchData = std::match_results<const wchar_t*>;
using GroupNames = std::map<std::wstring, std::vector<long long>>;

struct Pattern {
    std::wstring text;
    GroupNames groups;
    std::wregex singleLine, multiLine;

    const std::wregex& get(bool multiple) const { return multiple ? multiLine : singleLine; }

    static Result capture(const wchar_t* source, const MatchData& match) {
        Result result;
        result.ranges.reserve(match.size());
        for (const auto& part : match) {
            if (part.matched) result.ranges.emplace_back(size_t(part.first - source), size_t(part.second - part.first));
            else result.ranges.emplace_back(std::wstring::npos, 0);
        }
        return result;
    }
};

// 保留捕获组次序。相同名称可对应多个编号，返回类型沿用备份的整数型数组。
static bool parseGroups(const std::wstring& text, std::wstring& expression, GroupNames& names) {
    bool inClass = false;
    int group = 0;
    for (size_t i = 0; i < text.size(); ++i) {
        const auto c = text[i];
        if (c == L'\\') {
            if (i + 1 >= text.size()) return false;
            expression.push_back(c);
            expression.push_back(text[++i]);
            continue;
        }
        if (c == L'[') inClass = true;
        if (c == L']') inClass = false;
        if (c == L'(' && !inClass) {
            if (text.compare(i, 3, L"(?<") == 0) {
                const size_t end = text.find(L'>', i + 3);
                if (end == std::wstring::npos || end == i + 3) return false;
                const auto name = text.substr(i + 3, end - i - 3);
                if (name.find_first_of(L"!=<>()[]{}\\ \r\n\t") != std::wstring::npos) return false;
                names[name].push_back(++group);
                i = end;
            } else if (text[i + 1] != L'?') ++group;
        }
        expression.push_back(c);
    }
    return !inClass;
}

bool Regex::Create(const wchar_t* text, bool caseSensitive) {
    pattern.reset();
    if (!text || !*text) return false;
    auto compiled = std::make_shared<Pattern>();
    compiled->text = text;
    std::wstring expression;
    if (!parseGroups(compiled->text, expression, compiled->groups)) return false;
    auto flags = rc::ECMAScript;
    if (!caseSensitive) flags |= rc::icase;
    try {
        compiled->singleLine.assign(expression, flags);
        compiled->multiLine.assign(expression, flags | rc::multiline);
    } catch (const std::regex_error&) { return false; }
    pattern = std::move(compiled);
    return true;
}

std::wstring Regex::GetText() const { return pattern ? pattern->text : L""; }
int Regex::GetSubExpCount() const { return pattern ? int(pattern->singleLine.mark_count()) : 0; }

std::vector<long long> Regex::GetGroupNameIndex(const wchar_t* name) const {
    if (!pattern || !name) return {};
    const auto it = pattern->groups.find(name);
    return it != pattern->groups.end() ? it->second : std::vector<long long>{};
}

bool Regex::Match(const wchar_t* text) const {
    if (!pattern || !text) return false;
    try { return std::regex_match(text, pattern->get(多行模式)); }
    catch (const std::regex_error&) { return false; }
}

struct Range {
    const wchar_t* first = nullptr;
    const wchar_t* last = nullptr;
    Range(const wchar_t* text, long long start, long long length) {
        if (!text || start < 1 || length < -1) return;
        const size_t n = std::wcslen(text);
        const size_t offset = size_t(start - 1);
        if (offset > n) return;
        first = text + offset;
        last = first + (length == -1 ? n - offset : std::min(size_t(length), n - offset));
    }
};

Result Regex::Search(const wchar_t* text, long long start, long long length) const {
    Range range(text, start, length);
    if (!pattern || !range.first) return {};
    MatchData match;
    try {
        if (std::regex_search(range.first, range.last, match, pattern->get(多行模式)))
            return Pattern::capture(text, match);
    } catch (const std::regex_error&) {}
    return {};
}

std::vector<Result> Regex::SearchAll(const wchar_t* text) const {
    if (!pattern || !text) return {};
    std::vector<Result> results;
    try {
        std::wcregex_iterator i(text, text + std::wcslen(text), pattern->get(多行模式)), end;
        for (; i != end; ++i) results.push_back(Pattern::capture(text, *i));
    } catch (const std::regex_error&) { return {}; }
    return results;
}

std::wstring Regex::Replace(const wchar_t* text, const wchar_t* format, long long start, long long length,
                            bool unmatched, bool all) const {
    Range range(text, start, length);
    if (!pattern || !range.first || !format) return {};
    auto options = rc::match_default;
    if (!unmatched) options |= rc::format_no_copy;
    if (!all) options |= rc::format_first_only;
    std::wstring result;
    if (unmatched) result.append(text, range.first);
    try {
        std::regex_replace(std::back_inserter(result), range.first, range.last, pattern->get(多行模式), format, options);
    } catch (const std::regex_error&) { return {}; }
    if (unmatched) result.append(range.last);
    return result;
}

std::wstring Result::extract(const wchar_t* text, int group, int* start) const {
    if (start) *start = 0;
    if (!text || group < 0 || size_t(group) >= ranges.size()) return {};
    const auto [offset, length] = ranges[size_t(group)];
    const size_t total = std::wcslen(text);
    if (offset > total || length > total - offset) return {};
    if (start) *start = int(offset + 1);
    return std::wstring(text + offset, length);
}

std::wstring Result::GetMatchText(const wchar_t* text, int* start) const {
    return extract(text, 0, start);
}

std::wstring Result::GetSubMatchText(const wchar_t* text, int group, int* start) const {
    return extract(text, group < 1 ? -1 : group, start);
}
}
