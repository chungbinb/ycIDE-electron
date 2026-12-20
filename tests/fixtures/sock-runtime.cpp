#include "../../lib/sock/include/yc_sock.hpp"
#include <chrono>
#include <thread>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#define REQUIRE(test) do { if (!(test)) { std::fprintf(stderr, "Line %d failed: %s\n", __LINE__, #test); std::exit(1); } } while (0)

using namespace ycsock;
constexpr auto loop = L"127.0.0.1";
int main() {
    REQUIRE(!name().empty());
    auto ips = addresses();
    REQUIRE(std::find(ips.begin(), ips.end(), loop) != ips.end());
    bool ok = true;
    Server server;
    Client first, second;
    REQUIRE(server.accept(-1) == -1 && !server.start(-1, loop) && !server.start(65536, loop));
    REQUIRE(server.start(0, loop) && !server.start(0, loop));
    int port = server.localPort();
    REQUIRE(port > 0 && server.accept(-1) == 0 && server.accept(15) == 0);
    REQUIRE(!first.connect(loop, 0) && !first.connect(L"300.0.0.1", port));
    REQUIRE(first.connect(loop, port) && second.connect(loop, port));
    int a = server.accept(1000), b = server.accept(1000);
    REQUIRE(a > 0 && b > 0 && a != b && server.ip(a) == loop);
    REQUIRE(server.port(a) > 0 && server.port(b) != server.port(a));
    REQUIRE(server.receive(a, -1, &ok).empty() && !ok);
    REQUIRE(first.receive(10, &ok).empty() && !ok);
    Bytes source(32000);
    for (size_t i = 0; i < source.size(); ++i) source[i] = static_cast<unsigned char>(i);
    REQUIRE(first.send(source, 1000));
    Bytes received;
    while (received.size() < source.size()) {
        auto part = server.receive(a, 1000, &ok);
        REQUIRE(ok && part.size() <= 20480 && !part.empty());
        received.insert(received.end(), part.begin(), part.end());
    }
    REQUIRE(received == source);
    REQUIRE(server.send(b, binary(L"中文"), 1000));
    REQUIRE(second.receive(1000, &ok) == Bytes({228,184,173,230,150,135}) && ok);
    REQUIRE(!server.send(-1, {0}, -1) && server.ip(-1).empty() && server.port(-1) == -1);
    REQUIRE(server.disconnect(a) && !server.disconnect(a));
    REQUIRE(first.receive(500, &ok).empty() && !ok && first.close());
    REQUIRE(second.close() && server.receive(b, 500, &ok).empty() && !ok);
    int cancelled = 0;
    std::thread task([&]{ cancelled = server.accept(0); });
    std::this_thread::sleep_for(std::chrono::milliseconds(25));
    REQUIRE(server.stop());
    task.join();
    REQUIRE(cancelled == -1 && server.localPort() == -1);
    REQUIRE(server.start(0, loop) && server.stop());

    Datagram sender, receiver;
    REQUIRE(receiver.port() == -1 && !receiver.bind(65536, loop));
    REQUIRE(sender.bind(0, loop) && receiver.bind(0, loop));
    Peer target{loop, receiver.port()}, from{L"stale", -1};
    REQUIRE(receiver.receive(-1, from, &ok).empty() && !ok && !from.对方端口 && from.对方IP.empty());
    REQUIRE(!sender.send(Peer{L"invalid", 8080}, {0}, -1));
    REQUIRE(!sender.send(target, Bytes(65508), 1000));
    REQUIRE(sender.send(target, {}, 1000));
    REQUIRE(receiver.receive(1000, from, &ok).empty() && ok && from.对方IP == loop);
    REQUIRE(sender.send(target, source, 1000));
    REQUIRE(receiver.receive(1000, from, &ok).empty() && !ok);
    REQUIRE(sender.send(target, {0, 255, 0}, 1000));
    REQUIRE(receiver.receive(1000, from, &ok) == Bytes({0, 255, 0}) && ok);
    REQUIRE(from.对方IP == loop && from.对方端口 == sender.port());
    REQUIRE(receiver.send(from, binary(123), -1));
    REQUIRE(sender.receive(1000, from) == Bytes({123,0,0,0}));
    REQUIRE(sender.close() && receiver.close() && receiver.bind(target.对方端口, loop));
}
