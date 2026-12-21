#include "../include/yc_emmedia.hpp"
#include <windows.h>
#include <mmsystem.h>
#include <algorithm>
#include <map>
#include <array>
#include <filesystem>
#include <fstream>
#include <atomic>
#include <cstring>
namespace ycaudio {
struct State {
    HMIXER mixer=nullptr;
    MIXERCONTROLW sliders[2]{};
    DWORD channels=0;
    HMIDIOUT midi=nullptr;
    int instruments[16]{};
    Text alias;
    HWND target=nullptr;
    bool opened=false,cd=false,initialized=false,paused=false;
    int levels[2]={100,100};
    int channelsIn=1,rate=44100,bits=16;
    HWAVEIN input=nullptr;
    WAVEHDR buffers[4]{};
    short samples[4][1024]{},latest[1024]{};
    bool available=false;
    ~State();
};
static bool cmd(Text command,Text* result=nullptr){
    wchar_t b[512]{};
    if(mciSendStringW(command.c_str(),b,512,nullptr))return false;
    if(result)*result=b;return true;
}
static void closeWave(State& p){
    if(!p.input)return;
    waveInReset(p.input);
    for(auto& b:p.buffers)if(b.dwFlags&WHDR_PREPARED)waveInUnprepareHeader(p.input,&b,sizeof b);
    waveInClose(p.input);p.input=nullptr;p.available=false;
}
State::~State(){
    closeWave(*this);
    if(midi){midiOutReset(midi);midiOutClose(midi);}
    if(mixer)mixerClose(mixer);
    if(opened)cmd(L"close "+alias);
}
Media::Media():p(std::make_shared<State>()){
    static std::atomic<unsigned> next{0};p->alias=L"ycmedia"+std::to_wstring(++next);
}
Media& instance(const wchar_t* name){static thread_local std::map<Text,Media> objects;return objects[name];}
int Media::volumeOpen(int component){
    volumeClose(2);
    if(mixerOpen(&p->mixer,0,0,0,0)!=MMSYSERR_NOERROR)return 0;
    MIXERLINEW line{sizeof(line)};line.dwComponentType=component;
    auto h=(HMIXEROBJ)p->mixer;
    if(mixerGetLineInfoW(h,&line,MIXER_GETLINEINFOF_COMPONENTTYPE|MIXER_OBJECTF_HMIXER)){volumeClose(2);return 0;}
    p->channels=line.cChannels;
    for(int i=0;i<2;i++){
        MIXERLINECONTROLSW c{sizeof(c)};c.dwLineID=line.dwLineID;c.cControls=1;
        c.dwControlType=i?MIXERCONTROL_CONTROLTYPE_MUTE:MIXERCONTROL_CONTROLTYPE_VOLUME;
        c.cbmxctrl=sizeof(MIXERCONTROLW);c.pamxctrl=&p->sliders[i];
        if(mixerGetLineControlsW(h,&c,MIXER_GETLINECONTROLSF_ONEBYTYPE|MIXER_OBJECTF_HMIXER))p->sliders[i]={};
    }
    return volumeReady(0)?(volumeReady(1)?1:-2):(volumeReady(1)?-1:0);
}
bool Media::volumeReady(int i){
    if(i!=0&&i!=1)return volumeReady(0)&&volumeReady(1);
    return p->mixer&&p->sliders[i].cbStruct;
}
bool Media::volumeClose(int i){
    if(i!=1)p->sliders[0]={};if(i!=0)p->sliders[1]={};
    if(p->mixer&&!volumeReady(0)&&!volumeReady(1)){mixerClose(p->mixer);p->mixer=nullptr;}
    return true;
}
static bool adjust(State& p,int i,bool write,int& left,int& right){
    auto& c=p.sliders[i];if(!c.cbStruct||!p.mixer)return false;
    MIXERCONTROLDETAILS d{sizeof(d)};d.dwControlID=c.dwControlID;
    d.cChannels=c.fdwControl&MIXERCONTROL_CONTROLF_UNIFORM?1:p.channels;
    if(!d.cChannels||d.cChannels>64)return false;
    DWORD values[64]{};d.cbDetails=sizeof(DWORD);d.paDetails=values;
    for(unsigned j=0;j<d.cChannels;j++)values[j]=j?right:left;
    auto h=(HMIXEROBJ)p.mixer;
    if(write)return !mixerSetControlDetails(h,&d,MIXER_OBJECTF_HMIXER|MIXER_SETCONTROLDETAILSF_VALUE);
    if(mixerGetControlDetailsW(h,&d,MIXER_OBJECTF_HMIXER|MIXER_GETCONTROLDETAILSF_VALUE))return false;
    left=values[0];right=values[d.cChannels>1];return true;
}
bool Media::mute(int value){int a=value,b=value;return adjust(*p,1,value>=0,a,b)&&(value>=0||a);}
int Media::limit(bool high){auto& b=p->sliders[0].Bounds;return high?b.dwMaximum:b.dwMinimum;}
bool Media::volume(int& a,int& b){return adjust(*p,0,false,a,b);}
bool Media::setVolume(int a,int b){return adjust(*p,0,true,a,b);}
int Media::device(int i){return p->sliders[!!i].dwControlID;}
Text Media::deviceName(int i){return p->sliders[!!i].szName;}
int Media::midiCount(){return midiOutGetNumDevs();}
Text Media::midiName(int i){MIDIOUTCAPSW c{};return midiOutGetDevCapsW(i,&c,sizeof c)?L"":c.szPname;}
int Media::midi(int op,int n,int ch){
    if(ch<0||ch>=16)return 0;
    auto& h=p->midi;
    if(op==22){midi(24);return n>=0&&n<midiCount()&&!midiOutOpen(&h,n,0,0,CALLBACK_NULL);}
    if(op==23)return h!=nullptr;
    if(op==24){if(h){midiOutReset(h);if(midiOutClose(h))return false;h=nullptr;}return true;}
    if(!h)return 0;
    if(op==26)return p->instruments[ch];
    if(op==25){
        if(n<1||n>128||midiOutShortMsg(h,0xc0|ch|((n-1)<<8)))return false;
        p->instruments[ch]=n;return true;
    }
    return n>=0&&n<=127&&!midiOutShortMsg(h,(op==29?0x90:0x80)|ch|(n<<8)|(100<<16));
}
Text Media::instrument(int i){
    static const wchar_t* names[]={

        L"大钢琴",L"亮音钢琴",L"电钢琴",L"酒吧钢琴",L"电钢琴1",L"电钢琴2",L"羽管键琴",L"击弦古钢琴",
        L"钢片琴",L"钟琴",L"八音盒",L"颤音琴",L"马林巴",L"木琴",L"管钟",L"扬琴",
        L"爵士风琴",L"打击风琴",L"摇滚风琴",L"教堂风琴",L"簧风琴",L"手风琴",L"口琴",L"探戈手风琴",
        L"尼龙吉他",L"钢弦吉他",L"爵士吉他",L"清音吉他",L"闷音吉他",L"过载吉他",L"失真吉他",L"吉他泛音",
        L"原声贝斯",L"指弹贝斯",L"拨片贝斯",L"无品贝斯",L"击弦贝斯1",L"击弦贝斯2",L"合成贝斯1",L"合成贝斯2",
        L"小提琴",L"中提琴",L"大提琴",L"低音提琴",L"弦乐震音",L"弦乐拨奏",L"竖琴",L"定音鼓",
        L"弦乐合奏1",L"弦乐合奏2",L"合成弦乐1",L"合成弦乐2",L"合唱啊声",L"人声哦声",L"合成人声",L"乐队强音",
        L"小号",L"长号",L"大号",L"弱音小号",L"圆号",L"铜管组",L"合成铜管1",L"合成铜管2",
        L"高音萨克斯",L"中音萨克斯",L"次中音萨克斯",L"上低音萨克斯",L"双簧管",L"英国管",L"大管",L"单簧管",
        L"短笛",L"长笛",L"竖笛",L"排箫",L"瓶笛",L"尺八",L"口哨",L"陶笛",
        L"方波",L"锯齿波",L"汽笛",L"合成吹管",L"合成吉他",L"合成人声",L"五度音",L"贝斯主奏",
        L"新世纪音垫",L"暖音垫",L"复音合成",L"合唱音垫",L"弓弦音垫",L"金属音垫",L"光环音垫",L"扫弦音垫",
        L"雨声",L"音轨",L"水晶",L"氛围",L"明亮",L"精灵",L"回声",L"科幻",
        L"西塔琴",L"班卓琴",L"三味线",L"筝",L"卡林巴",L"风笛",L"古提琴",L"唢呐",
        L"铃铛",L"阿哥哥鼓",L"钢鼓",L"木鱼",L"太鼓",L"嗵鼓",L"合成鼓",L"反向镲",
        L"吉他擦弦",L"呼吸",L"海浪",L"鸟鸣",L"电话铃",L"直升机",L"掌声",L"枪声"}
    ;return i>0&&i<=int(std::size(names))?names[i-1]:L"";
}
bool Media::waveOpen(){
    waveClose();WAVEFORMATEX fmt{WAVE_FORMAT_PCM,1,44100,88200,2,16,0};
    if(waveInOpen(&p->input,WAVE_MAPPER,&fmt,0,0,CALLBACK_NULL))return false;
    int i=0;
    for(auto& b:p->buffers){
        b={};b.lpData=(char*)p->samples[i++];b.dwBufferLength=2048;
        if(waveInPrepareHeader(p->input,&b,sizeof b)||waveInAddBuffer(p->input,&b,sizeof b)){waveClose();return false;}
    }
    if(waveInStart(p->input)){waveClose();return false;}return true;
}
bool Media::waveReady(){return p->input!=nullptr;}
bool Media::waveClose(){closeWave(*p);return true;}
bool Media::getSample(int& out,int i){
    if(!p->input||i<0||i>=capacity())return false;
    for(auto& b:p->buffers)if(b.dwFlags&WHDR_DONE){
        if(b.dwBytesRecorded==sizeof p->latest){
            memcpy(p->latest,b.lpData,sizeof p->latest);p->available=true;
        }
        if(waveInAddBuffer(p->input,&b,sizeof b))return false;
    }
    if(!p->available)return false;
    out=p->latest[i];return true;
}
#include "player.inc"
#include "pcm.inc"
}
