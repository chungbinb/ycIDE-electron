#pragma once
#include <memory>
#include <string>
#include <vector>
#include <cstdint>
namespace ychtml {
struct Host;
struct Browser {
    std::shared_ptr<Host> p;
    void init(void*);
    void execute(int);
    void navigate(const wchar_t*,const wchar_t*,const wchar_t*);
    bool post(const wchar_t*,const std::vector<unsigned char>&,const wchar_t*);
    std::wstring status()const;
    int zoom(int value=-1);
    std::wstring type();
    std::wstring location(bool);
    bool busy();
    bool ready();
    bool flag(bool,int=-1);
    intptr_t object(bool);
};
Browser& browser(void*);
inline Browser& browser(Browser& b){return b;}
}
