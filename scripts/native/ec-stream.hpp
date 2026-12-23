#pragma once
#include <atomic>

namespace yc_stream {
// Jingyi's integer cannot hold a Win64 IStream*. Keep the actual COM
// reference on its owner thread, and issue process-unique opaque IDs.
// The IDs work only with this adapter, never as native DLL/COM pointers.
inline thread_local std::unordered_map<int,std::unique_ptr<yc_bitmap::Stream>> streams;
inline std::atomic<unsigned> nextId{0x50000000u};

inline int create(const Bytes& data){
    auto stream=std::make_unique<yc_bitmap::Stream>();
    if(!stream->p||(!data.empty()&&!stream->load(data)))return 0;
    unsigned id=nextId.load();
    do{
        if(id>=0x60000000u)return 0;
    }while(!nextId.compare_exchange_weak(id,id+1));
    streams.emplace(int(id),std::move(stream));
    return int(id);
}
inline int length(int id){
    auto item=streams.find(id);
    STATSTG st{};
    if(item==streams.end()||FAILED(item->second->p->Stat(&st,STATFLAG_NONAME))||st.cbSize.QuadPart>INT_MAX)return 0;
    return int(st.cbSize.QuadPart);
}
inline Bytes contents(int id){
    auto item=streams.find(id);
    if(item==streams.end()||!length(id))return {};
    auto& stream=*item->second;
    ULARGE_INTEGER cursor{};
    if(FAILED(stream.p->Seek({},STREAM_SEEK_CUR,&cursor)))return {};
    auto result=stream.data();
    LARGE_INTEGER saved{};
    saved.QuadPart=LONGLONG(cursor.QuadPart);
    if(FAILED(stream.p->Seek(saved,STREAM_SEEK_SET,nullptr)))return {};
    return result;
}
}
