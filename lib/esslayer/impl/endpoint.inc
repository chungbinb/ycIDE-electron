struct State {
    std::shared_ptr<Credential> cred;
    int mode=1,serial=0;
    std::mutex mutex,callback;
    std::condition_variable done;
    std::map<int,std::shared_ptr<Link>> links;
    std::atomic<bool> running{false};
    SOCKET listener=INVALID_SOCKET;
    unsigned workers=0;
    std::function<void()> handler;
    std::shared_ptr<Link> lookup(int id){
        std::lock_guard<std::mutex> lock(mutex);auto it=links.find(id);return it==links.end()?nullptr:it->second;
    }
};
struct Event {State* owner=nullptr;int code=0,id=-1;const Bytes* data=nullptr;};
static thread_local Event event;
using Shared=std::shared_ptr<State>;
static void emit(Shared p,int code,int id,const Bytes* data=nullptr){
    std::lock_guard<std::mutex> lock(p->callback);
    if(!p->running)return;
    event={p.get(),code,id,data};
    try{p->handler();}catch(...){}
    event={};
}
static void finished(Shared p){
    std::lock_guard<std::mutex> lock(p->mutex);--p->workers;p->done.notify_all();
}
static void process(Shared p,int id,std::shared_ptr<Link> link){
    if(!id||link->handshake(*p->cred)){
        if(id)emit(p,1,id);
        Bytes buf;
        while(p->running&&link->next(buf)){
            size_t pos=0;
            while(buf.size()-pos>=4){
                DWORD len;memcpy(&len,buf.data()+pos,4);len=ntohl(len);
                if(len>16777216){link->close();break;}
                if(buf.size()-pos<4+len)break;
                Bytes data(buf.begin()+pos+4,buf.begin()+pos+4+len);pos+=4+len;
                emit(p,id?3:2,id,&data);
            }
            if(pos)buf.erase(buf.begin(),buf.begin()+pos);
        }
        link->close();emit(p,id?2:1,id);
    }
    {std::lock_guard<std::mutex> lock(p->mutex);p->links.erase(id);if(!id)p->running=false;}
    finished(p);
}
static void listenLoop(Shared p,SOCKET listener){
    while(p->running){
        sockaddr_in addr{};int len=sizeof addr;
        SOCKET s=accept(listener,(sockaddr*)&addr,&len);if(s==INVALID_SOCKET)break;
        auto link=std::make_shared<Link>(s);wchar_t host[64]{};
        InetNtopW(AF_INET,&addr.sin_addr,host,64);link->address=Text(host)+L":"+std::to_wstring(ntohs(addr.sin_port));
        std::lock_guard<std::mutex> lock(p->mutex);
        if(!p->running||p->links.size()>=64)continue;
        int id=++p->serial;p->links[id]=link;++p->workers;
        try{std::thread(process,p,id,link).detach();}catch(...){--p->workers;p->links.erase(id);}
    }
    finished(p);
}
Endpoint::Endpoint():p(std::make_shared<State>()){
    static bool ready=[](){WSADATA d;return WSAStartup(MAKEWORD(2,2),&d)==0;}();(void)ready;
}
Endpoint::~Endpoint(){stop();}
void Endpoint::stop(){
    std::unique_lock<std::mutex> lock(p->mutex);
    p->running=false;
    if(p->listener!=INVALID_SOCKET){closesocket(p->listener);p->listener=INVALID_SOCKET;}
    for(auto& pair:p->links)pair.second->close();
    if(!event.owner)p->done.wait(lock,[&]{return p->workers==0;});
}
void Endpoint::mode(int n){if(!p->running)p->mode=n;}
bool Endpoint::credentials(const wchar_t* file,const wchar_t* arg,bool server){
    std::lock_guard<std::mutex> lock(p->mutex);
    if(p->workers)return false;
    p->cred.reset();auto c=std::make_shared<Credential>();
    if(!c->load(file,arg,server))return false;p->cred=c;return true;
}
bool Endpoint::start(int port,void(*fn)(),const wchar_t* local){
    std::lock_guard<std::mutex> lock(p->mutex);
    if(p->workers||!fn||port<=0||port>65535||!p->cred||!p->cred->server||!p->cred->acquire(p->mode))return false;
    auto fd=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);if(fd==INVALID_SOCKET)return false;
    sockaddr_in addr{};addr.sin_family=AF_INET;addr.sin_port=htons(port);
    if(local&&InetPtonW(AF_INET,local,&addr.sin_addr)!=1){closesocket(fd);return false;}
    BOOL exclusive=TRUE;setsockopt(fd,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,(char*)&exclusive,sizeof exclusive);
    if(bind(fd,(sockaddr*)&addr,sizeof addr)||listen(fd,SOMAXCONN)){closesocket(fd);return false;}
    p->listener=fd;p->handler=fn;p->running=true;++p->workers;
    try{std::thread(listenLoop,p,fd).detach();}catch(...){p->running=false;--p->workers;closesocket(fd);p->listener=INVALID_SOCKET;return false;}
    return true;
}
bool Endpoint::dial(const wchar_t* host,int port,std::function<void()> fn){
    std::lock_guard<std::mutex> lock(p->mutex);
    if(p->workers||port<1||port>65535||!p->cred||p->cred->server||!p->cred->acquire(p->mode))return false;
    ADDRINFOW hints{},*list=nullptr;hints.ai_family=AF_INET;hints.ai_socktype=SOCK_STREAM;
    if(GetAddrInfoW(host,std::to_wstring(port).c_str(),&hints,&list))return false;
    std::shared_ptr<Link> link;
    for(auto it=list;it;it=it->ai_next){
        auto fd=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);if(fd==INVALID_SOCKET)continue;
        if(!::connect(fd,it->ai_addr,int(it->ai_addrlen))){link=std::make_shared<Link>(fd);break;}
        closesocket(fd);
    }
    FreeAddrInfoW(list);
    if(!link||!link->handshake(*p->cred))return false;
    p->handler=fn;p->links[0]=link;p->running=true;++p->workers;
    try{std::thread(process,p,0,link).detach();}catch(...){p->running=false;--p->workers;p->links.clear();return false;}
    return true;
}
bool Endpoint::send(int id,const Bytes& data){auto l=p->lookup(id);return l&&l->write(data);}
int Endpoint::message(){return event.owner==p.get()?event.code:-1;}
int Endpoint::client(){return event.owner==p.get()?event.id:-1;}
Text Endpoint::address(int id){auto l=p->lookup(id);return l?l->address:Text();}
bool Endpoint::read(Bytes& b){if(event.owner!=p.get()||!event.data)return false;b=*event.data;return true;}
bool Endpoint::disconnect(int id){auto l=p->lookup(id);if(!l)return false;l->close();return true;}
