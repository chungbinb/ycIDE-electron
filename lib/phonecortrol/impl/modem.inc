struct Handle {
    HANDLE h=INVALID_HANDLE_VALUE;
    ~Handle(){if(h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
    bool write(const void* b,DWORD n){
        DWORD used=0;return WriteFile(h,b,n,&used,nullptr)&&used==n;
    }
    bool read(void* b,DWORD n){
        DWORD used=0;
        while(n){
            if(!ReadFile(h,b,n,&used,nullptr)||!used)return false;
            b=(char*)b+used;n-=used;
        }
        return true;
    }
};
static bool connectModem(State& s,Handle& port,Text name,int number){
    if(name.size()<4||name.size()>8||_wcsnicmp(name.c_str(),L"COM",3)||name.find_first_not_of(L"0123456789",3)!=name.npos)
        return s.fail(L"串口名称无效");
    port.h=CreateFileW((L"\\\\.\\"+name).c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,0,nullptr);
    if(port.h==INVALID_HANDLE_VALUE)return s.fail(L"串口无法打开");
    DCB dcb{};dcb.DCBlength=sizeof dcb;
    if(!GetCommState(port.h,&dcb))return s.fail(L"无法读取串口参数");
    dcb.BaudRate=CBR_115200;dcb.ByteSize=8;dcb.Parity=NOPARITY;dcb.StopBits=ONESTOPBIT;
    dcb.fBinary=TRUE;dcb.fDtrControl=DTR_CONTROL_ENABLE;dcb.fOutX=dcb.fInX=FALSE;
    COMMTIMEOUTS timeouts{1000,0,60000,0,15000};
    if(!SetCommState(port.h,&dcb)||!SetCommTimeouts(port.h,&timeouts))return s.fail(L"无法设置串口参数");
    std::string cmd=number?"ATDT"+std::to_string(number)+"\r":"ATA\r";
    if(!port.write(cmd.data(),DWORD(cmd.size())))return s.fail(L"调制解调器命令发送失败");
    std::string line;char ch;
    auto until=GetTickCount64()+60000;
    while(GetTickCount64()<until&&line.size()<1024&&port.read(&ch,1)){
        if(ch=='\n'){
            if(line.find("CONNECT")==0){s.error.clear();return true;}
            if(line=="NO CARRIER"||line=="BUSY"||line=="ERROR")break;
            line.clear();
        }else if(ch!='\r')line+=ch;
    }
    return s.fail(L"调制解调器连接失败");
}
bool Phone::send(const wchar_t* name,int number,const wchar_t* file,int delay){
    if(number<=0||delay<0||delay>60000)return p->fail(L"号码或延时无效");
    Handle in,port;
    in.h=CreateFileW(file,GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,0,nullptr);
    LARGE_INTEGER size{};
    if(in.h==INVALID_HANDLE_VALUE||!GetFileSizeEx(in.h,&size)||size.QuadPart>67108864)return p->fail(L"文件不存在或超过 64 MiB");
    if(!connectModem(*p,port,name,number))return false;
    DWORD header[]={0x314d4359,size.LowPart};
    if(!port.write(header,sizeof header))return p->fail(L"文件头发送失败");
    char data[4096];
    for(DWORD left=size.LowPart;left;){
        DWORD n=std::min<DWORD>(left,sizeof data);
        if(!in.read(data,n)||!port.write(data,n))return p->fail(L"文件传输中断");
        left-=n;if(left&&delay)Sleep(delay);
    }
    return FlushFileBuffers(port.h)!=0;
}
bool Phone::receive(const wchar_t* name,const wchar_t* file){
    Handle dst,port;
    if(!connectModem(*p,port,name,0))return false;
    DWORD header[2]{};
    if(!port.read(header,sizeof header)||header[0]!=0x314d4359||header[1]>67108864)return p->fail(L"文件头无效");
    dst.h=CreateFileW(file,GENERIC_WRITE|DELETE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(dst.h==INVALID_HANDLE_VALUE)return p->fail(L"不能创建新文件");
    char data[4096];
    for(DWORD left=header[1];left;){
        DWORD n=std::min<DWORD>(left,sizeof data);
        if(!port.read(data,n)||!dst.write(data,n)){
            FILE_DISPOSITION_INFO discard{TRUE};SetFileInformationByHandle(dst.h,FileDispositionInfo,&discard,sizeof discard);
            return p->fail(L"文件接收中断");
        }
        left-=n;
    }
    return true;
}
