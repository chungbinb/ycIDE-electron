#include "../../lib/exmlrpc/include/yc_exmlrpc.hpp"
#include <atomic>
#include <chrono>
#include <cstdio>
#include <thread>

using namespace ycrpc;
using namespace std::chrono_literals;
using std::wstring;
#define check(expr) do { if (!(expr)) { std::fprintf(stderr, "line %d: %s\n", __LINE__, #expr); return 1; } } while (0)
template<class F> bool until(F condition) {
    auto end = std::chrono::steady_clock::now()+3s;
    while (!condition()) {
        if (std::chrono::steady_clock::now()>=end) return false;
        std::this_thread::sleep_for(1ms);
    }
    return true;
}

int main() {
    std::atomic<int> connects{}, ends{}, replies{}, errors{}, token{}, together{}, finished{}, handle{}, disconnected{};
    Server server;
    Client a,b,other;
    check(!server.SetPoolThreadNum(0,1) && !server.SetPoolThreadNum(3,2));
    check(!server.StartServer(-1,[](int){}));
    check(server.SetPoolThreadNum(1,3));
    auto process = [&](int address){
        const int kind = server.GetMsgKind(address);
        token = address;
        if (kind==1) { ++ends; return; }
        int id = 0;
        wstring ip;
        if (!server.GetClientHandle(address,id) || !server.GetClientIPAddr(id,ip) || ip!=L"127.0.0.1") ++errors;
        if (kind==0) { ++connects; return; }
        wstring code, text;
        Bytes data;
        if (kind!=2) { ++errors; return; }
        if (server.GetRequestText(address,code,text)) {
            if (text==L"slow") std::this_thread::sleep_for(90ms);
            if (text==L"wait") {
                ++together;
                if (!until([&]{return together==2;})) ++errors;
            }
            if (text==L"bye") { server.Disconnect(id); return; }
            if (text==L"push") {
                handle = id;
                if (!server.SendText(id,L"答复")) ++errors;
                return;
            }
            if (!server.SendText(Destination(code.c_str()),text.c_str())) ++errors;
        } else if (server.GetRequestBin(address,code,data)) {
            if (!server.SendBinary(Destination(code.c_str()),data)) ++errors;
        } else ++errors;
    };
    check(server.StartServer(0,process,false));
    const int port = server.实际端口;
    check(port>0 && server.GetClientCount()==0 && !server.SetPoolThreadNum(1,3));
    check(!server.StartServer(0,process));
    Server second;
    check(!second.StartServer(port,process));
    check(a.ClientConnect(port,L"localhost",true));
    check(!a.ClientConnect(port,L"127.0.0.1",true));
    check(b.ClientConnect(port,L"127.0.0.1",true));
    check(until([&]{return connects==2;}));
    std::vector<long long> ids;
    check(server.GetAllClient(ids) && ids.size()==2 && ids[0]!=ids[1]);
    check(!server.SendText(Destination(L"bad"),L"empty"));
    check(!a.SendAsynRequestText(L"async"));
    wstring out;
    check(a.SendSynRequestText(L"slow",out,15)==0);
    check(a.SendSynRequestText(L"本次回复",out,2500)==1 && out==L"本次回复");
    check(a.SendSynRequestText(L"",out,2500)==1 && out.empty());
    check(a.SendSynRequestText(L"bad",out,-1)==-1);
    Bytes data(512*1024+111),received;
    for (size_t i=0;i<data.size();++i) data[i]=static_cast<unsigned char>(i);
    check(b.SendSynRequestBin(data,received,3000)==1 && data==received);
    check(b.SendSynRequestBin({},received,3000)==1 && received.empty());
    auto run = [&](Client& c){
        wstring r;
        if (c.SendSynRequestText(L"wait",r,5000)==1 && r==L"wait") ++finished;
    };
    std::thread first(run,std::ref(a)), last(run,std::ref(b));
    first.join(); last.join();
    check(finished==2 && errors==0);
    check(!other.ClientConnect(port,L"127.0.0.1",false));
    check(other.ClientConnect(port,L"127.0.0.1",false,[&](int address) {
        if (other.ClientGetMsgKind(address)==0) { ++disconnected; return; }
        wstring s;
        Bytes data;
        if (other.ClientGetMsgKind(address)!=1) ++errors;
        if (other.GetResultText(address,s)) {
            if (s!=L"答复" && s!=L"订阅") ++errors;
        } else if (other.GetResultBin(address,data)) {
            if (data!=Bytes({0,15,0,16,255})) ++errors;
        } else ++errors;
        ++replies;
    }));
    check(other.SendSynRequestText(L"bad",out,100)==-1);
    check(other.SendAsynRequestText(L"push"));
    check(other.SendAsynRequestBin({0,15,0,16,255}));
    check(until([&]{return replies==2;}));
    check(server.SendText(handle.load(),L"订阅"));
    check(until([&]{return replies==3;}));
    check(server.GetMsgKind(token)==-1 && other.ClientGetMsgKind(token)==-1);
    check(server.GetClientCount()==3 && errors==0);
    check(other.SendAsynRequestText(L"bye"));
    check(until([&]{return disconnected==1;}));
    other.ClientdisConnect();
    a.ClientdisConnect();
    b.ClientdisConnect();
    check(until([&]{return ends==3 && server.GetClientCount()==0;}));
    check(!server.SendBinary(handle.load(),{0}) && !a.SendAsynRequestBin({0}));
    server.StopServer();
    check(server.GetClientCount()==-1);
    check(server.StartServer(0,process,true));
    check(a.ClientConnect(server.实际端口,L"127.0.0.1",true));
    check(a.SendSynRequestText(L"again",out,2500)==1 && out==L"again");
    server.StopServer();
    check(a.SendSynRequestText(L"closed",out,2500)==-1);
    a.ClientdisConnect();
    check(errors==0);
    return 0;
}
