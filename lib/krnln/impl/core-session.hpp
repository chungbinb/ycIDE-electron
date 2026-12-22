#pragma once
// Keep one SDK session per application. Wire format is little endian;
// the only payloads are scalar values and length-prefixed character/byte data.
#include <windows.h>
#include <mutex>
#include <algorithm>
#include <string>
#include <vector>
#include <stdexcept>
#include <cstring>
namespace yc_core {
using Bytes = std::vector<unsigned char>;
struct Value {
  unsigned type=0;
  Bytes data;
  Value()=default;
  Value(int n):type(0x80000301),data(4){memcpy(data.data(),&n,4);}
  Value(long long n):Value(int(n)){}
  Value(bool n):Value(int(n)){type=0x80000002;}
  Value(double n):type(0x80000601),data(8){memcpy(data.data(),&n,8);}
  Value(const Bytes& b):type(0x80000005),data(b){}
  Value(const wchar_t* text):type(0x80000004){
    if(!text||!*text)return;
    int n=WideCharToMultiByte(936,0,text,-1,nullptr,0,nullptr,nullptr);
    data.resize(n);
    if(n){WideCharToMultiByte(936,0,text,-1,(char*)data.data(),n,nullptr,nullptr);data.pop_back();}
  }
  template<class T> static Value fields(const std::vector<T>& list){
    if(list.empty()||list.size()>1024)return {};
    Value result;
    result.type=65570;
    auto put=[&](unsigned n){
      auto p=(unsigned char*)&n;
      result.data.insert(result.data.end(),p,p+4);
    };
    put(list.size());
    for(auto& field:list){
      auto name=Value(field.名称.c_str()).data;
      if(name.empty()||name.size()>16)return {};
      put(field.类型);put(field.最大文本长度);put(name.size());
      result.data.insert(result.data.end(),name.begin(),name.end());
    }
    return result;
  }
  int integer()const{int n=0;if(data.size()>=4)memcpy(&n,data.data(),4);return n;}
  double date()const{double d=0;if(data.size()==8)memcpy(&d,data.data(),8);return d;}
  std::vector<std::wstring> texts()const{
    if(type!=0x20000004||data.size()<4)throw std::runtime_error("invalid SDK array");
    size_t pos=4;
    int count=integer();
    if(count<0||count>65535)throw std::runtime_error("invalid SDK count");
    std::vector<std::wstring> result;
    for(int i=0;i<count;i++){
      if(data.size()-pos<4)throw std::runtime_error("truncated SDK array");
      unsigned n;memcpy(&n,data.data()+pos,4);pos+=4;
      if(n>data.size()-pos)throw std::runtime_error("truncated SDK text");
      Value value;value.type=0x80000004;
      value.data.assign(data.begin()+pos,data.begin()+pos+n);pos+=n;
      result.push_back(value.text());
    }
    return result;
  }
  std::wstring text()const{
    if(type==0x80000601||type==0x80000003)return std::to_wstring(date());
    if(type==0x80000005)return L"{"+std::to_wstring(data.size())+L"}";
    if(type==0x80000002)return integer()?L"真":L"假";
    if(type!=0x80000004)return type?std::to_wstring(integer()):L"";
    int n=MultiByteToWideChar(936,0,(const char*)data.data(),int(data.size()),nullptr,0);
    std::wstring s(n,0);
    if(n)MultiByteToWideChar(936,0,(const char*)data.data(),int(data.size()),s.data(),n);
    return s;
  }
};
struct Handle {
  HANDLE h=nullptr;
  Handle()=default;
  Handle(const Handle&)=delete;
  void reset(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);h=nullptr;}
  ~Handle(){reset();}
};
class Session {
  std::mutex lock;
  Handle input,output,process;
  [[noreturn]] void fail(){
    input.reset();output.reset();process.reset();
    fputs("ycIDE: database runtime unavailable. Check yc-core-host.exe and YCIDE_KRNLN_FNE (krnln.fne 5.7#64).\n",stderr);
    throw std::runtime_error("krnln host unavailable");
  }
  void start(){
    wchar_t exe[32768];auto len=GetModuleFileNameW(nullptr,exe,32768);
    if(!len||len==32768)fail();
    auto path=std::wstring(exe);
    path.resize(path.rfind(L'\\')+1);path+=L"yc-core-host.exe";
    SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
    Handle in,out,err;
    if(!CreatePipe(&in.h,&input.h,&sa,0)||!CreatePipe(&output.h,&out.h,&sa,0)||
       !SetHandleInformation(input.h,HANDLE_FLAG_INHERIT,0)||!SetHandleInformation(output.h,HANDLE_FLAG_INHERIT,0))fail();
    if(!DuplicateHandle(GetCurrentProcess(),GetStdHandle(STD_ERROR_HANDLE),GetCurrentProcess(),&err.h,0,TRUE,DUPLICATE_SAME_ACCESS))
      err.h=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_WRITE|FILE_SHARE_READ,&sa,OPEN_EXISTING,0,nullptr);
    STARTUPINFOEXW si{};si.StartupInfo.cb=sizeof(si);
    si.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput=in.h;si.StartupInfo.hStdOutput=out.h;si.StartupInfo.hStdError=err.h;
    SIZE_T n=0;
    InitializeProcThreadAttributeList(nullptr,1,0,&n);
    Bytes storage(n);
    si.lpAttributeList=(LPPROC_THREAD_ATTRIBUTE_LIST)storage.data();
    if(!InitializeProcThreadAttributeList(si.lpAttributeList,1,0,&n))fail();
    HANDLE list[]={in.h,out.h,err.h};PROCESS_INFORMATION child{};
    bool ok=UpdateProcThreadAttribute(si.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,list,sizeof(list),nullptr,nullptr) &&
      CreateProcessW(path.c_str(),nullptr,nullptr,nullptr,TRUE,CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,nullptr,nullptr,&si.StartupInfo,&child);
    DeleteProcThreadAttributeList(si.lpAttributeList);
    if(!ok)fail();
    CloseHandle(child.hThread);process.h=child.hProcess;
  }
  void send(const void* p,size_t len){
    DWORD n;
    if(len && (len>67108864||!WriteFile(input.h,p,DWORD(len),&n,nullptr)||n!=len))fail();
  }
  void receive(void* p,DWORD len){
    DWORD got=0;
    while(len){
      if(!ReadFile(output.h,p,len,&got,nullptr)||!got)fail();
      p=(char*)p+got;len-=got;
    }
  }
public:
  ~Session(){input.reset();if(process.h)WaitForSingleObject(process.h,2000);}
  Value run(unsigned op,const std::vector<Value>& args){
    std::lock_guard<std::mutex> guard(lock);
    if(!process.h)start();
    if(args.size()>256)fail();
    unsigned count=unsigned(args.size());
    send(&op,4);send(&count,4);
    for(auto& a:args){
      unsigned n=unsigned(a.data.size());
      send(&a.type,4);send(&n,4);send(a.data.data(),a.data.size());
    }
    Value result;unsigned n;
    receive(&result.type,4);receive(&n,4);
    if(n>67108864)fail();
    result.data.resize(n);receive(result.data.data(),n);
    return result;
  }
};
inline Value call(unsigned op,const std::vector<Value>& args){
  static Session session;
  return session.run(op,args);
}

// Expressions run in the caller's frame, never as pointers passed to the x86 host.
struct Scan {
  int op,original=call(403,{}).integer(),selected=0,count=0;
  double result=0;
  bool ascending=true;
  Value path;
  std::vector<Value> fields;
  std::vector<std::pair<double,int>> order;
  explicit Scan(int id):op(id){}
  bool begin(){
    if(!call(348,{}).integer())return false;
    if(op!=399)call(400,{});
    return !call(409,{}).integer();
  }
  void accept(double value){
    int row=call(403,{}).integer();
    if(op==376)result++;
    else if(op==379||op==378)order.emplace_back(value,row);
    else if(op==399)selected=row;
    else if(op<=371)result+=value;
    else if(!count||(op%2==0?value>result:value<result)){result=value;selected=row;}
    count++;
  }
  bool next(){
    if(op==399&&selected)return false;
    return call(402,{1}).integer()&&!call(409,{}).integer();
  }
  bool copy(){
    std::stable_sort(order.begin(),order.end(),[&](auto a,auto b){return ascending?a.first<b.first:a.first>b.first;});
    auto source=call(343,{});
    std::vector<Value> schema{path};
    schema.insert(schema.end(),fields.begin(),fields.end());
    if(fields.empty())schema.emplace_back();
    if(!call(377,schema).integer())return false;
    Value dest(L"yc_sort_output");
    if(!call(340,{path,dest,{},{},{},{},{}}).integer())return false;
    int width=call(350,{}).integer();
    bool ok=width>0&&(fields.empty()||fields.size()==size_t(width));
    for(auto row:order){
      if(!ok)break;
      if(!call(342,{source}).integer()||!call(404,{row.second}).integer()){ok=false;break;}
      std::vector<Value> data;
      for(int i=0;i<width;i++)data.push_back(call(392,{fields.empty()?Value(i+1):fields.at(i)}));
      if(!call(342,{dest}).integer()||!call(383,data).integer()){ok=false;break;}
    }
    call(344,{dest});
    return call(342,{source}).integer()&&ok;
  }
  double finish(){
    if(op==379||op==378)result=copy();
    if(op==399)result=selected!=0;
    call(404,{selected?selected:original});
    return op==370&&count?result/count:result;
  }
};
inline double numeric(const wchar_t* s){return s?wcstod(s,nullptr):0;}
inline double numeric(const std::wstring& s){return numeric(s.c_str());}
inline double numeric(double d){return d;}

}
