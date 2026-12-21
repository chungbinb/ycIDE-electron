#pragma once
#include <vector>
#include <string>
#include <type_traits>
namespace ycmy{
using Text=std::wstring;using Bytes=std::vector<unsigned char>;
struct Field{int 类型=1;Text 字段名;int 字段类型=3;bool 列内容为空=false;Text 列数据默认值;bool 自增量标记=false;int 附加类型信息=0;Text 附加内容,主键,索引;};
struct Alter{Text 字段名,字段信息,索引名,主键名;};
struct Key{
    Text text;int i=-1;
    template<class T>Key(const T& x){if constexpr(std::is_convertible_v<T,const wchar_t*>)text=(const wchar_t*)x;else i=int(x);}
};
struct Cell{bool empty=true;Text text;Bytes bytes;};
Text name(const wchar_t*);Text where(const wchar_t*);
int connect(const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,int);
bool close(int);bool query(int,Text);inline bool query(int n,const wchar_t* t){return query(n,Text(t));}
int result(int);void freeResult(int);long long count(int);bool move(int,long long,int);int columns(int);
Cell cell(int,Key);bool index(int,const wchar_t*,int&);int width(int,int);int type(int,Key);
template<class T>bool read(int id,Key key,T& out){
    auto c=cell(id,key);if(c.empty)return false;
    if constexpr(std::is_same_v<T,Bytes>)out=c.bytes;
    else if constexpr(std::is_integral_v<T>)out=T(wcstoll(c.text.c_str(),nullptr,10));
    else if constexpr(std::is_assignable_v<T&,const wchar_t*>)out=c.text.c_str();
    else out=T(wcstod(c.text.c_str(),nullptr));return true;
}
Text field(int,int);Text details(int,int);
template<class T>bool column(int h,int i,T& out){if(i<0||i>=columns(h))return false;out=field(h,i).c_str();return true;}
template<class T>bool info(int h,int i,T& out){auto s=details(h,i);out=s.c_str();return !s.empty();}
bool exists(int,const wchar_t*,const wchar_t*);
bool create(int,const wchar_t*,const std::vector<Field>&);
bool alter(int,const wchar_t*,const Alter&,const Field&,int);
bool user(int,int,const wchar_t*,const wchar_t*,const wchar_t* =L"",const wchar_t* =L"",const wchar_t* =L"",int=0);
bool blob(int,const wchar_t*,const wchar_t*,const wchar_t*,const Bytes&);
inline bool null(int n,Key k){return cell(n,k).empty;}
long long affected(int);
int selectRows(int,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*);
Text date(double,int);
template<class T>Text literal(const T& v,int kind){
    if constexpr(std::is_integral_v<T>)return v?L"1":L"0";
    else if constexpr(std::is_convertible_v<T,const wchar_t*>)return (const wchar_t*)v;
    else return date(double(v),kind);
}
}
