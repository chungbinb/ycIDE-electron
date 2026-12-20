#pragma once
#include <cstddef>
#include <memory>
#include <string>
#include <type_traits>
#include <vector>

namespace ycsock {
using Bytes = std::vector<unsigned char>;
struct Peer {
    std::wstring 对方IP;
    int 对方端口 = 0;
};
inline bool* out(bool& value) { return &value; }
inline bool* out(std::nullptr_t) { return nullptr; }
inline const Bytes& binary(const Bytes& bytes) { return bytes; }
Bytes binary(const wchar_t* text);
inline Bytes binary(const std::wstring& text) { return binary(text.c_str()); }
template<class T, std::enable_if_t<std::is_arithmetic_v<T>, int> = 0>
Bytes binary(T value) {
    auto raw = reinterpret_cast<const unsigned char*>(&value);
    return Bytes(raw, raw + sizeof(value));
}
std::wstring name();
std::vector<std::wstring> addresses();

class Server {
    struct State;
    std::shared_ptr<State> state;
public:
    Server();
    bool start(int port, const wchar_t* address = nullptr);
    int localPort() const;
    bool stop();
    int accept(int timeout);
    Bytes receive(int id, int timeout, bool* success = nullptr);
    bool send(int id, const Bytes& data, int timeout);
    bool disconnect(int id);
    std::wstring ip(int id) const;
    int port(int id) const;
};
struct Slot;
class Client {
    std::shared_ptr<Slot> state;
public:
    Client();
    bool connect(const wchar_t* ip, int port);
    bool close();
    Bytes receive(int timeout, bool* success = nullptr);
    bool send(const Bytes& data, int timeout);
};
class Datagram {
    std::shared_ptr<Slot> state;
public:
    Datagram();
    bool bind(int port = 0, const wchar_t* address = nullptr);
    bool close();
    int port() const;
    Bytes receive(int timeout, Peer& peer, bool* success = nullptr);
    bool send(const Peer& peer, const Bytes& data, int timeout);
};
}
