#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <windows.h>
#include "../include/yc_sock.hpp"
#include <algorithm>
#include <atomic>
#include <limits>
#include <map>
#include <mutex>
#include <utility>

namespace ycsock {
namespace {
constexpr int maxReceive = 20480;
struct Winsock {
    WSADATA data{};
    bool ok = WSAStartup(MAKEWORD(2, 2), &data) == 0;
    ~Winsock() { if (ok) WSACleanup(); }
};
std::shared_ptr<Winsock> runtime() {
    static auto instance = std::make_shared<Winsock>();
    return instance;
}
struct Socket {
    std::shared_ptr<Winsock> runtimeRef = runtime();
    SOCKET fd = INVALID_SOCKET;
    std::atomic<bool> closed{false};
    sockaddr_in remote{};
    explicit Socket(SOCKET value) : fd(value) {}
    ~Socket() { if (fd != INVALID_SOCKET) closesocket(fd); }
    void cancel() {
        if (!closed.exchange(true)) shutdown(fd, SD_BOTH);
    }
};
using Ref = std::shared_ptr<Socket>;
Ref wrap(SOCKET socket) {
    if (socket == INVALID_SOCKET) return {};
    auto channel = std::make_shared<Socket>(socket);
    u_long nonblocking = 1;
    if (ioctlsocket(socket, FIONBIO, &nonblocking) != 0) return {};
    return channel;
}
bool endpoint(const wchar_t* host, int port, sockaddr_in& result, bool local = false) {
    if (port < (local ? 0 : 1) || port > 65535) return false;
    result = {};
    result.sin_family = AF_INET;
    result.sin_port = htons(static_cast<u_short>(port));
    if (local && !host) return true;
    return host && *host && InetPtonW(AF_INET, host, &result.sin_addr) == 1;
}
std::wstring host(const sockaddr_in& remote) {
    wchar_t text[INET_ADDRSTRLEN]{};
    return InetNtopW(AF_INET, &remote.sin_addr, text, INET_ADDRSTRLEN) ? text : L"";
}
Ref bound(int type, int port, const wchar_t* address) {
    sockaddr_in local{};
    if (!runtime()->ok || !endpoint(address, port, local, true)) return {};
    Ref s = wrap(socket(AF_INET, type, 0));
    BOOL exclusive = TRUE;
    if (!s || setsockopt(s->fd, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<const char*>(&exclusive), sizeof(exclusive)) ||
        ::bind(s->fd, reinterpret_cast<sockaddr*>(&local), sizeof(local))) return {};
    return s;
}
int boundPort(const Ref& s) {
    sockaddr_in address{};
    int size = sizeof(address);
    if (!s || s->closed || getsockname(s->fd, reinterpret_cast<sockaddr*>(&address), &size)) return -1;
    return ntohs(address.sin_port);
}

// 每次操作共用一个截止时间。等待期间保留套接字引用，避免关闭后句柄被其他连接复用。
struct Deadline {
    int timeout;
    ULONGLONG end;
    explicit Deadline(int ms) : timeout(ms), end(GetTickCount64() + std::max(0, ms)) {}
    int wait(const Ref& s, bool writing) const {
        if (!s || timeout < -1) return -1;
        while (!s->closed) {
            ULONGLONG now = GetTickCount64();
            if (timeout > 0 && now >= end) return 0;
            auto ms = timeout == 0 ? 100ull : timeout == -1 ? 0ull : std::min<ULONGLONG>(100, end - now);
            timeval delay{0, static_cast<long>(ms * 1000)};
            fd_set ready{}, error{};
            FD_SET(s->fd, &ready);
            FD_SET(s->fd, &error);
            int n = select(0, writing ? nullptr : &ready, writing ? &ready : nullptr, &error, &delay);
            if (n == SOCKET_ERROR || s->closed || (n && FD_ISSET(s->fd, &error))) return -1;
            if (n > 0 || timeout == -1) return n;
        }
        return -1;
    }
};
bool wouldBlock() { return WSAGetLastError() == WSAEWOULDBLOCK; }
Bytes readBytes(const Ref& s, int timeout, bool* success, Peer* peer = nullptr) {
    if (success) *success = false;
    if (peer) *peer = {};
    Deadline deadline(timeout);
    Bytes result(maxReceive);
    while (deadline.wait(s, false) > 0) {
        auto buffer = reinterpret_cast<char*>(result.data());
        sockaddr_in from{};
        int size = sizeof(from);
        int n = peer ? recvfrom(s->fd, buffer, maxReceive, 0, reinterpret_cast<sockaddr*>(&from), &size)
                     : recv(s->fd, buffer, maxReceive, 0);
        if (n == SOCKET_ERROR) {
            if (wouldBlock() && timeout != -1) continue;
            return {};
        }
        if (!n && !peer) return {};
        if (peer) *peer = {host(from), ntohs(from.sin_port)};
        if (success) *success = true;
        result.resize(n);
        return result;
    }
    return {};
}
bool writeBytes(const Ref& s, const Bytes& bytes, int timeout) {
    if (bytes.empty()) return false;
    Deadline deadline(timeout);
    size_t offset = 0;
    while (offset < bytes.size() && deadline.wait(s, true) > 0) {
        int count = int(std::min<size_t>(INT_MAX, bytes.size() - offset));
        int n = ::send(s->fd, reinterpret_cast<const char*>(bytes.data() + offset), count, 0);
        if (n == SOCKET_ERROR && wouldBlock() && timeout != -1) continue;
        if (n <= 0) return false;
        offset += size_t(n);
    }
    return offset == bytes.size();
}
} // namespace

struct Slot {
    std::mutex lock;
    Ref socket;
    Ref get() {
        std::lock_guard<std::mutex> guard(lock);
        return socket;
    }
    bool set(Ref value) {
        std::lock_guard<std::mutex> guard(lock);
        if (socket && value) return false;
        if (socket) socket->cancel();
        else if (!value) return false;
        socket = std::move(value);
        return true;
    }
};

struct Server::State {
    std::mutex mutex;
    Ref listener;
    std::map<int, Ref> clients;
    int next = 1;
    Ref find(int id) {
        std::lock_guard<std::mutex> guard(mutex);
        auto item = clients.find(id);
        return item == clients.end() ? Ref{} : item->second;
    }
};
Server::Server() : state(std::make_shared<State>()) {}
bool Server::start(int port, const wchar_t* address) {
    std::lock_guard<std::mutex> guard(state->mutex);
    if (state->listener) return false;
    Ref s = bound(SOCK_STREAM, port, address);
    if (!s || listen(s->fd, SOMAXCONN)) return false;
    state->listener = std::move(s);
    return true;
}
int Server::localPort() const {
    std::lock_guard<std::mutex> guard(state->mutex);
    return boundPort(state->listener);
}
bool Server::stop() {
    std::lock_guard<std::mutex> guard(state->mutex);
    if (!state->listener) return false;
    state->listener->cancel();
    state->listener.reset();
    for (auto& client : state->clients) client.second->cancel();
    state->clients.clear();
    return true;
}
int Server::accept(int timeout) {
    Ref listener;
    {
        std::lock_guard<std::mutex> guard(state->mutex);
        listener = state->listener;
    }
    Deadline deadline(timeout);
    for (;;) {
        int ready = deadline.wait(listener, false);
        if (ready <= 0) return ready;
        sockaddr_in remote{};
        int length = sizeof(remote);
        SOCKET fd = ::accept(listener->fd, reinterpret_cast<sockaddr*>(&remote), &length);
        if (fd == INVALID_SOCKET && wouldBlock()) {
            if (timeout == -1) return 0;
            continue;
        }
        Ref client = wrap(fd);
        if (!client) return -1;
        client->remote = remote;
        std::lock_guard<std::mutex> guard(state->mutex);
        if (state->listener != listener) return -1;
        // 对外使用服务器持有的正整数编号，避免把 64 位 SOCKET 强转为旧版 int。
        int id;
        do {
            id = state->next;
            state->next = id == INT_MAX ? 1 : id + 1;
        } while (state->clients.count(id));
        state->clients.emplace(id, std::move(client));
        return id;
    }
}
Bytes Server::receive(int id, int timeout, bool* ok) { return readBytes(state->find(id), timeout, ok); }
bool Server::send(int id, const Bytes& b, int timeout) { return writeBytes(state->find(id), b, timeout); }
bool Server::disconnect(int id) {
    std::lock_guard<std::mutex> guard(state->mutex);
    auto i = state->clients.find(id);
    if (i == state->clients.end()) return false;
    i->second->cancel();
    state->clients.erase(i);
    return true;
}
std::wstring Server::ip(int id) const {
    auto s = state->find(id);
    return s ? host(s->remote) : L"";
}
int Server::port(int id) const {
    auto s = state->find(id);
    return s ? ntohs(s->remote.sin_port) : -1;
}

Client::Client() : state(std::make_shared<Slot>()) {}
bool Client::connect(const wchar_t* ip, int port) {
    if (!runtime()->ok || state->get()) return false;
    sockaddr_in to{};
    if (!endpoint(ip, port, to)) return false;
    auto s = wrap(socket(AF_INET, SOCK_STREAM, 0));
    if (!s) return false;
    if (::connect(s->fd, reinterpret_cast<sockaddr*>(&to), sizeof(to))) {
        if (!wouldBlock() || Deadline(0).wait(s, true) <= 0) return false;
        int error = 0, size = sizeof(error);
        if (getsockopt(s->fd, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&error), &size) || error) return false;
    }
    return state->set(std::move(s));
}
bool Client::close() { return state->set(nullptr); }
Bytes Client::receive(int timeout, bool* ok) { return readBytes(state->get(), timeout, ok); }
bool Client::send(const Bytes& b, int timeout) { return writeBytes(state->get(), b, timeout); }

Datagram::Datagram() : state(std::make_shared<Slot>()) {}
bool Datagram::bind(int port, const wchar_t* address) {
    if (state->get()) return false;
    auto s = bound(SOCK_DGRAM, port, address);
    return s && state->set(std::move(s));
}
bool Datagram::close() { return state->set(nullptr); }
int Datagram::port() const { return boundPort(state->get()); }
Bytes Datagram::receive(int timeout, Peer& peer, bool* ok) {
    return readBytes(state->get(), timeout, ok, &peer);
}
bool Datagram::send(const Peer& peer, const Bytes& bytes, int timeout) {
    auto s = state->get();
    sockaddr_in to{};
    if (!s || bytes.size() > 65507 || !endpoint(peer.对方IP.c_str(), peer.对方端口, to)) return false;
    Deadline deadline(timeout);
    while (deadline.wait(s, true) > 0) {
        auto p = bytes.empty() ? "" : reinterpret_cast<const char*>(bytes.data());
        auto n = sendto(s->fd, p, int(bytes.size()), 0, reinterpret_cast<sockaddr*>(&to), sizeof(to));
        if (n == SOCKET_ERROR && wouldBlock() && timeout != -1) continue;
        return n == int(bytes.size());
    }
    return false;
}
Bytes binary(const wchar_t* text) {
    if (!text || !*text) return {};
    int length = int(std::wcslen(text));
    int n = WideCharToMultiByte(CP_UTF8, 0, text, length, nullptr, 0, nullptr, nullptr);
    Bytes result(n);
    if (!n || !WideCharToMultiByte(CP_UTF8, 0, text, length, reinterpret_cast<char*>(result.data()), n, nullptr, nullptr))
        return {};
    return result;
}

std::wstring name() {
    wchar_t hostname[MAX_COMPUTERNAME_LENGTH + 1]{};
    DWORD n = MAX_COMPUTERNAME_LENGTH + 1;
    return GetComputerNameW(hostname, &n) ? hostname : L"";
}
std::vector<std::wstring> addresses() {
    std::vector<std::wstring> result;
    if (!runtime()->ok) return result;
    ULONG size = 15000;
    // 直接读取本机已启用适配器的单播 IPv4，不进行 DNS 查询。
    for (int attempt = 0; attempt < 3; ++attempt) {
        Bytes buffer(size);
        auto first = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buffer.data());
        auto status = GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST |
            GAA_FLAG_SKIP_DNS_SERVER | GAA_FLAG_SKIP_FRIENDLY_NAME, nullptr, first, &size);
        if (status == ERROR_BUFFER_OVERFLOW) continue;
        if (status != NO_ERROR) break;
        for (auto adapter = first; adapter; adapter = adapter->Next) {
            if (adapter->OperStatus != IfOperStatusUp) continue;
            for (auto p = adapter->FirstUnicastAddress; p; p = p->Next) {
                auto a = p->Address.lpSockaddr;
                if (!a || a->sa_family != AF_INET) continue;
                auto ip = host(*reinterpret_cast<sockaddr_in*>(a));
                if (!ip.empty() && std::find(result.begin(), result.end(), ip) == result.end())
                    result.push_back(ip);
            }
        }
        break;
    }
    return result;
}
} // namespace ycsock
