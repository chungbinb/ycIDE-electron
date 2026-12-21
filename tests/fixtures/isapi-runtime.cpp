#include "../../lib/isapi/include/yc_isapi.hpp"
#include <windows.h>
#include <httpext.h>
#include <httpfilt.h>
#include <cassert>
#include <cstring>
using namespace ychttp;
static std::string result;
static BOOL WINAPI writeData(HCONN,void* ptr,DWORD* n,DWORD){result.assign((char*)ptr,*n);return TRUE;}
static BOOL WINAPI readData(HCONN,void* ptr,DWORD* n){
    if(*n<3)return FALSE;
    memcpy(ptr,"=42",3);*n=3;return TRUE;
}
static BOOL WINAPI response(HCONN,DWORD code,void* ptr,DWORD*,DWORD*){
    if(code!=HSE_REQ_SEND_RESPONSE_HEADER_EX)return FALSE;
    auto h=(HSE_SEND_HEADER_EX_INFO*)ptr;result.assign(h->pszHeader,h->cchHeader);return TRUE;
}
int main(){
    EXTENSION_CONTROL_BLOCK e{};
    e.lpszMethod=(char*)"POST";e.cbAvailable=1;e.cbTotalBytes=4;e.lpbData=(BYTE*)"x";
    e.ReadClient=readData;e.WriteClient=writeData;e.ServerSupportFunction=response;
    Request r;r.init((intptr_t)&e);
    assert(r.readText()==L"x=42"&&r.read(10).empty());
    assert(r.write({65,0,66})&&result==std::string("A\0B",3));
    assert(r.cookie(L"id",L"/",L"",false,0,38,L"key",L"value"));
    assert(r.headers(L"200 OK",L"Content-Type: text/plain",false));
    assert(result.find("Set-Cookie: id=key=value")!=std::string::npos);
    HTTP_FILTER_CONTEXT c{};c.fIsSecurePort=TRUE;
    HTTP_FILTER_LOG log{};log.dwHttpStatus=404;
    Filter f;f.init((intptr_t)&c,SF_NOTIFY_LOG,(intptr_t)&log);
    int status=0;
    assert(f.secure()&&f.log({},{},{},{},{},{},&status,nullptr,nullptr,nullptr,nullptr)&&status==404);
    assert(!f.raw(nullptr,nullptr,nullptr));
    HTTP_FILTER_RAW_DATA raw{e.lpbData,1,1,0};long long ptr=0;
    f.init((intptr_t)&c,SF_NOTIFY_READ_RAW_DATA,(intptr_t)&raw);
    assert(f.raw(&ptr,nullptr,nullptr)&&ptr==(intptr_t)e.lpbData);
}
