#include "yc-sdk.hpp"
#include <cstdlib>
#include <limits>
using namespace ycbridge;

struct Counter { int calls=0; };

template<class T> Word transform(Frame& f,int input) {
    auto values=f.numbers<T>(input);
    T delta=f.has(input+2)?f.number<T>(f.raw(input+2)):T{};
    for(auto& v:values)v+=delta;
    if(f.has(input+1))f.wideArray(input+1,values);
    f.wideArray(0,values);
    return 0;
}

// Count payloads to verify replacement, shrink and clear release every box.
// These hooks are isolated from the generated program's allocator.
static int live=0;
static void* trackedAlloc(int n) {
    auto p=static_cast<int*>(std::calloc(1,n+8));
    if(!p)throw std::bad_alloc();
    p[0]=1;p[1]=n;++live;return p+2;
}
static void trackedRelease(void* p) {
    if(p){--live;std::free(static_cast<int*>(p)-2);}
}
static void trackedResize(Array* a,int n,int keep,int width) {
    if(keep)throw "unexpected preservation";
    if(width==8)for(int j=0;j<a->size;j++)trackedRelease(static_cast<void**>(a->data)[j]);
    std::free(a->data);
    a->data=n?std::calloc(n,width==8?sizeof(Word):4):nullptr;
    if(n && !a->data)throw std::bad_alloc();
    a->size=a->capacity=n;
}
static int selfTest() {
    Array a{};Arg args[]={{Word(&a),1,0},{0,0,0}};
    Hooks hooks{trackedAlloc,trackedRelease,trackedResize};Frame f{args,&hooks};
    const std::vector<long long> longs{std::numeric_limits<long long>::min(),9007199254740993LL,std::numeric_limits<long long>::max()};
    const std::vector<double> reals{-1.25,0.0,45231.5,std::numeric_limits<double>::infinity(),-0.0};
    int result=0;
    f.wideArray(0,longs);
    if(live!=3 || f.numbers<long long>(0)!=longs)result=1;
    f.wideArray(0,std::vector<long long>{-4294967297LL});
    if(live!=1 || f.numbers<long long>(0)[0]!=-4294967297LL)result=2;
    f.wideArray(0,reals);
    auto copy=f.numbers<double>(0);
    if(live!=5 || copy!=reals || std::memcmp(&copy[4],&reals[4],8))result=3;
    a.borrowed=1;
    try{f.wideArray(0,longs);result=4;}catch(const char*){}
    a.borrowed=0;a.capacity=-1;
    try{f.wideArray(0,longs);result=5;}catch(const char*){}
    a.capacity=a.size;
    f.wideArray(0,std::vector<double>{});
    if(live || a.size || !f.numbers<double>(0).empty() || !f.numbers<long long>(1).empty())result=6;
    // Migration adapters intentionally use int64 containers for int32 arrays.
    f.array(0,std::vector<long long>{-7,42});
    if(live || f.numbers<int>(0)!=std::vector<int>{-7,42})result=7;
    f.array(0,std::vector<int>{});
    return result;
}

Word yc_dispatch(int op,Frame& f) {
    switch(op){
        case 1:return transform<long long>(f,2);
        case 2:case 3:return transform<double>(f,2);
        case 4:return f.create<Counter>();
        case 5:++f.object<Counter>(2).calls;return transform<long long>(f,3);
        case 6:{
            long long sum=0;for(auto v:f.numbers<long long>(0))sum+=v;
            return f.numeric(sum);
        }
        case 7:return selfTest();
        default:throw "unknown operation";
    }
}
