#include "../include/yc_btdownload.hpp"
#include <windows.h>
#include <bcrypt.h>
#include <wincrypt.h>
#include <winhttp.h>
#include <filesystem>
#include <fstream>
#include <map>
#include <algorithm>
#include <ctime>
#include <charconv>
namespace ycbt{
namespace fs=std::filesystem;
using S=std::string;
static S utf(Text v){
    S s(WideCharToMultiByte(CP_UTF8,0,v.data(),v.size(),nullptr,0,nullptr,nullptr),0);
    WideCharToMultiByte(CP_UTF8,0,v.data(),v.size(),s.data(),s.size(),nullptr,nullptr);return s;
}
static Text wide(const S& s){
    Text v(MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),s.size(),nullptr,0),0);
    if(!s.empty()&&v.empty())throw 1;MultiByteToWideChar(CP_UTF8,0,s.data(),s.size(),v.data(),v.size());return v;
}
static S read(fs::path p){
    std::ifstream in(p,std::ios::binary|std::ios::ate);if(!in||in.tellg()<=0||in.tellg()>32000000)throw 1;
    S data((size_t)in.tellg(),0);in.seekg(0);if(!in.read(data.data(),data.size()))throw 1;return data;
}
static S digest(const S& data){
    BCRYPT_ALG_HANDLE alg=nullptr;if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA1_ALGORITHM,nullptr,0)<0)throw 1;
    S hash(20,0);auto rc=BCryptHash(alg,nullptr,0,(PUCHAR)data.data(),data.size(),(PUCHAR)hash.data(),20);
    BCryptCloseAlgorithmProvider(alg,0);if(rc<0)throw 1;return hash;
}
static S hex(const S& b){
    S s;const char* digits="0123456789abcdef";
    for(unsigned char c:b){s+=digits[c>>4];s+=digits[c&15];}return s;
}
struct Node{
    S bytes;long long n=0;std::map<S,Node> fields;std::vector<Node> list;
    size_t begin=0,end=0;
    Node& operator[](const S& key){return fields[key];}
};
static Node parse(const S& s,size_t& p,int& budget,int depth=0){
    if(depth>40||--budget<0||p>=s.size())throw 1;
    Node v;v.begin=p;char ch=s.at(p++);
    if(ch=='d'||ch=='l'){
        while(s.at(p)!='e'){
            auto item=parse(s,p,budget,depth+1);
            if(ch=='d'){
                if(v.fields.count(item.bytes))throw 1;
                v.fields.emplace(item.bytes,parse(s,p,budget,depth+1));
            }else v.list.push_back(std::move(item));
        }++p;
    }else{
        if(ch!='i')--p;auto start=s.data()+p;
        auto result=std::from_chars(start,s.data()+s.size(),v.n);
        if(result.ec!=std::errc{})throw 1;p=result.ptr-s.data();
        if(ch=='i'){if(s.at(p++)!='e')throw 1;}
        else{if(s.at(p++)!=':'||v.n<0||v.n>s.size()-p)throw 1;v.bytes=s.substr(p,v.n);p+=v.n;v.n=0;}
    }
    v.end=p;return v;
}
static Text component(S value){
    auto t=wide(value);
    if(t.empty()||t==L"."||t==L".."||t.find_first_of(L"\\/:")!=Text::npos||t.find(wchar_t(0))!=Text::npos||t.back()=='.'||t.back()==' ')throw 1;
    return t;
}
struct Torrent{
    Info info;S pieces;std::vector<std::pair<fs::path,long long>> files;
    Torrent(const wchar_t* path){
        auto s=read(path);size_t p=0;int budget=200000;auto root=parse(s,p,budget);if(p!=s.size())throw 1;
        auto& meta=root["info"];
        info.注释=wide(root["comment"].bytes);info.建立者=wide(root["created by"].bytes);info.服务器列表=wide(root["announce"].bytes);
        for(auto& group:root["announce-list"].list)for(auto& url:group.list){
            auto t=wide(url.bytes);if(info.服务器列表!=t)info.服务器列表+=L"\n"+t;
        }
        info.建立时间=25569+root["creation date"].n/86400.0;info.文件目录或名称=component(meta["name"].bytes);
        info.效验码=wide(hex(digest(s.substr(meta.begin,meta.end-meta.begin))));
        auto add=[&](fs::path name,long long size){
            if(size<0||size>0x1000000000000LL-info.文件总长度)throw 1;
            files.emplace_back(name,size);info.entries.emplace_back(name.wstring(),size);info.文件总长度+=size;
            if(files.size()==1)info.文件长度=size;else info.文件名称+=L"\n";info.文件名称+=name.wstring();
        };
        if(meta.fields.count("files")){
            for(auto& file:meta["files"].list){
                fs::path n=info.文件目录或名称;
                if(file["path"].list.empty())throw 1;
                for(auto& part:file["path"].list)n/=component(part.bytes);
                add(n,file["length"].n);
            }
        }else if(meta.fields.count("length"))add(info.文件目录或名称,meta["length"].n);
        if(files.empty())throw 1;auto size=meta["piece length"].n;
        if(size<=0||size>16777216)throw 1;info.每块长度=size;pieces=std::move(meta["pieces"].bytes);
        if((info.文件总长度+size-1)/size*20!=pieces.size())throw 1;info.块数=pieces.size()/20;
    }
};
Info inspect(const wchar_t* path){try{return Torrent(path).info;}catch(...){return {};}}
static S enc(S v){return std::to_string(v.size())+":"+v;}
static S num(long long n){return "i"+std::to_string(n)+"e";}
static std::vector<S> urls(Text t){
    std::vector<S> out;S s=utf(t);size_t pos=0;
    while(pos<s.size()){
        auto end=s.find_first_of(";\r\n|",pos);auto url=s.substr(pos,end-pos);
        if(!url.empty())out.push_back(url);if(end==S::npos)break;pos=end+1;
    }return out;
}
int make(int type,const wchar_t* input,const wchar_t* tracker,const wchar_t* dest,int index,const wchar_t* note,const wchar_t* author){
    try{
        if(type<1||type>2||index<1||index>7||!*input||!*dest)return -1;
        fs::path source=fs::absolute(input),target(dest);size_t block=16384u<<index;
        auto trackers=urls(tracker);if(trackers.empty())return -1;
        if(fs::is_directory(target))target/=source.filename().wstring()+L".torrent";
        std::vector<fs::path> files;
        if(type==1){
            for(auto& f:fs::recursive_directory_iterator(source))if(f.is_regular_file()&&!f.is_symlink()&&fs::absolute(f.path())!=fs::absolute(target))files.push_back(f.path());
            std::sort(files.begin(),files.end());
        }else if(fs::is_regular_file(source)&&source!=fs::absolute(target))files.push_back(source);
        if(files.empty())return -1;
        S pieces,buffer(block,0),info="d";size_t used=0;
        if(type==1)info+="5:filesl";
        for(auto& file:files){
            if(fs::exists(target)&&fs::equivalent(file,target))return -1;
            std::ifstream f(file,std::ios::binary);if(!f)return -4;
            auto len=fs::file_size(file);
            if(type==1){
                info+="d6:length"+num(len)+"4:pathl";for(auto part:file.lexically_relative(source))info+=enc(utf(part.wstring()));info+="ee";
            }else info+="6:length"+num(len);
            while(len){
                size_t n=std::min<size_t>(block-used,len);if(!f.read(buffer.data()+used,n))return -4;used+=n;len-=n;
                if(used==block){pieces+=digest(buffer);used=0;}
                if(pieces.size()>30000000)return -2;
            }
        }
        if(used)pieces+=digest(buffer.substr(0,used));if(type==1)info+="e";
        info+="4:name"+enc(utf(source.filename().wstring()))+"12:piece length"+num(block)+"6:pieces"+enc(pieces)+"e";
        S data="d8:announce"+enc(trackers.front())+"13:announce-listl";
        for(auto& t:trackers)data+="l"+enc(t)+"e";
        data+="e7:comment"+enc(utf(note))+"10:created by"+enc(utf(author))+"13:creation date"+num(time(nullptr))+"4:info"+info+"e";
        std::ofstream out(target,std::ios::binary);out.write(data.data(),data.size());out.close();return out?0:-3;
    }catch(...){return -2;}
}
bool verify(const wchar_t* torrent,const wchar_t* directory,const wchar_t* file,int& percent,long long& total,Bytes& content,Callback cb){
    percent=0;total=0;content.clear();
    try{
        Torrent t(torrent);size_t block=t.info.每块长度,used=0,i=0;S data(block,0);bool good=true;
        auto done=[&](){
            bool match=good&&digest(data.substr(0,used))==t.pieces.substr(i*20,20);
            content.push_back(match);if(match)total+=used;
            ++i;used=0;good=true;if(cb)cb(int(100*i/t.info.块数));
        };
        for(auto& [name,length]:t.files){
            fs::path path=fs::path(directory)/(*file&&t.files.size()==1?fs::path(file):name);
            std::ifstream in(path,std::ios::binary);auto len=length;
            while(len){
                size_t n=std::min<size_t>(block-used,len);
                if(!in.read(data.data()+used,n))good=false;used+=n;len-=n;if(used==block)done();
            }
        }
        if(used)done();percent=t.info.文件总长度?int(total*100/t.info.文件总长度):100;return true;
    }catch(...){return false;}
}
struct Internet{HINTERNET h;~Internet(){if(h)WinHttpCloseHandle(h);}};
static S xml(S value){
    S s;for(auto c:value)if(c=='&')s+="&amp;";else if(c=='<')s+="&lt;";else if(c=='>')s+="&gt;";else s+=c;
    return "<string>"+s+"</string>";
}
static S pair(S name,S value){return "<member><name>"+name+"</name><value>"+xml(value)+"</value></member>";}
static S rpc(S command,std::vector<S> params){
    wchar_t token[1024];auto n=GetEnvironmentVariableW(L"YC_ARIA2_SECRET",token,1024);if(!n||n>=1024)return {};
    S data="<methodCall><methodName>aria2."+command+"</methodName><params><param><value>"+xml("token:"+utf(token))+"</value></param>";
    for(auto& p:params)data+="<param><value>"+p+"</value></param>";data+="</params></methodCall>";
    Internet session{WinHttpOpen(L"YCIDE",WINHTTP_ACCESS_TYPE_NO_PROXY,nullptr,nullptr,0)};
    if(!session.h)return {};WinHttpSetTimeouts(session.h,3000,3000,5000,10000);
    Internet host{WinHttpConnect(session.h,L"127.0.0.1",6800,0)};if(!host.h)return {};
    Internet req{WinHttpOpenRequest(host.h,L"POST",L"/rpc",nullptr,nullptr,nullptr,0)};
    DWORD policy=WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
    if(!req.h||!WinHttpSetOption(req.h,WINHTTP_OPTION_REDIRECT_POLICY,&policy,sizeof policy)||
       !WinHttpSendRequest(req.h,L"Content-Type: text/xml\r\n",-1,data.data(),data.size(),data.size(),0)||!WinHttpReceiveResponse(req.h,nullptr))return {};
    S response;char buf[4096];DWORD size;
    do{
        if(!WinHttpReadData(req.h,buf,sizeof buf,&size)||response.size()>2000000)return {};response.append(buf,size);
    }while(size);
    return response.find("<fault>")!=S::npos||response.find("<methodResponse>")==S::npos?S{}:response;
}
static S value(const S& s,S key={}){
    size_t pos=key.empty()?0:s.find("<name>"+key+"</name>");if(pos==S::npos)return {};
    pos=s.find("<value>",pos);if(pos==S::npos)return {};pos+=7;
    while(pos<s.size()&&isspace((unsigned char)s[pos]))++pos;
    if(s.compare(pos,8,"<string>")==0)pos+=8;
    return s.substr(pos,s.find('<',pos)-pos);
}
static S options(Task& t){
    S s=pair("bt-max-peers",std::to_string(t.maxPeers))+pair("max-download-limit",std::to_string(t.download))+pair("max-upload-limit",std::to_string(t.upload));
    if(!t.trackers.empty())s+=pair("bt-tracker",utf(t.trackers));
    auto& c=t.config;
    if(c.连接超时>0)s+=pair("connect-timeout",std::to_string(c.连接超时));
    if(!c.代理服务器地址.empty()){
        s+=pair("all-proxy","http://"+utf(c.代理服务器地址)+":"+std::to_string(c.代理服务器端口));
        if(!c.用户名.empty())s+=pair("all-proxy-user",utf(c.用户名))+pair("all-proxy-passwd",utf(c.口令));
    }return s;
}
static bool update(Task& t){return t.gid.empty()||!rpc("changeOption",{xml(t.gid),"<struct>"+options(t)+"</struct>"}).empty();}
static thread_local Config current;
bool configure(const Config& cfg){current=cfg;return true;}
bool Task::start(const Request& r){
    try{
        logs=r.logs;
        config=current;
        Torrent checked(r.发布文件名.c_str());
        auto data=read(r.发布文件名);DWORD n=0;DWORD flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;
        if(!CryptBinaryToStringA((BYTE*)data.data(),data.size(),flags,nullptr,&n))return false;
        S b64(n,0);if(!CryptBinaryToStringA((BYTE*)data.data(),data.size(),flags,b64.data(),&n))return false;b64.resize(n);
        if(r.最大连接数>0)maxPeers=r.最大连接数;
        S opts=options(*this)+pair("check-integrity","true")+pair("seed-time","0");
        if(!r.本地文件路径.empty())opts+=pair("dir",utf(r.本地文件路径));
        if(!r.本地文件名.empty())opts+=pair("index-out","1="+utf(r.本地文件名));
        auto id=value(rpc("addTorrent",{"<base64>"+b64+"</base64>","<array><data></data></array>","<struct>"+opts+"</struct>"}));
        if(id.size()!=16||id.find_first_not_of("0123456789abcdefABCDEF")!=S::npos)return false;
        gid=id;nextPoll=0;
        auto notify=logs.server;
        if(notify){
            const auto& list=checked.info.服务器列表;
            for(size_t pos=0;pos<list.size()&&gid==id;){
                auto end=list.find(L'\n',pos);
                Text url=list.substr(pos,end-pos);
                URL_COMPONENTS u{};u.dwStructSize=sizeof(u);u.dwHostNameLength=DWORD(-1);
                if(WinHttpCrackUrl(url.c_str(),0,0,&u))notify(number(),Text(u.lpszHostName,u.dwHostNameLength),u.nPort);
                if(end==Text::npos)break;
                pos=end+1;
            }
        }
        return true;
    }catch(...){if(logs.stop)logs.stop(0,-1);return false;}
}
bool Task::action(int k){if(gid.empty()||rpc(k==3?"pause":"remove",{xml(gid)}).empty())return false;if(k==5)finish(0);return true;}
bool Task::resume(const Bytes& b){
    S id=b.empty()?gid:S(b.begin(),b.end());if(id.size()!=16||id.find_first_not_of("0123456789abcdefABCDEF")!=S::npos)return false;
    if(rpc("unpause",{xml(id)}).empty())return false;gid=id;return true;
}
bool Task::connections(int delta,const wchar_t* address,int port){
    if(*address||port>0)return false;
    maxPeers=std::clamp(maxPeers+delta,1,1000);return update(*this);
}
void Task::finish(int reason){
    auto notify=logs.stop;int id=number();gid.clear();logs={};
    if(notify)notify(id,reason);
}
int Task::speed(bool up){
    if(gid.empty())return 0;
    auto notify=logs.peer;
    if(notify&&GetTickCount64()>=nextPoll){
        nextPoll=GetTickCount64()+1000;
        auto currentId=gid;
        auto peers=rpc("getPeers",{xml(gid)});
        int index=0;
        for(size_t pos=0;gid==currentId;){
            pos=peers.find("<struct>",pos);if(pos==S::npos)break;
            auto end=peers.find("</struct>",pos);if(end==S::npos)break;
            auto peer=peers.substr(pos,end-pos);pos=end+9;
            Text address=wide(value(peer,"ip"));++index;
            for(int event:{10,11}){
                int rate=atoi(value(peer,event==10?"downloadSpeed":"uploadSpeed").c_str());
                if(rate>0&&gid==currentId)notify(number(),event,index,rate,address);
            }
        }
    }
    return gid.empty()?0:atoi(value(rpc("tellStatus",{xml(gid)}),up?"uploadSpeed":"downloadSpeed").c_str());
}
bool Task::stopped(){
    if(gid.empty())return true;auto status=value(rpc("tellStatus",{xml(gid)}),"status");
    if(status!="error"&&status!="removed"&&status!="complete")return false;
    finish(status=="error"?-5:0);return true;
}
bool Task::limit(bool up,int n){if(n<0)return false;(up?upload:download)=n;return update(*this);}
bool Task::snapshot(Bytes& b){if(gid.empty())return false;b.assign(gid.begin(),gid.end());return true;}
int Task::number(){return int(strtoull(gid.c_str(),nullptr,16)&0x7fffffff);}
bool Task::tracker(const wchar_t* addr,int port){
    if(!*addr)return false;Text t=addr;
    if(t.find(L"://")==Text::npos)t=L"http://"+t+(port>0?L":"+std::to_wstring(port):L"")+L"/announce";
    if(!trackers.empty())trackers+=L",";trackers+=t;return update(*this);
}
bool proxy(const wchar_t* host,int port){
    if(current.代理服务器地址.empty()||!*host||port<=0||port>65535)return false;
    Text url=current.代理服务器地址+L":"+std::to_wstring(current.代理服务器端口);
    Internet session{WinHttpOpen(L"YCIDE",WINHTTP_ACCESS_TYPE_NAMED_PROXY,url.c_str(),nullptr,0)};
    if(!session.h)return false;WinHttpSetTimeouts(session.h,2000,3000,3000,3000);
    Internet target{WinHttpConnect(session.h,host,port,0)};if(!target.h)return false;
    Internet request{WinHttpOpenRequest(target.h,L"HEAD",L"/",nullptr,nullptr,nullptr,port==443?WINHTTP_FLAG_SECURE:0)};
    if(!request.h||!WinHttpSendRequest(request.h,nullptr,0,nullptr,0,0,0)||!WinHttpReceiveResponse(request.h,nullptr))return false;
    DWORD code=0,n=sizeof code;return WinHttpQueryHeaders(request.h,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,nullptr,&code,&n,nullptr)&&code<500&&code!=407;
}
}
