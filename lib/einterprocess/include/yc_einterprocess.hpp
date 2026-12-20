#pragma once
#include <memory>
#include <string>
#include <vector>
namespace ycipc {
using Bytes=std::vector<unsigned char>;
using Text=std::wstring;
struct State;
struct Channel {
    std::shared_ptr<State> s;
    bool server(Text);
    bool client(Text,Text);
    bool receive(Bytes&);
    bool send(const Bytes&);
    bool create(Text,bool,long long,Text);
    bool open(Text);
    bool map(long long,int);
    bool read(long long,int,Bytes&);
    bool write(long long,const Bytes&);
    bool unmap();
    void close(){s.reset();}
};
int pipe(Text);
int connect(Text,int);
bool listen(int);
bool receive(int,Bytes&);
int send(int,const Bytes&);
void disconnect(int);
void close(int);
}
