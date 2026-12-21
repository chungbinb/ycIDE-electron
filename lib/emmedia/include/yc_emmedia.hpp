#pragma once
#include <memory>
#include <string>
#include <vector>
#include <cstdint>
namespace ycaudio {
using Text=std::wstring;
struct State;
inline int* out(int& n){return &n;}
inline int* out(std::nullptr_t){return nullptr;}
struct Media {
    std::shared_ptr<State> p;
    Media();
    int volumeOpen(int);
    bool volumeReady(int);
    bool volumeClose(int);
    bool mute(int=-1);
    int limit(bool);
    bool volume(int&,int&);
    bool setVolume(int,int);
    int device(int);
    Text deviceName(int);
    bool record();
    bool recording();
    bool audio(int);
    bool format(int,int,int);
    bool getFormat(int&,int&,int&);
    bool save(const wchar_t*,bool);
    int position();
    int midiCount();
    Text midiName(int);
    int midi(int,int=0,int=0);
    int instrumentCount(){return 128;}
    Text instrument(int);
    bool waveOpen();
    bool waveReady();
    bool waveClose();
    int capacity(){return 1024;}
    template<class T> bool sample(T& v,int i){int n=0;if(!getSample(n,i))return false;v=n;return true;}
    bool getSample(int&,int);
    bool open(const wchar_t*,bool);
    int command(int,int=0);
    bool track(int&,int&);
    Text alias();
    intptr_t handle();
    bool attach(intptr_t);
    bool play(int,intptr_t);
    bool levels(int,int);
    bool getLevels(int*,int*);
    bool init();
    int formats();
    template<class T> bool info(int i,T& mono,int& rate,int& bits){
        if(i<0||i>=formats())return false;
        mono=(i%2)==0;bits=i%4<2?8:16;rate=sampleRate(i);return true;
    }
    int sampleRate(int);
    bool convert(const wchar_t*,const wchar_t*,int);
    int codecs();
    Text name(int);
    bool codec(const wchar_t*);
};
Media& instance(const wchar_t*);
inline Media& instance(Media& m){return m;}
}
