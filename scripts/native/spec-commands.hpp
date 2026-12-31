#pragma once
#include <sstream>
namespace yc_spec {
using namespace ycbridge;
struct Session {
  Text rules[4]={L"\x60",L"~",L"~",L"%"};
  Text group;
  int passed=0,failed=0;
};
inline Session& current(){
  static thread_local Session s;
  return s;
}
inline long long address(Frame& f,int index){
  if(f.args[index].tag==1)return int(f.raw(index));
  return f.args[index].tag==6?f.number<long long>(f.raw(index)):0;
}
inline void print(const Text& s){
  auto text=wideToUtf8((s+L"\r\n").c_str());
  DWORD n=0;WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),text.data(),DWORD(text.size()),&n,nullptr);
  OutputDebugStringW((s+L"\n").c_str());
}
inline Text render(Frame& f,int tag,Word raw){
  switch(tag){
    case 1:return std::to_wstring(int(raw));
    case 2:return raw?L"真":L"假";
    case 3:return wide((void*)raw);
    case 4:{
      auto data=bytes(raw);
      Text text=L"字节集:"+std::to_wstring(data.size())+L"{";
      for(auto b:data){if(text.back()!=L'{')text+=L",";text+=std::to_wstring(b);}
      return text+L"}";
    }
    case 6:return std::to_wstring(f.number<long long>(raw));
    case 7:{std::wostringstream out;out.precision(15);out<<f.number<double>(raw);return out.str();}
    default:return L"";
  }
}
inline Text format(Frame& f,Session& s){
  std::vector<Text> values;
  for(int i=0;i<f.args[0].reserved;i++){
    int tag=f.args[i].tag;
    if(!tag)continue;
    if(tag<10){values.push_back(render(f,tag,f.raw(i)));continue;}
    auto a=(Array*)f.raw(i);tag-=10;
    Text full=L"数组:"+std::to_wstring(a->size)+L"{";
    for(int j=0;j<a->size;j++){
      auto text=render(f,tag,tag<=2?Word(((int*)a->data)[j]):((Word*)a->data)[j]);
      if(i)values.push_back(text);
      else{if(j)full+=L",";full+=tag==3?L"“"+text+L"”":text;}
    }
    if(!i)return full+L"}";
  }
  if(values.empty())return L"";
  if(f.args[0].tag!=3)return values.front();
  auto& fmt=values.front();Text out;size_t next=1;bool open=true;
  auto match=[&](size_t i,int k){return !s.rules[k].empty()&&fmt[i]==s.rules[k][0];};
  for(size_t i=0;i<fmt.size();i++){
    if(match(i,0))out+=L'"';
    else if(match(i,1)&&(!match(i,2)||open)){out+=L"“";open=false;}
    else if(match(i,2)){out+=L"”";open=true;}
    else if(match(i,3)&&i+1<fmt.size()){
      wchar_t mode=fmt[++i];
      if(mode==L'n'||mode==L'N')out+=mode==L'n'?L"\r\n":L"\r\n\r\n";
      else if(match(i,3))out+=mode;
      else if(next<values.size()&&wcschr(L"stdT",mode)){
        auto& value=values[next++];
        if(mode==L'T')out+=L"“"+value+L"”";
        else if(mode==L't')out+=L"\""+value+L"\"";
        else out+=value;
      }else out+=fmt.substr(i-1,2);
    }else out+=fmt[i];
  }
  return out;
}
inline Word execute(Frame& f,int op){
  auto& s=current();
  int count=op==10964?0:f.args[0].reserved;
  auto text=[&](int i){return render(f,f.args[i].tag,f.raw(i));};
  switch(op){
    case 10960:return f.text(format(f,s));
    case 10961:case 10962:
      for(int i=0;i<4;++i)if(f.has(i)){
        if(op==10961)s.rules[i]=text(i);
        else f.out(i,s.rules[i]);
      }
      return 1;
    case 10963:s.group=text(0);s.passed=s.failed=0;return 0;
    case 10964:print(s.group+L" passed="+std::to_wstring(s.passed)+L" failed="+std::to_wstring(s.failed));return s.failed;
    case 10965:if(f.raw(1)){s.passed++;return 1;}s.failed++;print(L"FAIL "+text(0));return 0;
    case 10966:print(text(0));return 0;
    case 10967:if(!f.raw(0))OutputDebugStringW(L"验证失败\n");return !!f.raw(0);
    case 10970:{
      auto p=ycAllocMemory(int(f.raw(0)), count>1 && f.args[1].tag==1 ? int(f.raw(1)) : 0);
      return sizeof(Word)==8 ? f.numeric(p) : Word(p);
    }
    case 10971:return ycFreeMemory(address(f,0));
    case 10972:{
      int limit=count>2 && f.args[2].tag ? int(f.raw(2)) : -1;
      auto dest=address(f,1);
      switch(f.args[0].tag){
        case 1:case 2:return ycWriteMemory(&f.args[0].raw,4,dest,limit);
        case 3:case 4:case 6:case 7:
          return ycWriteMemory((void*)f.raw(0),size((void*)f.raw(0)),dest,limit);
        default:return 0;
      }
    }
    case 10973:{
      auto p=address(f,0);
      int n=int(f.raw(1));
      std::lock_guard<std::mutex> guard(yc_mem::lock);
      if(n<=0||static_cast<long long>(intptr_t(p))!=p||!yc_mem::accessible(uintptr_t(p),n,false))
        return Word(f.hooks->alloc(0));
      auto copy=f.hooks->alloc(n);
      memcpy(copy,(void*)intptr_t(p),n);
      return Word(copy);
    }
    case 10974:{
      if(f.raw(0)!=1006||f.raw(1)!=1||f.args[2].tag!=23)return 0;
      auto slot=(Word*)f.raw(2);
      wchar_t path[32768]{};DWORD n=GetModuleFileNameW(nullptr,path,32768);
      if(!n||n>=32768)return 0;
      auto old=*slot;*slot=f.text(Text(path,n).substr(0,Text(path,n).find_last_of(L"\\") ));
      f.hooks->release((void*)old);return 1;
    }
  }
  return 0;
}
}
