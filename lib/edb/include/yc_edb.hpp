#pragma once
#include <memory>
#include <string>
#include <vector>
namespace ycdb {
using Bytes=std::vector<unsigned char>;
struct Dispatch;
struct Field {
    std::wstring name;
    int index=-1;
    Field(int i):index(i){}
    Field(const wchar_t* s):name(s?s:L""){}
    template<class T> Field(const T& x) {
        if constexpr(std::is_convertible_v<T,const wchar_t*>) name=(const wchar_t*)x;
        else index=int(x);
    }
};
struct Connection {
    std::shared_ptr<Dispatch> db;
    bool disk=false;
    Connection();
    std::wstring property(const wchar_t*) const;
    std::wstring lastError() const;
    bool connect(const wchar_t*);
    bool access(const wchar_t*,const wchar_t*);
    bool sql(const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*);
    bool close();
    bool execute(const wchar_t*,int);
    bool set(const wchar_t*,int);
    int get(const wchar_t*) const;
    int begin();
    bool transaction(bool);
    bool persistent();
};
struct Records {
    Connection connection;
    std::shared_ptr<Dispatch> rows;
    std::wstring condition;
    std::wstring tag;
    int direction=1;
    int count() const;
    int fieldCount() const;
    int status(const wchar_t* key,int fallback) const;
    bool bind(Connection c);
    bool open(const wchar_t*,int,int=3);
    bool filtered(const wchar_t*,const wchar_t*,bool);
    void close();
    bool action(const wchar_t*);
    bool erase(int);
    bool write(Field,const wchar_t*);
    bool write(Field,double);
    bool write(Field,int);
    bool write(Field,long long);
    bool write(Field,bool);
    bool write(Field,const Bytes&);
    bool date(Field,double,int);
    bool read(Field,double&) const;
    bool read(Field,float&) const;
    bool read(Field,int&) const;
    bool read(Field,long long&) const;
    bool read(Field,bool&) const;
    bool read(Field,Bytes&) const;
    bool read(Field,std::wstring&) const;
    bool save(const wchar_t*,bool);
    bool move(const wchar_t*);
    bool go(int);
    std::wstring name(int) const;
    int info(Field,const wchar_t*) const;
    bool empty(Field) const;
    bool find(const wchar_t*,int);
    bool next();
    bool filter(const wchar_t*);
};
template<class T> inline T& instance(T& v){return v;}
template<class T> T& instance(const wchar_t* name);
}
