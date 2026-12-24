#pragma once
#include <mutex>

namespace yc_jobs {
// A worker only receives compiler-checked project functions. Managed arguments
// are copied before starting the thread, then consumed by the generated callee.
struct Work {
    Word callback=0;
    HWND owner=nullptr;
    int count=0;
    Word values[10]{};
    void (*release)(void*)=nullptr;
    bool managed[10]{};
    ~Work(){
        for(int i=0;i<count;i++)if(managed[i]&&values[i])release(reinterpret_cast<void*>(values[i]));
    }
    template<size_t... I> DWORD call(std::index_sequence<I...>){
        for(auto& flag:managed)flag=false;
        if(sizeof(void*)==4||owner)
            return DWORD(reinterpret_cast<Word(*)(HWND,decltype(values[I]+0)...)>(callback)(owner,values[I]...));
        return DWORD(reinterpret_cast<Word(*)(decltype(values[I]+0)...)>(callback)(values[I]...));
    }
    template<int N=10> DWORD run(){
        if(count==N)return call(std::make_index_sequence<N>{});
        if constexpr(N>0)return run<N-1>();
        return 0;
    }
    static DWORD WINAPI entry(void* data){
        std::unique_ptr<Work> work(static_cast<Work*>(data));
        auto initialized=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
        auto result=work->run();
        if(SUCCEEDED(initialized))CoUninitialize();
        return result;
    }
};
// Only the compiler may provide a callback symbol. The numbers exposed to
// EC callers index this registry, and never become code addresses.
struct Procedure {Word symbol;int count;};
inline std::mutex procedureLock;
inline std::vector<Procedure> procedures;
inline int remember(Word verified,int count){
    if(!verified||count<0||count>5)return 0;
    std::lock_guard<std::mutex> lock(procedureLock);
    for(size_t i=0;i<procedures.size();i++)if(procedures[i].symbol==verified)
        return procedures[i].count==count?int(i+1):0;
    if(procedures.size()>=65536)return 0;
    procedures.push_back({verified,count});
    return int(procedures.size());
}
template<size_t... I> inline int callProcedure(Word symbol,Frame& f,std::index_sequence<I...>){
    if constexpr(sizeof(void*)==4)
        return reinterpret_cast<int(*)(HWND,decltype(int(I))...)>(symbol)(nullptr,int(f.raw(2+I))...);
    else return reinterpret_cast<int(*)(decltype(int(I))...)>(symbol)(int(f.raw(2+I))...);
}
inline int byKey(Frame& f,bool arity){
    Procedure entry{};
    {
        std::lock_guard<std::mutex> lock(procedureLock);
        auto index=size_t(f.raw(0));
        if(!index||index>procedures.size())return 0;
        entry=procedures[index-1];
    }
    if(arity)return entry.count;
    if(int(f.raw(1))!=entry.count)return 0;
    switch(entry.count){
        case 0:return callProcedure(entry.symbol,f,std::make_index_sequence<0>{});
        case 1:return callProcedure(entry.symbol,f,std::make_index_sequence<1>{});
        case 2:return callProcedure(entry.symbol,f,std::make_index_sequence<2>{});
        case 3:return callProcedure(entry.symbol,f,std::make_index_sequence<3>{});
        case 4:return callProcedure(entry.symbol,f,std::make_index_sequence<4>{});
        case 5:return callProcedure(entry.symbol,f,std::make_index_sequence<5>{});
        default:return 0;
    }
}
inline int start(Frame& f,int capacity){
    int count=int(f.raw(2));
    if(!f.raw(0)||count<0||count>capacity||count>10)return 0;
    auto work=std::make_unique<Work>();
    work->callback=f.raw(0);
    work->owner=HWND(f.raw(1));
    work->count=count;
    work->release=f.hooks->release;
    for(int i=0;i<count;i++){
        auto arg=f.args[i+4];
        if(arg.tag==1||arg.tag==2){work->values[i]=arg.raw;continue;}
        if(arg.tag!=3&&arg.tag!=4&&arg.tag!=6&&arg.tag!=7)return 0;
        if(!arg.raw)continue;
        auto p=reinterpret_cast<void*>(arg.raw);
        int n=size(p);
        if(n<0)return 0;
        auto copy=f.hooks->alloc(n);
        if(!copy)return 0;
        memcpy(copy,p,n);
        work->values[i]=Word(copy);
        work->managed[i]=true;
    }
    auto ptr=work.release();
    auto thread=CreateThread(nullptr,0,Work::entry,ptr,f.raw(3)?CREATE_SUSPENDED:0,nullptr);
    if(!thread){delete ptr;return 0;}
    // Windows kernel object handles are interoperable across 32 and 64 bits.
    return int(INT_PTR(thread));
}
inline bool wait(int id,int timeout){
    auto handle=HANDLE(INT_PTR(id));
    if(!handle||GetProcessIdOfThread(handle)!=GetCurrentProcessId()||GetThreadId(handle)==GetCurrentThreadId())return false;
    auto start=GetTickCount64();
    for(;;){
        auto elapsed=GetTickCount64()-start;
        auto remaining=timeout<=0?INFINITE:elapsed>=DWORD(timeout)?0:DWORD(timeout)-DWORD(elapsed);
        auto status=MsgWaitForMultipleObjects(1,&handle,FALSE,remaining,QS_ALLINPUT);
        if(status!=WAIT_OBJECT_0+1)return status==WAIT_OBJECT_0;
        MSG m{};
        if(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){
            if(m.message==WM_QUIT){PostQuitMessage(int(m.wParam));return false;}
            TranslateMessage(&m);
            DispatchMessageW(&m);
        }
        if(timeout>0&&GetTickCount64()-start>=DWORD(timeout))return WaitForSingleObject(handle,0)==WAIT_OBJECT_0;
    }
}

// Critical sections cannot be copied by value. The public record carries an
// ID, and active owners retain their section until their last recursive leave.
struct Section {
    CRITICAL_SECTION cs;
    Section(){InitializeCriticalSection(&cs);}
    ~Section(){DeleteCriticalSection(&cs);}
};
struct Held {std::shared_ptr<Section> section;unsigned depth=0;};
inline std::mutex registryLock;
inline std::map<int,std::shared_ptr<Section>> sections;
inline thread_local std::map<int,Held> held;
inline int create(){
    static unsigned next=1;
    std::lock_guard<std::mutex> guard(registryLock);
    if(next>INT_MAX)return 0;
    int id=int(next++);
    sections.emplace(id,std::make_shared<Section>());
    return id;
}
inline void remove(int id,bool all){
    std::lock_guard<std::mutex> guard(registryLock);
    if(all)sections.clear();
    else sections.erase(id);
}
inline bool enter(int id){
    std::shared_ptr<Section> item;
    {
        std::lock_guard<std::mutex> guard(registryLock);
        auto it=sections.find(id);
        if(it==sections.end())return false;
        item=it->second;
    }
    auto& lock=held[id];
    EnterCriticalSection(&item->cs);
    lock.section=std::move(item);
    ++lock.depth;
    return true;
}
inline bool leave(int id){
    auto it=held.find(id);
    if(it==held.end())return false;
    LeaveCriticalSection(&it->second.section->cs);
    if(!--it->second.depth)held.erase(it);
    return true;
}

// Keep queue state alive through the last callback, including when a callback
// stops its own timer. Queue IDs are process-local, never truncated pointers.
struct Queue {
    HWND owner=nullptr;
    Word proc=0;
    HANDLE port=nullptr,timer=nullptr,stop=nullptr;
    int param=0;
    std::vector<HANDLE> workers;
    ~Queue(){
        for(auto h:workers)CloseHandle(h);
        if(port)CloseHandle(port);
        if(timer)CloseHandle(timer);
        if(stop)CloseHandle(stop);
    }
    bool period(int ms,bool initial){
        if(!timer||ms<0)return false;
        if(!ms&&!initial)return CancelWaitableTimer(timer)!=FALSE;
        LARGE_INTEGER due{};
        due.QuadPart=initial?-1:-10000LL*ms;
        return SetWaitableTimer(timer,&due,ms,nullptr,nullptr,FALSE)!=FALSE;
    }
    void shutdown(){
        if(timer)SetEvent(stop);
        if(port)for(size_t i=0;i<workers.size();i++)PostQueuedCompletionStatus(port,0,1,nullptr);
    }
    void execute(){
        if(timer){
            HANDLE events[]={stop,timer};
            while(WaitForMultipleObjects(2,events,FALSE,INFINITE)==WAIT_OBJECT_0+1){
                if(owner&&!IsWindow(owner))break;
                if(sizeof(void*)==4||owner)reinterpret_cast<void(*)(HWND,int,int)>(proc)(owner,param,1);
                else reinterpret_cast<void(*)(int,int)>(proc)(param,1);
            }
        }else{
            DWORD value;
            ULONG_PTR key;
            OVERLAPPED* overlapped;
            while(GetQueuedCompletionStatus(port,&value,&key,&overlapped,INFINITE)&&key==0){
                if(owner&&!IsWindow(owner))break;
                if(sizeof(void*)==4||owner)reinterpret_cast<void(*)(HWND,int)>(proc)(owner,int(value));
                else reinterpret_cast<void(*)(int)>(proc)(int(value));
            }
        }
    }
    static DWORD WINAPI run(void* arg){
        std::unique_ptr<std::shared_ptr<Queue>> ref(static_cast<std::shared_ptr<Queue>*>(arg));
        auto hr=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
        (*ref)->execute();
        if(SUCCEEDED(hr))CoUninitialize();
        return 0;
    }
};
inline std::map<int,std::shared_ptr<Queue>> queues;
inline int openQueue(bool periodic,int n,int value,HWND owner,Word proc){
    if(!proc||(periodic?n<0:n>MAXIMUM_WAIT_OBJECTS))return 0;
    auto q=std::make_shared<Queue>();
    q->owner=owner;
    q->proc=proc;
    auto count=periodic||n<1?1:n;
    if(periodic){
        q->param=value;
        q->timer=CreateWaitableTimerW(nullptr,FALSE,nullptr);
        q->stop=CreateEventW(nullptr,TRUE,FALSE,nullptr);
        if(!q->timer||!q->stop)return 0;
    }else{
        q->port=CreateIoCompletionPort(INVALID_HANDLE_VALUE,nullptr,0,count);
        if(!q->port)return 0;
    }
    std::lock_guard<std::mutex> lock(registryLock);
    static unsigned next=1;
    if(next>INT_MAX)return 0;
    for(int i=0;i<count;i++){
        auto ref=new std::shared_ptr<Queue>(q);
        auto h=CreateThread(nullptr,0,Queue::run,ref,0,nullptr);
        if(!h){delete ref;q->shutdown();return 0;}
        q->workers.push_back(h);
    }
    if(periodic&&!q->period(n,true)){q->shutdown();return 0;}
    int id=int(next++);
    queues.emplace(id,q);
    return id;
}
inline bool updateQueue(int id,int value,bool periodic){
    std::lock_guard<std::mutex> lock(registryLock);
    auto i=queues.find(id);
    if(i==queues.end())return false;
    auto& q=i->second;
    if(periodic)return q->period(value,false);
    return q->port&&PostQueuedCompletionStatus(q->port,DWORD(value),0,nullptr);
}
inline bool closeQueue(int id,int ms){
    std::shared_ptr<Queue> q;
    {
        std::lock_guard<std::mutex> lock(registryLock);
        auto entry=queues.find(id);
        if(entry==queues.end())return false;
        q=entry->second;
        queues.erase(entry);
    }
    q->shutdown();
    for(auto h:q->workers)if(GetThreadId(h)==GetCurrentThreadId())return true;
    return WaitForMultipleObjects(DWORD(q->workers.size()),q->workers.data(),TRUE,ms<0?INFINITE:DWORD(ms))==WAIT_OBJECT_0;
}
}
