#include <atomic>
#include <deque>
#include <io.h>
#include <fcntl.h>
#include <thread>
#include <mutex>
#include <algorithm>
#include <cstdio>
#include <chrono>
namespace ycdown {
struct Handle {
    HINTERNET h;
    explicit Handle(HINTERNET value):h(value){}
    Handle(const Handle&)=delete;
    ~Handle(){if(h) InternetCloseHandle(h);}
};
static std::atomic<int> block{20480},delayMs{0},attempts{0},allSpeed{0},sequence{0};
bool setup(int n,int wait,int count) {
    if(n<=0 || n>16777216 || wait<0 || count<0) return false;
    block=n; delayMs=wait; attempts=count;
    return true;
}
void retry(int ms){if(ms>=0) delayMs=ms;}
int totalRate(){return allSpeed.load();}
static uint64_t tag(const std::wstring& url) {
    uint64_t h=14695981039346656037ULL;
    for(auto c:url) h=(h^c)*1099511628211ULL;
    return h;
}
// 断点只记录已连续落盘的前缀，恢复时校验 URL 和文件长度。
struct Resume {
    uint64_t magic=0x314c445943ULL,url=0,total=0,done=0;
    bool load(const Bytes& b) {
        if(b.size()!=sizeof(*this)) return false;
        memcpy(this,b.data(),b.size());
        return magic==Resume{}.magic && (!total || done<=total) && done<=INT64_MAX;
    }
};
static int value(uint64_t n){ return n>INT_MAX?INT_MAX:int(n); }
int item(const Bytes& b,int kind,int index) {
    Resume r;
    if(!r.load(b)) return -1;
    if(kind==1) return value(r.total);
    if(kind==2) return value(r.done);
    if(kind==3) return 1;
    if(index!=1) return -1;
    if(kind==4) return 0;
    if(kind==5) return value(r.total);
    return kind==6?value(r.done):-1;
}
struct Task::Job : std::enable_shared_from_this<Task::Job> {
    // All callbacks run on the creating window thread. Never wait for that
    // thread from the worker: a handler may stop and join this very task.
    HWND sink=nullptr;
    struct Notice {int event,tid,a,b;};
    std::deque<Notice> pending;
    bool started=false;
    static LRESULT CALLBACK dispatch(HWND h,UINT msg,WPARAM w,LPARAM l) {
        if(msg!=WM_APP+1) return DefWindowProcW(h,msg,w,l);
        auto p=reinterpret_cast<Job*>(GetWindowLongPtrW(h,GWLP_USERDATA));
        if(!p)return 0;
        auto keep=p->shared_from_this();
        std::deque<Notice> batch;
        {std::lock_guard<std::mutex> g(p->lock);batch.swap(p->pending);}
        for(auto e:batch){
            if(p->cfg.notify)p->cfg.notify(e.event,e.tid,e.a,e.b,p->id);
            if(p->cfg.log&&(e.event==5||e.event==8||e.event==9)){
                SYSTEMTIME now;GetLocalTime(&now);
                wchar_t time[16];swprintf(time,16,L"%02d:%02d:%02d",now.wHour,now.wMinute,now.wSecond);
                p->cfg.log(e.tid,time,e.event==5?L"开始传送":e.event==8?L"传送完成":L"传送中止",e.event==9?3:0,p->id);
            }
        }
        return 0;
    }
    bool bind(){
        if(!cfg.log&&!cfg.notify)return true;
        sink=CreateWindowExW(0,L"STATIC",L"",0,0,0,0,0,HWND_MESSAGE,nullptr,nullptr,nullptr);
        if(!sink)return false;
        SetWindowLongPtrW(sink,GWLP_USERDATA,(LONG_PTR)this);
        return SetWindowLongPtrW(sink,GWLP_WNDPROC,(LONG_PTR)dispatch)!=0;
    }
    void post(int event,int a=0,int b=0){
        if(!sink)return;
        std::lock_guard<std::mutex> g(lock);
        if((event==16||event==17)&&!pending.empty()&&pending.back().event==event&&pending.back().a<=INT_MAX-a){
            pending.back().a+=a;
            return;
        }
        pending.push_back({event,int(GetCurrentThreadId()),a,b});
        if(pending.size()==1&&!PostMessageW(sink,WM_APP+1,0,0))pending.clear();
    }
    void beginTransfer(){
        if(started)return;
        started=true;
        post(3,value(total));post(5);post(6,value(done),total?value(total-1):0);
    }
    Config cfg;
    bool upload=false,ftp=false;
    int id=++sequence;
    std::atomic<bool> cancel{false},running{false},ranges{false};
    std::atomic<int> target{1},speed{0},rate{0},tries{0};
    std::atomic<uint64_t> done{0},total{0};
    std::mutex lock;
    Array ids;
    std::thread worker;
    FILE* file=nullptr;
    uint64_t base=0,startTime=0;
    ~Job(){finish();if(sink){SetWindowLongPtrW(sink,GWLP_USERDATA,0);DestroyWindow(sink);}}
    void finish() {
        cancel=true;
        if(worker.joinable()) worker.join();
    }
    void setRate(int next) {
        int prev=rate.exchange(next);
        if(!upload) allSpeed+=next-prev;
    }
    void pace() {
        auto elapsed=GetTickCount64()-startTime;
        auto sent=done.load()-base;
        setRate(value(sent*1000/(1+elapsed)));
        while(!cancel) {
            int cap=speed;
            if(cap<=0 || sent*1000/unsigned(cap)<=GetTickCount64()-startTime) break;
            Sleep(15);
        }
    }
    bool store(const Bytes& b,DWORD n) {
        if(cancel || !n || fwrite(b.data(),1,n,file)!=n || fflush(file)) return false;
        done+=n; post(16,int(n));
        pace();
        return true;
    }
    bool transferFtp(HINTERNET net,Bytes& buf) {
        URL_COMPONENTSW u{};
        u.dwStructSize=sizeof(u);
        u.dwHostNameLength=u.dwUrlPathLength=1;
        if(!InternetCrackUrlW(cfg.文件地址.c_str(),0,0,&u) || !u.dwUrlPathLength) return false;
        std::wstring host(u.lpszHostName,u.dwHostNameLength),remote(u.lpszUrlPath,u.dwUrlPathLength);
        if(upload && (cfg.类型&4) && !cfg.备用文件名.empty())
            remote=remote.substr(0,remote.find_last_of('/')+1)+cfg.备用文件名;
        Handle conn(InternetConnectW(net,host.c_str(),u.nPort,cfg.用户名.empty()?L"anonymous":cfg.用户名.c_str(),
            cfg.用户密码.c_str(),INTERNET_SERVICE_FTP,INTERNET_FLAG_PASSIVE,0));
        if(!conn.h) return false;
        if(upload && !(cfg.类型&1)) {
            WIN32_FIND_DATAW found{};
            Handle exists(FtpFindFirstFileW(conn.h,remote.c_str(),&found,INTERNET_FLAG_RELOAD,0));
            if(exists.h) return false;
        }
        Handle stream(FtpOpenFileW(conn.h,remote.c_str(),upload?GENERIC_WRITE:GENERIC_READ,
            cfg.传送类型==2?FTP_TRANSFER_TYPE_ASCII:FTP_TRANSFER_TYPE_BINARY,0));
        if(!stream.h) return false;
        if(upload) {
            if(_fseeki64(file,0,SEEK_SET)) return false;
            done=0; base=0; total=_filelengthi64(_fileno(file));beginTransfer();
            while(!cancel) {
                DWORD n=DWORD(fread(buf.data(),1,buf.size(),file)),w=0;
                if(!n) return !ferror(file);
                if(!InternetWriteFile(stream.h,buf.data(),n,&w) || w!=n) return false;
                done+=w; post(17,int(w)); pace();
            }
        } else {
            DWORD high=0,low=FtpGetFileSize(stream.h,&high);
            if(low!=INVALID_FILE_SIZE) total=(uint64_t(high)<<32)|low;
            beginTransfer();
            uint64_t skip=done;
            while(!cancel) {
                DWORD n=0;
                if(!InternetReadFile(stream.h,buf.data(),DWORD(skip?std::min<uint64_t>(skip,buf.size()):buf.size()),&n)) return false;
                if(!n) return !skip && (!total || total==done);
                if(skip) skip-=n;
                else if(!store(buf,n)) return false;
            }
        }
        return false;
    }
    bool request(HINTERNET net,uint64_t pos,Bytes& buf,bool initial) {
        std::wstring range=L"Range: bytes="+std::to_wstring(pos)+L"-"+std::to_wstring(pos+buf.size()-1)+L"\r\n";
        if(!cfg.引用.empty()) range+=L"Referer: "+cfg.引用+L"\r\n";
        Handle stream(InternetOpenUrlW(net,cfg.文件地址.c_str(),range.c_str(),DWORD(range.size()),
            INTERNET_FLAG_RELOAD|INTERNET_FLAG_NO_CACHE_WRITE|INTERNET_FLAG_NO_COOKIES|INTERNET_FLAG_NO_UI,0));
        if(!stream.h) return false;
        DWORD status=0,len=sizeof(status);
        if(!HttpQueryInfoW(stream.h,HTTP_QUERY_STATUS_CODE|HTTP_QUERY_FLAG_NUMBER,&status,&len,nullptr)) return false;
        if(status==200 && !pos && initial) {
            wchar_t length[64]{};
            len=sizeof(length);
            if(HttpQueryInfoW(stream.h,HTTP_QUERY_CONTENT_LENGTH,length,&len,nullptr)) total=_wcstoui64(length,nullptr,10);
            beginTransfer();
            while(!cancel) {
                DWORD n=0;
                if(!InternetReadFile(stream.h,buf.data(),DWORD(buf.size()),&n)) return false;
                if(!n) return !total || done==total;
                if(!store(buf,n)) return false;
            }
            return false;
        }
        wchar_t content[128]{};
        len=sizeof(content);
        unsigned long long first=0,last=0,size=0;
        if(status!=206 || !HttpQueryInfoW(stream.h,HTTP_QUERY_CONTENT_RANGE,content,&len,nullptr) ||
           swscanf(content,L"bytes %llu-%llu/%llu",&first,&last,&size)!=3 || first!=pos || last<pos ||
           size>INT64_MAX || last>=size || last-pos>=buf.size() || (total && size!=total)) return false;
        if(initial){total=size;beginTransfer();}
        DWORD need=DWORD(last-pos+1),read=0;
        while(read<need && !cancel) {
            DWORD n=0;
            if(!InternetReadFile(stream.h,buf.data()+read,need-read,&n) || !n) return false;
            read+=n;
        }
        if(cancel) return false;
        buf.resize(read);
        ranges=true;
        return true;
    }
    bool transfer(HINTERNET net) {
        int n=upload?cfg.发送大小:cfg.接收大小;
        if(n<=0) n=block;
        n=std::min(n,16777216);
        Bytes buf(n);
        if(ftp) return transferFtp(net,buf);
        if(total && total==done) return true;
        ranges=false;
        if(!request(net,done,buf,true)) return false;
        if(!ranges) return true;
        if(!store(buf,DWORD(buf.size()))) return false;
        // 每批按连续区间并行读取，按顺序写入。失败时丢弃后续区间。
        while(!cancel && done<total) {
            int count=int(std::min<uint64_t>(target.load(),(total-done+n-1)/n));
            std::vector<Bytes> chunks(count,Bytes(n));
            std::vector<std::thread> pool;
            std::atomic<bool> success{true};
            for(int i=0;i<count;i++) {
                uint64_t pos=done+uint64_t(i)*n;
                try {
                    pool.emplace_back([&,i,pos] {
                        DWORD tid=GetCurrentThreadId();
                        try {
                            { std::lock_guard<std::mutex> g(lock); ids.push_back(tid); }
                            if(!request(net,pos,chunks[i],false) || chunks[i].size()!=std::min<uint64_t>(n,total-pos)) success=false;
                        } catch(...) { success=false; }
                        std::lock_guard<std::mutex> g(lock);
                        ids.erase(std::remove(ids.begin(),ids.end(),tid),ids.end());
                    });
                } catch(...) { success=false; break; }
            }
            for(auto& t:pool) t.join();
            if(!success) return false;
            for(auto& b:chunks) if(!store(b,DWORD(b.size()))) return false;
        }
        return !cancel;
    }
    void run() {
        bool success=false;
        startTime=GetTickCount64();
        base=done;
        try {
            { std::lock_guard<std::mutex> g(lock); ids.push_back(GetCurrentThreadId()); }
            Handle net(InternetOpenW(L"ycIDE",cfg.代理服务器.empty()?INTERNET_OPEN_TYPE_DIRECT:INTERNET_OPEN_TYPE_PROXY,
                cfg.代理服务器.empty()?nullptr:cfg.代理服务器.c_str(),nullptr,0));
            if(net.h) {
                InternetSetOptionW(net.h,INTERNET_OPTION_CONNECT_TIMEOUT,&cfg.连接超时,sizeof(int));
                InternetSetOptionW(net.h,INTERNET_OPTION_RECEIVE_TIMEOUT,&cfg.接收超时,sizeof(int));
                InternetSetOptionW(net.h,INTERNET_OPTION_SEND_TIMEOUT,&cfg.发送超时,sizeof(int));
                while(!cancel && !(success=transfer(net.h)) && tries<attempts) {
                    ++tries;
                    for(int ms=delayMs;ms>0&&!cancel;ms-=25) Sleep(std::min(ms,25));
                }
            }
        } catch(...) {}
        fclose(file); file=nullptr;
        setRate(0);
        try{beginTransfer();post(success&&!cancel?8:9);post(4,value(done));}catch(...){}
        std::lock_guard<std::mutex> g(lock);
        ids.clear(); running=false;
    }
};
bool Task::start(const Config& source,bool upload,const Bytes* saved) {
    if(job && job->running) return false;
    auto j=std::make_shared<Job>();
    auto& c=j->cfg;
    c=source;
    if(c.日志回调函数 || c.交互回调函数 || c.文件地址.empty() || c.本地文件路径.empty() ||
       c.引用.find_first_of(L"\r\n")!=std::wstring::npos || c.下载速度<0) return false;
    j->ftp=!_wcsnicmp(c.文件地址.c_str(),L"ftp://",6);
    if(!j->ftp && (upload || (_wcsnicmp(c.文件地址.c_str(),L"http://",7) && _wcsnicmp(c.文件地址.c_str(),L"https://",8)))) return false;
    j->upload=upload; j->speed=c.下载速度;
    j->target=std::clamp(c.默认线程数,1,16);
    std::wstring& path=c.本地文件路径;
    if(!alternate.empty()) c.备用文件名=alternate;
    if(!upload && (path.back()=='\\'||path.back()=='/')) {
        auto url=c.文件地址.substr(0,c.文件地址.find_first_of(L"?#"));
        auto leaf=url.substr(url.find_last_of('/')+1);
        if(leaf.empty() || leaf==L"." || leaf==L".." || leaf.find_first_of(L"\\:")!=std::wstring::npos) return false;
        path+=leaf;
    }
    if(c.备用文件名.find_first_of(L"\\/:")!=std::wstring::npos || c.备用文件名==L"." || c.备用文件名==L"..") return false;
    if(!upload && (c.类型&4) && !c.备用文件名.empty()) path=path.substr(0,path.find_last_of(L"\\/")+1)+c.备用文件名;
    if(!j->bind())return false;
    Resume r;
    if(saved && (!r.load(*saved) || r.url!=tag(c.文件地址))) return false;
    bool resume=saved || ((c.类型&2) && GetFileAttributesW(path.c_str())!=INVALID_FILE_ATTRIBUTES);
    if(upload) j->file=_wfopen(path.c_str(),L"rb");
    else if(resume) j->file=_wfopen(path.c_str(),L"r+b");
    else {
        HANDLE f=CreateFileW(path.c_str(),GENERIC_WRITE,FILE_SHARE_READ,nullptr,
            (c.类型&1) && !(c.类型&8)?CREATE_ALWAYS:CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
        if(f==INVALID_HANDLE_VALUE) return false;
        int fd=_open_osfhandle((intptr_t)f,_O_BINARY|_O_WRONLY);
        if(fd<0) {CloseHandle(f);return false;}
        j->file=_fdopen(fd,"wb");
        if(!j->file) _close(fd);
    }
    if(!j->file) return false;
    if(resume && !upload) {
        _fseeki64(j->file,0,SEEK_END);
        auto n=_ftelli64(j->file);
        if(n<0 || (saved && r.done!=uint64_t(n))) {fclose(j->file);return false;}
        j->done=n; j->total=r.total;
    }
    j->running=true;
    try { j->worker=std::thread(&Job::run,j.get()); }
    catch(...) { fclose(j->file); return false; }
    job=j;
    return true;
}
bool Task::snapshot(Bytes& b) const {
    if(!job || job->upload) return false;
    Resume r;
    r.url=tag(job->cfg.文件地址); r.done=job->done; r.total=job->total;
    b.resize(sizeof(r)); memcpy(b.data(),&r,sizeof(r)); return true;
}
bool Task::stop(Bytes* b) {
    if(!job) return false;
    job->finish();
    return !b || snapshot(*b);
}
bool Task::adjust(int delta) {
    if(!job || !job->running || !job->ranges) return false;
    int n=job->target+delta;
    if(n<1 || n>16) return false;
    job->target=n;
    return true;
}
bool Task::limit(int n) {
    if(!job || n<0) return false;
    job->speed=n; return true;
}
int Task::metric(int key) const {
    if(!job) return 0;
    if(key==0) return job->rate;
    if(key==1) return value(job->done);
    return key==2?job->tries.load():job->id;
}
bool Task::threads(Array& a) const {
    if(!job) return false;
    std::lock_guard<std::mutex> g(job->lock);
    a=job->ids; return true;
}
std::wstring Task::path() const {return job?job->cfg.本地文件路径:L"";}
bool Task::rename(const wchar_t* s) {
    if(job && job->running) return false;
    std::wstring next=s?s:L"";
    if(next.find_first_of(L"\\/:")!=std::wstring::npos || next==L"." || next==L"..") return false;
    alternate=next;
    return true;
}
}
