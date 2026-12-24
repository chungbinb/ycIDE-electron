#pragma once
#include <shobjidl.h>

// Own all COM references on the calling thread. No IUnknown travels through
// the legacy 32-bit "integer" fields, including on Win64.
namespace yc_shell {
using yc_local_property::Apartment;
using yc_local_property::Ref;
inline bool task(int op,int handle,int x,int y,int width,int height,const Text& label,ITaskbarList3* instance=nullptr){
    Apartment apt;
    if(FAILED(apt.hr)&&apt.hr!=RPC_E_CHANGED_MODE)return false;
    Ref<ITaskbarList3> taskbar;
    if(instance){instance->AddRef();taskbar.p=instance;}
    else if(FAILED(CoCreateInstance(CLSID_TaskbarList,nullptr,CLSCTX_INPROC_SERVER,
        __uuidof(ITaskbarList3),reinterpret_cast<void**>(&taskbar.p)))||FAILED(taskbar.p->HrInit()))return false;
    if(op==0)return true;
    HWND h=HWND(INT_PTR(handle)),other=HWND(INT_PTR(x));
    if(!IsWindow(h))return false;
    switch(op){
      case 1:return SUCCEEDED(taskbar.p->AddTab(h));
      case 2:return SUCCEEDED(taskbar.p->DeleteTab(h));
      case 3:return SUCCEEDED(taskbar.p->ActivateTab(h));
      case 4:return SUCCEEDED(taskbar.p->SetActiveAlt(h));
      case 5:return x>=0&&y>0&&SUCCEEDED(taskbar.p->SetProgressValue(h,x,y));
      case 6:return SUCCEEDED(taskbar.p->SetProgressState(h,TBPFLAG(x)));
      case 7:return SUCCEEDED(taskbar.p->RegisterTab(h,other));
      case 8:return SUCCEEDED(taskbar.p->UnregisterTab(h));
      case 9:return SUCCEEDED(taskbar.p->SetTabOrder(h,other));
      case 10:return SUCCEEDED(taskbar.p->SetTabActive(h,other,0));
      case 11:return SUCCEEDED(taskbar.p->SetOverlayIcon(h,HICON(INT_PTR(x)),label.c_str()));
      case 12:return SUCCEEDED(taskbar.p->SetThumbnailTooltip(h,label.c_str()));
      case 13:{
        RECT area{x,y,x+width,y+height};
        return SUCCEEDED(taskbar.p->SetThumbnailClip(h,&area));
      }
    }
    return false;
}
inline bool shell(int index){
    static const wchar_t* methods[]={L"MinimizeAll",L"UndoMinimizeALL",L"CascadeWindows",L"TileHorizontally",
        L"TileVertically",L"ToggleDesktop",L"TrayProperties",L"WindowSwitcher"};
    if(index<0||index>=8)return false;
    Apartment apt;
    if(FAILED(apt.hr)&&apt.hr!=RPC_E_CHANGED_MODE)return false;
    CLSID cls{};
    Ref<IDispatch> disp;
    if(FAILED(CLSIDFromProgID(L"Shell.Application",&cls))||
       FAILED(CoCreateInstance(cls,nullptr,CLSCTX_LOCAL_SERVER|CLSCTX_INPROC_SERVER,
            IID_IDispatch,reinterpret_cast<void**>(&disp.p))))return false;
    DISPID id;
    LPOLESTR name=const_cast<LPOLESTR>(methods[index]);
    if(FAILED(disp.p->GetIDsOfNames(IID_NULL,&name,1,LOCALE_USER_DEFAULT,&id)))return false;
    DISPPARAMS params{};
    return SUCCEEDED(disp.p->Invoke(id,IID_NULL,LOCALE_USER_DEFAULT,DISPATCH_METHOD,&params,nullptr,nullptr,nullptr));
}
inline Bytes position(){
    APPBARDATA data{};data.cbSize=sizeof data;
    if(!SHAppBarMessage(ABM_GETTASKBARPOS,&data))return {};
    Bytes bytes(sizeof(RECT)+4);
    memcpy(bytes.data(),&data.rc,sizeof(RECT));
    memcpy(bytes.data()+sizeof(RECT),&data.uEdge,4);
    return bytes;
}
inline bool autoHide(int state){
    APPBARDATA data{};data.cbSize=sizeof data;
    auto flags=SHAppBarMessage(ABM_GETSTATE,&data);
    if(state<0)return (flags&ABS_AUTOHIDE)!=0;
    data.lParam=state?(flags|ABS_AUTOHIDE):(flags&~ABS_AUTOHIDE);
    return SHAppBarMessage(ABM_SETSTATE,&data)!=0;
}
struct Key {
    HKEY h=nullptr;
    ~Key(){if(h)RegCloseKey(h);}
    bool open(DWORD root,Text path,REGSAM view){
        if(!root){
            auto pos=path.find(L'\\');
            auto name=path.substr(0,pos);
            if(pos==Text::npos)return false;
            path.erase(0,pos+1);
            static const wchar_t* names[]={L"HKEY_CLASSES_ROOT",L"HKEY_CURRENT_USER",L"HKEY_LOCAL_MACHINE",
                L"HKEY_USERS",nullptr,L"HKEY_CURRENT_CONFIG"};
            for(unsigned i=0;i<6;i++)if(names[i]&&!_wcsicmp(names[i],name.c_str()))root=0x80000000u+i;
        }
        if(root<0x80000000u||root>0x80000005u||root==0x80000004u||path.empty())return false;
        return RegOpenKeyExW(HKEY(INT_PTR(int(root))),path.c_str(),0,KEY_QUERY_VALUE|view,&h)==ERROR_SUCCESS;
    }
    Bytes read(const Text& name,bool unicode,DWORD& type){
        DWORD len=0;
        if(RegQueryValueExW(h,name.c_str(),nullptr,&type,nullptr,&len)!=ERROR_SUCCESS||len>16*1024*1024)return {};
        Bytes data(len+2);
        if(RegQueryValueExW(h,name.c_str(),nullptr,&type,data.data(),&len)!=ERROR_SUCCESS)return {};
        if(!unicode&&(type==REG_SZ||type==REG_EXPAND_SZ||type==REG_MULTI_SZ)){
            const auto* w=reinterpret_cast<const wchar_t*>(data.data());
            auto n=WideCharToMultiByte(CP_ACP,0,w,len/2,nullptr,0,nullptr,nullptr);
            Bytes result(n);
            if(n)WideCharToMultiByte(CP_ACP,0,w,len/2,reinterpret_cast<char*>(result.data()),n,nullptr,nullptr);
            return result;
        }
        data.resize(len);
        return data;
    }
};
inline Word registry(Frame& f,int op){
    Key key;
    if(op==12024){
        if(!key.open(DWORD(f.raw(0)),yc_ec::readWide(bytes(f.raw(1))),f.raw(3)?KEY_WOW64_64KEY:KEY_WOW64_32KEY))return f.bin({});
        DWORD type=0;
        return f.bin(key.read(yc_ec::readWide(bytes(f.raw(2))),true,type));
    }
    bool opened=key.open(0,wide((void*)f.raw(0)),0);
    if(op==12027){
        if(!opened)return f.text(L"");
        Text name(16384,0);
        DWORD n=DWORD(name.size());
        if(RegEnumValueW(key.h,DWORD(f.raw(1)),name.data(),&n,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS)return f.text(L"");
        name.resize(n);
        return f.text(name);
    }
    DWORD type=0,len=0;
    if(op==12028){
        DWORD count=0;
        if(!opened||RegQueryInfoKeyW(key.h,nullptr,nullptr,nullptr,nullptr,nullptr,nullptr,&count,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS)return -1;
        return count;
    }
    Text name=wide((void*)f.raw(1));
    if(op==12026){
        if(!opened)return -1;
        if(f.raw(2))return 0;
        if(RegQueryValueExW(key.h,name.c_str(),nullptr,&type,nullptr,&len)!=ERROR_SUCCESS)return -1;
        return type;
    }
    return opened?f.bin(key.read(name,false,type)):f.bin({});
}
}
