#include "transport.hpp"
#include "mime.hpp"
#include <climits>
#include <sstream>
#include <utility>

namespace ycpop {
using std::string;
using std::wstring;
namespace {
struct Mailbox {
    std::unique_ptr<transport::Stream> stream;
    transport::Proxy proxy;
    Callback callback;
    wstring last;
    bool inCallback = false;
    bool fail(const wstring& why) { last=why; return false; }
    bool close(const wstring& why) { stream.reset(); return fail(why); }
    bool progress(int kind,int index,int count) {
        if (!callback) return true;
        inCallback = true;
        bool result=false;
        try { result=callback(kind,index,count); } catch (...) {}
        inCallback=false;
        return result;
    }
    bool response(string& message) {
        if (!stream->line(message)) return close(L"收信服务器未响应或连接已断开");
        if (message.compare(0,3,"+OK")==0 && (message.size()==3 || message[3]==' ')) {
            message=mime::trim(message.substr(3));
            return true;
        }
        if (message.compare(0,4,"-ERR")==0) return fail(L"收信服务器拒绝请求："+mime::decode(message.substr(4,512)));
        return close(L"无效的收信服务器响应");
    }
    bool command(const string& cmd,int type,int index,string& result,bool multiline=false) {
        if (inCallback) return fail(L"请勿在邮件接收回调中调用收信命令");
        last.clear();
        if (!stream) return fail(L"未连接收信服务器");
        if (!stream->sendLine(cmd)) return close(L"发送收信命令失败");
        string row;
        if (!response(row)) return false;
        if (!multiline) {
            result=std::move(row);
            return progress(type,index,int(result.size())) || fail(L"已取消接收");
        }
        // 取消时仍需读完多行回复，保证下一条命令能从状态行开始。
        result.clear();
        bool cancelled=false;
        size_t total=0;
        for (;;) {
            if (!stream->line(row)) return close(L"收信超时或连接已中断");
            if (row==".") break;
            if (row.compare(0,2,"..")==0) row.erase(0,1);
            total+=row.size()+2;
            if (total>64*1024*1024) return close(L"单次接收内容超过 64 MiB");
            if (!cancelled && !progress(type,index,int(row.size()+2))) cancelled=true;
            if (!cancelled) { result+=row; result+="\r\n"; }
        }
        if (cancelled) { result.clear(); return fail(L"已取消接收"); }
        return true;
    }
};
thread_local Mailbox box;
bool validIndex(int n) {
    return n>0 || box.fail(L"邮件编号必须从 1 开始");
}
}
bool setCallback(Callback cb) {
    if (box.inCallback) return false;
    box.callback=std::move(cb);
    box.last.clear();
    return true;
}
bool proxy(int type,const wchar_t* host,int port,const wchar_t* user,const wchar_t* password) {
    if (box.inCallback || box.stream) return box.fail(L"请在连接前设置代理");
    if (type<0 || type>2 || (type && (!host || !*host || port<1 || port>65535))) return box.fail(L"代理参数无效");
    auto& p=box.proxy;
    p.clear();
    if (type) {
        p.type=type; p.host=host; p.port=port;
        p.user=mime::utf8(user); p.password=mime::utf8(password);
    }
    box.last.clear();
    return true;
}
bool connectMail(const wchar_t* host,int port,const wchar_t* user,const wchar_t* password,int timeout,int retries) {
    if (box.inCallback || box.stream) return box.fail(L"已连接收信服务器或正在回调");
    if (!host || !*host || !user || !*user || !password || port<1 || port>65535 || timeout<1 || retries<0)
        return box.fail(L"收信参数无效");
    const auto name=mime::utf8(host),account=mime::utf8(user);
    if (!transport::valid(account) || std::wcspbrk(password,L"\r\n")) return box.fail(L"收信参数不能包含换行");
    box.last.clear();
    // 仅对建立传输连接失败进行有限重试。服务器拒绝用户名或口令时直接返回。
    for (int n=0; n<=std::min(5,retries); ++n) {
        box.stream=std::make_unique<transport::Stream>();
        if (box.stream->open(host,name,port,timeout,box.proxy)) break;
        box.stream.reset();
    }
    if (!box.stream) return box.fail(L"无法连接收信服务器");
    if (port==995 && !box.stream->tls(host)) return box.close(L"无法建立 POP3 TLS 连接");
    string result;
    if (!box.response(result)) { box.stream.reset(); return false; }
    if (!box.progress(0,0,int(result.size()))) return box.close(L"已取消接收");
    if (port!=995 && !box.stream->local) {
        if (!box.command("STLS",10,0,result) || !box.stream->tls(host))
            return box.close(L"远程服务器未能通过 STLS 建立加密连接");
    }
    if (!box.command("USER "+account,1,0,result)) return box.close(L"用户名验证失败或已取消");
    string pass="PASS "+mime::utf8(password);
    bool ok=box.command(pass,2,0,result);
    SecureZeroMemory(pass.data(),pass.size());
    if (!ok) return box.close(L"口令验证失败或已取消");
    return true;
}
void disconnect() {
    if (!box.inCallback && box.stream) {
        string result;
        box.command("QUIT",10,0,result);
        box.stream.reset();
    }
}
wstring error() { return box.last; }
bool stat(int& count,int& bytes) {
    string result;
    if (!box.command("STAT",4,0,result)) return false;
    int n=0,size=0;
    if (!(std::istringstream(result)>>n>>size) || n<0 || size<0) return box.fail(L"邮件统计格式错误");
    count=n; bytes=size;
    return true;
}
bool sizes(int index,Integers& values,int total) {
    if (index!=-1 && !validIndex(index)) return false;
    string response;
    bool all=index==-1;
    if (!box.command(all?"LIST":"LIST "+std::to_string(index),5,index,response,all)) return false;
    std::istringstream rows(response);
    Integers result;
    if (all && total>0 && total<1000000) result.reserve(size_t(total));
    for (string line;std::getline(rows,line);) {
        int i=0,n=0;
        if (!(std::istringstream(line)>>i>>n) || i<1 || n<0 || (!all && i!=index)) return box.fail(L"邮件大小列表格式错误");
        result.push_back(n);
    }
    if (!all && result.size()!=1) return box.fail(L"未收到邮件大小");
    values=std::move(result);
    return true;
}
bool sizes(int index,int& size,int total) {
    Integers data;
    if (!sizes(index,data,total)) return false;
    size=data.empty()?0:int(data.front());
    return true;
}
bool identifiers(int index,Texts& values) {
    if (index!=-1 && !validIndex(index)) return false;
    bool all=index==-1;
    string response;
    if (!box.command(all?"UIDL":"UIDL "+std::to_string(index),8,index,response,all)) return false;
    std::istringstream rows(response);
    for (string line;std::getline(rows,line);) {
        int i=0;
        string id;
        if (!(std::istringstream(line)>>i>>id) || i<1 || (!all && i!=index)) return box.fail(L"邮件序号格式错误");
        values.push_back(mime::decode(id));
    }
    if (!all && values.size()!=1) return box.fail(L"未收到邮件序号");
    return true;
}
Mail fetch(int index,int lines) {
    if (!validIndex(index)) return {};
    string response;
    auto cmd=lines<0 ? "RETR "+std::to_string(index) : "TOP "+std::to_string(index)+" "+std::to_string(lines);
    return box.command(cmd,lines<0?3:9,index,response,true) ? parse(response) : Mail{};
}
Mail top(int index,int lines) {
    if (lines<0) { box.fail(L"接收行数必须大于或等于 0"); return {}; }
    return fetch(index,lines);
}
bool mark(int index) {
    string reply;
    return validIndex(index) && box.command("DELE "+std::to_string(index),6,index,reply);
}
bool reset() {
    string reply;
    return box.command("RSET",7,0,reply);
}
}
