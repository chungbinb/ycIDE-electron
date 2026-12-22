#pragma once
#include <memory>
#include <functional>
#include <string>
#include <vector>
namespace ycvideo {
using Bytes=std::vector<unsigned char>;
using PictureEvent=std::function<void(const Bytes&,int,int)>;
using FrameEvent=void(*)(const Bytes&);
struct Scanner {
    int source=1,pixel=-1,dx=0,dy=0;
    double left=0,top=0,right=0,bottom=0;
    int count() const;
    std::wstring name() const;
    std::wstring id;
    mutable std::wstring lastError;
    Bytes picture;
    bool init();
    int select(bool,int);
    bool acquire(bool,PictureEvent);
    bool save(const wchar_t*) const;
};
Scanner& scanner(const wchar_t*);
inline Scanner& scanner(Scanner& s) { return s; }
Bytes convert(const Bytes&,bool);
class Video {
    struct State;
    std::shared_ptr<State> state;
    bool open();
public:
    int source=1;
    std::wstring lastError;
    static int sources(int desired=0,std::wstring* name=nullptr);
    void selectSource(int index);
    bool dialog(int kind);
    bool preview(bool enable,int rate);
    bool overlay(bool enable);
    bool save(const wchar_t* path);
    bool stop();
    bool display(const Bytes&);
    bool record(bool,const wchar_t*,int,bool,bool,bool,int,FrameEvent);
};
inline Video& object(Video& v) { return v; }
Video& object(const wchar_t*);
}
