#include "../../lib/eapi/include/yc_eapi.hpp"
#include <windows.h>
#include <cassert>
#include <cmath>
#include <fstream>
using namespace yceapi;
int main() {
    HWND h = CreateWindowExW(0,L"STATIC",L"应用接口测试",WS_POPUP,10,10,160,80,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    assert(h);
    auto id = (intptr_t)h;
    assert(windowText(id,false)==L"应用接口测试" && _wcsicmp(windowText(id,true).c_str(),L"Static")==0);
    assert(dpi(id)>0 && convert(1,1,0)==dpi(0));
    assert(std::abs(convert(25.4,2,3)-2.54)<1e-10);
    assert(transparency(id,192,-1,false));
    BYTE alpha=0;
    assert(GetLayeredWindowAttributes(h,nullptr,&alpha,nullptr) && alpha==192);
    rounded(id,12,12);
    HRGN area=CreateRectRgn(0,0,0,0);
    assert(GetWindowRgn(h,area)!=ERROR && PtInRegion(area,50,30) && !PtInRegion(area,0,0));
    DeleteObject(area);
    assert(!onTop(0,true) && !transparency(0,255,-1,false));
    DestroyWindow(h);
    Bytes data{66, 77, 62, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0};
    auto img=image(data);
    assert(img.format==L"BMP" && img.width==2 && img.height==1);
    std::ofstream("demo.bmp",std::ios::binary).write((const char*)data.data(),data.size());
    assert(image(L"demo.bmp").width==2 && image(Bytes{1,2,3}).height==0);
    assert(!fonts().empty() && mode().宽度>0 && !modes().empty());
    Version version;
    assert(fileVersion(L"kernel32.dll",version) && !version.文件版本.empty());
    assert(!fileVersion(L"absent.dll",version));
    assert(format(L"%+05d|%o|%X|%-3s|%c|%%|%.2f",-2,8,255,L"图",65,3.25)==L"-0002|10|FF|图  |A|%|3.25");
    assert(format(L"%d %s",1).empty() && format(L"%n",0).empty());
    // 端口检测：本机临时监听端口应可连接，关闭后不可连接
    WSAData wsa{};
    assert(WSAStartup(MAKEWORD(2,2),&wsa)==0);
    SOCKET listener=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
    assert(listener!=INVALID_SOCKET);
    sockaddr_in addr{};
    addr.sin_family=AF_INET;
    addr.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
    addr.sin_port=0;
    assert(bind(listener,(sockaddr*)&addr,sizeof(addr))==0 && listen(listener,8)==0);
    int addrLen=sizeof(addr);
    assert(getsockname(listener,(sockaddr*)&addr,&addrLen)==0);
    int port=ntohs(addr.sin_port);
    assert(port>0);
    assert(checkPort(port,L"127.0.0.1"));
    assert(checkPort(port,nullptr));
    closesocket(listener);
    assert(!checkPort(port,L"127.0.0.1"));
    assert(!checkPort(0,L"127.0.0.1") && !checkPort(70000,L"127.0.0.1"));
    WSACleanup();
    // 远程 MAC：非法地址返回空，合法地址返回空或规范格式
    assert(remoteMac(L"not-an-ip").empty());
    auto mac=remoteMac(L"127.0.0.1");
    assert(mac.empty() || mac.size()==17);
    // 网络枚举与提权：不依赖具体网络环境，仅验证 API 可安全调用
    assert(shares(nullptr,9).empty());
    upPrivilege();
    assert(!clearHistory(99));
    // 自动运行与 IE 工具条：使用唯一测试键，写入后立即清理
    const wchar_t* key=L"ycapi_probe_autorun_test";
    HKEY runKey=nullptr;
    assert(RegOpenKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Run",0,KEY_QUERY_VALUE,&runKey)==ERROR_SUCCESS);
    wchar_t value[512]{};
    DWORD size=sizeof(value);
    assert(RegGetValueW(runKey,nullptr,key,RRF_RT_REG_SZ,nullptr,value,&size)!=ERROR_SUCCESS);
    RegCloseKey(runKey);
    assert(setAutoRun(key,L"C:\\Windows\\System32\\notepad.exe",0));
    assert(RegOpenKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Run",0,KEY_QUERY_VALUE,&runKey)==ERROR_SUCCESS);
    size=sizeof(value);
    assert(RegGetValueW(runKey,nullptr,key,RRF_RT_REG_SZ,nullptr,value,&size)==ERROR_SUCCESS && wcscmp(value,L"C:\\Windows\\System32\\notepad.exe")==0);
    RegCloseKey(runKey);
    assert(cancelAutoRun(key));
    assert(RegOpenKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Run",0,KEY_QUERY_VALUE,&runKey)==ERROR_SUCCESS);
    assert(RegGetValueW(runKey,nullptr,key,RRF_RT_REG_SZ,nullptr,value,&size)!=ERROR_SUCCESS);
    RegCloseKey(runKey);
    assert(!cancelAutoRun(L"ycapi_probe_nonexistent_key"));
    const wchar_t* button=L"ycapi_probe_button";
    assert(addButtonToIE(button,L"C:\\test.ico",L"C:\\test.exe",nullptr,true));
    assert(deleteButtonFromIE(button));
    assert(!addButtonToIE(L"",L"",L"",nullptr,true) && !deleteButtonFromIE(L""));
}
