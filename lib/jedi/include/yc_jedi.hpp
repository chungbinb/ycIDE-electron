#pragma once
#include <string>
namespace ycjedi{
using Text=std::wstring;
int fontOption(void* window,int key,bool write,int value);
struct Control{
    void* hwnd=nullptr;bool tracking=false;int unit=10,x=0,y=0;
    Text gesture,tips,title=L"每日一贴";
    void start(int,int);void finish();void track(int,int);
    void press(int);
    bool load(const wchar_t*);bool save(const wchar_t*);bool show();
};
Control& get(void*);
Control& get(const wchar_t*);
inline Control& get(Control& c){return c;}
}
