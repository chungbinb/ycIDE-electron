#pragma once
#include <string>
#include <memory>
namespace ycphone {
using Text=std::wstring;
struct State;
struct Events {
    void (*connected)();
    void (*ring)(int);
    void (*caller)(const wchar_t*);
    void (*disconnected)();
    void (*digit)(int);
    void (*collected)(const wchar_t*,int);
    void (*played)(const wchar_t*);
    void (*recorded)();
    void (*held)();
    void (*offering)();
};
struct Phone {
    std::shared_ptr<State> p;
    Phone();
    bool call(const wchar_t*,int);
    int drop();
    bool answer();
    bool play(const wchar_t*,int);
    bool record(const wchar_t*,int,int);
    bool stop();
    bool monitor(bool);
    bool tones(const wchar_t*);
    bool hold(bool);
    bool transfer(const wchar_t*);
    bool gather(int,int,int,int);
    bool init(Events = {});
    bool close();
    bool sound(int,const wchar_t*);
    bool digits(double,int,int,int);
    bool faxInit(int);
    bool faxSend(const wchar_t*,const wchar_t*);
    bool faxReceive(bool);
    bool faxClose();
    bool send(const wchar_t*,int,const wchar_t*,int);
    bool receive(const wchar_t*,const wchar_t*);
    Text error();
    int lines();
    int line();
    bool choose(int);
    Text lineName();
    int lineType();
    void setType(int);
};
Phone& instance(const wchar_t*);
inline Phone& instance(Phone& p){return p;}
}
