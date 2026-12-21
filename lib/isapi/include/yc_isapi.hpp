#pragma once
#include <functional>
#include <string>
#include <vector>
#include <cstdint>
namespace ychttp {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
using Output=std::function<void(const wchar_t*)>;
template<class T> Output out(T& t){return [&](const wchar_t* s){t=s;};}
inline int* out(int& i){return &i;}
inline long long* out(long long& i){return &i;}
inline std::nullptr_t out(std::nullptr_t){return nullptr;}
struct Request {
    void* ctx=nullptr;
    unsigned offset=0;
    Text before,after,session,extra;
    bool version(intptr_t,const wchar_t*);
    void init(intptr_t);
    bool writeText(const wchar_t*);
    bool write(const Bytes&);
    Text variable(int);
    Text field(int);
    Bytes read(int);
    Text readText();
    Text decode(const wchar_t*,int);
    Text encode(const wchar_t*,int);
    Text key(const wchar_t*,const wchar_t*,int);
    bool marks(const wchar_t*,const wchar_t*);
    bool getMarks(Output,Output);
    template<class T,class... Args> bool replace(T& v,Args... args){
        std::vector<Text> pairs{Text((const wchar_t*)args)...};
        if(pairs.empty()||pairs.size()%2||before.empty()||after.empty())return false;
        Text s=(const wchar_t*)v;
        for(size_t i=0;i<pairs.size();i+=2){
            auto k=before+pairs[i]+after;auto at=s.find(k);
            if(at!=s.npos)s.replace(at,k.size(),pairs[i+1]);
        }
        v=s.c_str();return true;
    }
    template<class... Args> bool cookie(const wchar_t* name,const wchar_t* path,const wchar_t* domain,bool secure,double date,int sep,Args... args){
        std::vector<Text> pairs{Text((const wchar_t*)args)...};
        if(pairs.empty()||pairs.size()%2)return false;
        Text s;
        for(size_t i=0;i<pairs.size();i+=2){
            if(i)s+=wchar_t(sep);
            s+=encode(pairs[i].c_str(),43)+L"="+encode(pairs[i+1].c_str(),43);
        }
        return setCookie(name,s,path,domain,secure,date);
    }
    bool setCookie(Text,Text,Text,Text,bool,double);
    Text cookieValue(const wchar_t*);
    bool start(int);
    void end();
    void reg(const wchar_t*,const wchar_t*);
    bool has(const wchar_t*);
    bool erase(const wchar_t*);
    Text value(const wchar_t*);
    Text interval(int);
    bool redirect(const wchar_t*);
    bool support(int,intptr_t,int,int);
    bool headers(const wchar_t*,const wchar_t*,bool);
};
struct Filter {
    void* ctx=nullptr;
    int event=0;
    void* data=nullptr;
    bool version(intptr_t,int,const wchar_t*);
    void init(intptr_t,int,intptr_t);
    bool secure();
    Text variable(const wchar_t*);
    bool add(const wchar_t*,const wchar_t*);
    bool headers(const wchar_t*);
    bool write(const Bytes&);
    intptr_t allocate(int);
    bool support(int,intptr_t,intptr_t,intptr_t);
    bool raw(long long*,int*,int*);
    int status(int);
    Text header(const wchar_t*);
    bool set(const wchar_t*,const wchar_t*,bool);
    bool auth(Output,Output);
    bool authSet(const wchar_t*,const wchar_t*);
    Text mapping(const wchar_t*,const wchar_t*);
    bool log(Output,Output,Output,Output,Output,Output,int*,int*,int*,int*,int*);
    bool logSet(const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,int,int,int,int,int);
    bool denied(Output,Output,int*);
};
}
