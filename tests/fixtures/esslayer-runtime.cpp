#include "../../lib/esslayer/include/yc_esslayer.hpp"
#include <windows.h>
#include <atomic>
#include <cassert>
#include <fstream>
using namespace yctls;
static Endpoint server,client;
static std::atomic<int> arrived{0};
static Bytes payload(48000,0xaa);
static void onServer(){
    if(server.message()!=3)return;
    int id=server.client();Bytes data;
    assert(id>0&&server.read(data)&&data==payload);
    assert(server.address(id).find(L"127.0.0.1:")==0);
    assert(server.send(id,data));
}
static void onClient(int n){
    if(client.message()!=2)return;
    Bytes data;assert(client.read(data)&&data==payload);arrived=n;
}
int main(){
    payload[0]=0;payload[999]=0x78;
    std::wstring key;std::wifstream("key.txt")>>key;
    server.mode(0);client.mode(0);
    assert(server.credentials(L"local.cer",key.c_str(),true));
    int port=32000+(GetCurrentProcessId()%12000);
    for(int i=0;i<10;i++,port++)if(server.start(port,onServer,L"127.0.0.1"))break;
    assert(client.credentials(L"other.cer",L"localhost",false));
    assert(!client.connect(L"127.0.0.1",port,onClient,42));
    assert(!client.credentials(L"local.cer",L"wrong",false));
    assert(client.credentials(L"local.cer",L"localhost",false));
    assert(client.connect(L"127.0.0.1",port,onClient,42));
    assert(client.send(0,payload));
    for(int i=0;i<300&&!arrived;i++)Sleep(10);
    assert(arrived==42);
    client.stop();server.stop();
}
