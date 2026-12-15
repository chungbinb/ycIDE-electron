#pragma once
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace ycrpc {
using Bytes = std::vector<unsigned char>;
using Callback = std::function<void(int)>;
struct Destination {
    int handle = 0;
    unsigned request = 0;
    Destination(int id) : handle(id) {}
    Destination(const wchar_t* code);
};

class Server {
    struct State;
    std::shared_ptr<State> state;
public:
    std::wstring 监听地址 = L"127.0.0.1";
    int 实际端口 = 0;
    Server();
    bool StartServer(int, Callback, bool serial = true);
    void StopServer();
    bool SetPoolThreadNum(int, int);
    bool GetRequestText(int, std::wstring&, std::wstring&) const;
    bool GetRequestBin(int, std::wstring&, Bytes&) const;
    bool SendText(Destination, const wchar_t*) const;
    bool SendBinary(Destination, const Bytes&) const;
    bool GetClientHandle(int, int&) const;
    bool GetClientIPAddr(int, std::wstring&) const;
    int GetClientCount() const;
    bool GetAllClient(std::vector<long long>&) const;
    void Disconnect(int) const;
    int GetMsgKind(int) const;
};

class Client {
    struct State;
    std::shared_ptr<State> state;
public:
    Client();
    bool ClientConnect(int, const wchar_t*, bool sync, Callback = nullptr);
    void ClientdisConnect();
    int SendSynRequestText(const wchar_t*, std::wstring&, int) const;
    int SendSynRequestBin(const Bytes&, Bytes&, int) const;
    bool SendAsynRequestText(const wchar_t*) const;
    bool SendAsynRequestBin(const Bytes&) const;
    bool GetResultText(int, std::wstring&) const;
    bool GetResultBin(int, Bytes&) const;
    int ClientGetMsgKind(int) const;
};
}
