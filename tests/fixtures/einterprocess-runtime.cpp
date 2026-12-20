#include "../../lib/einterprocess/include/yc_einterprocess.hpp"
#include <windows.h>
#include <cassert>
int main(){
    using namespace ycipc;
    auto name=L"yc-test-"+std::to_wstring(GetCurrentProcessId());
    Bytes data{0,255,3},out;
    auto a=ycipc::pipe(name),b=ycipc::connect(name,1000);
    assert(a&&b&&ycipc::listen(a));
    assert(ycipc::send(b,data)==3&&receive(a,out)&&out==data);
    disconnect(a);ycipc::close(a);ycipc::close(b);
    Channel server,client;
    assert(server.server(name)&&client.client(L".",name));
    out.clear();assert(client.send(data)&&server.receive(out)&&out==data);
    assert(!client.send(Bytes(425)));
    server.close();client.close();
    assert(server.create(L"",true,4096,name)&&client.open(name));
    assert(server.map(0,4096)&&client.map(0,4096));
    out.clear();assert(server.write(4093,data)&&client.read(4093,3,out)&&out==data);
    assert(!server.write(4094,data)&&!client.read(-1,3,out));
}
