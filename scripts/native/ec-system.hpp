#pragma once
#include <shlobj.h>
#include <cpuid.h>
#include <urlmon.h>

namespace yc_ec {
inline Bytes utf16(const std::wstring& text){
    auto start=reinterpret_cast<const unsigned char*>(text.c_str());
    return Bytes(start,start+(text.size()+1)*sizeof(wchar_t));
}
inline std::wstring readWide(const Bytes& data){
    if(data.empty()||data.size()%2)return {};
    std::wstring s(data.size()/2,0);
    memcpy(s.data(),data.data(),data.size());
    s.resize(wcslen(s.c_str()));
    return s;
}
inline Bytes folder(int csidl){
    wchar_t buf[MAX_PATH+1]={};
    if(csidl==-1){
        auto n=GetTempPathW(MAX_PATH,buf);
        if(!n||n>=MAX_PATH)return {};
    }else if(csidl<0||csidl>=256||!SHGetSpecialFolderPathW(nullptr,buf,csidl,FALSE))return {};
    std::wstring path(buf);
    if(path.empty())return {};
    if(path.back()!=L'\\')path+=L'\\';
    return utf16(path);
}
inline Bytes directory(bool current){
    std::wstring path(32768,L'\0');
    DWORD n=current?GetCurrentDirectoryW(DWORD(path.size()),path.data()):
        GetModuleFileNameW(nullptr,path.data(),DWORD(path.size()));
    if(!n||n>=path.size())return {};
    path.resize(n);
    if(!current){
        size_t pos=path.rfind(L'\\');
        if(pos==path.npos)return {};
        path.resize(pos);
    }
    return utf16(path);
}
inline Bytes expand(const Bytes& source){
    auto env=readWide(source);
    DWORD size=ExpandEnvironmentStringsW(env.c_str(),nullptr,0);
    if(!size||size>32768)return {};
    std::wstring result(size,0);
    DWORD n=ExpandEnvironmentStringsW(env.c_str(),result.data(),size);
    if(!n||n>size)return {};
    result.resize(n-1);
    return utf16(result);
}
inline Bytes windowText(int handle){
    HWND h=HWND(INT_PTR(handle));
    int len=GetWindowTextLengthW(h);
    if(len<=0||len>1048576)return {};
    std::wstring title(len+1,0);
    title.resize(GetWindowTextW(h,title.data(),len+1));
    return utf16(title);
}
inline long long fileSize(const Bytes& input){
    WIN32_FILE_ATTRIBUTE_DATA data{};
    auto path=readWide(input);
    if(path.empty()||!GetFileAttributesExW(path.c_str(),GetFileExInfoStandard,&data))return 0;
    return (static_cast<unsigned long long>(data.nFileSizeHigh)<<32)|data.nFileSizeLow;
}
inline std::wstring errorText(DWORD code,const std::wstring& module){
    HMODULE handle=module.empty()?nullptr:LoadLibraryExW(module.c_str(),nullptr,LOAD_LIBRARY_AS_DATAFILE|LOAD_LIBRARY_AS_IMAGE_RESOURCE);
    wchar_t buf[8192]{};
    DWORD len=FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM|FORMAT_MESSAGE_IGNORE_INSERTS|(handle?FORMAT_MESSAGE_FROM_HMODULE:0),
        handle,code,0,buf,8192,nullptr);
    if(handle)FreeLibrary(handle);
    while(len&&iswspace(buf[len-1]))--len;
    return len?L"错误码："+std::to_wstring(code)+L"│"+std::wstring(buf,len):L"找不到信息！";
}
inline bool windowsVersion(OSVERSIONINFOEXW& v){
    v.dwOSVersionInfoSize=sizeof(v);
    auto fn=reinterpret_cast<LONG(WINAPI*)(OSVERSIONINFOEXW*)>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"),"RtlGetVersion"));
    return fn&&fn(&v)==0;
}
inline int winVersion(int mode){
    OSVERSIONINFOEXW v{};
    if(!windowsVersion(v))return 0;
    if(mode==2)return int(v.dwMajorVersion*10+v.dwMinorVersion);
    if(mode==1)return v.wProductType!=VER_NT_WORKSTATION;
    if(v.dwMajorVersion>=10)return 12;
    if(v.dwMajorVersion==6)return 8+v.dwMinorVersion;
    if(v.dwMajorVersion==5)return 5+v.dwMinorVersion;
    return v.dwMajorVersion==4?4:0;
}
inline std::wstring cpuText(int mode){
    unsigned a=0,b=0,c=0,d=0;
    char data[52]{};
    if(mode==0){
        if(__get_cpuid_max(0x80000000,nullptr)<0x80000004)return {};
        for(int i=0;i<3;i++){
            __cpuid(0x80000002+i,a,b,c,d);
            unsigned chunk[]={a,b,c,d};
            memcpy(data+16*i,chunk,16);
        }
    }else if(mode==1){
        __cpuid(0,a,b,c,d);
        unsigned chunk[]={b,d,c};
        memcpy(data,chunk,12);
    }else{
        __cpuid(1,a,b,c,d);
        if(mode==2)return L"x86 Family "+std::to_wstring((a>>8)&15)+L" Model "+std::to_wstring((a>>4)&15)+L" Stepping "+std::to_wstring(a&15);
        snprintf(data,sizeof data,"%08X%08X",d,a);
    }
    return std::wstring(data,data+strlen(data));
}
inline int cacheSize(int level){
    unsigned a,b,c,d;
    unsigned leaf=level==1?0x80000005:0x80000006;
    if(__get_cpuid_max(0x80000000,nullptr)<leaf)return 0;
    __cpuid(leaf,a,b,c,d);
    return level==1?(c>>24)+(d>>24):c>>16;
}
inline int measureMHz(){
    LARGE_INTEGER hz{},begin{},end{};
    if(!QueryPerformanceFrequency(&hz)||!QueryPerformanceCounter(&begin))return 0;
    auto start=__builtin_ia32_rdtsc();
    Sleep(1000);
    auto ticks=__builtin_ia32_rdtsc()-start;
    if(!QueryPerformanceCounter(&end)||end.QuadPart<=begin.QuadPart)return 0;
    return int(double(ticks)*hz.QuadPart/(end.QuadPart-begin.QuadPart)/1000000.0);
}
inline Bytes mime(const Bytes& input){
    auto path=readWide(input);
    LPWSTR value=nullptr;
    if(path.empty()||FAILED(FindMimeFromData(nullptr,path.c_str(),nullptr,0,nullptr,0,&value,0))||!value)return {};
    auto result=utf16(value);
    CoTaskMemFree(value);
    return result;
}
inline Bytes driveLabel(const Bytes& input){
    auto path=readWide(input);
    WCHAR name[MAX_PATH+1]{};
    if(path.empty()||!GetVolumeInformationW(path.c_str(),name,MAX_PATH,nullptr,nullptr,nullptr,nullptr,0))return {};
    return utf16(name);
}
inline std::wstring formatNumber(const std::wstring& input,int group){
    if(input.empty()||group<0||group>9)return {};
    wchar_t sep[16]{},point[]=L".";
    if(!GetLocaleInfoW(LOCALE_USER_DEFAULT,LOCALE_STHOUSAND,sep,16))return {};
    NUMBERFMTW fmt{0,1,UINT(group),point,sep,1};
    int n=GetNumberFormatW(LOCALE_USER_DEFAULT,0,input.c_str(),&fmt,nullptr,0);
    if(n<=0)return {};
    std::wstring result(n,0);
    if(!GetNumberFormatW(LOCALE_USER_DEFAULT,0,input.c_str(),&fmt,result.data(),n))return {};
    result.resize(n-1);
    return result;
}
inline double bootDate(){
    FILETIME now{},local{};
    GetSystemTimeAsFileTime(&now);
    ULARGE_INTEGER value{};
    value.LowPart=now.dwLowDateTime;value.HighPart=now.dwHighDateTime;
    value.QuadPart-=GetTickCount64()*10000ull;
    FILETIME boot{value.LowPart,value.HighPart};
    SYSTEMTIME sys{};double date=0;
    if(!FileTimeToLocalFileTime(&boot,&local)||!FileTimeToSystemTime(&local,&sys)||!SystemTimeToVariantTime(&sys,&date))return 0;
    return date;
}
inline Bytes display(int index){
    DISPLAY_DEVICEW device{};device.cb=sizeof(device);
    DEVMODEW mode{};mode.dmSize=sizeof(mode);
    if(index<0||!EnumDisplayDevicesW(nullptr,index,&device,0)||!EnumDisplaySettingsW(device.DeviceName,ENUM_CURRENT_SETTINGS,&mode))return {};
    DWORD values[]={mode.dmBitsPerPel,mode.dmPelsWidth,mode.dmPelsHeight,mode.dmDisplayFrequency};
    Bytes result(sizeof values);memcpy(result.data(),values,sizeof values);return result;
}

}
