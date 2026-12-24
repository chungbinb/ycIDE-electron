#pragma once
#include <sapi.h>
#include "ec-local-file.hpp"

// Jingyi's W entry takes two UTF-16 buffers. Keep SAPI objects in the
// original apartment and use the Windows plain-text mode for both paths.
namespace yc_ec_sapi {
using yc_local_property::Ref;
inline bool dispatch(const Bytes& input,const Bytes& destination){
    Text text,name;
    if(!yc_local_app::utf16(input,text)||text.empty()||!yc_local_app::utf16(destination,name))return false;
    yc_local_property::Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return false;
    Ref<ISpVoice> voice;
    if(FAILED(CoCreateInstance(__uuidof(SpVoice),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&voice.p))))return false;
    if(name.empty())return voice.p->Speak(text.c_str(),SPF_IS_NOT_XML,nullptr)==S_OK;
    auto path=yc_local_file::localPath(name);
    yc_local_file::Paths parents;
    if(path.size()<8||_wcsicmp(path.c_str()+path.size()-4,L".wav")||
       !parents.folder(path.substr(0,path.rfind(L'\\')),false))return false;
    Ref<ISpStream> stream;
    if(FAILED(CoCreateInstance(__uuidof(SpStream),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&stream.p))))return false;
    const GUID wave={0xc31adbae,0x527f,0x4ff5,{0xa2,0x30,0xf6,0x2b,0xb6,0x1f,0xf7,0x0c}};
    const WAVEFORMATEX format{WAVE_FORMAT_PCM,1,22050,44100,2,16,0};
    if(FAILED(stream.p->BindToFile(path.c_str(),SPFM_CREATE,&wave,&format,0)))return false;
    bool ok=SUCCEEDED(voice.p->SetOutput(stream.p,TRUE))&&voice.p->Speak(text.c_str(),SPF_IS_NOT_XML,nullptr)==S_OK;
    return SUCCEEDED(stream.p->Close())&&ok;
}
}
