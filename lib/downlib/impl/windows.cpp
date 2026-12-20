#include "../include/yc_downlib.hpp"
#include <windows.h>
#include <wininet.h>
namespace ycdown {
struct Ftp::Session {
    HINTERNET internet=nullptr, ftp=nullptr;
    ~Session() {
        if (ftp) InternetCloseHandle(ftp);
        if (internet) InternetCloseHandle(internet);
    }
};
bool Ftp::connect(const wchar_t* address,const wchar_t* user,const wchar_t* password,int port,bool callback,int timeout) {
    if (!address || callback || port<1 || port>65535 || timeout<1) return false;
    std::wstring host(address);
    if (!_wcsnicmp(address,L"ftp://",6)) host.erase(0,6);
    if (!host.empty() && host.back()==L'/') host.pop_back();
    if (host.empty() || host.find_first_of(L"/\\@ \r\n")!=std::wstring::npos) return false;
    auto s=std::make_shared<Session>();
    s->internet=InternetOpenW(L"ycIDE",INTERNET_OPEN_TYPE_DIRECT,nullptr,nullptr,0);
    if (!s->internet) return false;
    for (DWORD opt : {INTERNET_OPTION_CONNECT_TIMEOUT,INTERNET_OPTION_SEND_TIMEOUT,INTERNET_OPTION_RECEIVE_TIMEOUT})
        if (!InternetSetOptionW(s->internet,opt,&timeout,sizeof(timeout))) return false;
    s->ftp=InternetConnectW(s->internet,host.c_str(),port,user && *user ? user : L"anonymous",
        password ? password : L"",INTERNET_SERVICE_FTP,INTERNET_FLAG_PASSIVE,0);
    if (!s->ftp) return false;
    session=s;
    return true;
}
bool Ftp::close() {
    if (!session) return false;
    session.reset();
    return true;
}
bool Ftp::removeFile(const wchar_t* p) { return session && p && *p && FtpDeleteFileW(session->ftp,p); }
bool Ftp::renameFile(const wchar_t* p,const wchar_t* q) { return session && p && *p && q && *q && FtpRenameFileW(session->ftp,p,q); }
bool Ftp::mkdir(const wchar_t* p) { return session && p && *p && FtpCreateDirectoryW(session->ftp,p); }
bool Ftp::rmdir(const wchar_t* p) { return session && p && *p && FtpRemoveDirectoryW(session->ftp,p); }
bool Ftp::change(const wchar_t* p) { return session && p && *p && FtpSetCurrentDirectoryW(session->ftp,p); }
std::wstring Ftp::current() const {
    wchar_t buf[4096]{};
    DWORD n=4096;
    return session && FtpGetCurrentDirectoryW(session->ftp,buf,&n) ? buf : L"";
}
}

#include "transfer.inc"
namespace ycdown {
int Ftp::list(const wchar_t* pattern,Array* names,Array* attrs,Array* sizes,Array* times,Array(*convert)(const Names&)) {
    if(!session) return -1;
    WIN32_FIND_DATAW f{};
    Handle search(FtpFindFirstFileW(session->ftp,pattern && *pattern?pattern:nullptr,&f,INTERNET_FLAG_RELOAD,0));
    Names files;
    Array a,s,t;
    if(!search.h && GetLastError()!=ERROR_NO_MORE_FILES) return -1;
    if(search.h) {
        do {
            files.emplace_back(f.cFileName);
            a.push_back(f.dwFileAttributes);
            s.push_back((uint64_t(f.nFileSizeHigh)<<32)|f.nFileSizeLow);
            ULARGE_INTEGER ts{};
            ts.LowPart=f.ftLastWriteTime.dwLowDateTime; ts.HighPart=f.ftLastWriteTime.dwHighDateTime;
            double date=ts.QuadPart/864000000000.0-109205;
            long long bits; memcpy(&bits,&date,8); t.push_back(bits);
        } while(InternetFindNextFileW(search.h,&f));
        if(GetLastError()!=ERROR_NO_MORE_FILES) return -1;
    }
    if(names) *names=convert(files);
    if(attrs) *attrs=std::move(a);
    if(sizes) *sizes=std::move(s);
    if(times) *times=std::move(t);
    return int(files.size());
}
int Ftp::command(const wchar_t* line,std::wstring* response) {
    if(response) response->clear();
    if(!session || !line || !*line || wcspbrk(line,L"\r\n")) return 0;
    BOOL ok=FtpCommandW(session->ftp,FALSE,FTP_TRANSFER_TYPE_ASCII,line,0,nullptr);
    DWORD err=0,n=51200;
    std::vector<wchar_t> buffer(n+1);
    if(!InternetGetLastResponseInfoW(&err,buffer.data(),&n) || !ok) return 0;
    if(response) *response=buffer.data();
    return _wtoi(buffer.data());
}
}
