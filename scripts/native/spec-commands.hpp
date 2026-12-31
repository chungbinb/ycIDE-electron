#pragma once
#include <sstream>
namespace yc_spec {
using namespace ycbridge;
struct Buffer {
  int kind=0;
  void* slot=nullptr;
  Bytes data;
  unsigned* owner=nullptr;
  // Text and byte variables have two views of the same live slot. Only
  // the variable view has dataHandle, and only its data view has variableHandle.
  unsigned dataHandle=0;
  unsigned variableHandle=0;
  // References are views of the current value of a registered variable.
  // Integers and booleans live in the slot itself. Managed payloads can be
  // replaced on assignment, so never cache a pointer to their contents.
  const void* payload() const {
    if(!kind)return data.data();
    if(kind==1||kind==2)return slot;
    if(kind==8)return nullptr;
    auto p=*static_cast<void* const*>(slot);
    // An unassigned boxed number represents eight zero bytes.
    static const long long zero=0;
    if(!p&&(kind==6||kind==7))return &zero;
    return p;
  }
  size_t length() const {
    if(!kind)return data.size();
    if(kind==1||kind==2)return sizeof(int);
    if(kind==6||kind==7)return sizeof(long long);
    return size_t(std::max(0,ycbridge::size(payload())));
  }
};
struct Session {
  Text rules[4]={L"`",L"~",L"~",L"%"};
  std::map<unsigned,Buffer> buffers;
  // Leave the word before each id available for a byte array length query.
  // Retired frame ids are never recycled into an unrelated registration.
  unsigned next=8;
  Text group;
  int passed=0,failed=0;
  unsigned allocate(Buffer value){
    if(value.slot&&!value.owner&&!value.dataHandle){
      for(const auto& [key,b]:buffers)
        if(b.slot==value.slot&&b.kind==value.kind&&!b.dataHandle)return key;
    }
    if(next>0x7ffffff8u)throw "spec handle limit";
    auto key=next;next+=8;
    buffers.emplace(key,std::move(value));return key;
  }
  unsigned reference(int kind,void* slot,unsigned* owner,bool variable){
    const bool buffer=kind==3||kind==4;
    if(!slot||(buffer&&!variable&&size(*(void**)slot)<=0))return 0;
    auto key=owner&&*owner?*owner:allocate({kind,slot,{},owner});
    if(owner)*owner=key;
    if(!variable||!buffer)return key;
    auto& view=buffers.at(key);
    if(!view.variableHandle)view.variableHandle=allocate({kind,slot,{},owner,key});
    return view.variableHandle;
  }
  void erase(std::map<unsigned,Buffer>::iterator it){
    if(it->second.variableHandle)buffers.erase(it->second.variableHandle);
    buffers.erase(it);
  }
};
inline Session& current(){
  static thread_local Session s;
  return s;
}
// A spec command can receive an integer or a boxed long integer. Never
// truncate a full-width pointer into an unrelated buffer registration.
inline unsigned handle(Frame& f,int index){
  if(f.args[index].tag==1)return unsigned(f.raw(index));
  if(f.args[index].tag!=6)return 0;
  auto n=f.number<long long>(f.raw(index));
  return n>0&&n<=0x7fffffff?unsigned(n):0;
}
inline Word copyBytes(Frame& f,const Buffer& b,size_t n){
  if(!n||n>b.length())return Word(f.hooks->alloc(0));
  auto p=f.hooks->alloc(int(n));
  std::memcpy(p,b.payload(),n);
  return Word(p);
}
// The two core pointer commands already take long integers. Resolve the
// thread's registered spec ids before applying their ordinary pointer ABI.
// Retired ids have no payload and must not be treated as live addresses.
inline Word read(Frame& f,bool text){
  auto address=f.number<long long>(f.raw(0));
  auto& s=current();
  if(address<4||address>=s.next||(address&3))
    return text?f.text(fromUtf8(krnln_pstr(address))):Word(krnln_p2int(address));
  const unsigned key=unsigned(address);
  if(!text&&(key&7u)==4){
    auto it=s.buffers.find(key+4);
    return it!=s.buffers.end()&&it->second.kind==4?it->second.length():0;
  }
  auto it=s.buffers.find(key);
  if(text){
    if(it==s.buffers.end()||it->second.kind!=3)return Word(f.hooks->alloc(0));
    return copyBytes(f,it->second,it->second.length());
  }
  if(it==s.buffers.end())return 0;
  // Dereferencing the variable yields its data id, never a native pointer.
  if(it->second.dataHandle)return it->second.length()?it->second.dataHandle:0;
  if(it->second.length()<sizeof(int))return 0;
  int value;
  std::memcpy(&value,it->second.payload(),sizeof(value));
  return Word(value);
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
    case 10968:case 10969:{
      auto slot=(void*)f.raw(0);
      int kind=f.args[0].tag-20;
      auto owner=count==2?reinterpret_cast<unsigned*>(f.raw(1)):nullptr;
      return s.reference(kind,slot,owner,op==10968);
    }
    case 10970:{
      if(f.raw(0)>64*1024*1024)return 0;
      return s.allocate({0,nullptr,Bytes(f.raw(0),count>1?uint8_t(f.raw(1)):0)});
    }
    case 10971:{
      auto it=s.buffers.find(handle(f,0));
      // Only allocations made by 10970 belong to the caller. In particular,
      // a static variable has no frame owner but is still a borrowed view.
      if(it==s.buffers.end()||it->second.kind!=0)return 0;
      s.buffers.erase(it);return 1;
    }
    case 10972:{
      auto it=s.buffers.find(handle(f,1));if(it==s.buffers.end())return 0;
      auto& b=it->second;Bytes data;
      if(f.args[0].tag==1){data.resize(4);memcpy(data.data(),&f.args[0].raw,4);}
      else if(f.args[0].tag==3||f.args[0].tag==4)data=bytes(f.raw(0));
      else return 0;
      if(count>2&&f.has(2)&&f.raw(2)<data.size())data.resize(f.raw(2));
      if(b.owner||b.dataHandle||b.kind==2||b.kind>=6)return 0;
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
      auto it=s.buffers.find(handle(f,0));
      if(it==s.buffers.end())return Word(f.hooks->alloc(0));
      return copyBytes(f,it->second,f.raw(1));
    }
    case 10974:{
      auto it=s.buffers.find(handle(f,2));
      if(f.raw(0)!=1006||f.raw(1)!=1||it==s.buffers.end()||it->second.kind!=3||it->second.owner||it->second.dataHandle)return 0;
      auto slot=(Word*)it->second.slot;
      wchar_t path[32768]{};DWORD n=GetModuleFileNameW(nullptr,path,32768);
      if(!n||n>=32768)return 0;
      auto old=*slot;*slot=f.text(Text(path,n).substr(0,Text(path,n).find_last_of(L"\\") ));
      f.hooks->release((void*)old);return 1;
    }
    case 10975:return s.allocate({8,(void*)f.raw(0),{}});
    case 10976:{
      auto owner=reinterpret_cast<unsigned*>(f.raw(0));
      if(!owner||!*owner)return 0;
      auto it=s.buffers.find(*owner);
      if(it!=s.buffers.end()&&it->second.owner==owner)s.erase(it);
      *owner=0;
      return 0;
    }
  }
  return 0;
}
}
