#define NOMINMAX
#include <windows.h>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <utility>
#include <new>

// Observe actual process-heap releases without accessing a freed header.
static LONG frees;
static BOOL countFree(HANDLE heap, DWORD flags, void* block) {
    BOOL ok = HeapFree(heap, flags, block);
    if (ok) InterlockedIncrement(&frees);
    return ok;
}
#define HeapFree countFree
#include "yc_memory.hpp"
#undef HeapFree

#define CHECK(test) do { if (!(test)) { std::printf("failed at %d\n",__LINE__); return __LINE__; } } while (0)
static DWORD WINAPI exercise(void* p) {
    for (int i = 0; i < 25000; ++i) {
        CHECK(ycabi::retain(p));
        CHECK(ycabi::release(p));
    }
    return 0;
}
int main() {
    using namespace ycabi;
    CHECK(!allocate(-1) && !retain(nullptr) && !release(nullptr));
    void* p = allocate(64);
    CHECK(p);
    auto h = header(p);
    CHECK(h->signature==0x424d4359 && h->abi==1 && h->owner==Owner::managed);
    CHECK(h->length==64 && h->capacity==64 && h->refs==1);
    for(int i=0;i<66;i++) CHECK(static_cast<char*>(p)[i]==0);
    CHECK(retain(p) && h->refs==2 && release(p) && h->refs==1 && frees==0);
    HANDLE workers[4];
    for(auto& w:workers) {
        w=CreateThread(nullptr,0,exercise,p,0,nullptr);
        CHECK(w);
    }
    CHECK(WaitForMultipleObjects(4,workers,TRUE,30000)==WAIT_OBJECT_0);
    for(auto w:workers) {
        DWORD code;
        CHECK(GetExitCodeThread(w,&code) && code==0);
        CloseHandle(w);
    }
    CHECK(h->refs==1 && frees==0);
    CHECK(release(p) && frees==1);
    {
        Block a(4);
        std::memcpy(a.writable(),"ABCD",4);
        Block b=a;
        CHECK(a.data()==b.data() && header(const_cast<char*>(a.data()))->refs==2);
        b.writable()[0]='Z';
        CHECK(a.data()!=b.data() && a.data()[0]=='A' && b.data()[0]=='Z');
        Block c=std::move(b);
        CHECK(!b.data() && c.data()[0]=='Z');
        c=a;
        CHECK(frees==2 && c.data()==a.data());
    }
    ycabi::Snapshot before, during, after;
    CHECK(snapshot(before));
    {
        Block sample(137);
        CHECK(snapshot(during) && during.managed==before.managed+1 && during.bytes==before.bytes+137);
    }
    CHECK(snapshot(after) && after.managed==before.managed && after.bytes==before.bytes);
    CHECK(frees==4);
    alignas(Header) unsigned char memory[sizeof(Header)+4]{};
    auto manual=initialize(memory,Owner::manual,4);
    CHECK(!retain(manual+1) && !release(manual+1) && manual->refs==1);
    auto literal=initialize(memory,Owner::literal,4);
    CHECK(retain(literal+1) && release(literal+1) && literal->refs==-1);
    literal->abi=99;
    CHECK(!retain(literal+1) && !release(literal+1));
    CHECK(frees==4);
    std::printf("ABI=1 ptr=%d header=%d pairs=100000 frees=4 ok\n",int(sizeof(void*)),int(sizeof(Header)));
}
