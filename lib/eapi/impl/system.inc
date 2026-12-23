namespace yceapi {
namespace fs=std::filesystem;
static wstring reg(const wchar_t* path,const wchar_t* key){
    wchar_t buf[1024]{};DWORD n=sizeof buf;
    return RegGetValueW(HKEY_LOCAL_MACHINE,path,key,RRF_RT_REG_SZ,nullptr,buf,&n)==ERROR_SUCCESS?buf:L"";
}
static wstring locale(LCTYPE key){
    wchar_t s[256]{};GetLocaleInfoW(LOCALE_USER_DEFAULT,key,s,256);return s;
}
void systemInfo(System& s){
    const wchar_t* key=L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion";
    s.操作系统=reg(key,L"ProductName");s.版本=reg(key,L"DisplayVersion");s.编译版本=_wtoi(reg(key,L"CurrentBuildNumber").c_str());
    if(s.编译版本>=22000&&s.操作系统.find(L"Windows 10")==0)s.操作系统.replace(8,2,L"11");
    s.最后服务包=reg(key,L"CSDVersion");
    wchar_t buf[512];DWORD n=512;if(GetUserNameW(buf,&n))s.当前用户=buf;
    if(GetWindowsDirectoryW(buf,512))s.系统安装目录=buf;if(GetSystemDirectoryW(buf,512))s.系统目录=buf;
    s.代码=GetACP();s.本地语言=locale(LOCALE_SLANGUAGE);s.国家代码=_wtoi(locale(LOCALE_ICOUNTRY).c_str());
    s.国家=locale(LOCALE_SCOUNTRY);s.国家ISO=locale(LOCALE_SISO3166CTRYNAME);s.货币符号=locale(LOCALE_SCURRENCY);
    s.日期格式=locale(LOCALE_SSHORTDATE);s.时间格式=locale(LOCALE_STIMEFORMAT);
    TIME_ZONE_INFORMATION z{};GetTimeZoneInformation(&z);s.时区=z.StandardName;
    SYSTEM_INFO info{};GetNativeSystemInfo(&info);s.是否为x64架构=info.wProcessorArchitecture==PROCESSOR_ARCHITECTURE_AMD64;
}
void bios(Bios& b){
    auto key=L"HARDWARE\\DESCRIPTION\\System\\BIOS";
    b.名称=reg(key,L"BIOSVersion");b.制造商=reg(key,L"BIOSVendor");b.日期=reg(key,L"BIOSReleaseDate");
    b.OEM信息=reg(key,L"SystemManufacturer")+L" "+reg(key,L"SystemProductName");
}
bool cpu(Cpu& c){
    c=Cpu{};auto key=L"HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0";
    c.制造商=reg(key,L"VendorIdentifier");c.名称=reg(key,L"ProcessorNameString");c.描述=reg(key,L"Identifier");
    DWORD n=sizeof(int);RegGetValueW(HKEY_LOCAL_MACHINE,key,L"~MHz",RRF_RT_REG_DWORD,nullptr,&c.时钟频率,&n);
    c.数据宽度=sizeof(void*)*8;c.线程数=GetActiveProcessorCount(ALL_PROCESSOR_GROUPS);
    n=0;GetLogicalProcessorInformation(nullptr,&n);
    vector<SYSTEM_LOGICAL_PROCESSOR_INFORMATION> cores(n/sizeof(SYSTEM_LOGICAL_PROCESSOR_INFORMATION));
    if(n&&GetLogicalProcessorInformation(cores.data(),&n))for(auto& v:cores){
        if(v.Relationship==RelationProcessorCore)c.核心数++;
        if(v.Relationship==RelationCache){
            int kb=v.Cache.Size/1024;
            if(v.Cache.Level==1)c.一级缓存大小+=kb;if(v.Cache.Level==2)c.二级缓存大小+=kb;if(v.Cache.Level==3)c.三级缓存大小+=kb;
        }
    }return !c.名称.empty();
}
bool disk(Disk& d,int i){
    if(i<0||i>255)return false;
    HANDLE h=CreateFileW((L"\\\\.\\PhysicalDrive"+std::to_wstring(i)).c_str(),0,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,0,nullptr);
    if(h==INVALID_HANDLE_VALUE)return false;
    d=Disk{};DISK_GEOMETRY_EX geo{};DWORD n=0;
    if(DeviceIoControl(h,IOCTL_DISK_GET_DRIVE_GEOMETRY_EX,nullptr,0,&geo,sizeof geo,&n,nullptr)){
        d.容量=int(geo.DiskSize.QuadPart/1048576);d.每磁道扇区数=geo.Geometry.SectorsPerTrack;d.磁头数=geo.Geometry.TracksPerCylinder;d.柱面数=int(geo.Geometry.Cylinders.QuadPart);
    }
    STORAGE_PROPERTY_QUERY q{};BYTE data[4096]{};
    if(DeviceIoControl(h,IOCTL_STORAGE_QUERY_PROPERTY,&q,sizeof q,data,sizeof data,&n,nullptr)&&n>=sizeof(STORAGE_DEVICE_DESCRIPTOR)){
        auto desc=(STORAGE_DEVICE_DESCRIPTOR*)data;
        auto read=[&](DWORD offset){wstring s;if(offset)for(;offset<n&&data[offset];offset++)s+=data[offset];return s;};
        d.型号=read(desc->ProductIdOffset);d.版本号=read(desc->ProductRevisionOffset);d.序列号=read(desc->SerialNumberOffset);
    }CloseHandle(h);return d.容量>0||!d.型号.empty();
}
wstring diskId(){Disk d;disk(d,0);return d.序列号;}
bool tray(bool open){
    if(mciSendStringW(L"open cdaudio alias yc_disc",nullptr,0,nullptr))return false;
    auto rc=mciSendStringW(open?L"set yc_disc door open":L"set yc_disc door closed",nullptr,0,nullptr);
    mciSendStringW(L"close yc_disc",nullptr,0,nullptr);return rc==0;
}
vector<Process> processes(){
    vector<Process> out;auto h=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);if(h==INVALID_HANDLE_VALUE)return out;
    PROCESSENTRY32W p{sizeof p};if(Process32FirstW(h,&p))do{
        out.push_back({int(p.th32ProcessID),p.szExeFile,int(p.th32ModuleID),int(p.th32ParentProcessID),int(p.pcPriClassBase),int(p.cntThreads)});
    }while(Process32NextW(h,&p));CloseHandle(h);return out;
}
vector<wstring> modules(int pid){
    vector<wstring> out;auto h=CreateToolhelp32Snapshot(TH32CS_SNAPMODULE|TH32CS_SNAPMODULE32,pid);if(h==INVALID_HANDLE_VALUE)return out;
    MODULEENTRY32W e{sizeof e};if(Module32FirstW(h,&e))do{out.emplace_back(e.szExePath);}while(Module32NextW(h,&e));CloseHandle(h);return out;
}
vector<long long> windows(){
    vector<long long> out;EnumWindows([](HWND h,LPARAM p) CALLBACK ->BOOL{((vector<long long>*)p)->push_back((long long)h);return TRUE;},(LPARAM)&out);return out;
}
vector<wstring> hung(){vector<wstring> names;for(auto h:windows())if(IsWindowVisible(window(h))&&IsHungAppWindow(window(h)))names.push_back(windowText(h,false));return names;}
void keys(int a,int b,int c){
    HWND target=GetFocus();if(!own(target))return;
    for(int k:{a,b,c})if(k>0&&k<256)PostMessageW(target,WM_KEYDOWN,k,1);
    for(int k:{c,b,a})if(k>0&&k<256)PostMessageW(target,WM_KEYUP,k,0xc0000001);
}
void mouse(int x,int y,int type){
    POINT pos{x,y};auto w=WindowFromPoint(pos);if(!own(w))return;
    ScreenToClient(w,&pos);LPARAM point=MAKELPARAM(pos.x,pos.y);bool left=type<2;
    PostMessageW(w,left?WM_LBUTTONDOWN:WM_RBUTTONDOWN,left?MK_LBUTTON:MK_RBUTTON,point);
    PostMessageW(w,left?WM_LBUTTONUP:WM_RBUTTONUP,0,point);
    if(type%2){PostMessageW(w,left?WM_LBUTTONDBLCLK:WM_RBUTTONDBLCLK,left?MK_LBUTTON:MK_RBUTTON,point);PostMessageW(w,left?WM_LBUTTONUP:WM_RBUTTONUP,0,point);}
}
wstring ieVersion(){auto key=L"SOFTWARE\\Microsoft\\Internet Explorer";auto s=reg(key,L"svcVersion");return s.empty()?reg(key,L"Version"):s;}
static Bytes exportImage(HBITMAP bitmap,int x,int y,bool icon){
    int stride=(x*32+31)/32*4,mask=icon?((x+31)/32*4)*y:0;size_t start=icon?22:14;
    Bytes out(start+40+stride*y+mask);
    BITMAPINFO info{};info.bmiHeader={40,x,y,1,32,BI_RGB};auto dc=CreateCompatibleDC(nullptr);
    int n=GetDIBits(dc,bitmap,0,y,out.data()+start+40,&info,DIB_RGB_COLORS);DeleteDC(dc);if(n!=y)return {};
    if(icon){
        out[2]=1;out[4]=1;out[6]=x;out[7]=y;out[10]=1;out[12]=32;DWORD size=out.size()-22;memcpy(&out[14],&size,4);out[18]=22;info.bmiHeader.biHeight*=2;
    }else{BITMAPFILEHEADER head{0x4d42,DWORD(out.size()),0,0,54};memcpy(out.data(),&head,14);}
    memcpy(out.data()+start,&info,40);return out;
}
static bool publish(HBITMAP bm,Bytes& data,bool clip,const wchar_t* file){
    if(clip){
        if(!OpenClipboard(GetActiveWindow()))return false;EmptyClipboard();bool sent=SetClipboardData(CF_BITMAP,bm)!=nullptr;CloseClipboard();return sent;
    }
    if(!file||!*file)return false;std::ofstream out(fs::path(file),std::ios::binary);out.write((char*)data.data(),data.size());out.close();return bool(out);
}
int extract(const wchar_t* path,int clip,const wchar_t* file,int index){
    int count=ExtractIconExW(path,-1,nullptr,nullptr,0);if(index<0||!count||!clip&&!*file)return count;
    HICON icon=nullptr;if(!ExtractIconExW(path,index,&icon,nullptr,1)||!icon)return 0;
    int w=GetSystemMetrics(SM_CXICON),h=GetSystemMetrics(SM_CYICON);
    auto screen=GetDC(nullptr);auto dc=CreateCompatibleDC(screen);auto bm=CreateCompatibleBitmap(screen,w,h);auto old=SelectObject(dc,bm);
    PatBlt(dc,0,0,w,h,WHITENESS);DrawIconEx(dc,0,0,icon,w,h,0,nullptr,DI_NORMAL);DestroyIcon(icon);
    SelectObject(dc,old);DeleteDC(dc);ReleaseDC(nullptr,screen);
    auto data=exportImage(bm,w,h,fs::path(file).extension()==L".ico");bool ok=!data.empty()&&publish(bm,data,clip,file);
    if(!ok||!clip)DeleteObject(bm);return ok?count:0;
}
Bytes screenshot(Rect rect,int target,const wchar_t* file){
    int x=rect.左边,y=rect.顶边,w=rect.右边-x,h=rect.底边-y;
    if(!w&&!h){w=GetSystemMetrics(SM_CXSCREEN);h=GetSystemMetrics(SM_CYSCREEN);}
    if(w<=0||h<=0||1LL*w*h>32000000)return {};
    auto screen=GetDC(nullptr),dc=CreateCompatibleDC(screen);auto bm=CreateCompatibleBitmap(screen,w,h);auto old=SelectObject(dc,bm);
    bool copied=BitBlt(dc,0,0,w,h,screen,x,y,SRCCOPY);SelectObject(dc,old);DeleteDC(dc);ReleaseDC(nullptr,screen);
    auto data=copied?exportImage(bm,w,h,false):Bytes{};
    bool ok=!data.empty()&&(target==2||publish(bm,data,target==1,file));if(!ok||target!=1)DeleteObject(bm);return ok?data:Bytes{};
}
static fs::path programDir(const wchar_t* name,int kind){
    wchar_t dir[MAX_PATH]{};if(kind<0||kind>2||!name||!*name||wcspbrk(name,L"\\/:")||!wcscmp(name,L"..")||!wcscmp(name,L"."))return {};
    if(FAILED(SHGetFolderPathW(nullptr,kind==0?CSIDL_STARTMENU:kind==1?CSIDL_PROGRAMS:CSIDL_DESKTOPDIRECTORY,nullptr,0,dir)))return {};
    return fs::path(dir)/name;
}
bool group(const wchar_t* name,int kind,bool add){
    auto dir=programDir(name,kind);if(dir.empty())return false;
    return add?CreateDirectoryW(dir.c_str(),nullptr):RemoveDirectoryW(dir.c_str());
}
bool link(const wchar_t* folder,const wchar_t* label,const wchar_t* target,int kind){
    auto dir=programDir(folder,kind);if(dir.empty()||!*label||wcspbrk(label,L"\\/:"))return false;
    auto path=dir/(wstring(label)+L".lnk");if(!target)return DeleteFileW(path.c_str());
    if(!*target||!fs::path(target).is_absolute())return false;
    HRESULT init=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);IShellLinkW* shortcut=nullptr;bool ok=false;
    if(SUCCEEDED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_IShellLinkW,(void**)&shortcut))){
        IPersistFile* file=nullptr;
        if(SUCCEEDED(shortcut->SetPath(target))&&SUCCEEDED(shortcut->QueryInterface(IID_IPersistFile,(void**)&file))){
            ok=SUCCEEDED(file->Save(path.c_str(),TRUE));file->Release();
        }shortcut->Release();
    }if(SUCCEEDED(init))CoUninitialize();return ok;
}
vector<Adapter> adapters(){
    vector<Adapter> list;ULONG n=0;if(GetAdaptersInfo(nullptr,&n)!=ERROR_BUFFER_OVERFLOW)return list;
    Bytes data(n);auto p=(IP_ADAPTER_INFO*)data.data();if(GetAdaptersInfo(p,&n)!=0)return list;
    auto wide=[](const char* s){int n=MultiByteToWideChar(CP_ACP,0,s,-1,nullptr,0);wstring text(n,0);MultiByteToWideChar(CP_ACP,0,s,-1,text.data(),n);if(n)text.pop_back();return text;};
    for(;p;p=p->Next){
        Adapter a;a.网卡名称=wide(p->Description);a.序号=int(list.size()+1);
        for(UINT j=0;j<p->AddressLength&&j<sizeof p->Address;j++){wchar_t part[8];swprintf(part,8,L"%02X",p->Address[j]);if(j)a.物理地址+=L"-";a.物理地址+=part;}
        a.IP地址=wide(p->IpAddressList.IpAddress.String);a.子网掩码=wide(p->IpAddressList.IpMask.String);
        a.默认网关=wide(p->GatewayList.IpAddress.String);a.Wins服务器地址=wide(p->PrimaryWinsServer.IpAddress.String);
        a.DHCP服务器地址=wide(p->DhcpServer.IpAddress.String);list.push_back(a);
    }return list;
}
wstring adapter(int i,bool mac){auto list=adapters();if(i<1||i>list.size())return {};return mac?list[i-1].物理地址:list[i-1].网卡名称;}
wstring resolve(const wchar_t* host,bool reverse){
    WSADATA data;if(WSAStartup(MAKEWORD(2,2),&data))return {};
    ADDRINFOW hints{},*p=nullptr;hints.ai_family=AF_INET;hints.ai_flags=reverse?AI_NUMERICHOST:0;wchar_t buf[1024]{};
    if(!GetAddrInfoW(host,nullptr,&hints,&p)){
        GetNameInfoW(p->ai_addr,int(p->ai_addrlen),buf,1024,nullptr,0,reverse?NI_NAMEREQD:NI_NUMERICHOST);FreeAddrInfoW(p);
    }WSACleanup();return buf;
}
vector<wstring> providers(){
    vector<wstring> result;
    for(DWORD i=1;i<=0x50;i++){wchar_t v[512];DWORD n=512;if(WNetGetProviderNameW(i<<16,v,&n)==0)result.emplace_back(v);}
    return result;
}
bool networkDrive(const wchar_t* name,const wchar_t* remote){
    if(wcslen(name)!=2||name[1]!=':')return false;
    if(!remote)return WNetCancelConnection2W(name,0,FALSE)==NO_ERROR;
    NETRESOURCEW r{};r.dwType=RESOURCETYPE_DISK;r.lpLocalName=(wchar_t*)name;r.lpRemoteName=(wchar_t*)remote;
    return WNetAddConnection2W(&r,nullptr,nullptr,0)==NO_ERROR;
}
bool message(const wchar_t* dest,const wchar_t* msg){
    if(!*dest||!*msg)return false;
    return NetMessageBufferSend(nullptr,dest,nullptr,(BYTE*)msg,DWORD(wcslen(msg)*2))==0;
}
void panel(int i,const wchar_t* page){
    static const wchar_t* names[]={L"",L"sysdm.cpl",L"desk.cpl",L"access.cpl",L"printers",L"appwiz.cpl",L"timedate.cpl",L"fonts",L"joy.cpl",L"main.cpl",L"keyboard",L"mmsys.cpl",L"odbc",L"powercfg.cpl",L"intl.cpl",L"inetcpl.cpl",L"userpasswords",L"msinfo32"};
    if(i<0||i>=std::size(names))return;wstring args=names[i];if(*page&&wcsspn(page,L"0123456789")==wcslen(page))args+=wstring(L",,")+page;
    ShellExecuteW(nullptr,L"open",i==17?L"msinfo32.exe":L"control.exe",i==17?nullptr:args.c_str(),nullptr,SW_SHOWNORMAL);
}
void shellVisible(int k,bool show){
    auto task=FindWindowW(L"Shell_TrayWnd",nullptr);HWND h=nullptr;
    if(!k){for(auto w:windows())if((h=FindWindowExW(window(w),nullptr,L"SHELLDLL_DefView",nullptr)))break;}
    else if(k==1)h=task;
    else if(k==2&&task){auto tray=FindWindowExW(task,nullptr,L"TrayNotifyWnd",nullptr);if(tray)h=FindWindowExW(tray,nullptr,L"TrayClockWClass",nullptr);}
    else if(k==3&&task)h=FindWindowExW(task,nullptr,L"Start",nullptr);
    if(h)ShowWindowAsync(h,show?SW_SHOWNA:SW_HIDE);
}
bool wallpaper(const wchar_t* path,int style){
    if(*path&&GetFileAttributesW(path)==INVALID_FILE_ATTRIBUTES)return false;
    HKEY key;if(RegOpenKeyExW(HKEY_CURRENT_USER,L"Control Panel\\Desktop",0,KEY_SET_VALUE,&key))return false;
    RegSetValueExW(key,L"WallpaperStyle",0,REG_SZ,(BYTE*)(style==2?L"2":L"0"),4);
    RegSetValueExW(key,L"TileWallpaper",0,REG_SZ,(BYTE*)(style==1?L"1":L"0"),4);RegCloseKey(key);
    return SystemParametersInfoW(SPI_SETDESKWALLPAPER,0,(void*)path,SPIF_UPDATEINIFILE|SPIF_SENDCHANGE);
}
bool resolution(int w,int h,int bits,int hz){
    DEVMODEW d{};d.dmSize=sizeof d;if(!EnumDisplaySettingsW(nullptr,ENUM_CURRENT_SETTINGS,&d))return false;
    d.dmPelsWidth=w;d.dmPelsHeight=h;d.dmFields=DM_PELSWIDTH|DM_PELSHEIGHT;
    if(bits>0){d.dmBitsPerPel=bits;d.dmFields|=DM_BITSPERPEL;}if(hz>0){d.dmDisplayFrequency=hz;d.dmFields|=DM_DISPLAYFREQUENCY;}
    return ChangeDisplaySettingsW(&d,CDS_TEST)==DISP_CHANGE_SUCCESSFUL&&ChangeDisplaySettingsW(&d,0)==DISP_CHANGE_SUCCESSFUL;
}
}

namespace yceapi {
bool menu(const wchar_t* region,const wchar_t* label,const wchar_t* cmd,const wchar_t* key,const wchar_t* icon,bool extended){
    if(!label||!*label||wcslen(label)>80||wcspbrk(label,L"\\/\r\n"))return false;
    wstring scope=region?region:L"";
    if(scope.empty()||scope==L"SAVER")scope=L"*";
    else if(scope==L"D")scope=L"DesktopBackground";
    else if(scope==L"URL")scope=L"Directory";
    else if(scope!=L"*"){
        if(scope.size()<2||scope.size()>40||scope[0]!='.'||!std::all_of(scope.begin()+1,scope.end(),[](wchar_t c){return iswalnum(c)||c=='-'||c=='_';}))return false;
        scope=L"SystemFileAssociations\\"+scope;
    }
    wchar_t exe[4096]{};auto n=GetModuleFileNameW(nullptr,exe,4096);if(!n||n>=4096)return false;
    auto path=L"Software\\Classes\\"+scope+L"\\shell\\ycIDE."+label;
    wchar_t owner[4096]{};DWORD size=sizeof owner;
    bool exists=RegGetValueW(HKEY_CURRENT_USER,path.c_str(),L"Application",RRF_RT_REG_SZ,nullptr,owner,&size)==ERROR_SUCCESS;
    if(exists&&_wcsicmp(owner,exe))return false;
    if(!cmd){
        if(!exists||RegDeleteTreeW(HKEY_CURRENT_USER,path.c_str())!=ERROR_SUCCESS)return false;
    }else{
        if(*cmd&&_wcsicmp(cmd,exe))return false;
        wstring caption=label;if(*key&&iswalpha(*key))caption+=wstring(L" (&")+*key+L")";
        wstring title=wstring(L"为当前用户添加右键菜单“")+caption+L"”？\n"+exe;
        if(!exists&&MessageBoxW(GetActiveWindow(),title.c_str(),L"文件菜单",MB_YESNO|MB_DEFBUTTON2)!=IDYES)return false;
        HKEY h;DWORD result=0;
        if(RegCreateKeyExW(HKEY_CURRENT_USER,path.c_str(),0,nullptr,0,KEY_WRITE,nullptr,&h,&result)!=ERROR_SUCCESS)return false;
        if(!exists&&result!=REG_CREATED_NEW_KEY){RegCloseKey(h);return false;}
        auto set=[&](const wchar_t* sub,const wchar_t* name,const wstring& s){
            return RegSetKeyValueW(h,sub,name,REG_SZ,s.c_str(),DWORD((s.size()+1)*2))==ERROR_SUCCESS;
        };
        wstring action=wstring(L"\"")+exe+L"\""+(scope==L"DesktopBackground"?L"":L" \"%1\"");
        bool ok=set(nullptr,L"Application",exe)&&set(nullptr,nullptr,caption)&&set(nullptr,L"Icon",*icon?icon:exe)&&set(L"command",nullptr,action);
        if(extended)ok=ok&&set(nullptr,L"Extended",L"");else RegDeleteValueW(h,L"Extended");
        RegCloseKey(h);if(!ok)return false;
    }
    SHChangeNotify(SHCNE_ASSOCCHANGED,SHCNF_IDLIST,nullptr,nullptr);return true;
}
bool cleanup(int type){
    if(type==2)return SHEmptyRecycleBinW(GetActiveWindow(),nullptr,0)==S_OK;
    if(type!=0)return false;
    wchar_t temp[MAX_PATH]{};auto len=GetTempPathW(MAX_PATH,temp);if(!len||len>=MAX_PATH)return false;
    std::error_code ec;auto folder=fs::canonical(temp,ec);if(ec||folder==folder.root_path())return false;
    wstring files;size_t count=0;
    auto cutoff=fs::file_time_type::clock::now()-std::chrono::hours(24*7);
    for(auto& entry:fs::directory_iterator(folder,ec)){
        auto path=entry.path();auto flags=GetFileAttributesW(path.c_str());
        if(flags==INVALID_FILE_ATTRIBUTES||flags&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_SYSTEM|FILE_ATTRIBUTE_DIRECTORY)||_wcsicmp(path.extension().c_str(),L".tmp"))continue;
        if(entry.last_write_time(ec)>=cutoff||ec)continue;
        files+=path.wstring();files+=wchar_t(0);count++;
    }
    if(!count)return !ec;
    wstring notice=L"将 "+std::to_wstring(count)+L" 个超过七天未修改的 .tmp 文件移到回收站？\n"+folder.wstring();
    if(MessageBoxW(GetActiveWindow(),notice.c_str(),L"临时文件",MB_YESNO|MB_DEFBUTTON2)!=IDYES)return false;
    SHFILEOPSTRUCTW op{};op.hwnd=GetActiveWindow();op.wFunc=FO_DELETE;op.pFrom=files.c_str();op.fFlags=FOF_ALLOWUNDO|FOF_FILESONLY;
    return !SHFileOperationW(&op)&&!op.fAnyOperationsAborted;
}
}

namespace yceapi {
bool closeChild(int id,const wchar_t* name){
    if(id<=0&&(!name||!*name))return false;
    auto list=windows();DWORD child=0;
    for(auto& p:processes()){
        if(p.父进程标识符!=int(GetCurrentProcessId()))continue;
        bool match=p.进程标识符==id||(name&&!_wcsicmp(name,p.进程名称.c_str()));
        if(!match&&name)for(auto h:list){
            DWORD owner=0;GetWindowThreadProcessId(window(h),&owner);
            if(owner==p.进程标识符&&windowText(h,false)==name){match=true;break;}
        }
        if(match){if(child)return false;child=p.进程标识符;}
    }
    if(!child)return false;
    auto handle=OpenProcess(SYNCHRONIZE,FALSE,child);if(!handle)return false;
    bool sent=false;
    for(auto h:list){
        DWORD owner=0;GetWindowThreadProcessId(window(h),&owner);
        if(owner==child&&IsWindowVisible(window(h))&&PostMessageW(window(h),WM_CLOSE,0,0))sent=true;
    }
    bool done=sent&&WaitForSingleObject(handle,2000)==WAIT_OBJECT_0;
    CloseHandle(handle);return done;
}
}
