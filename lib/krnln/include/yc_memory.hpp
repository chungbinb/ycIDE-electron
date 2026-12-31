#pragma once
// ycIDE block ABI v1. Only inspect headers of known runtime payloads.
// Unknown pointers are borrowed: never probe their prefix for a magic word.
#include <windows.h>
#include <cstdint>
#include <cstddef>
#include <cstring>
#include <new>
#include <utility>

namespace ycabi {
constexpr uint32_t magic = 0x424d4359; // YCMB
constexpr uint16_t version = 1;
enum class Owner : uint8_t { managed = 1, manual = 2, literal = 3 };
struct Header {
    uint32_t signature;
    uint16_t abi;
    Owner owner;
    uint8_t reserved;
    int32_t capacity;
    uint32_t flags;
    int32_t cursor, offset;
    LONG refs;
    int32_t length;
};
static_assert(sizeof(Header) == 32 && offsetof(Header, owner) == 6 &&
              offsetof(Header, capacity) == 8 && offsetof(Header, cursor) == 16 &&
              offsetof(Header, refs) == 24 && offsetof(Header, length) == 28);
inline Header* initialize(void* memory, Owner owner, int n) noexcept {
    return new (memory) Header{magic, version, owner, 0, n, 0, 0, 0,
        owner == Owner::literal ? -1L : 1L, n};
}
inline Header* header(void* payload) noexcept {
    return static_cast<Header*>(payload) - 1;
}
inline bool valid(const Header* h) noexcept {
    return h && h->signature == magic && h->abi == version && h->capacity >= 0 &&
        (h->owner == Owner::managed || h->owner == Owner::manual || h->owner == Owner::literal);
}
inline void* allocate(int bytes) noexcept {
    if (bytes < 0) return nullptr;
    void* raw = HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, sizeof(Header) + size_t(bytes) + 2);
    return raw ? initialize(raw, Owner::managed, bytes) + 1 : nullptr;
}
// Callers of retain must own a live reference. Boxes with a destructor use
// the native release hook, never the plain byte-block release path.
inline bool retain(void* payload) noexcept {
    if (!payload) return false;
    Header* h = header(payload);
    if (!valid(h) || h->owner == Owner::manual || h->length < 0) return false;
    if (h->owner == Owner::literal) return true;
    LONG count = InterlockedCompareExchange(&h->refs, 0, 0);
    while (count > 0 && count < INT32_MAX) {
        LONG before = InterlockedCompareExchange(&h->refs, count + 1, count);
        if (before == count) return true;
        count = before;
    }
    return false;
}
inline bool release(void* payload) noexcept {
    if (!payload) return false;
    Header* h = header(payload);
    if (!valid(h) || h->owner == Owner::manual || h->length < 0) return false;
    if (h->owner == Owner::literal) return true;
    if (InterlockedDecrement(&h->refs) != 0) return true;
    return HeapFree(GetProcessHeap(), 0, h) != 0;
}
// Diagnostic only. Compare snapshots at the same quiescent call site.
// The process heap lock protects the walk. Do not allocate under the lock.
struct Snapshot {
    uint64_t managed = 0, manual = 0, bytes = 0;
};
inline bool snapshot(Snapshot& result) noexcept {
    HANDLE heap = GetProcessHeap();
    if (!HeapLock(heap)) return false;
    Snapshot current;
    PROCESS_HEAP_ENTRY e{};
    while (HeapWalk(heap, &e)) {
        if (!(e.wFlags & PROCESS_HEAP_ENTRY_BUSY) || e.cbData < sizeof(Header)) continue;
        Header h;
        std::memcpy(&h, e.lpData, sizeof h);
        if (!valid(&h) || h.owner == Owner::literal || size_t(h.capacity) > e.cbData-sizeof(Header)) continue;
        if (h.owner == Owner::manual) ++current.manual;
        else ++current.managed;
        current.bytes += h.capacity;
    }
    const bool ok = GetLastError() == ERROR_NO_MORE_ITEMS;
    if (!HeapUnlock(heap) || !ok) return false;
    result = current;
    return true;
}
class Block {
    void* p = nullptr;
public:
    Block() noexcept = default;
    explicit Block(int n) : p(allocate(n)) { if (!p) throw std::bad_alloc(); }
    Block(const Block& b) : p(b.p) { if (p && !retain(p)) throw std::bad_alloc(); }
    Block(Block&& b) noexcept : p(std::exchange(b.p, nullptr)) {}
    Block& operator=(Block b) noexcept { std::swap(p,b.p); return *this; }
    ~Block() { if (p) release(p); }
    int size() const noexcept { return p ? header(p)->length : 0; }
    const char* data() const noexcept { return static_cast<const char*>(p); }
    char* writable() {
        if (!p) return nullptr;
        Header* h = header(p);
        if (h->owner != Owner::managed || InterlockedCompareExchange(&h->refs, 0, 0) != 1) {
            Block copy(size());
            std::memcpy(copy.p,p,size());
            std::swap(p,copy.p);
        }
        return static_cast<char*>(p);
    }
};
}
