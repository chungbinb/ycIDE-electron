// ycIDE 双端消息传输。一个连接上的请求按到达顺序调用处理函数。
// 线格式为 16 字节头（YCR1、类型、请求号、长度，整数为网络字节序）和正文。
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include "../include/yc_exmlrpc.hpp"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <deque>
#include <limits>
#include <map>
#include <mutex>
#include <set>
#include <thread>
#include <utility>

namespace ycrpc {
using std::wstring;
using std::vector;
using Lock = std::lock_guard<std::mutex>;
using Wait = std::unique_lock<std::mutex>;
using namespace std::chrono_literals;
namespace {
constexpr uint32_t magic = 0x59435231;
constexpr size_t maxSize = 16*1024*1024;
constexpr size_t maxQueued = 64*1024*1024;
constexpr size_t maxClients = 1024;
struct Networking {
    WSADATA data{};
    bool ok = WSAStartup(MAKEWORD(2,2),&data)==0;
    ~Networking() { if (ok) WSACleanup(); }
};
std::shared_ptr<Networking> network() {
    static const auto net = std::make_shared<Networking>();
    return net;
}
struct Message {
    bool binary = false;
    uint32_t request = 0;
    Bytes bytes;
    bool fromText(const wchar_t* text) {
        if (!text) return false;
        size_t length = wcslen(text);
        if (!length) return true;
        if (length > maxSize) return false;
        int n = WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,text,int(length),nullptr,0,nullptr,nullptr);
        if (n <= 0 || size_t(n)>maxSize) return false;
        bytes.resize(n);
        return WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,text,int(length),(char*)bytes.data(),n,nullptr,nullptr) == n;
    }
    bool toText(wstring& text) const {
        if (binary) return false;
        if (bytes.empty()) { text.clear(); return true; }
        auto p = (const char*)bytes.data();
        int n = MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,p,int(bytes.size()),nullptr,0);
        if (n <= 0) return false;
        text.resize(n);
        return MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,p,int(bytes.size()),text.data(),n) == n;
    }
};

int uniqueId() {
    static std::atomic<uint32_t> seq{1};
    return int(seq.fetch_add(1)%2147483647)+1;
}
struct Event {
    const void* owner = nullptr;
    int kind = -1;
    int peer = 0;
    Message msg;
    int token = uniqueId();
};
thread_local const Event* current = nullptr;
const Event* event(const void* owner,int token) {
    return current && current->owner==owner && current->token==token ? current : nullptr;
}
void dispatch(const Callback& fn, const Event& ev) {
    const auto* old = current;
    current = &ev;
    try { if (fn) fn(ev.token); } catch (...) { /* 一次回调失败不能结束整个服务。 */ }
    current = old;
}

void finish(std::thread& t) {
    if (!t.joinable()) return;
    if (t.get_id()==std::this_thread::get_id()) t.detach();
    else t.join();
}

struct Connection {
    std::shared_ptr<Networking> net = network();
    SOCKET socket;
    wstring ip;
    std::atomic<bool> stopped{false};
    std::mutex writer;
    Bytes buffer;
    explicit Connection(SOCKET s) : socket(s) {
        int one = 1, timeout = 5000;
        setsockopt(s,IPPROTO_TCP,TCP_NODELAY,(const char*)&one,sizeof(one));
        setsockopt(s,SOL_SOCKET,SO_SNDTIMEO,(const char*)&timeout,sizeof(timeout));
    }
    ~Connection() { close(); closesocket(socket); }
    void close() {
        if (!stopped.exchange(true)) shutdown(socket,SD_BOTH);
    }
    bool sendAll(const void* data, size_t length) {
        const char* p = (const char*)data;
        while (length) {
            int n = send(socket,p,int(length),0);
            if (n <= 0) { close(); return false; }
            length -= n; p += n;
        }
        return true;
    }
    bool write(const Message& msg) {
        if (msg.bytes.size() > maxSize) return false;
        const uint32_t head[] = {htonl(magic),htonl(msg.binary ? 1 : 0),htonl(msg.request),htonl(uint32_t(msg.bytes.size()))};
        Lock lock(writer);
        return !stopped && sendAll(head,sizeof(head)) && sendAll(msg.bytes.data(),msg.bytes.size());
    }
    template<class F> bool read(F consume) {
        unsigned char data[16384];
        int n = recv(socket,(char*)data,sizeof(data),0);
        if (n <= 0) return false;
        buffer.insert(buffer.end(),data,data+n);
        size_t pos = 0;
        while (buffer.size()-pos >= 16) {
            uint32_t head[4];
            std::memcpy(head,buffer.data()+pos,16);
            size_t size = ntohl(head[3]);
            if (ntohl(head[0])!=magic || ntohl(head[1])>1 || size>maxSize) return false;
            if (buffer.size()-pos < 16+size) break;
            Message msg;
            msg.binary = head[1]!=0;
            msg.request = ntohl(head[2]);
            msg.bytes.assign(buffer.begin()+pos+16,buffer.begin()+pos+16+size);
            pos += size+16;
            if (!consume(std::move(msg)) || stopped) return false;
        }
        if (pos) {
            buffer.erase(buffer.begin(),buffer.begin()+pos);
            if (buffer.empty() && buffer.capacity()>65536) Bytes{}.swap(buffer);
        }
        return true;
    }
};
using Peer = std::shared_ptr<Connection>;

struct Hub : std::enable_shared_from_this<Hub> {
    std::shared_ptr<Networking> net = network();
    SOCKET listener = INVALID_SOCKET;
    Callback fn;
    const void* owner;
    std::atomic<bool> stopping{false};
    std::thread io;
    std::map<int,Peer> clients;
    std::mutex clientsLock;
    std::mutex queueLock;
    std::condition_variable ready;
    std::deque<Event> pending;
    std::set<int> busy;
    vector<std::thread> workers;
    size_t upper = 0, queued = 0;

    Hub(const void* id, Callback callback) : fn(std::move(callback)), owner(id) {}
    ~Hub() { if (listener!=INVALID_SOCKET) closesocket(listener); }
    Peer find(int id) {
        Lock lock(clientsLock);
        auto i = clients.find(id);
        return i==clients.end() ? nullptr : i->second;
    }
    bool enqueue(int id, int kind, Message msg = {}) {
        Lock lock(queueLock);
        if (stopping || pending.size()>=4096 || queued+msg.bytes.size()>maxQueued) return false;
        queued += msg.bytes.size();
        pending.push_back({owner,kind,id,std::move(msg)});
        if (workers.size()<upper && busy.size()+pending.size()>workers.size()) {
            try { addWorker(); } catch (const std::system_error&) { /* 已有线程继续处理队列 */ }
        }
        ready.notify_one();
        return true;
    }
    void addWorker() {
        workers.emplace_back([self=shared_from_this()] { self->work(); });
    }
    void work() {
        Wait lock(queueLock);
        while (!stopping) {
            // 同一连接的回调顺序固定，平行模式只并发不同客户的请求。
            auto i = std::find_if(pending.begin(),pending.end(),[&](const Event& e){return !busy.count(e.peer);});
            if (i==pending.end()) { ready.wait(lock); continue; }
            Event ev = std::move(*i);
            pending.erase(i);
            busy.insert(ev.peer);
            queued -= ev.msg.bytes.size();
            lock.unlock();
            dispatch(fn,ev);
            lock.lock();
            busy.erase(ev.peer);
            ready.notify_one();
        }
    }
    bool start(const wstring& ip,int& port, int minimum,int maximum) {
        if (!net->ok || port<0 || port>65535 || !fn) return false;
        sockaddr_in addr{};
        addr.sin_family = AF_INET;
        addr.sin_port = htons(u_short(port));
        if (InetPtonW(AF_INET,ip.c_str(),&addr.sin_addr)!=1) return false;
        listener = socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
        if (listener==INVALID_SOCKET) return false;
        BOOL exclusive = TRUE;
        setsockopt(listener,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,(const char*)&exclusive,sizeof(exclusive));
        int size = sizeof(addr);
        u_long nonblocking = 1;
        if (bind(listener,(sockaddr*)&addr,size)!=0 || listen(listener,SOMAXCONN)!=0 ||
            getsockname(listener,(sockaddr*)&addr,&size)!=0 || ioctlsocket(listener,FIONBIO,&nonblocking)!=0) return false;
        port = ntohs(addr.sin_port);
        upper = maximum;
        try {
            workers.reserve(upper);
            for (int i=0; i<minimum; ++i) addWorker();
            io = std::thread([self=shared_from_this()] { self->run(); });
        } catch (const std::system_error&) { stop(); return false; }
        return true;
    }
    void stop() {
        {
            Lock lock(queueLock);
            stopping = true;
            ready.notify_all();
        }
        {
            Lock lock(clientsLock);
            for (auto& kv : clients) kv.second->close();
        }
        finish(io);
        for (auto& t : workers) finish(t);
        if (listener!=INVALID_SOCKET) { closesocket(listener); listener = INVALID_SOCKET; }
    }
    void acceptOne() {
        sockaddr_in addr{};
        int n = sizeof(addr);
        SOCKET fd = accept(listener,(sockaddr*)&addr,&n);
        if (fd==INVALID_SOCKET) return;
        auto peer = std::make_shared<Connection>(fd);
        u_long mode = 0;
        if (ioctlsocket(fd,FIONBIO,&mode)!=0) return;
        wchar_t ip[INET_ADDRSTRLEN]{};
        if (!InetNtopW(AF_INET,&addr.sin_addr,ip,INET_ADDRSTRLEN)) return;
        peer->ip = ip;
        int id = uniqueId();
        {
            Lock lock(clientsLock);
            if (stopping || clients.size()>=maxClients) return;
            clients.emplace(id,peer);
        }
        if (!enqueue(id,0)) peer->close();
    }
    void run() {
        while (!stopping) {
            vector<WSAPOLLFD> sockets{{listener,POLLRDNORM,0}};
            vector<std::pair<int,Peer>> active;
            {
                Lock lock(clientsLock);
                for (const auto& kv : clients) {
                    active.push_back(kv);
                    sockets.push_back({kv.second->socket,POLLRDNORM,0});
                }
            }
            int n = WSAPoll(sockets.data(),ULONG(sockets.size()),25);
            if (stopping) break;
            if (n==SOCKET_ERROR) break;
            if (sockets[0].revents & POLLRDNORM) acceptOne();
            for (size_t i=0; i<active.size(); ++i) {
                const auto id = active[i].first;
                auto& peer = active[i].second;
                auto flags = sockets[i+1].revents;
                if (!flags && !peer->stopped) continue;
                // 即使对方刚发出 FIN，也先消费已到达的完整消息。
                if (!peer->stopped && (flags & POLLRDNORM) && peer->read([&](Message m) {
                    return m.request && enqueue(id,2,std::move(m));
                })) continue;
                peer->close();
                {
                    Lock lock(clientsLock);
                    clients.erase(id);
                }
                enqueue(id,1);
            }
        }
    }
    bool sendTo(Destination dest, Message msg) {
        if (stopping) return false;
        Peer peer = find(dest.handle);
        if (!peer) return false;
        msg.request = dest.request;
        if (!msg.request && current && current->owner == owner && current->peer == dest.handle)
            msg.request = current->msg.request;
        return peer->write(msg);
    }
};

struct Session : std::enable_shared_from_this<Session> {
    Peer peer;
    const void* owner;
    bool synchronous;
    Callback fn;
    std::thread reader;
    std::mutex serial, lock;
    std::condition_variable ready;
    uint32_t next = 0, awaiting = 0;
    bool received = false;
    Message result;
    std::atomic<bool> quitting{false};
    Session(const void* id, bool sync, Callback cb) : owner(id), synchronous(sync), fn(std::move(cb)) {}
    bool open(const wchar_t* host, int port) {
        auto net = network();
        if (!net->ok || !host || !*host || port<=0 || port>65535 || (!synchronous && !fn)) return false;
        ADDRINFOW hints{},*list=nullptr;
        hints.ai_family = AF_INET;
        hints.ai_socktype = SOCK_STREAM;
        hints.ai_protocol = IPPROTO_TCP;
        if (GetAddrInfoW(host,std::to_wstring(port).c_str(),&hints,&list)!=0) return false;
        for (auto* ai=list; ai; ai=ai->ai_next) {
            SOCKET fd = socket(ai->ai_family,ai->ai_socktype,ai->ai_protocol);
            if (fd==INVALID_SOCKET) continue;
            auto conn = std::make_shared<Connection>(fd);
            if (connect(fd,ai->ai_addr,int(ai->ai_addrlen))==0) { peer = std::move(conn); break; }
        }
        FreeAddrInfoW(list);
        if (!peer) return false;
        try { reader = std::thread([self=shared_from_this()]{ self->run(); }); }
        catch (const std::system_error&) { return false; }
        return true;
    }
    void stop() {
        quitting = true;
        peer->close();
        {
            Lock guard(lock);
            ready.notify_all();
        }
        finish(reader);
    }
    void run() {
        while (!peer->stopped && peer->read([&](Message m) {
            if (synchronous) {
                Lock guard(lock);
                if (awaiting && awaiting==m.request && !received) {
                    result = std::move(m);
                    received = true;
                    ready.notify_one();
                }
            } else if (!quitting) dispatch(fn,{owner,1,0,std::move(m)});
            return true;
        })) {}
        peer->close();
        {
            Lock guard(lock);
            ready.notify_all();
        }
        if (!quitting && !synchronous) dispatch(fn,{owner,0,0,{}});
    }
    int request(Message msg, Message* reply, int timeout) {
        if (timeout < 0 || synchronous != bool(reply)) return -1;
        Lock guard(serial);
        if (peer->stopped) return -1;
        if (!++next) ++next;
        msg.request = next;
        if (!reply) return peer->write(msg) ? 1 : -1;
        const auto deadline = std::chrono::steady_clock::now()+std::chrono::milliseconds(timeout);
        {
            Lock hold(lock);
            awaiting = next;
            received = false;
        }
        if (!peer->write(msg)) return -1;
        Wait wait(lock);
        ready.wait_until(wait,deadline,[&]{return received || peer->stopped;});
        awaiting = 0;
        if (!received) return peer->stopped ? -1 : 0;
        if (result.binary!=msg.binary) return -1;
        *reply = std::move(result);
        return 1;
    }
};

template<class T> struct Holder {
    std::mutex mutex;
    std::shared_ptr<T> active;
    std::shared_ptr<T> get() {
        Lock guard(mutex);
        return active;
    }
    void clear() {
        std::shared_ptr<T> previous;
        { Lock guard(mutex); previous.swap(active); }
        if (previous) previous->stop();
    }
    ~Holder() { clear(); }
};

wstring code(const Event& ev) {
    return std::to_wstring(ev.peer)+L"/"+std::to_wstring(ev.msg.request);
}
} // namespace

Destination::Destination(const wchar_t* code) {
    if (!code || !*code) return;
    wchar_t* end = nullptr;
    auto id = std::wcstoull(code,&end,10);
    if (id==0 || id>INT_MAX || *end!=L'/') return;
    auto req = std::wcstoull(end+1,&end,10);
    if (!req || req>UINT32_MAX || *end) return;
    handle = int(id);
    request = uint32_t(req);
}

struct Server::State : Holder<Hub> {
    int minimum = 5, maximum = 20;
};
Server::Server() : state(std::make_shared<State>()) {}
bool Server::StartServer(int port, Callback fn, bool serial) {
    Lock lock(state->mutex);
    if (state->active) return false;
    auto hub = std::make_shared<Hub>(state.get(),std::move(fn));
    if (!hub->start(监听地址,port,serial ? 1 : state->minimum,serial ? 1 : state->maximum)) return false;
    state->active = std::move(hub);
    实际端口 = port;
    return true;
}
void Server::StopServer() { state->clear(); 实际端口 = 0; }
bool Server::SetPoolThreadNum(int low, int high) {
    Lock lock(state->mutex);
    if (state->active || low<1 || low>high || high>1024) return false;
    state->minimum = low;
    state->maximum = high;
    return true;
}
int Server::GetMsgKind(int token) const {
    auto ev = event(state.get(),token);
    return ev ? ev->kind : -1;
}
bool Server::GetRequestText(int token, wstring& key, wstring& result) const {
    auto ev = event(state.get(),token);
    if (!ev || ev->kind!=2 || !ev->msg.toText(result)) return false;
    key = code(*ev);
    return true;
}
bool Server::GetRequestBin(int token, wstring& key, Bytes& result) const {
    auto ev = event(state.get(),token);
    if (!ev || ev->kind!=2 || !ev->msg.binary) return false;
    key = code(*ev);
    result = ev->msg.bytes;
    return true;
}
bool Server::SendText(Destination dest, const wchar_t* s) const {
    auto hub = state->get();
    Message msg;
    return hub && msg.fromText(s) && hub->sendTo(dest,std::move(msg));
}
bool Server::SendBinary(Destination dest, const Bytes& data) const {
    auto hub = state->get();
    return hub && data.size()<=maxSize && hub->sendTo(dest,{true,0,data});
}
bool Server::GetClientHandle(int token, int& id) const {
    auto ev = event(state.get(),token);
    if (!ev || ev->kind==1) return false;
    id = ev->peer;
    return true;
}
bool Server::GetClientIPAddr(int id, wstring& ip) const {
    auto hub = state->get();
    auto peer = hub ? hub->find(id) : nullptr;
    if (!peer || peer->stopped) return false;
    ip = peer->ip;
    return true;
}
int Server::GetClientCount() const {
    auto hub = state->get();
    if (!hub) return -1;
    Lock lock(hub->clientsLock);
    return int(hub->clients.size());
}
bool Server::GetAllClient(vector<long long>& ids) const {
    auto hub = state->get();
    if (!hub) return false;
    Lock lock(hub->clientsLock);
    ids.clear();
    for (auto& kv : hub->clients) ids.push_back(kv.first);
    return true;
}
void Server::Disconnect(int id) const {
    auto hub = state->get();
    auto peer = hub ? hub->find(id) : nullptr;
    if (peer) peer->close();
}

struct Client::State : Holder<Session> {};
Client::Client() : state(std::make_shared<State>()) {}
bool Client::ClientConnect(int port, const wchar_t* host, bool sync, Callback fn) {
    std::shared_ptr<Session> old;
    {
        Lock lock(state->mutex);
        if (state->active && !state->active->peer->stopped) return false;
        old.swap(state->active);
    }
    if (old) old->stop();
    Lock lock(state->mutex);
    if (state->active) return false;
    auto session = std::make_shared<Session>(state.get(),sync,std::move(fn));
    if (!session->open(host,port)) return false;
    state->active = std::move(session);
    return true;
}
void Client::ClientdisConnect() { state->clear(); }
int Client::SendSynRequestText(const wchar_t* text, wstring& result, int timeout) const {
    auto session = state->get();
    Message req,res;
    if (!session || !req.fromText(text)) return -1;
    int status = session->request(std::move(req),&res,timeout);
    if (status==1 && !res.toText(result)) return -1;
    return status;
}
int Client::SendSynRequestBin(const Bytes& data, Bytes& result, int timeout) const {
    auto session = state->get();
    if (!session || data.size()>maxSize) return -1;
    Message res;
    int status = session->request({true,0,data},&res,timeout);
    if (status==1) result = std::move(res.bytes);
    return status;
}
bool Client::SendAsynRequestText(const wchar_t* text) const {
    auto session = state->get();
    Message msg;
    return session && msg.fromText(text) && session->request(std::move(msg),nullptr,0)==1;
}
bool Client::SendAsynRequestBin(const Bytes& data) const {
    auto session = state->get();
    return session && data.size()<=maxSize && session->request({true,0,data},nullptr,0)==1;
}
int Client::ClientGetMsgKind(int token) const {
    auto ev = event(state.get(),token);
    return ev ? ev->kind : -1;
}
bool Client::GetResultText(int token, wstring& out) const {
    auto ev = event(state.get(),token);
    return ev && ev->kind==1 && ev->msg.toText(out);
}
bool Client::GetResultBin(int token, Bytes& out) const {
    auto ev = event(state.get(),token);
    if (!ev || ev->kind!=1 || !ev->msg.binary) return false;
    out = ev->msg.bytes;
    return true;
}
}
