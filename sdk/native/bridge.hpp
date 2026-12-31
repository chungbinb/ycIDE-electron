#pragma once
#define NOMINMAX
#include <windows.h>
#include <cstdint>
#include <string>
#include <vector>
#include <type_traits>
#include <utility>
#include <cstring>
#include <memory>

namespace ycbridge {
using Word = uintptr_t;
using Text = std::wstring;
using Bytes = std::vector<unsigned char>;
// Four-byte aligned layout shared with native/ir.ts. Never use a DLL's CRT
// to free a buffer allocated by the generated program.
#pragma pack(push,4)
struct Array { void* data; int size, capacity, borrowed; };
struct Arg { Word raw; int tag; int reserved; };
struct Hooks {
    void* (*alloc)(int);
    void (*release)(void*);
    void (*resize)(Array*,int,int,int);
};
#pragma pack(pop)
static_assert(sizeof(Array)==sizeof(Word)+12 && sizeof(Arg)==sizeof(Word)+8);
struct Box { void (*destroy)(Box*); void* pointer; };
template<class T> void drop(Box* box) { delete static_cast<T*>(box->pointer); }
inline int size(const void* p) { return p ? static_cast<const int*>(p)[-1] : 0; }
inline Text wide(const void* p) {
    int n=size(p);
    if(n<=0) return {};
    auto s=static_cast<const char*>(p);
    Text text(MultiByteToWideChar(CP_UTF8,0,s,n,nullptr,0),0);
    MultiByteToWideChar(CP_UTF8,0,s,n,text.data(),int(text.size()));
    return text;
}
inline Bytes bytes(Word p) {
    auto s=reinterpret_cast<const unsigned char*>(p);
    return s && size(s)>0 ? Bytes(s,s+size(s)) : Bytes{};
}
inline Text fromUtf8(const char* s){
    if(!s||!*s)return {};
    int n=int(strlen(s));Text t(MultiByteToWideChar(CP_UTF8,0,s,n,nullptr,0),0);
    MultiByteToWideChar(CP_UTF8,0,s,n,t.data(),int(t.size()));return t;
}
inline Bytes takeBytes(void* p){
    std::unique_ptr<Bytes> v(static_cast<Bytes*>(p));return v?std::move(*v):Bytes{};
}
struct Frame {
    Arg* args;
    Hooks* hooks;
    Word raw(int i) const {return args[i].raw;}
    bool has(int i) const {return args[i].tag!=0;}
    template<class T> T& object(int i) {
        auto box=reinterpret_cast<Box*>(raw(i));
        if(size(box)!=-1 || box->destroy!=drop<T>) throw "invalid native object";
        return *static_cast<T*>(box->pointer);
    }
    template<class T> Word create() {
        auto b=static_cast<Box*>(hooks->alloc(sizeof(Box)));
        b->pointer=new T(); b->destroy=drop<T>;
        reinterpret_cast<int*>(b)[-1]=-1;
        return Word(b);
    }
    template<class T> T number(Word value) {
        static_assert(sizeof(T)==8);
        if(size((void*)value)!=8)return 0;
        T result; std::memcpy(&result,(void*)value,8);return result;
    }
    template<class T> Word numeric(T v) {
        static_assert(sizeof(T)==8);
        auto p=hooks->alloc(8);std::memcpy(p,&v,8);return Word(p);
    }
    template<class T> Word box(T value) {
        auto b=static_cast<Box*>(hooks->alloc(sizeof(Box)));
        b->pointer=new T(std::move(value)); b->destroy=drop<T>;
        reinterpret_cast<int*>(b)[-1]=-1;
        return Word(b);
    }
    Word text(const Text& t) {
        int n=WideCharToMultiByte(CP_UTF8,0,t.data(),int(t.size()),nullptr,0,nullptr,nullptr);
        auto p=static_cast<char*>(hooks->alloc(n));
        if(n) WideCharToMultiByte(CP_UTF8,0,t.data(),int(t.size()),p,n,nullptr,nullptr);
        return Word(p);
    }
    Word bin(const Bytes& b) {
        auto p=hooks->alloc(int(b.size()));
        if(!b.empty()) std::memcpy(p,b.data(),b.size());
        return Word(p);
    }
    template<class T> Word pack(const T& v) {
        if constexpr(std::is_integral_v<T> || std::is_enum_v<T>) return Word(v);
        else if constexpr(std::is_floating_point_v<T>)return numeric(double(v));
        else if constexpr(std::is_same_v<T,Bytes>) return bin(v);
        else if constexpr(std::is_convertible_v<T,Text>) return text(v);
        else return box(v);
    }
    // Numeric arrays contain int32 cells or native-width pointers to 8-byte
    // numeric payloads, never a contiguous int64/double buffer. Return a copy
    // so callers may safely write back to the same array after reading it.
    template<class T> std::vector<T> numbers(int i) {
        static_assert((std::is_integral_v<T> && sizeof(T)<=8) ||
            std::is_same_v<T,float> || std::is_same_v<T,double>);
        auto a=reinterpret_cast<const Array*>(raw(i));
        if(!a) return {};
        if(a->size<0 || (a->size && !a->data)) throw "invalid numeric array";
        std::vector<T> values;
        values.reserve(a->size);
        for(int j=0;j<a->size;j++){
            if constexpr(std::is_floating_point_v<T>)
                values.push_back(T(number<double>(static_cast<const Word*>(a->data)[j])));
            else if constexpr(sizeof(T)==8)
                values.push_back(number<T>(static_cast<const Word*>(a->data)[j]));
            else values.push_back(T(static_cast<const int*>(a->data)[j]));
        }
        return values;
    }
    template<class V> void array(int i,const V& values) {
        auto a=reinterpret_cast<Array*>(raw(i));
        if(!a) return;
        using T=typename V::value_type;
        constexpr bool scalar=std::is_integral_v<T>;
        if(a->borrowed || a->capacity<0 || values.size()>0xfffffff) throw "array cannot be resized";
        hooks->resize(a,int(values.size()),0,scalar?4:8);
        for(int j=0;j<a->size;j++){
            if constexpr(scalar) static_cast<int*>(a->data)[j]=int(values[j]);
            else static_cast<Word*>(a->data)[j]=pack(values[j]);
        }
    }
    // Keep array()'s legacy integral-container behavior: bundled libraries use
    // vector<long long> for int32 arrays too. Wide numeric arrays opt in here.
    template<class V> void wideArray(int i,const V& values) {
        using T=typename V::value_type;
        static_assert((std::is_integral_v<T> || std::is_floating_point_v<T>) && sizeof(T)==8);
        auto a=reinterpret_cast<Array*>(raw(i));
        if(!a) return;
        if(a->borrowed || a->capacity<0 || values.size()>0xfffffff) throw "array cannot be resized";
        // Width 8 selects managed cells; their physical stride is sizeof(Word).
        hooks->resize(a,int(values.size()),0,8);
        for(int j=0;j<a->size;j++)
            static_cast<Word*>(a->data)[j]=numeric(values[j]);
    }
    template<class T> void wideOut(int i,T value) {
        if(!raw(i))return;
        auto dest=reinterpret_cast<void**>(raw(i));
        auto p=numeric(value);
        hooks->release(*dest);
        *dest=reinterpret_cast<void*>(p);
    }
    template<class T> void out(int i,const T& v) {
        if(!raw(i))return;
        if constexpr(std::is_integral_v<T>) *reinterpret_cast<int*>(raw(i))=int(v);
        else {
            auto dest=reinterpret_cast<void**>(raw(i));
            auto p=pack(v);
            hooks->release(*dest);
            *dest=reinterpret_cast<void*>(p);
        }
    }
    template<class T> T jvalue(int i) {
        switch(args[i].tag){
            case 1:return T(int(raw(i)));
            case 2:return T(bool(raw(i)));
            case 3:return T(wide((void*)raw(i)).c_str());
            case 6:return T(number<long long>(raw(i)));
            case 7:return T(number<double>(raw(i)));
            default:return T();
        }
    }
    template<class T> T any(int i) {
        switch(args[i].tag){
            case 1: return T(int(raw(i)));
            case 2: return T(bool(raw(i)));
            case 3: return T(wide((void*)raw(i)).c_str());
            case 4: if constexpr(std::is_constructible_v<T,Bytes>)return T(bytes(raw(i)));break;
        }
        return T();
    }
};
}
