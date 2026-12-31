#pragma once
// WinSock 1.1 API subset, also available through WinSock2.
#include <winsock.h>
#include <functional>
namespace yc_automation {
inline Bytes ioBytes(const Value& value){
  if(value.v.vt==VT_BSTR){
    auto s=value.text();
    int n=WideCharToMultiByte(936,0,s.data(),int(s.size()),nullptr,0,nullptr,nullptr);
    Bytes b(n);
    if(n)WideCharToMultiByte(936,0,s.data(),int(s.size()),(char*)b.data(),n,nullptr,nullptr);
    return b;
  }
  if(value.v.vt&VT_ARRAY)return value.bytes();
  size_t n=value.v.vt==VT_I8||value.v.vt==VT_R8?8:4;
  Bytes b(n);memcpy(b.data(),&value.v.lVal,n);return b;
}
struct Channel {
  struct State {
    SOCKET socket=INVALID_SOCKET;
    std::map<std::wstring,SOCKET> peers;
    std::wstring peer,mark;
    bool cloned=false;
    Bytes incoming;
    bool server=false,udp=false;
    std::function<void()> onData,onEnter,onLeave;
    UINT_PTR timer=0;
    using TimerTable=std::map<UINT_PTR,std::weak_ptr<State>>;
    std::shared_ptr<TimerTable> registered;
    static auto timers(){
      static thread_local auto table=std::make_shared<TimerTable>();
      return table;
    }
    static void CALLBACK notify(HWND,UINT,UINT_PTR id,DWORD){
      auto table=timers();
      auto it=table->find(id);
      if(it!=table->end())if(auto ptr=it->second.lock())ptr->poll();
    }
    static void arm(std::shared_ptr<State> self){
      if(self->timer||(!self->onData&&!self->onEnter&&!self->onLeave))return;
      self->timer=SetTimer(nullptr,0,20,notify);
      if(self->timer){
        self->registered=timers();
        (*self->registered)[self->timer]=self;
      }
    }
    void close(){
      if(timer){KillTimer(nullptr,timer);registered->erase(timer);registered.reset();timer=0;}
      for(auto& item:peers)closesocket(item.second);
      peers.clear();
      if(socket!=INVALID_SOCKET)closesocket(socket);
      socket=INVALID_SOCKET;peer.clear();incoming.clear();
    }
    ~State(){close();}
    bool open(int port,bool datagram,bool listenMode,const std::wstring& address=L""){
      close();
      if(port<0||port>65535)return false;
      WSADATA data{};
      static const int init=WSAStartup(MAKEWORD(2,2),&data);
      if(init)return false;
      udp=datagram;server=listenMode;
      socket=::socket(AF_INET,udp?SOCK_DGRAM:SOCK_STREAM,0);
      if(socket==INVALID_SOCKET)return false;
      sockaddr_in addr{};addr.sin_family=AF_INET;addr.sin_port=htons(u_short(port));
      bool ok=false;
      if(server||udp){
        ok=bind(socket,(sockaddr*)&addr,sizeof(addr))==0;
        if(server&&ok)ok=listen(socket,16)==0;
        if(udp&&ok){BOOL allow=TRUE;setsockopt(socket,SOL_SOCKET,SO_BROADCAST,(char*)&allow,sizeof(allow));}
      }else if(resolve(addr,address))ok=connect(socket,(sockaddr*)&addr,sizeof(addr))==0;
      if(!ok)close();
      return ok;
    }
    static bool resolve(sockaddr_in& addr,const std::wstring& name){
      std::string host(name.begin(),name.end());
      auto entry=gethostbyname(host.c_str());
      if(!entry||entry->h_addrtype!=AF_INET||entry->h_length!=4||!entry->h_addr_list[0])return false;
      memcpy(&addr.sin_addr,entry->h_addr_list[0],4);return true;
    }
    static bool ready(SOCKET fd,bool write,int seconds){
      fd_set set;FD_ZERO(&set);FD_SET(fd,&set);
      timeval delay{seconds,0};
      return select(0,write?nullptr:&set,write?&set:nullptr,nullptr,seconds<0?nullptr:&delay)>0;
    }
    static bool transmit(SOCKET fd,const Bytes& bytes,int wait=-1){
      if(fd==INVALID_SOCKET||bytes.empty())return false;
      size_t offset=0;
      while(offset<bytes.size()){
        if(wait>=0&&!ready(fd,true,wait))return false;
        int n=send(fd,(char*)bytes.data()+offset,int((std::min)(bytes.size()-offset,size_t(16384))),0);
        if(n<=0)return false;
        offset+=n;
      }
      return true;
    }
    static std::wstring key(sockaddr_in addr){
      auto ip=inet_ntoa(addr.sin_addr);
      if(!ip)return {};
      return std::wstring(ip,ip+strlen(ip))+L":"+std::to_wstring(ntohs(addr.sin_port));
    }
    bool polling=false;
    void poll(){
      if(polling||socket==INVALID_SOCKET||!incoming.empty())return;
      struct Reset {bool& flag;~Reset(){flag=false;}} reset{polling};
      polling=true;
      sockaddr_in addr{};int len=sizeof(addr);
      if(server&&ready(socket,false,0)){
        auto fd=accept(socket,(sockaddr*)&addr,&len);
        if(fd!=INVALID_SOCKET){
          if(peers.size()>=256){closesocket(fd);return;}
          peer=key(addr);peers[peer]=fd;
          if(onEnter)onEnter();
        }
      }
      SOCKET fd=socket;
      if(server){
        fd=INVALID_SOCKET;
        for(auto& item:peers)if(ready(item.second,false,0)){peer=item.first;fd=item.second;break;}
      }
      if(fd==INVALID_SOCKET||!ready(fd,false,0))return;
      Bytes b(65536);
      int n=udp?recvfrom(fd,(char*)b.data(),int(b.size()),0,(sockaddr*)&addr,&len):recv(fd,(char*)b.data(),int(b.size()),0);
      if(n<=0){
        if(!udp){
          if(server){peers.erase(peer);closesocket(fd);}else close();
          if(onLeave)onLeave();
        }
        return;
      }
      if(udp)peer=key(addr);
      b.resize(n);incoming.swap(b);
      if(onData)onData();
    }
  };
  std::shared_ptr<State> state=std::make_shared<State>();
  bool bindPort(int port,bool udp){
    bool ok=state->open(port,udp,!udp);
    if(ok)State::arm(state);
    return ok;
  }
  int port()const{
    sockaddr_in addr{};int n=sizeof(addr);
    return getsockname(state->socket,(sockaddr*)&addr,&n)==0?ntohs(addr.sin_port):0;
  }
  Value call(int op,const std::vector<Value>& args){
    auto s=state;
    auto arg=[&](size_t i){return i<args.size()?args[i]:Value{};};
    switch(op){
      case 436:{
        if(s->socket==INVALID_SOCKET&&!bindPort(0,true))return false;
        int port=arg(1).integer();
        if(port<1||port>65535)return false;
        sockaddr_in dest{};dest.sin_family=AF_INET;dest.sin_port=htons(u_short(port));
        if(arg(0).text().empty())dest.sin_addr.s_addr=INADDR_BROADCAST;
        else if(!State::resolve(dest,arg(0).text()))return false;
        auto data=ioBytes(arg(2));
        return data.size()<=65507&&sendto(s->socket,(char*)data.data(),int(data.size()),0,(sockaddr*)&dest,sizeof(dest))==int(data.size());
      }
      case 437:case 441:case 449:{
        s->poll();Bytes b;b.swap(s->incoming);return b;
      }
      case 438:{
        bool ok=s->open(arg(1).integer(),false,false,arg(0).text());
        if(ok)State::arm(s);return ok;
      }
      case 439:s->close();return {};
      case 440:return State::transmit(s->socket,ioBytes(arg(0)));
      case 447:s->poll();return s->peer.c_str();
      case 448:case 452:{
        auto it=s->peers.find(arg(0).text());if(it==s->peers.end())return false;
        if(op==448)return State::transmit(it->second,ioBytes(arg(1)),args.size()>2?arg(2).integer():-1);
        closesocket(it->second);s->peers.erase(it);return {};
      }
    }
    return {};
  }
};
struct Serial {
  struct Handle {
    HANDLE file=INVALID_HANDLE_VALUE;
    HWND owner=nullptr;
    uintptr_t signal=0,data=0;
    int marker=-1;
    DWORD status=0;
    UINT_PTR timer=0;
    unsigned generation=0;
    bool busy=false;
    using Registry=std::map<UINT_PTR,std::weak_ptr<Handle>>;
    std::shared_ptr<Registry> registry;
    static void CALLBACK tick(HWND,UINT,UINT_PTR id,DWORD){
      auto map=timers();
      auto it=map->find(id);
      if(it!=map->end())if(auto self=it->second.lock())self->poll();
    }
    static std::shared_ptr<Registry> timers(){
      static thread_local auto value=std::make_shared<Registry>();
      return value;
    }
    void close(){
      ++generation;
      if(timer){KillTimer(nullptr,timer);registry->erase(timer);timer=0;registry.reset();}
      if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);
      file=INVALID_HANDLE_VALUE;
    }
    bool emit(uintptr_t callback,int code){
      if(owner&&!IsWindow(owner)){close();return false;}
      const unsigned before=generation;
      if(callback)((void(*)(HWND,int))callback)(owner,code);
      return generation==before&&(!owner||IsWindow(owner));
    }
    bool deliver(DWORD errors,DWORD next,const unsigned char* bytes,DWORD count){
      DWORD delta=status^next;status=next;
      if((errors&CE_BREAK)&&!emit(signal,1))return false;
      if((errors&~CE_BREAK)&&!emit(signal,4))return false;
      for(auto flag:{MS_CTS_ON,MS_DSR_ON,MS_RING_ON,MS_RLSD_ON}){
        if(!(delta&flag))continue;
        bool up=(next&flag)!=0;
        if(flag==MS_RING_ON&&!up)continue;
        int code=flag==MS_CTS_ON?(up?2:8):flag==MS_DSR_ON?(up?3:9):flag==MS_RING_ON?5:(up?6:10);
        if(!emit(signal,code))return false;
      }
      for(DWORD i=0;i<count;i++){
        if(bytes[i]==marker&&!emit(signal,7))return false;
        if(!emit(data,bytes[i]))return false;
      }
      return true;
    }
    void poll(){
      if(busy)return;
      if(owner&&!IsWindow(owner)){close();return;}
      busy=true;
      struct Guard {bool& flag; ~Guard(){flag=false;}} guard{busy};
      DWORD errors=0,next=status,n=0;COMSTAT queue{};
      if(!ClearCommError(file,&errors,&queue)){close();emit(signal,4);return;}
      GetCommModemStatus(file,&next);
      unsigned char buf[1024];
      if(queue.cbInQue&&!ReadFile(file,buf,(std::min)(queue.cbInQue,DWORD(sizeof buf)),&n,nullptr)){
        close();emit(signal,4);return;
      }
      deliver(errors,next,buf,n);
    }
    ~Handle(){close();}
  };
  std::shared_ptr<Handle> device=std::make_shared<Handle>();
  std::wstring eventChar;
  int 端口号=1,波特率=9600,数据位数=8,停止位数=1,奇偶校验=0,等待时间=1000;
  int 流控制方案=0,Rts流控制=0,Dtr流控制=0;
  bool configure(DCB& d)const{
    if(流控制方案<0||流控制方案>5||Rts流控制<0||Rts流控制>2||Dtr流控制<0||Dtr流控制>2)return false;
    d.fOutxCtsFlow=流控制方案==1||流控制方案==2;
    d.fOutxDsrFlow=流控制方案==3||流控制方案==4;
    d.fOutX=d.fInX=流控制方案==5;
    d.fRtsControl=Rts流控制?Rts流控制-1:(流控制方案==1||流控制方案==3?RTS_CONTROL_HANDSHAKE:RTS_CONTROL_ENABLE);
    d.fDtrControl=Dtr流控制?Dtr流控制-1:(流控制方案==2||流控制方案==4?DTR_CONTROL_HANDSHAKE:DTR_CONTROL_ENABLE);
    d.BaudRate=波特率;d.ByteSize=BYTE(数据位数);d.StopBits=BYTE(停止位数-1);d.Parity=BYTE(奇偶校验);d.fParity=奇偶校验!=0;
    if(!eventChar.empty())d.EvtChar=char(eventChar.front());
    return true;
  }
  Value call(int op,const std::vector<Value>& args){
    auto& handle=device->file;
    if(op==443){device->close();return {};}
    if(op==442){
      device->close();
      if(端口号<=0||波特率<=0||数据位数<5||数据位数>8||停止位数<1||停止位数>3||奇偶校验<0||奇偶校验>4)return false;
      auto path=L"\\\\.\\COM"+std::to_wstring(端口号);
      handle=CreateFileW(path.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,0,nullptr);
      if(handle==INVALID_HANDLE_VALUE)return false;
      DCB d{};d.DCBlength=sizeof(d);
      if(!GetCommState(handle,&d)){device->close();return false;}
      if(!configure(d)){device->close();return false;}
      COMMTIMEOUTS timeouts{MAXDWORD,0,0,0,DWORD((std::max)(0,等待时间))};
      if(!SetCommState(handle,&d)||!SetCommTimeouts(handle,&timeouts)){device->close();return false;}
      if(device->signal||device->data){
        device->marker=eventChar.empty()?-1:(unsigned char)d.EvtChar;
        device->status=0;GetCommModemStatus(handle,&device->status);
        device->timer=SetTimer(nullptr,0,15,Handle::tick);
        if(!device->timer){device->close();return false;}
        device->registry=Handle::timers();(*device->registry)[device->timer]=device;
      }
      return true;
    }
    if(handle==INVALID_HANDLE_VALUE)return false;
    if(op==444&&!args.empty()){
      auto bytes=ioBytes(args[0]);DWORD count=0;
      return WriteFile(handle,bytes.data(),DWORD(bytes.size()),&count,nullptr)&&count==bytes.size();
    }
    if(op==571&&args.size()>=2){
      static const DWORD flags[][3]={{CLRDTR,CLRRTS,CLRBREAK},{SETDTR,SETRTS,SETBREAK}};
      int a=args[0].integer(),b=args[1].integer();
      return a>=1&&a<=2&&b>=1&&b<=3&&EscapeCommFunction(handle,flags[a-1][b-1]);
    }
    return false;
  }
};
}
