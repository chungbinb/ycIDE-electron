#pragma once
#include "bridge.hpp"
#include <cmath>
namespace ycbridge {
// Native double arrays contain managed pointers. The math and graphics
// libraries use the bit representation of a double in each integer slot.
using Slots = std::vector<long long>;
template<class T> std::vector<T> readValues(Frame& f,int index) {
    std::vector<T> result;
    auto a=reinterpret_cast<Array*>(f.raw(index));
    if(!a)return result;
    for(int i=0;i<a->size;++i){
        auto p=static_cast<Word*>(a->data)[i];
        if constexpr(std::is_same_v<T,Text>)result.push_back(wide((void*)p));
        else if(!p)result.emplace_back();
        else {
            auto b=reinterpret_cast<Box*>(p);
            if(size(b)!=-1 || b->destroy!=drop<T>)throw "array element type";
            result.push_back(*static_cast<T*>(b->pointer));
        }
    }
    return result;
}
inline Slots readSlots(Frame& f,int index,bool real) {
    auto a=reinterpret_cast<Array*>(f.raw(index));
    if(!a)return {};
    Slots v(a->size);
    for(int j=0;j<a->size;j++){
        if(real){
            auto x=f.number<double>(static_cast<Word*>(a->data)[j]);
            std::memcpy(&v[j],&x,8);
        } else v[j]=static_cast<int*>(a->data)[j];
    }
    return v;
}
inline void writeDoubles(Frame& f,int index,const Slots& values){
    auto a=reinterpret_cast<Array*>(f.raw(index));
    if(!a)return;
    if(a->size!=int(values.size())){
        if(a->borrowed || a->capacity<0 || values.size()>0xfffffff)throw "cannot resize output";
        f.hooks->resize(a,int(values.size()),0,8);
        for(int j=0;j<a->size;j++) static_cast<Word*>(a->data)[j]=f.numeric(values[j]);
    }else{
        for(int j=0;j<a->size;j++) {
            auto slot=&static_cast<Word*>(a->data)[j];
            if(f.number<long long>(*slot)==values[j])continue;
            auto old=*slot;
            *slot=f.numeric(values[j]);
            f.hooks->release(reinterpret_cast<void*>(old));
        }
    }
}
inline int squareWidth(const Slots& a){
    auto n=int(std::sqrt(double(a.size())));
    if(n*n!=int(a.size()))throw "expected a flattened square matrix";
    return n;
}
}
