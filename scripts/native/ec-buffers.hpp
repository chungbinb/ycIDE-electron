#pragma once
// The old API uses 32-bit integers even in a 64-bit caller. Keep data in
// dedicated, non-executable, process-owned blocks. Only previously allocated
// spans can be read or updated. Neither a DLL address nor a process handle
// is accepted as a buffer. Addresses remain stable until process teardown.
namespace yc_buffers {
struct Arena {
    static constexpr size_t budget=64*1024*1024;
    std::mutex mutex;
    struct Page {BYTE* base;size_t capacity,used;};
    std::vector<Page> pages;
    std::map<uint32_t,size_t> blocks;
    size_t reserved=0;
    ~Arena(){for(auto p:pages)VirtualFree(p.base,0,MEM_RELEASE);}
    BYTE* allocatePage(size_t n){
        if(n>budget-reserved)return nullptr;
        size_t capacity=(n+65535)&~size_t(65535);
        if(sizeof(void*)==4)return static_cast<BYTE*>(VirtualAlloc(nullptr,capacity,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE));
        // VirtualQuery skips occupied ranges, including all existing heaps.
        for(uintptr_t pos=0x10000000;pos+capacity<0x80000000;){
            MEMORY_BASIC_INFORMATION info{};
            if(!VirtualQuery(reinterpret_cast<void*>(pos),&info,sizeof info))break;
            auto end=uintptr_t(info.BaseAddress)+info.RegionSize;
            if(info.State==MEM_FREE&&end-pos>=capacity){
                auto ptr=VirtualAlloc(reinterpret_cast<void*>(pos),capacity,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE);
                if(ptr)return static_cast<BYTE*>(ptr);
            }
            if(end<=pos)break;
            pos=(end+65535)&~uintptr_t(65535);
        }
        return nullptr;
    }
    int make(size_t n,const void* data=nullptr){
        if(!n||n>budget||blocks.size()>=262144)return 0;
        auto aligned=(n+15)&~size_t(15);
        if(pages.empty()||aligned>pages.back().capacity-pages.back().used){
            auto p=allocatePage(aligned);
            if(!p)return 0;
            auto capacity=(aligned+65535)&~size_t(65535);
            reserved+=capacity;
            pages.push_back({p,capacity,0});
        }
        auto& page=pages.back();
        auto buffer=page.base+page.used;
        page.used+=aligned;
        if(data)memcpy(buffer,data,n);
        uint32_t key=uint32_t(uintptr_t(buffer));
        blocks.emplace(key,n);
        return int(key);
    }
    struct Span {BYTE* data=nullptr;size_t len=0;};
    Span range(uint32_t key,int offset=0){
        auto it=blocks.upper_bound(key);
        if(it==blocks.begin())return {};
        --it;
        auto pos=int64_t(key-it->first)+offset;
        if(key-it->first>=it->second||pos<0||size_t(pos)>=it->second)return {};
        return {reinterpret_cast<BYTE*>(uintptr_t(it->first))+pos,it->second-size_t(pos)};
    }
    template<class T>T read(uint32_t key,int offset=0){
        T result{};
        auto b=range(key,offset);
        if(sizeof(T)<=b.len)memcpy(&result,b.data,sizeof(T));
        return result;
    }
    int integer(uint32_t key,int offset,int width,bool update=false,int value=0){
        auto b=range(key,offset);
        if((width!=1&&width!=2&&width!=4)||size_t(width)>b.len)return 0;
        int result=0;
        memcpy(&result,b.data,width);
        if(update)memcpy(b.data,&value,width);
        return width==2?int(short(result)):result;
    }
    int ansi(const Text& value){
        int n=WideCharToMultiByte(936,0,value.c_str(),-1,nullptr,0,nullptr,nullptr);
        if(!n)return 0;
        int id=make(n);
        if(!id)return 0;
        return WideCharToMultiByte(936,0,value.c_str(),-1,reinterpret_cast<char*>(range(id).data),n,nullptr,nullptr)?id:0;
    }
    Text text(uint32_t key,bool unicode){
        auto b=range(key);
        if(!b.len)return {};
        if(unicode){
            Text s(b.len/2,0);
            if(!s.empty())memcpy(s.data(),b.data,s.size()*2);
            auto end=s.find(L'\0');
            if(end!=Text::npos)s.resize(end);
            return s;
        }
        auto p=reinterpret_cast<const char*>(b.data);
        size_t len=0;
        while(len<b.len&&p[len])++len;
        int n=MultiByteToWideChar(936,0,p,int(len),nullptr,0);
        Text result(n,0);
        if(n)MultiByteToWideChar(936,0,p,int(len),result.data(),n);
        return result;
    }
};
inline Arena arena;
// Local views never open a process or read an address outside this arena.
// A zero count means "remaining bytes in this allocation".
inline Bytes view(DWORD process,uint32_t key,int count,bool text){
    if(process!=GetCurrentProcessId()||count<0)return {};
    std::lock_guard<std::mutex> lock(arena.mutex);
    auto b=arena.range(key);
    if(!b.len)return {};
    size_t n=count?size_t(count):b.len;
    if(text){
        n=std::min(b.len,count?size_t(count):size_t(20));
        if(auto zero=memchr(b.data,0,n))n=static_cast<BYTE*>(zero)-b.data;
    }
    if(n>b.len)return {};
    return Bytes(b.data,b.data+n);
}
inline Bytes findLocal(DWORD process,const Bytes& pattern){
    if(process!=GetCurrentProcessId()||pattern.empty()||pattern.size()>Arena::budget)return {};
    Bytes result;
    // Search in each user data block separately. Do not match across
    // allocations or the alignment padding between them.
    std::lock_guard<std::mutex> lock(arena.mutex);
    for(const auto& [key,size]:arena.blocks){
        if(pattern.size()>size)continue;
        auto first=arena.range(key).data;
        auto end=first+size;
        for(auto p=first;p!=end;){
            p=std::search(p,end,pattern.begin(),pattern.end());
            if(p==end)break;
            if(result.size()>=4*1024*1024)return {};
            auto address=key+uint32_t(p-first);
            size_t pos=result.size();
            result.resize(pos+4);
            memcpy(result.data()+pos,&address,4);
            ++p;
        }
    }
    return result;
}
// Build a one-dimensional legacy array snapshot. Numeric elements use
// contiguous little-endian values even if a backend internally boxes them.
inline int arrayCopy(Frame& f,const Array* a,int tag,bool indirect){
    if(!a||!a->data||a->size<=0)return 0;
    size_t stride=tag==6||tag==7?8:4;
    if(size_t(a->size)>(Arena::budget-8)/stride)return 0;
    int key=arena.make(8+size_t(a->size)*stride);
    if(!key)return 0;
    auto p=arena.range(key).data;
    int header[2]={1,int(a->size)};
    memcpy(p,header,8);
    p+=8;
    if(tag==1||tag==2)memcpy(p,a->data,size_t(a->size)*4);
    else for(int i=0;i<a->size;i++){
        Word val=static_cast<const Word*>(static_cast<const void*>(a->data))[i];
        if(tag==6){auto n=f.number<long long>(val);memcpy(p+8*i,&n,8);}
        else if(tag==7){auto n=f.number<double>(val);memcpy(p+8*i,&n,8);}
        else return 0;
    }
    return indirect?arena.make(4,&key):key+8;
}
inline int scalarCopy(Frame& f,bool indirect){
    auto arg=f.args[0];
    int key=0;
    switch(arg.tag){
    case 1:case 2:key=int(arg.raw);break;
    case 3:key=arena.ansi(wide((void*)arg.raw));break;
    case 4:{
        auto value=bytes(arg.raw);
        if(value.size()>Arena::budget-8)return 0;
        key=arena.make(value.size()+8);
        if(!key)return 0;
        auto p=arena.range(key).data;
        int header[2]={1,int(value.size())};
        memcpy(p,header,8);
        if(!value.empty())memcpy(p+8,value.data(),value.size());
        break;
    }
    case 6:{auto n=f.number<long long>(arg.raw);return indirect?arena.make(8,&n):int(n);}
    case 7:{auto n=f.number<double>(arg.raw);if(indirect)return arena.make(8,&n);memcpy(&key,&n,4);break;}
    default:return 0;
    }
    return indirect?arena.make(4,&key):key;
}
inline Word invoke(Frame& f,int op){
    std::lock_guard<std::mutex> lock(arena.mutex);
    const auto id=uint32_t(f.raw(0));
    switch(op){
    case 12482:return arena.make(id);
    case 12483:{auto b=bytes(f.raw(0));return arena.make(b.size(),b.data());}
    case 12484:return arena.ansi(wide((void*)f.raw(0)));
    case 12485:return arena.integer(id,int(f.raw(1)),int(f.raw(2)));
    case 12486:return arena.integer(id,int(f.raw(1)),int(f.raw(2)),true,int(f.raw(3)));
    case 12487:return f.numeric(arena.read<long long>(id));
    case 12488:return f.numeric(f.raw(1)?arena.read<double>(id):double(arena.read<float>(id)));
    case 12489:return f.text(arena.text(id,f.raw(1)!=0));
    case 12490:{
        if(!arena.range(id).len||!arena.range(uint32_t(f.raw(1))).len)return 0;
        auto a=arena.text(id,true),b=arena.text(uint32_t(f.raw(1)),true);
        int result=CompareStringOrdinal(a.c_str(),-1,b.c_str(),-1,!f.raw(2));
        return result?result-CSTR_EQUAL:0;
    }
    case 12491:case 12492:{
        auto to=arena.range(id);
        size_t n=uint32_t(f.raw(2));
        if(!n||to.len<n)return false;
        if(op==12491){
            auto source=arena.range(uint32_t(f.raw(1)));
            if(source.len<n)return false;
            memmove(to.data,source.data,n);
        }else{
            auto b=bytes(f.raw(1));
            if(b.size()<n)return false;
            memcpy(to.data,b.data(),n);
        }
        return true;
    }
    case 12493:return arena.make(4,&id);
    case 12494:{
        auto v=f.number<double>(f.raw(0));
        auto single=float(v);
        return f.raw(1)?arena.make(8,&v):arena.make(4,&single);
    }
    case 12495:{auto b=arena.range(id);size_t n=uint32_t(f.raw(1));return f.bin(!n||n>b.len?Bytes{}:Bytes(b.data,b.data+n));}
    case 12496:return arena.range(id).len!=0;
    case 12497:return scalarCopy(f,f.raw(1)!=0);
    case 12498:return arrayCopy(f,(const Array*)f.raw(0),int(f.raw(1)),f.raw(2)!=0);
    default:return 0;
    }
}
}
