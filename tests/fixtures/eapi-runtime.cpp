#include "../../lib/eapi/include/yc_eapi.hpp"
#include <winsock2.h>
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
    // Only invalid, local arguments here. No changes to Startup or privileges.
    assert(shares(nullptr,9).empty());
    assert(!setAutoRun(L"..\\invalid",L"invalid",1));
    assert(!cancelAutoRun(L"..\\invalid"));
    assert(!setAutoRun(L"invalid",L"invalid",2));
    assert(!addButtonToIE(L"",L"",L"",nullptr,true) && !deleteButtonFromIE(L""));

    // Redirect the process's current-user registry to a disposable test key.
    std::wstring temp = L"Software\\ycide-test-" + std::to_wstring(GetCurrentProcessId());
    HKEY sandbox = nullptr;
    DWORD disposition = 0;
    assert(RegCreateKeyExW(HKEY_CURRENT_USER, temp.c_str(), 0, nullptr, REG_OPTION_VOLATILE,
        KEY_ALL_ACCESS, nullptr, &sandbox, &disposition) == ERROR_SUCCESS && disposition == REG_CREATED_NEW_KEY);
    assert(RegOverridePredefKey(HKEY_CURRENT_USER, sandbox) == ERROR_SUCCESS);
    struct Entry { int kind; const wchar_t* path; const wchar_t* value; };
    const Entry cases[] = {
        {0,L"Software\\Microsoft\\Internet Explorer\\TypedURLs",L"url1"},
        {5,L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU",L"a"},
        {6,L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs",L"0"},
        {7,L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Map Network Drive MRU",L"a"},
        {8,L"Software\\Microsoft\\Terminal Server Client\\Default",L"MRU0"}
    };
    for (const auto& item : cases) {
        HKEY sub = nullptr;
        assert(RegCreateKeyExW(sandbox,item.path,0,nullptr,REG_OPTION_VOLATILE,KEY_ALL_ACCESS,
            nullptr,&sub,nullptr)==ERROR_SUCCESS);
        assert(RegSetValueExW(sub,item.value,0,REG_SZ,(const BYTE*)L"x",4)==ERROR_SUCCESS);
        RegCloseKey(sub);
    }
    for (int kind : {-1,1,2,3,4,9,99}) assert(!clearHistory(kind));
    for (const auto& item : cases) {
        assert(clearHistory(item.kind));
        for (const auto& check : cases) {
            DWORD bytes=0;
            LONG status=RegGetValueW(sandbox,check.path,check.value,RRF_RT_REG_SZ,nullptr,nullptr,&bytes);
            assert(status==(check.kind<=item.kind?ERROR_FILE_NOT_FOUND:ERROR_SUCCESS));
        }
    }
    assert(RegOverridePredefKey(HKEY_CURRENT_USER,nullptr)==ERROR_SUCCESS);
    RegCloseKey(sandbox);
    assert(RegDeleteTreeW(HKEY_CURRENT_USER,temp.c_str())==ERROR_SUCCESS);
}
