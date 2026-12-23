#pragma once
#include <wininet.h>

namespace yc_http {
struct Internet {
    HINTERNET h;
    ~Internet(){if(h)InternetCloseHandle(h);}
};
struct Response {
    Text headers,cookies,status,location,range;
    Bytes body;
    DWORD code=0;
};
// Results are consumed by the linked wrapper immediately after a synchronous
// request. The request never uses the user's browser cookies or credentials.
inline thread_local Response last;
inline Text header(HINTERNET request,DWORD what,DWORD* index=nullptr){
    DWORD len=0,i=index?*index:0;
    HttpQueryInfoW(request,what,nullptr,&len,&i);
    if(!len||len>1024*1024)return {};
    Text out(len/sizeof(wchar_t)+1,0);
    i=index?*index:0;
    if(!HttpQueryInfoW(request,what,out.data(),&len,&i))return {};
    if(index)*index=i;
    out.resize(len/sizeof(wchar_t));
    return out;
}
inline Text normalize(Text value,bool title){
    Text out;
    size_t start=0;
    while(start<value.size()){
        size_t pos=value.find_first_of(L"\r\n",start);
        auto row=value.substr(start,pos-start);
        if(!row.empty()){
            auto colon=row.find(L':');
            if(title&&colon!=Text::npos){
                for(size_t j=0;j<colon;j++)
                    row[j]=j==0||row[j-1]=='-'?towupper(row[j]):towlower(row[j]);
            }
            out+=row+L"\r\n";
        }
        if(pos==Text::npos)break;
        start=pos+1;
    }
    return out;
}
inline Response request(const Text& url,int method,const Bytes& body,const Text& cookies,
        const Text& extra,bool noRedirect,const Text& proxy,int seconds,bool defaults,bool title){
    Response result;
    auto fail=[&](const wchar_t* reason){Response error;error.status=reason;return error;};
    static constexpr const wchar_t* verbs[]={L"GET",L"POST",L"HEAD",L"PUT",L"OPTIONS",L"DELETE",L"TRACE",L"CONNECT"};
    if(method<0||method>=int(std::size(verbs))||cookies.find_first_of(L"\r\n")!=Text::npos)
        return fail(L"710 设置协议头失败!");
    URL_COMPONENTSW u{};u.dwStructSize=sizeof u;
    u.dwHostNameLength=u.dwUrlPathLength=u.dwExtraInfoLength=u.dwUserNameLength=u.dwPasswordLength=1;
    if(!InternetCrackUrlW(url.c_str(),0,0,&u)||!u.dwHostNameLength||u.dwUserNameLength||u.dwPasswordLength||
        (u.nScheme!=INTERNET_SCHEME_HTTP&&u.nScheme!=INTERNET_SCHEME_HTTPS))
        return fail(L"701 解析URL地址失败!");
    Text host(u.lpszHostName,u.dwHostNameLength);
    Text path=u.dwUrlPathLength?Text(u.lpszUrlPath,u.dwUrlPathLength):L"/";
    if(u.dwExtraInfoLength)path.append(u.lpszExtraInfo,u.dwExtraInfoLength);
    auto fragment=path.find(L'#');
    if(fragment!=Text::npos)path.resize(fragment);
    Internet session{InternetOpenW(defaults?L"ycIDE":nullptr,
        proxy.empty()?INTERNET_OPEN_TYPE_DIRECT:INTERNET_OPEN_TYPE_PROXY,proxy.empty()?nullptr:proxy.c_str(),nullptr,0)};
    if(!session.h)return fail(L"702 创建会话失败!");
    DWORD timeout=(seconds>0?std::min(seconds,2147483):30)*1000;
    for(DWORD option:{INTERNET_OPTION_CONNECT_TIMEOUT,INTERNET_OPTION_SEND_TIMEOUT,INTERNET_OPTION_RECEIVE_TIMEOUT})
        InternetSetOptionW(session.h,option,&timeout,sizeof timeout);
    Internet server{InternetConnectW(session.h,host.c_str(),u.nPort,nullptr,nullptr,INTERNET_SERVICE_HTTP,0,0)};
    if(!server.h)return fail(L"703 创建连接失败!");
    DWORD flags=INTERNET_FLAG_NO_COOKIES|INTERNET_FLAG_NO_AUTH|INTERNET_FLAG_NO_CACHE_WRITE|
        INTERNET_FLAG_RELOAD|INTERNET_FLAG_NO_UI;
    if(u.nScheme==INTERNET_SCHEME_HTTPS)flags|=INTERNET_FLAG_SECURE;
    // Never forward caller-supplied headers or data to a redirect target.
    if(noRedirect||!cookies.empty()||!extra.empty()||!body.empty())flags|=INTERNET_FLAG_NO_AUTO_REDIRECT;
    Internet http{HttpOpenRequestW(server.h,verbs[method],path.c_str(),nullptr,nullptr,nullptr,flags,0)};
    if(!http.h)return fail(L"704 创建请求失败!");
    Text headers=normalize(extra,title);
    if(!cookies.empty())headers+=L"Cookie: "+cookies+L"\r\n";
    if(defaults&&method==1&&!StrStrIW(headers.c_str(),L"Content-Type:"))
        headers+=L"Content-Type: application/x-www-form-urlencoded\r\n";
    if(!HttpSendRequestW(http.h,headers.empty()?nullptr:headers.c_str(),DWORD(headers.size()),
        body.empty()?nullptr:const_cast<BYTE*>(body.data()),DWORD(body.size())))
        return fail(L"711 发送请求失败!");
    DWORD len=sizeof result.code;
    if(!HttpQueryInfoW(http.h,HTTP_QUERY_STATUS_CODE|HTTP_QUERY_FLAG_NUMBER,&result.code,&len,nullptr))
        return fail(L"712 服务器未响应!");
    result.headers=header(http.h,HTTP_QUERY_RAW_HEADERS_CRLF);
    result.range=header(http.h,HTTP_QUERY_CONTENT_RANGE);
    result.location=header(http.h,HTTP_QUERY_LOCATION);
    result.status=std::to_wstring(result.code)+L" "+header(http.h,HTTP_QUERY_STATUS_TEXT);
    DWORD index=0;
    for(;;){
        auto previous=index;
        auto item=header(http.h,HTTP_QUERY_SET_COOKIE,&index);
        if(item.empty()||index<=previous)break;
        if(!result.cookies.empty())result.cookies+=L"; ";
        result.cookies+=item.substr(0,item.find(L';'));
    }
    if(method!=2){
        BYTE chunk[32768];
        for(;;){
            DWORD n=0;
            if(!InternetReadFile(http.h,chunk,sizeof chunk,&n)||result.body.size()+n>256u*1024u*1024u)
                return fail(L"713 读取数据失败!");
            if(!n)break;
            result.body.insert(result.body.end(),chunk,chunk+n);
        }
    }
    return result;
}
inline Text field(int id){
    switch(id){
        case 1:return last.headers;
        case 2:return last.cookies;
        case 3:return last.location;
        case 4:return last.status;
        default:return {};
    }
}
inline bool downloadDialog(const Text& url){
    if(_wcsnicmp(url.c_str(),L"https://",8)&&_wcsnicmp(url.c_str(),L"http://",7))return false;
    static auto dll=LoadLibraryExW(L"shdocvw.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!dll)return false;
    auto fn=reinterpret_cast<HRESULT(WINAPI*)(LPCWSTR)>(GetProcAddress(dll,"DoFileDownload"));
    return fn&&SUCCEEDED(fn(url.c_str()));
}
inline bool download(const Text& url,Text path,int mode,bool resume=false){
    if(path.empty()||mode<0||mode>2)return false;
    if(GetFileAttributesW(path.c_str())!=INVALID_FILE_ATTRIBUTES){
        if(mode==2)return true;
        if(mode==1){
            Text ext=PathFindExtensionW(path.c_str()),base=path.substr(0,path.size()-ext.size());
            unsigned i=0;
            do{
                if(++i>9999)return false;
                path=base+L"("+std::to_wstring(i)+L")"+ext;
            }while(GetFileAttributesW(path.c_str())!=INVALID_FILE_ATTRIBUTES);
        }
    }
    struct Source {
        HANDLE handle=INVALID_HANDLE_VALUE;
        void close(){if(handle!=INVALID_HANDLE_VALUE){CloseHandle(handle);handle=INVALID_HANDLE_VALUE;}}
        ~Source(){close();}
    } source;
    LARGE_INTEGER prior{};
    if(resume){
        source.handle=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
        if(source.handle!=INVALID_HANDLE_VALUE){
            if(!GetFileSizeEx(source.handle,&prior))return false;
        }else if(GetLastError()!=ERROR_FILE_NOT_FOUND)return false;
    }
    Text range=prior.QuadPart?L"Range: bytes="+std::to_wstring(prior.QuadPart)+L"-":L"";
    auto response=request(url,0,{},L"",range,false,L"",30,true,true);
    if(response.code==206){
        long long first=0,last=0,total=0;
        if(!prior.QuadPart||swscanf(response.range.c_str(),L"bytes %lld-%lld/%lld",&first,&last,&total)!=3||
            first!=prior.QuadPart||last<first||total<=last||uint64_t(last-first)+1!=response.body.size())return false;
    }else if(response.code!=200)return false;
    // Only replace the destination after the complete response has been saved.
    auto temp=path+L".yc-"+std::to_wstring(GetCurrentProcessId())+L"-"+std::to_wstring(GetCurrentThreadId());
    HANDLE file=CreateFileW(temp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(file==INVALID_HANDLE_VALUE)return false;
    DWORD count=0;
    bool ok=true;
    if(response.code==206){
        BYTE chunk[32768];
        for(auto remaining=prior.QuadPart;ok&&remaining>0;){
            DWORD length=DWORD(std::min<long long>(sizeof chunk,remaining)),n=0;
            ok=ReadFile(source.handle,chunk,length,&n,nullptr)&&n==length&&WriteFile(file,chunk,n,&count,nullptr)&&count==n;
            remaining-=length;
        }
    }
    if(ok)ok=WriteFile(file,response.body.data(),DWORD(response.body.size()),&count,nullptr)&&count==response.body.size();
    if(!CloseHandle(file))ok=false;
    // Windows can deny replacement while the original is still open, even
    // when it was opened with FILE_SHARE_DELETE.
    source.close();
    if(ok&&MoveFileExW(temp.c_str(),path.c_str(),mode==0?MOVEFILE_REPLACE_EXISTING:0))return true;
    DeleteFileW(temp.c_str());
    return false;
}
}
