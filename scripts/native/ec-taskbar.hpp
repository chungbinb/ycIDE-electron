#pragma once
#include <propsys.h>

namespace yc_thumbs {
using yc_windows::Listener;
using yc_windows::local;

inline bool preventPinning(int handle){
    HWND h=local(handle);
    if(!h||GetAncestor(h,GA_ROOT)!=h)return false;
    yc_shell::Apartment apartment;
    if(FAILED(apartment.hr)&&apartment.hr!=RPC_E_CHANGED_MODE)return false;
    yc_shell::Ref<IPropertyStore> store;
    if(FAILED(SHGetPropertyStoreForWindow(h,IID_PPV_ARGS(&store.p))))return false;
    // PKEY_AppUserModel_PreventPinning applies only to this HWND's lifetime.
    static constexpr PROPERTYKEY key={{0x9f4c2855,0x9f79,0x4b39,{0xa8,0xd0,0xe1,0xd4,0x2d,0xe1,0xd5,0xf3}},9};
    PROPVARIANT flag{};
    flag.vt=VT_BOOL;
    flag.boolVal=VARIANT_TRUE;
    if(FAILED(store.p->SetValue(key,flag)))return false;
    PROPVARIANT observed{};
    bool checked=SUCCEEDED(store.p->GetValue(key,&observed))&&observed.vt==VT_BOOL&&observed.boolVal==VARIANT_TRUE;
    PropVariantClear(&observed);
    return checked;
}

struct Task {
    yc_shell::Apartment apartment;
    yc_shell::Ref<ITaskbarList3> task;
    bool init(ITaskbarList3* instance=nullptr){
        if(instance){instance->AddRef();task.p=instance;return true;}
        return (SUCCEEDED(apartment.hr)||apartment.hr==RPC_E_CHANGED_MODE)&&
            SUCCEEDED(CoCreateInstance(CLSID_TaskbarList,nullptr,CLSCTX_INPROC_SERVER,
                __uuidof(ITaskbarList3),reinterpret_cast<void**>(&task.p)))&&SUCCEEDED(task.p->HrInit());
    }
};

// Width-stable wire data. Do not copy the 32-bit EC layout over the native
// THUMBBUTTON: the HICON field is pointer-sized and changes alignment on Win64.
struct Button {
    int mask,id,image,icon,flags;
    wchar_t tip[260];
};
inline Bytes encode(int mask,int id,int image,int icon,const Text& tip,int flags){
    Button button{mask,id,image,icon,flags,{}};
    size_t n=std::min<size_t>(259,tip.size());
    if(n&&IS_HIGH_SURROGATE(tip[n-1]))--n;
    std::copy_n(tip.data(),n,button.tip);
    Bytes bytes(sizeof(button));
    memcpy(bytes.data(),&button,sizeof(button));
    return bytes;
}
struct Buttons {
    THUMBBUTTON values[7]{};
    ~Buttons(){for(auto& button:values)if(button.hIcon)DestroyIcon(button.hIcon);}
    bool load(const Bytes& data){
        if(data.empty()||data.size()%sizeof(Button)||data.size()>7*sizeof(Button))return false;
        for(size_t i=0;i<data.size()/sizeof(Button);++i){
            Button item{};
            memcpy(&item,data.data()+i*sizeof(Button),sizeof(Button));
            if((item.mask&~15)||(item.mask&3)==3||item.id<0||item.id>65535||
                ((item.mask&THB_BITMAP)&&item.image<0)||((item.mask&THB_FLAGS)&&(item.flags&~31)))return false;
            for(size_t j=0;j<i;++j)if(values[j].iId==UINT(item.id))return false;
            auto& out=values[i];
            out.dwMask=THUMBBUTTONMASK(item.mask);
            out.iId=UINT(item.id);
            out.iBitmap=UINT(item.image);
            if((item.mask&THB_ICON)&&item.icon&&!(out.hIcon=CopyIcon(HICON(INT_PTR(item.icon)))))return false;
            std::copy_n(item.tip,259,out.szTip);
            out.dwFlags=THUMBBUTTONFLAGS(item.flags);
        }
        return true;
    }
};
inline bool submit(int handle,bool update,const Bytes& data,ITaskbarList3* instance=nullptr){
    HWND h=local(handle);
    Buttons buttons;
    if(!h||!buttons.load(data))return false;
    UINT count=UINT(data.size()/sizeof(Button));
    Task shell;
    if(!shell.init(instance)||local(handle)!=h)return false;
    return SUCCEEDED(update?shell.task.p->ThumbBarUpdateButtons(h,count,buttons.values)
                           :shell.task.p->ThumbBarAddButtons(h,count,buttons.values));
}

struct Window {
    Listener created,clicked;
    HIMAGELIST images{};
    ~Window(){if(images)ImageList_Destroy(images);}
};
inline thread_local std::map<HWND,Window> windows;
inline UINT createdMessage(){
    static UINT message=RegisterWindowMessageW(L"TaskbarButtonCreated");
    return message;
}
inline LRESULT CALLBACK events(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,events,id);
        windows.erase(h);
    }else if(auto found=windows.find(h);found!=windows.end()){
        // The handler may destroy its own window or replace its registration.
        if(msg&&msg==createdMessage()){
            auto callback=found->second.created;
            callback.dispatch(int(INT_PTR(h)));
        }else if(msg==WM_COMMAND&&HIWORD(w)==THBN_CLICKED){
            auto callback=found->second.clicked;
            callback.dispatch(int(INT_PTR(h)),int(LOWORD(w)));
        }
        if(!IsWindow(h))return 0;
    }
    return DefSubclassProc(h,msg,w,l);
}
inline Window* attach(HWND h){
    auto [it,added]=windows.try_emplace(h);
    if(added&&!SetWindowSubclass(h,events,1,0)){
        windows.erase(it);
        return nullptr;
    }
    return &it->second;
}
inline bool listen(int handle,bool click,Listener callback){
    HWND h=local(handle);
    if(!h||!callback.proc||(!click&&!createdMessage()))return false;
    auto state=attach(h);
    if(!state)return false;
    (click?state->clicked:state->created)=callback;
    return true;
}
inline bool images(int handle,const Bytes& data,ITaskbarList3* instance=nullptr){
    HWND h=local(handle);
    if(!h||data.size()<20||data.size()>32*1024*1024)return false;
    // The module wraps the native ImageList_Write stream in an eight-byte header.
    size_t pos=data[0]=='I'&&data[1]=='L'?0:8;
    if(data[pos]!='I'||data[pos+1]!='L')return false;
    yc_bitmap::Stream input;
    if(!input.load(Bytes(data.begin()+pos,data.end())))return false;
    HIMAGELIST list=ImageList_Read(input.p);
    if(!list)return false;
    int cx=0,cy=0;
    IMAGEINFO first{};
    BITMAP bitmap{};
    Task shell;
    if(ImageList_GetIconSize(list,&cx,&cy)&&cx==GetSystemMetrics(SM_CXICON)&&cy==GetSystemMetrics(SM_CYICON)&&
       ImageList_GetImageInfo(list,0,&first)&&GetObjectW(first.hbmImage,sizeof(bitmap),&bitmap)&&bitmap.bmBitsPixel==32&&
       shell.init(instance)&&local(handle)==h&&attach(h)&&SUCCEEDED(shell.task.p->ThumbBarSetImageList(h,list))){
        auto found=windows.find(h);
        if(found!=windows.end()){
            std::swap(found->second.images,list);
            if(list)ImageList_Destroy(list);
            return true;
        }
    }
    ImageList_Destroy(list);
    return false;
}
} // namespace yc_thumbs
