#pragma once
#include <wininet.h>
#include <unordered_map>

namespace yc_transfers {
// MSXML owns a normal Automation event sink. Its only entry point is the
// default method, with no arguments. Callbacks never migrate between threads.
struct Ready final : IDispatch {
    LONG refs=1;
    DWORD thread=GetCurrentThreadId();
    HWND form;
    intptr_t (*callback)(HWND);
    Ready(HWND h,intptr_t address):form(h),callback((intptr_t(*)(HWND))address){}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid,void** out)override{
        if(!out)return E_POINTER;
        *out=nullptr;
        if(iid!=IID_IUnknown&&iid!=IID_IDispatch)return E_NOINTERFACE;
        *out=static_cast<IDispatch*>(this);
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef()override{return InterlockedIncrement(&refs);}
    ULONG STDMETHODCALLTYPE Release()override{
        auto n=InterlockedDecrement(&refs);
        if(!n)delete this;
        return n;
    }
    HRESULT STDMETHODCALLTYPE GetTypeInfoCount(UINT* n)override{
        if(!n)return E_POINTER;
        *n=0;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetTypeInfo(UINT,LCID,ITypeInfo**)override{return DISP_E_BADINDEX;}
    HRESULT STDMETHODCALLTYPE GetIDsOfNames(REFIID,LPOLESTR*,UINT,LCID,DISPID*)override{return DISP_E_UNKNOWNNAME;}
    HRESULT STDMETHODCALLTYPE Invoke(DISPID id,REFIID,LCID,WORD flags,DISPPARAMS* params,
                                     VARIANT* result,EXCEPINFO*,UINT*)override{
        if(id!=DISPID_VALUE||!(flags&DISPATCH_METHOD))return DISP_E_MEMBERNOTFOUND;
        if(params&&params->cArgs)return DISP_E_BADPARAMCOUNT;
        if(thread!=GetCurrentThreadId())return RPC_E_WRONG_THREAD;
        if(result)VariantInit(result);
        if(form&&GetWindowThreadProcessId(form,nullptr)!=thread)return S_FALSE;
        // The handler can replace itself or release the XMLHTTP object.
        AddRef();
        callback(form);
        Release();
        return S_OK;
    }
};
inline bool bind(yc_automation::Value& object,HWND form,intptr_t callback){
    if(!object.dispatch()||!callback)return false;
    yc_automation::Value sink;
    sink.v.vt=VT_DISPATCH;
    sink.v.pdispVal=new Ready(form,callback);
    object.invoke(L"onreadystatechange",DISPATCH_PROPERTYPUT,{{},sink});
    return object.error.empty();
}

// The other methods of the original FTP class use WinINet's integer handles
// directly. Only store a handle that survives the class's 32-bit ABI intact.
inline int checked(HINTERNET h){
    auto value=uintptr_t(h);
    if(value>UINT32_MAX){InternetCloseHandle(h);return 0;}
    return int(value);
}
inline HINTERNET handle(int value,DWORD expected){
    auto h=HINTERNET(uintptr_t(unsigned(value)));
    DWORD type=0,n=sizeof(type);
    return h&&InternetQueryOptionW(h,INTERNET_OPTION_HANDLE_TYPE,&type,&n)&&type==expected?h:nullptr;
}
inline int connect(int session,const Text& host,const Text& user,const Text& password,int port,bool passive){
    auto h=handle(session,INTERNET_HANDLE_TYPE_INTERNET);
    if(!h||host.empty()||port<1||port>65535)return 0;
    return checked(InternetConnectW(h,host.c_str(),INTERNET_PORT(port),user.c_str(),password.c_str(),
                                    INTERNET_SERVICE_FTP,passive?INTERNET_FLAG_PASSIVE:0,0));
}
// File handles stay private, including on 64-bit Windows. Only the active
// transfer's thread can read a chunk, query its size or release the stream.
struct Transfer{
    HINTERNET file=nullptr;
    ~Transfer(){if(file)InternetCloseHandle(file);}
};
inline thread_local std::unordered_map<int,Transfer> transfers;
inline int open(int connection,const Text& name){
    auto ftp=handle(connection,INTERNET_HANDLE_TYPE_CONNECT_FTP);
    if(!ftp||name.empty()||name.find_first_of(L"\r\n")!=Text::npos)return 0;
    auto file=FtpOpenFileW(ftp,name.c_str(),GENERIC_READ,FTP_TRANSFER_TYPE_BINARY|INTERNET_FLAG_RELOAD,0);
    if(!file)return 0;
    static thread_local unsigned cursor=0;
    do{cursor=cursor%INT_MAX+1;}while(transfers.count(int(cursor)));
    transfers[int(cursor)].file=file;
    return int(cursor);
}
inline long long length(int token){
    auto found=transfers.find(token);
    if(found==transfers.end())return 0;
    DWORD hi=0;
    SetLastError(0);
    DWORD lo=FtpGetFileSize(found->second.file,&hi);
    if((lo==INVALID_FILE_SIZE&&GetLastError()!=0)||hi>INT_MAX)return 0;
    return (static_cast<long long>(hi)<<32)|lo;
}
inline Bytes read(int token){
    auto found=transfers.find(token);
    if(found==transfers.end())return {};
    Bytes data(2048);
    DWORD n=0;
    if(!InternetReadFile(found->second.file,data.data(),DWORD(data.size()),&n))return {};
    data.resize(n);
    return data;
}
}
