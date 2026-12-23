#pragma once
#include <mmdeviceapi.h>
#include <endpointvolume.h>
#include <audiopolicy.h>

// Apartment-bound COM pointers never leave this call, including on x64.
// Use the default render console endpoint and the calling process's own session.
namespace yc_ec_audio {
inline int volume(ycbridge::Frame& f, int op) {
    using yc_local_property::Ref;
    yc_local_property::Apartment apartment;
    const bool current=op>=12094;
    const int action=op-(current?12094:12090);
    const int failure=(action==0||(!current&&action!=3))?-1:0;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return failure;
    CLSID cls{};
    Ref<IMMDeviceEnumerator> enumerator;
    Ref<IMMDevice> device;
    if(FAILED(CLSIDFromString(L"{BCDE0395-E52F-467C-8E3D-C4579291692E}",&cls))||
       FAILED(CoCreateInstance(cls,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IMMDeviceEnumerator),(void**)&enumerator.p))||
       FAILED(enumerator.p->GetDefaultAudioEndpoint(eRender,eConsole,&device.p)))return failure;
    float level=0;
    BOOL muted=FALSE;
    if(action==1){
        const int percent=int(f.raw(0));
        level=percent<=0?0.0f:percent>=100?1.0f:percent/100.0f;
    }
    if(current){
        Ref<IAudioSessionManager> manager;
        Ref<ISimpleAudioVolume> session;
        if(FAILED(device.p->Activate(__uuidof(IAudioSessionManager),CLSCTX_INPROC_SERVER,nullptr,(void**)&manager.p))||
           FAILED(manager.p->GetSimpleAudioVolume(nullptr,0,&session.p)))return failure;
        switch(action){
          case 0:return SUCCEEDED(session.p->GetMasterVolume(&level))?int(level*100+0.5f):-1;
          case 1:return SUCCEEDED(session.p->SetMasterVolume(level,nullptr));
          case 2:return SUCCEEDED(session.p->SetMute(f.raw(0)!=0,nullptr));
          case 3:return SUCCEEDED(session.p->GetMute(&muted))&&muted;
        }
    }
    Ref<IAudioEndpointVolume> endpoint;
    if(FAILED(device.p->Activate(__uuidof(IAudioEndpointVolume),CLSCTX_INPROC_SERVER,nullptr,(void**)&endpoint.p)))return failure;
    switch(action){
      case 0:return SUCCEEDED(endpoint.p->GetMasterVolumeLevelScalar(&level))?int(level*100+0.5f):-1;
      case 1:{
        if(!f.raw(2))return endpoint.p->SetMasterVolumeLevelScalar(level,nullptr);
        int channel=int(f.raw(1));
        if(channel<1)return E_INVALIDARG;
        return endpoint.p->SetChannelVolumeLevelScalar(UINT(channel-1),level,nullptr);
      }
      case 2:return endpoint.p->SetMute(f.raw(0)!=0,nullptr);
      case 3:return SUCCEEDED(endpoint.p->GetMute(&muted))&&muted;
    }
    return failure;
}
}
