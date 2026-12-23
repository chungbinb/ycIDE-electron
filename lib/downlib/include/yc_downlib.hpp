#pragma once
#include <memory>
#include <functional>
#include <string>
#include <vector>
#include <cstdint>
namespace ycdown {
using Array=std::vector<long long>;
using Bytes=std::vector<unsigned char>;
using Names=std::vector<std::wstring>;
template<class T> T* out(T& v) { return &v; }
inline std::nullptr_t out(std::nullptr_t) { return nullptr; }
template<class T> std::wstring* textOut(T& v){ return &v.s; }
inline std::wstring* textOut(std::nullptr_t){ return nullptr; }
struct Config {
    int 类型=0,默认线程数=1,下载速度=0,连接超时=10000,发送超时=10000,接收超时=10000,线程等待超时=1000;
    int 接收大小=0,发送大小=0,传送类型=1;
    intptr_t 日志回调函数=0,交互回调函数=0;
    std::function<void(int,int,int,int,int)> notify;
    std::function<void(int,const std::wstring&,const std::wstring&,int,int)> log;
    std::wstring 文件地址,本地文件路径,用户名,用户密码,备用文件名,类型区分串,代理服务器,引用;
};
bool setup(int,int,int);
void retry(int);
int totalRate();
int item(const Bytes&,int,int);
struct Task {
    struct Job;
    std::shared_ptr<Job> job;
    std::wstring alternate;
    bool start(const Config&,bool,const Bytes* =nullptr);
    bool stop(Bytes* =nullptr);
    bool snapshot(Bytes&) const;
    bool adjust(int);
    bool limit(int);
    int metric(int) const;
    bool threads(Array&) const;
    std::wstring path() const;
    bool rename(const wchar_t*);
};
class Ftp {
    struct Session;
    std::shared_ptr<Session> session;
public:
    bool connect(const wchar_t*,const wchar_t*,const wchar_t*,int,bool,int);
    bool close();
    bool removeFile(const wchar_t*);
    bool renameFile(const wchar_t*,const wchar_t*);
    bool mkdir(const wchar_t*);
    bool rmdir(const wchar_t*);
    bool change(const wchar_t*);
    std::wstring current() const;
    int list(const wchar_t*,Array*,Array*,Array*,Array*,Array(*)(const Names&));
    int command(const wchar_t*,std::wstring*);
};
}
