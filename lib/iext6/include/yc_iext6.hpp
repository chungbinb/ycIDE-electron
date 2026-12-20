#pragma once
namespace ycbar {
struct Bar {
    int v[10]={3,0,0,10,1,0,100,0,1,1};
    void* window=nullptr;
    int get(int i)const{return v[i];}
    void set(int,int);
};
Bar& get(void*);
}
