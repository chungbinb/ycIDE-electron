#pragma once
#include <sstream>
namespace yc_spec {
using namespace ycbridge;
struct Buffer {
  int kind=0;
  void* slot=nullptr;
  Bytes data;
};
struct Session {
  Text rules[4]={L"`",L"~",L"~",L"%"};
  std::map<unsigned,Buffer> buffers;
  unsigned next=1;
  Text group;
  int passed=0,failed=0;
  Word allocate(Buffer value){
    if(value.slot)for(auto& pair:buffers)if(pair.second.slot==value.slot&&pair.second.kind==value.kind)return pair.first;
    while(!next||buffers.count(next))++next;
    auto key=next++;buffers.emplace(key,std::move(value));return key;
  }
};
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
  static thread_local Session s;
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
    case 10968:case 10969:{
      auto slot=(void*)f.raw(0);
      if(!slot||(op==10969&&size(*(void**)slot)<=0))return 0;
      return s.allocate({f.args[0].tag-20,slot,{}});
    }
    case 10970:{
      if(f.raw(0)>64*1024*1024)return 0;
      return s.allocate({0,nullptr,Bytes(f.raw(0),count>1?uint8_t(f.raw(1)):0)});
    }
    case 10971:return s.buffers.erase(unsigned(f.raw(0)));
    case 10972:{
      auto it=s.buffers.find(unsigned(f.raw(1)));if(it==s.buffers.end())return 0;
      auto& b=it->second;Bytes data;
      if(f.args[0].tag==1){data.resize(4);memcpy(data.data(),&f.args[0].raw,4);}
      else if(f.args[0].tag==3||f.args[0].tag==4)data=bytes(f.raw(0));
      else return 0;
      if(count>2&&f.has(2)&&f.raw(2)<data.size())data.resize(f.raw(2));
      if(b.kind==8)return 0;
      if(b.kind==1){
        if(data.size()>4)return 0;
        if(!data.empty())memcpy(b.slot,data.data(),data.size());
      }else{
        if(b.kind)b.data=bytes(*(Word*)b.slot);
        if(data.size()>b.data.size())return 0;
        std::copy(data.begin(),data.end(),b.data.begin());
        if(b.kind){auto p=(Word*)b.slot;auto prev=*p;*p=f.bin(b.data);f.hooks->release((void*)prev);}
      }
      return 1;
    }
    case 10973:{
      auto it=s.buffers.find(unsigned(f.raw(0)));if(it==s.buffers.end())return 0;
      auto& b=it->second;if(b.kind==1||b.kind==8)return 0;
      if(b.kind)b.data=bytes(*(Word*)b.slot);
      if(f.raw(1)>b.data.size())return 0;
      return f.bin(Bytes(b.data.begin(),b.data.begin()+f.raw(1)));
    }
    case 10974:{
      auto it=s.buffers.find(unsigned(f.raw(2)));
      if(f.raw(0)!=1006||f.raw(1)!=1||it==s.buffers.end()||it->second.kind!=3)return 0;
      auto slot=(Word*)it->second.slot;
      wchar_t path[32768]{};DWORD n=GetModuleFileNameW(nullptr,path,32768);
      if(!n||n>=32768)return 0;
      auto old=*slot;*slot=f.text(Text(path,n).substr(0,Text(path,n).find_last_of(L"\\") ));
      f.hooks->release((void*)old);return 1;
    }
    case 10975:return s.allocate({8,(void*)f.raw(0),{}});
  }
  return 0;
}
}
