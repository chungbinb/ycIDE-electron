#include "../include/yc_deelxregex.hpp"
#include <algorithm>
#include <climits>
#include <cstring>
#include "../third_party/deelx.h"

namespace ycdeelx {
using Engine = CRegexpT<wchar_t>;

Input::Input(const wchar_t* value) {
    if (value) text = std::make_shared<const std::wstring>(value);
}

Input::Input(const Bytes& value) {
    static_assert(sizeof(wchar_t) == 2, "UTF-16LE required");
    valid = value.size() % 2 == 0 && value.size() / 2 < INT_MAX;
    if (!valid) return;
    auto decoded = std::make_shared<std::wstring>(value.size() / 2, L'\0');
    if (!value.empty()) std::memcpy(decoded->data(), value.data(), value.size());
    text = std::move(decoded);
}

Bytes encode(const std::wstring& text) {
    Bytes data(text.size() * sizeof(wchar_t));
    if (!data.empty()) std::memcpy(data.data(), text.data(), data.size());
    return data;
}

std::vector<Bytes> encode(const std::vector<std::wstring>& strings) {
    std::vector<Bytes> data;
    data.reserve(strings.size());
    for (const auto& item : strings) data.push_back(encode(item));
    return data;
}

// DEELX 的编译器不会报告未闭合的括号，先检查常见的输入错误。
// 跳过转义字符、字符类、原样引用和注释，避免把其中的括号误认为捕获组。
static bool balanced(const std::wstring& s, int flags) {
    int depth = 0;
    bool quoted = false;
    bool inClass = false;
    size_t classFirst = 0;
    for (size_t i = 0; i < s.size(); ++i) {
        wchar_t c = s[i];
        if (quoted) {
            if (c == L'\\' && s[i + 1] == L'E') { quoted = false; ++i; }
        } else if (c == L'\\') {
            if (++i == s.size()) return false;
            quoted = s[i] == L'Q';
        } else if (inClass) {
            if (c == L']' && i != classFirst) inClass = false;
        } else if (c == L'[') {
            inClass = true;
            classFirst = i + (s[i + 1] == L'^' ? 2 : 1);
        } else if (c == L'#' && (flags & EXTENDED)) {
            i = s.find_first_of(L"\r\n", i);
            if (i == std::wstring::npos) break;
        } else if (c == L'(' && s.compare(i, 3, L"(?#") == 0) {
            i = s.find(L')', i + 3);
            if (i == std::wstring::npos) return false;
        } else if (c == L'(') {
            ++depth;
        } else if (c == L')' && --depth < 0) {
            return false;
        }
    }
    return !inClass && depth == 0;
}

struct Pattern {
    std::wstring expression;
    bool rtl;
    Engine engine;

    Pattern(std::wstring text, int flags)
        : expression(std::move(text)), rtl((flags & RIGHTTOLEFT) != 0),
          engine(expression.data(), int(expression.size()), flags) {}
};

bool Regex::Create(Input input, int flags, bool expand) {
    *this = Regex{};
    if (!input.valid || !input.text) return false;
    std::wstring s = *input.text;
    if (expand) {
        for (auto item : {std::make_pair(L"#换行符", L"\r\n"), {L"#引号", L"\""},
                          {L"#左引号", L"\u201c"}, {L"#右引号", L"\u201d"}}) {
            size_t at = 0;
            while ((at = s.find(item.first, at)) != std::wstring::npos) {
                s.replace(at, std::wcslen(item.first), item.second);
                at += std::wcslen(item.second);
            }
        }
    }
    if (s.size() >= INT_MAX || !balanced(s, flags)) return false;
    auto compiled = std::make_shared<const Pattern>(std::move(s), flags);
    if (!compiled->engine.m_builder.m_pTopElx) return false;
    pattern = std::move(compiled);
    return true;
}

int Regex::GetNamedGroupNumber(const wchar_t* name) const {
    return pattern && name ? pattern->engine.GetNamedGroupNumber(name) : -1;
}

std::wstring Regex::GetRegExText() const {
    return pattern ? pattern->expression : L"";
}

static std::wstring slice(const Text& source, long long start, long long end) {
    if (!source || start < 0 || end < start || size_t(end) > source->size()) return {};
    return source->substr(size_t(start), size_t(end - start));
}

std::wstring Regex::GetResultText(long long start, long long end) const {
    return slice(source, start, end);
}

int Result::GetGroupStart(long long group) const {
    return group >= 0 && size_t(group) < ranges.size() ? ranges[size_t(group)].first : -1;
}

int Result::GetGroupEnd(long long group) const {
    return group >= 0 && size_t(group) < ranges.size() ? ranges[size_t(group)].second : -1;
}

std::wstring Result::GetSubMatchText(long long group) const {
    return slice(source, GetGroupStart(group), GetGroupEnd(group));
}

std::wstring Result::GetSubMatchText(Input name) const {
    if (!pattern || !name.text) return {};
    return GetSubMatchText(pattern->engine.GetNamedGroupNumber(name.text->c_str()));
}

bool Regex::select(Input input) {
    next = -2;
    if (!input.valid) { source.reset(); return false; }
    if (input.text) source = std::move(input.text);
    return pattern && source && source->size() < INT_MAX;
}

Result Regex::find(int start, bool exact) {
    next = -2;
    const int length = int(source->size());
    const auto& engine = pattern->engine;
    CContext context;
    auto m = exact ? engine.MatchExact(source->data(), length, &context)
                   : engine.Match(source->data(), length, start, &context);
    if (!m.IsMatched()) return {};
    if (!exact && context.m_nCurrentPos >= 0 && context.m_nCurrentPos <= length)
        next = context.m_nCurrentPos; // 引擎已按匹配方向处理零宽命中。
    Result result;
    result.pattern = pattern;
    result.source = source;
    result.ranges.reserve(m.MaxGroupNumber() + 1);
    for (int i = 0; i <= m.MaxGroupNumber(); ++i)
        result.ranges.emplace_back(m.GetGroupStart(i), m.GetGroupEnd(i));
    return result;
}

Result Regex::Match(Input input, int start) {
    return select(std::move(input)) ? find(start, false) : Result{};
}

Result Regex::MatchExact(Input input) {
    return select(std::move(input)) ? find(-1, true) : Result{};
}

Result Regex::SearchNext() {
    return next >= 0 && pattern && source ? find(next, false) : Result{};
}

std::vector<Result> Regex::SearchAll(Input input, int start) {
    std::vector<Result> values;
    for (Result r = Match(std::move(input), start); !r.IsEmpty(); r = SearchNext())
        values.push_back(std::move(r));
    return values;
}

std::wstring Regex::Replace(Input input, Input replacement, int start, int count) const {
    if (!pattern || !input.text || !replacement.valid || input.text->size() >= INT_MAX) return {};
    const auto& s = *input.text;
    const std::wstring empty;
    const auto& sub = replacement.text ? *replacement.text : empty;
    if (sub.size() >= INT_MAX) return {};
    int length = 0;
    auto raw = pattern->engine.Replace(s.data(), int(s.size()), sub.data(), int(sub.size()), length, start, count);
    std::unique_ptr<wchar_t, decltype(&Engine::ReleaseString)> owner(raw, Engine::ReleaseString);
    return raw && length > 0 ? std::wstring(raw, size_t(length)) : std::wstring();
}

std::vector<std::wstring> Regex::Split(Input input, int limit) {
    std::vector<std::wstring> values;
    if (limit < 0 || !select(std::move(input))) return values;
    int last = pattern->rtl ? int(source->size()) : 0;
    if (limit != 1) {
        for (auto r = find(-1, false); !r.IsEmpty(); r = SearchNext()) {
            if (pattern->rtl) {
                values.push_back(slice(source, r.GetEnd(), last));
                last = r.GetStart();
            } else {
                values.push_back(slice(source, last, r.GetStart()));
                last = r.GetEnd();
            }
            if (limit > 0 && int(values.size()) >= limit - 1) break;
        }
    }
    if (pattern->rtl) {
        values.push_back(slice(source, 0, last));
        std::reverse(values.begin(), values.end());
    } else values.push_back(source->substr(size_t(last)));
    return values;
}

std::vector<std::wstring> Regex::GetAllMatchText(Input input, int limit) {
    std::vector<std::wstring> values;
    if (limit < 0) return values;
    for (auto r = Match(std::move(input)); !r.IsEmpty(); r = SearchNext()) {
        values.push_back(r.GetMatchText());
        if (limit > 0 && int(values.size()) >= limit) break;
    }
    return values;
}
}
