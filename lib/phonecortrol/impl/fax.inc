// The fax service is an optional Windows component. Resolve its WinFax ABI on demand.
struct PortInfo {
    DWORD size,id,state,flags,rings,priority;
    LPCWSTR name,tsid,csid;
};
struct JobPrefix {DWORD size;LPCWSTR recipient;};
template<class... Args> static bool fax(State& p,const char* name,Args... args){
    if(!p.fax)return p.fail(L"请先初始化传真服务");
    auto fn=(BOOL(WINAPI*)(Args...))GetProcAddress(p.fax,name);
    if(!fn||!fn(args...))return p.fail(L"传真服务错误 "+std::to_wstring(GetLastError()));
    p.error.clear();return true;
}
static void freeFax(State& p,void* data){
    auto fn=(void(WINAPI*)(void*))GetProcAddress(p.fax,"FaxFreeBuffer");if(fn&&data)fn(data);
}
void State::releaseFax(){
    if(!fax)return;
    auto fn=(BOOL(WINAPI*)(HANDLE))GetProcAddress(fax,"FaxClose");
    if(fn&&port)fn(port);if(fn&&server)fn(server);
    FreeLibrary(fax);fax=nullptr;port=server=nullptr;
}
bool Phone::faxInit(int n){
    faxClose();if(n<=0)return p->fail(L"传真设备号从 1 开始");
    p->fax=LoadLibraryExW(L"winfax.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!p->fax)return p->fail(L"未安装 Windows 传真服务");
    if(!fax(*p,"FaxConnectFaxServerW",(LPCWSTR)nullptr,&p->server)){faxClose();return false;}
    PortInfo* ports=nullptr;DWORD count=0;
    if(!fax(*p,"FaxEnumPortsW",p->server,&ports,&count)){faxClose();return false;}
    bool ok=unsigned(n)<=count&&fax(*p,"FaxOpenPort",p->server,ports[n-1].id,DWORD(2),&p->port);
    freeFax(*p,ports);
    if(!ok){if(unsigned(n)>count)p->fail(L"传真设备号超出范围");faxClose();}
    return ok;
}
bool Phone::faxClose(){p->releaseFax();return true;}
bool Phone::faxSend(const wchar_t* number,const wchar_t* file){
    if(!p->server||!*number||!*file)return p->fail(L"未连接传真服务或参数为空");
    JobPrefix* job=nullptr;void* cover=nullptr;DWORD id=0;
    if(!fax(*p,"FaxCompleteJobParamsW",&job,&cover))return false;
    job->recipient=number;
    bool ok=fax(*p,"FaxSendDocumentW",p->server,file,job,(void*)nullptr,&id);
    freeFax(*p,job);freeFax(*p,cover);return ok;
}
bool Phone::faxReceive(bool on){
    PortInfo* port=nullptr;
    if(!p->port||!fax(*p,"FaxGetPortW",p->port,&port))return false;
    if(on)port->flags|=1;else port->flags&=~1u;
    bool ok=fax(*p,"FaxSetPortW",p->port,port);freeFax(*p,port);return ok;
}
