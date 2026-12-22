#pragma once
#include <string>
#include <memory>
#include <vector>
#include <initializer_list>
namespace ycoa {
using Text=std::wstring;
using Bytes=std::vector<unsigned char>;
// Legacy document fields contain integer font identifiers, shared by the
// renderer and the native adapter for the lifetime of the UI thread.
struct Font {
    int 字体大小=14;
    Text 字体名称=L"微软雅黑";
    bool 加粗=false,倾斜=false,下划线=false,删除线=false;
};
inline std::vector<Font>& fontTable(){static thread_local std::vector<Font> fonts;return fonts;}
inline int fontId(const Font& f){
    auto& all=fontTable();
    for(size_t i=0;i<all.size();++i){
        auto& v=all[i];
        if(v.字体大小==f.字体大小&&v.字体名称==f.字体名称&&v.加粗==f.加粗&&v.倾斜==f.倾斜&&v.下划线==f.下划线&&v.删除线==f.删除线)return int(i)+1;
    }
    if(all.size()>=4096)return 0;
    all.push_back(f);
    return int(all.size());
}
template<class F> inline int externalFontId(const F& f){
    return fontId(Font{f.字体大小,f.字体名称,f.加粗,f.倾斜,f.下划线,f.删除线});
}
inline Font fontById(int id){
    auto& all=fontTable();
    return id>0&&size_t(id)<=all.size()?all[id-1]:Font{};
}
struct Margin {int 左边距=200,上边距=200,右边距=200,下边距=200;};
struct Value {
    Text text;
    Bytes bytes;
    Margin margin;
    double number=0;
    int* out=nullptr;
    Value()=default;
    Value(int n):number(n){}
    Value(double n):number(n){}
    Value(const wchar_t* s):text(s?s:L""){}
    Value(Text s):text(std::move(s)){}
    Value(Bytes b):bytes(std::move(b)){}
    Value(Margin m):margin(m){}
    bool truth()const{return number!=0;}
    int integer()const{return int(number);}
};
inline Value output(int& n){Value v;v.out=&n;return v;}
inline Value output(std::nullptr_t){return {};}
struct State;
struct Document {
    std::shared_ptr<State> p;
    Document();
    bool attached=false;
    Document share(){auto copy=*this;copy.attached=true;return copy;}
    Value run(int,std::initializer_list<Value>);
};
std::vector<Text> fonts();
Document& get(void*);
inline Document& get(Document& doc){return doc;}
}
