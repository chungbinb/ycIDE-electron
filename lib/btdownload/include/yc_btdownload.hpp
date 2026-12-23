#pragma once
#include <vector>
#include <utility>
#include <string>
#include <functional>
#include <type_traits>
namespace ycbt{
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
struct Logs{
    std::function<void(int,const Text&,int)> server;
    std::function<void(int,int,int,int,const Text&)> peer;
    std::function<void(int,int)> stop;
};
struct Request{
    Logs logs;
    Text 发布文件名,本地文件路径,本地文件名;
    intptr_t 服务器日志=0,上传下载日志=0,其它日志=0;
    int 主动连接数=0,最大连接数=0;Bytes 任务内容;
};
struct Config{
    int 每地址连接数=0,开始监听端口=0,结束监听端口=0,阻塞值=0,连接超时=0,代理服务器类型=0;
    Text 代理服务器地址;int 代理服务器端口=0;Text 用户名,口令;int 连接服务器超时=0,连接下载者超时=0;
};
struct Info{
    Text 服务器列表,注释,建立者,文件目录或名称;long long 文件总长度=0;int 每块长度=0,块数=0;
    long long 文件长度=0;Text 文件名称,效验码;double 建立时间=0;
    std::vector<std::pair<Text,long long>> entries;
};
using Callback=std::function<void(int)>;
inline Callback callback(std::nullptr_t){return {};}
template<class F>Callback callback(F f){return [f](int n){
    if constexpr(std::is_invocable_v<F,int,int,int,int,int,int>)f(0,4,n,0,0,0);
    else if constexpr(std::is_invocable_v<F,int>)f(n);
    else if constexpr(std::is_invocable_v<F>)f();
};}
Info inspect(const wchar_t*);
int make(int,const wchar_t*,const wchar_t*,const wchar_t*,int,const wchar_t*,const wchar_t*);
bool verify(const wchar_t*,const wchar_t*,const wchar_t*,int&,long long&,Bytes&,Callback);
bool configure(const Config&);
bool proxy(const wchar_t*,int);
struct Task{
    Logs logs;
    unsigned long long nextPoll=0;
    void finish(int reason);
    Config config;std::string gid;int maxPeers=55,download=0,upload=0;Text trackers;
    bool start(const Request&);bool action(int);bool resume(const Bytes&);
    bool connections(int,const wchar_t*,int);int speed(bool);
    bool limit(bool,int);bool snapshot(Bytes&);
    int number();bool stopped();bool tracker(const wchar_t*,int);
};
}
