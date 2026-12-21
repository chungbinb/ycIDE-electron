#include "../include/yc_phonecortrol.hpp"
#include <windows.h>
#include <tapi.h>
#include <mmsystem.h>
#include <initguid.h>
#include <sapi.h>
#include <algorithm>
#include <cmath>
#include <map>
#include <vector>
#include <sstream>
#include <iomanip>
#include <cstring>
namespace ycphone {
struct State {
    HLINEAPP app=0;
    HLINE line=0;
    HCALL call=0;
    DWORD count=0,version=0;
    int selected=1,interrupt=-2,kind=1;
    bool watching=false,connected=false;
    Events events{};
    UINT_PTR timer=0,poll=0;
    Text playing;
    Text error,recordPath,alias;
    std::vector<wchar_t> keys;
    std::map<int,Text> sounds;
    HMODULE fax=nullptr;
    HANDLE server=nullptr,port=nullptr;
    bool fail(Text s){error=s;return false;}
    bool check(LONG rc){
        if(rc<0)return fail(L"TAPI "+std::to_wstring(rc));
        error.clear();return true;
    }
    bool active(){return call||fail(L"当前没有通话");}
    bool wave(bool input,UINT& device);
    bool finish();
    void cleanup();
    void releaseFax();
    ~State(){cleanup();releaseFax();}
};
Phone::Phone():p(std::make_shared<State>()){p->alias=L"ycvoice"+std::to_wstring((uintptr_t)p.get());}
static thread_local std::map<UINT_PTR,State*> timers,playingTimers;
Phone& instance(const wchar_t* name){
    (void)timers;(void)playingTimers;
    static thread_local std::map<Text,Phone> all;return all[name];
}
Text Phone::error(){return p->error;}
static void cancel(State& s){
    if(s.timer){KillTimer(nullptr,s.timer);timers.erase(s.timer);s.timer=0;}
}
static void CALLBACK timed(HWND,UINT,UINT_PTR id,DWORD){
    auto it=timers.find(id);if(it==timers.end())return;
    auto& s=*it->second;cancel(s);if(!s.connected&&s.call)lineDrop(s.call,nullptr,0);
}
static void CALLBACK event(DWORD h,DWORD msg,DWORD_PTR instance,DWORD_PTR a,DWORD_PTR b,DWORD_PTR){
    auto s=(State*)instance;if(!s)return;
    auto handlers=s->events;
    if(msg==LINE_LINEDEVSTATE&&a==LINEDEVSTATE_RINGING&&handlers.ring)handlers.ring(int(b)+1);
    if(msg==LINE_CALLINFO&&(a&LINECALLINFOSTATE_CALLERID)&&handlers.caller){
        alignas(LINECALLINFO) unsigned char buf[8192]{};
        auto info=(LINECALLINFO*)buf;info->dwTotalSize=sizeof buf;
        if(!lineGetCallInfoW(h,info)&&info->dwCallerIDSize>=2&&info->dwCallerIDOffset<sizeof buf&&
            info->dwCallerIDSize<=sizeof buf-info->dwCallerIDOffset){
            Text caller((wchar_t*)(buf+info->dwCallerIDOffset),info->dwCallerIDSize/2);
            handlers.caller(caller.c_str());
        }
    }
    if(msg==LINE_GATHERDIGITS&&handlers.collected&&!s->keys.empty()){
        int reason=a==LINEGATHERTERM_BUFFERFULL?1:a==LINEGATHERTERM_TERMDIGIT?2:
            a==LINEGATHERTERM_FIRSTTIMEOUT?3:a==LINEGATHERTERM_INTERTIMEOUT?4:0;
        if(reason)handlers.collected(s->keys.data(),reason);
    }
    if(msg==LINE_CALLSTATE){
        if(a==LINECALLSTATE_OFFERING&&!s->call)s->call=h;
        if(h!=s->call)return;
        if(a==LINECALLSTATE_OFFERING&&handlers.offering)handlers.offering();
        if(a==LINECALLSTATE_ONHOLD&&handlers.held)handlers.held();
        if(a==LINECALLSTATE_CONNECTED){s->connected=true;cancel(*s);if(handlers.connected)handlers.connected();}
        if(a==LINECALLSTATE_DISCONNECTED||a==LINECALLSTATE_IDLE){
            cancel(*s);s->finish();s->connected=false;
            if(a==LINECALLSTATE_DISCONNECTED&&handlers.disconnected)handlers.disconnected();
            if(a==LINECALLSTATE_IDLE){lineDeallocateCall(s->call);s->call=0;}
        }
    }else if(msg==LINE_MONITORDIGITS&&h==s->call){
        if(s->interrupt==-1||int(a)==s->interrupt+'0')s->finish();
        if(s->watching&&handlers.digit)handlers.digit(int(a));
    }
    else if(msg==LINE_REPLY&&LONG(b)<0)s->check(LONG(b));
}
void State::cleanup(){
    cancel(*this);finish();
    if(call){lineDrop(call,nullptr,0);lineDeallocateCall(call);call=0;}
    if(line){lineClose(line);line=0;}
    if(app){lineShutdown(app);app=0;}
    count=0;connected=false;
}
bool Phone::close(){p->cleanup();return true;}
bool Phone::init(Events events){
    close();p->events=events;p->version=0x20000;
    LINEINITIALIZEEXPARAMS init{};init.dwTotalSize=sizeof init;init.dwOptions=LINEINITIALIZEEXOPTION_USEHIDDENWINDOW;
    if(!p->check(lineInitializeExW(&p->app,GetModuleHandleW(nullptr),event,L"ycIDE",&p->count,&p->version,&init)))return false;
    if(!p->count)return p->fail(L"系统没有可用的电话线路");
    return choose(p->selected);
}
int Phone::lines(){return p->count;}
int Phone::line(){return p->selected;}
bool Phone::choose(int n){
    if(n<1||p->call)return p->fail(L"线路号无效或线路正在通话");
    if(!p->app){p->selected=n;return true;}
    if(unsigned(n)>p->count)return p->fail(L"线路号超出范围");
    if(p->line){lineClose(p->line);p->line=0;}
    LINEEXTENSIONID ext{};p->selected=n;
    if(!p->check(lineNegotiateAPIVersion(p->app,n-1,0x10004,0x20000,&p->version,&ext)))return false;
    if(!p->check(lineOpenW(p->app,n-1,&p->line,p->version,0,(DWORD_PTR)p.get(),LINECALLPRIVILEGE_OWNER,LINEMEDIAMODE_INTERACTIVEVOICE,nullptr)))return false;
    return p->check(lineSetStatusMessages(p->line,LINEDEVSTATE_RINGING,0));
}
Text Phone::lineName(){
    if(!p->line)return {};
    std::vector<unsigned char> bytes(16384);auto caps=(LINEDEVCAPS*)bytes.data();caps->dwTotalSize=DWORD(bytes.size());
    if(!p->check(lineGetDevCapsW(p->app,p->selected-1,p->version,0,caps))||caps->dwLineNameOffset>=bytes.size()||
       caps->dwLineNameSize>bytes.size()-caps->dwLineNameOffset||caps->dwLineNameSize<2)return {};
    return Text((wchar_t*)(bytes.data()+caps->dwLineNameOffset),caps->dwLineNameSize/2-1);
}
int Phone::lineType(){return p->kind;}
void Phone::setType(int kind){if(kind>=1&&kind<=3)p->kind=kind;}
bool Phone::call(const wchar_t* number,int seconds){
    if(!p->line||p->call||!*number)return p->fail(L"请先打开空闲线路并指定号码");
    if(!p->check(lineMakeCallW(p->line,&p->call,number,0,nullptr)))return false;
    p->timer=SetTimer(nullptr,0,1000*std::clamp(seconds<=0?60:seconds,1,120),timed);
    if(p->timer)timers[p->timer]=p.get();return true;
}
int Phone::drop(){
    if(!p->active())return -1;
    cancel(*p);auto rc=lineDrop(p->call,nullptr,0);p->check(rc);return rc;
}
bool Phone::answer(){return p->active()&&p->check(lineAnswer(p->call,nullptr,0));}
bool Phone::monitor(bool on){
    if(!p->active()||!p->check(lineMonitorDigits(p->call,on?LINEDIGITMODE_DTMF:0)))return false;
    p->watching=on;return true;
}
bool Phone::tones(const wchar_t* t){
    if(!*t||wcsspn(t,L"0123456789*#ABCDabcd")!=wcslen(t))return p->fail(L"按键序列无效");
    return p->active()&&p->check(lineGenerateDigitsW(p->call,LINEDIGITMODE_DTMF,t,0));
}
bool Phone::hold(bool on){return p->active()&&p->check(on?lineHold(p->call):lineUnhold(p->call));}
bool Phone::transfer(const wchar_t* number){return p->active()&&p->check(lineBlindTransferW(p->call,number,0));}
bool Phone::gather(int n,int key,int a,int b){
    if(n<1||n>4096||a<0||b<0)return p->fail(L"收集参数无效");
    if(!p->active())return false;
    if(!p->keys.empty())lineGatherDigitsW(p->call,0,nullptr,0,nullptr,0,0);
    p->keys.assign(n+1,0);wchar_t stop[]={wchar_t(key),0};
    return p->check(lineGatherDigitsW(p->call,LINEDIGITMODE_DTMF,p->keys.data(),n,stop,a,b));
}
bool State::wave(bool input,UINT& device){
    if(!active())return false;
    alignas(VARSTRING) unsigned char storage[1024]{};auto v=(VARSTRING*)storage;v->dwTotalSize=sizeof storage;
    if(!check(lineGetIDW(line,0,call,LINECALLSELECT_CALL,v,input?L"wave/in":L"wave/out")))return false;
    if(v->dwStringSize<4||v->dwStringOffset>sizeof(storage)-4)return fail(L"线路没有音频设备");
    memcpy(&device,storage+v->dwStringOffset,4);return true;
}
static bool audio(Text s){return mciSendStringW(s.c_str(),nullptr,0,nullptr)==0;}
static void CALLBACK checkPlayback(HWND,UINT,UINT_PTR id,DWORD){
    auto it=playingTimers.find(id);if(it==playingTimers.end())return;
    auto s=it->second;wchar_t mode[32]{};
    if(!mciSendStringW((L"status "+s->alias+L" mode").c_str(),mode,32,nullptr)&&wcscmp(mode,L"playing")==0)return;
    auto file=s->playing;auto callback=s->events.played;
    s->finish();if(callback)callback(file.c_str());
}
bool State::finish(){
    if(poll){KillTimer(nullptr,poll);playingTimers.erase(poll);poll=0;}
    playing.clear();
    if(!mciGetDeviceIDW(alias.c_str()))return true;
    bool ok=audio(L"stop "+alias);
    if(!recordPath.empty())ok=audio(L"save "+alias+L" \""+recordPath+L"\"")&&ok;
    recordPath.clear();interrupt=-2;
    if(call&&!watching)lineMonitorDigits(call,0);
    return audio(L"close "+alias)&&ok;
}
bool Phone::stop(){return p->finish();}
static bool begin(State& s,const wchar_t* file,int interrupt,bool record){
    if(!*file||wcspbrk(file,L"\"\r\n"))return s.fail(L"文件路径无效");
    UINT device=0;if(!s.wave(record,device))return false;s.finish();
    if(!audio(Text(L"open ")+(record?Text(L"new"):L"\""+Text(file)+L"\"")+L" type waveaudio alias "+s.alias))return s.fail(L"无法打开 WAV 设备");
    MCI_WAVE_SET_PARMS params{};params.wInput=params.wOutput=device;
    if(mciSendCommandW(mciGetDeviceIDW(s.alias.c_str()),MCI_SET,MCI_WAIT|(record?MCI_WAVE_INPUT:MCI_WAVE_OUTPUT),(DWORD_PTR)&params)){
        s.finish();return s.fail(L"不能绑定电话音频通道");
    }
    s.interrupt=interrupt;
    if(interrupt!=-2&&!s.check(lineMonitorDigits(s.call,LINEDIGITMODE_DTMF))){s.finish();return false;}
    return true;
}
bool Phone::play(const wchar_t* f,int n){
    if(!begin(*p,f,n,false)||!audio(L"play "+p->alias))return false;
    p->playing=f;p->poll=SetTimer(nullptr,0,50,checkPlayback);
    if(p->poll)playingTimers[p->poll]=p.get();return true;
}
bool Phone::record(const wchar_t* f,int n,int seconds){
    if(seconds<=0||seconds>86400||!begin(*p,f,n,true))return false;
    if(!audio(L"set "+p->alias+L" time format milliseconds format tag pcm channels 1 samplespersec 8000 bitspersample 16 alignment 2 bytespersec 16000"))return false;
    p->recordPath=f;
    bool ok=audio(L"record "+p->alias+L" to "+std::to_wstring(seconds*1000)+L" wait");ok=stop()&&ok;
    if(ok&&p->events.recorded)p->events.recorded();return ok;
}
bool Phone::sound(int key,const wchar_t* f){
    if(key<0||key>19||GetFileAttributesW(f)==INVALID_FILE_ATTRIBUTES)return p->fail(L"提示音文件无效");
    p->sounds[key]=f;return true;
}
#include "digits.inc"
#include "fax.inc"
#include "modem.inc"
}
