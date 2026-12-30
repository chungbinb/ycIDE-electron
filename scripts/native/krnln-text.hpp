#pragma once
#include <immintrin.h>
#include <string_view>
#include "bridge.hpp"

// Read-only views are valid for the duration of yc_invoke. The caller retains
// the arguments even when a source element belongs to the destination array.
namespace yc_text {
using namespace ycbridge;
using View = std::string_view;

inline View input(const Frame& f, int i) {
    auto p = reinterpret_cast<const char*>(f.raw(i));
    int n = ycbridge::size(p);
    return n > 0 ? View(p, size_t(n)) : View();
}

inline bool ascii(View text) {
    const char* p = text.data();
    size_t n = text.size();
    while (n >= 64) {
        auto a = _mm_loadu_si128((const __m128i*)p);
        auto b = _mm_loadu_si128((const __m128i*)(p+16));
        auto c = _mm_loadu_si128((const __m128i*)(p+32));
        auto d = _mm_loadu_si128((const __m128i*)(p+48));
        if (_mm_movemask_epi8(_mm_or_si128(_mm_or_si128(a,b),_mm_or_si128(c,d)))) return false;
        p += 64;
        n -= 64;
    }
    for (size_t i = 0; i < n; ++i) if ((unsigned char)p[i] >= 128) return false;
    return true;
}

// Search a half-open range of *candidate starts*. Restrict vector loads to
// that range, including when the last match ends at the last byte of a page.
template<bool reverse>
inline size_t matchMask(View source, View pattern, size_t base, unsigned mask) {
    while (mask) {
        unsigned bit = reverse ? 31u - __builtin_clz(mask) : __builtin_ctz(mask);
        size_t i = base + bit;
        if (pattern.size() == 1 || (source[i+pattern.size()-1] == pattern.back() &&
            std::memcmp(source.data()+i, pattern.data(), pattern.size()) == 0)) return i;
        mask &= ~(1u << bit);
    }
    return View::npos;
}

template<bool reverse>
__attribute__((target("avx2"))) inline size_t scanAvx2(View s, View pat, size_t& lo, size_t& hi) {
    const auto match = _mm256_set1_epi8(pat.front());
    // Reject four blocks with one mask test. Once a possible match appears,
    // inspect candidates in search order, including overlapping matches.
    while (hi - lo >= 128) {
        size_t base = reverse ? hi - 128 : lo;
        const auto* p = reinterpret_cast<const __m256i*>(s.data() + base);
        auto a = _mm256_cmpeq_epi8(_mm256_loadu_si256(p), match);
        auto b = _mm256_cmpeq_epi8(_mm256_loadu_si256(p+1), match);
        auto c = _mm256_cmpeq_epi8(_mm256_loadu_si256(p+2), match);
        auto d = _mm256_cmpeq_epi8(_mm256_loadu_si256(p+3), match);
        auto any = _mm256_or_si256(_mm256_or_si256(a,b), _mm256_or_si256(c,d));
        if (_mm256_movemask_epi8(any)) break;
        if (reverse) hi -= 128; else lo += 128;
    }
    while (hi - lo >= 32) {
        size_t base = reverse ? hi - 32 : lo;
        auto block = _mm256_loadu_si256((const __m256i*)(s.data()+base));
        unsigned mask = _mm256_movemask_epi8(_mm256_cmpeq_epi8(block, match));
        if (mask && pat.size() > 1) {
            auto tail = _mm256_loadu_si256((const __m256i*)(s.data()+base+pat.size()-1));
            mask &= _mm256_movemask_epi8(_mm256_cmpeq_epi8(tail, _mm256_set1_epi8(pat.back())));
        }
        if (mask) {
            size_t pos = matchMask<reverse>(s, pat, base, mask);
            if (pos != View::npos) return pos;
        }
        if (reverse) hi -= 32; else lo += 32;
    }
    return View::npos;
}

template<bool reverse>
inline size_t search(View s, View pat, size_t start) {
    if (pat.empty() || pat.size() > s.size()) return View::npos;
    size_t count = s.size() - pat.size() + 1;
    size_t lo = reverse ? 0 : start;
    size_t hi = reverse && start < count ? start + 1 : count;
    if (lo >= hi) return View::npos;
    if (hi - lo >= 128 && IsProcessorFeaturePresent(PF_AVX2_INSTRUCTIONS_AVAILABLE)) {
        size_t pos = scanAvx2<reverse>(s, pat, lo, hi);
        if (pos != View::npos) return pos;
    }
    const auto match = _mm_set1_epi8(pat.front());
    while (hi - lo >= 16) {
        size_t base = reverse ? hi - 16 : lo;
        auto block = _mm_loadu_si128((const __m128i*)(s.data()+base));
        unsigned mask = _mm_movemask_epi8(_mm_cmpeq_epi8(block, match));
        if (mask && pat.size() > 1) {
            auto tail = _mm_loadu_si128((const __m128i*)(s.data()+base+pat.size()-1));
            mask &= _mm_movemask_epi8(_mm_cmpeq_epi8(tail, _mm_set1_epi8(pat.back())));
        }
        if (mask) {
            size_t pos = matchMask<reverse>(s, pat, base, mask);
            if (pos != View::npos) return pos;
        }
        if (reverse) hi -= 16; else lo += 16;
    }
    while (lo < hi) {
        size_t i = reverse ? --hi : lo++;
        if (s[i] == pat.front() && std::memcmp(s.data()+i, pat.data(), pat.size()) == 0) return i;
    }
    return View::npos;
}

inline int find(View s, View pat, int start, bool reverse) {
    if (reverse && s.empty()) return -1;
    if (pat.empty()) return reverse ? int(s.size()) : 1;
    size_t from = start > 0 ? size_t(start-1) : reverse ? s.size() : 0;
    size_t pos = reverse ? search<true>(s, pat, from) : search<false>(s, pat, from);
    return pos == View::npos ? -1 : int(pos + 1);
}

inline int findBytes(Frame& f, bool reverse, bool legacy) {
    int start = int(f.raw(2));
    if (legacy && reverse && f.has(2) && start <= 0) return -1;
    return find(input(f,0), input(f,1), start, reverse);
}

inline std::string gbk(Word raw, bool fold) {
    auto value = wide(reinterpret_cast<const void*>(raw));
    if (value.empty()) return {};
    if (fold) CharLowerBuffW(value.data(), DWORD(value.size()));
    int n = WideCharToMultiByte(936, 0, value.data(), int(value.size()), nullptr, 0, nullptr, nullptr);
    if (n <= 0) return {};
    std::string result(size_t(n), '\0');
    WideCharToMultiByte(936, 0, value.data(), int(value.size()), result.data(), n, nullptr, nullptr);
    return result;
}

// Both bounds and results use one-based CP936 byte positions. Walk lead
// bytes only, even when start points to the second byte of a character.
inline int findGbk(View s, View pat, int start, bool reverse) {
    if (pat.empty()) return reverse ? int(s.size()) : 1;
    if (pat.size() > s.size()) return -1;
    size_t from = start > 0 ? size_t(start-1) : reverse ? s.size() : 0;
    size_t last = s.size() - pat.size();
    if (reverse) last = std::min(last, from);
    int found = -1;
    for (size_t i = 0; i <= last;) {
        if ((reverse || i >= from) && s[i] == pat.front() &&
            std::memcmp(s.data()+i, pat.data(), pat.size()) == 0) {
            found = int(i+1);
            if (!reverse) break;
        }
        auto ch = (unsigned char)s[i];
        i += (ch >= 0x81 && ch <= 0xfe) ? 2 : 1;
    }
    return found;
}

inline int findText(Frame& f, bool reverse, bool legacy) {
    int start = int(f.raw(2));
    if (legacy && reverse && f.has(2) && start <= 0) return -1;
    bool fold = f.raw(3) != 0;
    View s = input(f,0), pat = input(f,1);
    if (reverse && s.empty() && pat.empty()) return 0;
    if (!ascii(s) || !ascii(pat)) {
        if (legacy) return findGbk(gbk(f.raw(0),fold), gbk(f.raw(1),fold), start, reverse);
        // Preserve the Unicode backend's code point indexing.
        return reverse ? krnln_InStrRev(s.data(), pat.data(), start, fold)
                       : krnln_InStr(s.data(), pat.data(), start, fold);
    }
    if (fold) return find(toLowerAscii(std::string(s)), toLowerAscii(std::string(pat)), start, reverse);
    return find(s, pat, start, reverse);
}

__attribute__((target("avx2"))) inline size_t commonAvx2(View a, View b, size_t n) {
    size_t i = 0;
    for (; n-i >= 32; i+=32) {
        auto left = _mm256_loadu_si256((const __m256i*)(a.data()+i));
        auto right = _mm256_loadu_si256((const __m256i*)(b.data()+i));
        unsigned diff = ~unsigned(_mm256_movemask_epi8(_mm256_cmpeq_epi8(left, right)));
        if (diff) return i + __builtin_ctz(diff);
    }
    return i;
}

inline int compare(Frame& f) {
    View a = input(f,0), b = input(f,1);
    const size_t n = std::min(a.size(), b.size());
    size_t i = 0;
    if (n >= 128 && IsProcessorFeaturePresent(PF_AVX2_INSTRUCTIONS_AVAILABLE)) i = commonAvx2(a,b,n);
    for (; n-i >= 16; i+=16) {
        auto left = _mm_loadu_si128((const __m128i*)(a.data()+i));
        auto right = _mm_loadu_si128((const __m128i*)(b.data()+i));
        unsigned diff = unsigned(_mm_movemask_epi8(_mm_cmpeq_epi8(left, right))) ^ 0xffffu;
        if (diff) {
            i += __builtin_ctz(diff);
            break;
        }
    }
    bool fold = !f.raw(2);
    for (; i < n; ++i) {
        auto x = (unsigned char)a[i], y = (unsigned char)b[i];
        if (x == y) continue;
        if (fold) {
            if (x >= 'A' && x <= 'Z') x += 'a'-'A';
            if (y >= 'A' && y <= 'Z') y += 'a'-'A';
        }
        if (x != y) return x < y ? -1 : 1;
    }
    return (a.size() > b.size()) - (a.size() < b.size());
}

// Enumerate slices without converting or allocating strings. UTF-8 delimiters
// cannot start in a continuation byte. Grow in batches and reuse unchanged
// elements without mutating shared payloads.
template<class Emit>
inline int forParts(View s, View sep, int limit, bool legacy, Emit emit) {
    if (s.empty()) return 0;
    int n = 0;
    size_t pos = 0;
    for (;;) {
        size_t next = View::npos;
        if (!sep.empty() && (legacy || limit <= 0 || n < limit-1))
            next = sep.size() == 1 ? s.find(sep.front(),pos) : s.find(sep,pos);
        if (n >= 0x0fffffff) throw "too many text array elements";
        emit(n++, s.substr(pos, next == View::npos ? View::npos : next-pos));
        if (next == View::npos || (legacy && n == limit)) return n;
        pos = next + sep.size();
        if (legacy && pos == s.size()) return n;
    }
}

inline Word split(Frame& f, bool legacy) {
    auto out = reinterpret_cast<Array*>(f.raw(0));
    if (!out) return 0;
    if (out->borrowed || out->capacity < 0) throw "array cannot be resized";
    View s = input(f,2), sep = f.has(3) ? input(f,3) : View(",");
    int limit = int(f.raw(4));
    if (legacy && f.has(4) && limit <= 0) s = {};
    int count = forParts(s, sep, limit, legacy, [&](int index, View part) {
        if (index >= out->size)
            f.hooks->resize(out, std::min(0x0fffffff, index*2+4), 1, 8);
        auto slots = static_cast<Word*>(out->data);
        auto previous = reinterpret_cast<const char*>(slots[index]);
        if (previous && ycbridge::size(previous) == int(part.size()) &&
            (part.empty() || std::memcmp(previous,part.data(),part.size()) == 0)) return;
        void* next = f.hooks->alloc(int(part.size()));
        if (!part.empty()) std::memcpy(next,part.data(),part.size());
        f.hooks->release(reinterpret_cast<void*>(slots[index]));
        slots[index] = Word(next);
    });
    if (count != out->size) f.hooks->resize(out, count, 1, 8);
    return 0;
}
} // namespace yc_text
