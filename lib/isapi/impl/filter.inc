using Context=HTTP_FILTER_CONTEXT;
bool Filter::version(intptr_t addr,int flags,const wchar_t* desc){
    auto p=(HTTP_FILTER_VERSION*)addr;if(!p)return false;
    p->dwFilterVersion=HTTP_FILTER_REVISION;p->dwFlags=flags;
    lstrcpynA(p->lpszFilterDesc,narrow(desc).c_str(),sizeof p->lpszFilterDesc);return true;
}
void Filter::init(intptr_t h,int n,intptr_t p){ctx=(void*)h;event=n;data=(void*)p;}
bool Filter::secure(){return ctx&&((Context*)ctx)->fIsSecurePort;}
Text Filter::variable(const wchar_t* name){
    auto c=(Context*)ctx;if(!c||!c->GetServerVariable)return {};
    auto k=narrow(name);return query([&](char* p,DWORD* n){return c->GetServerVariable(c,k.data(),p,n);});
}
bool Filter::add(const wchar_t* name,const wchar_t* value){
    return clean(name)&&clean(value)&&headers((Text(name)+L": "+value+L"\r\n").c_str());
}
bool Filter::headers(const wchar_t* t){
    auto c=(Context*)ctx;auto b=narrow(t);return c&&c->AddResponseHeaders&&c->AddResponseHeaders(c,b.data(),0);
}
bool Filter::write(const Bytes& b){
    auto c=(Context*)ctx;DWORD n=DWORD(b.size());return c&&c->WriteClient&&c->WriteClient(c,(void*)b.data(),&n,0)&&n==b.size();
}
intptr_t Filter::allocate(int n){
    auto c=(Context*)ctx;return c&&c->AllocMem&&n>0?(intptr_t)c->AllocMem(c,n,0):0;
}
bool Filter::support(int cmd,intptr_t a,intptr_t b,intptr_t d){
    auto c=(Context*)ctx;return c&&c->ServerSupportFunction&&c->ServerSupportFunction(c,SF_REQ_TYPE(cmd),(void*)a,b,d);
}
bool Filter::raw(long long* ptr,int* n,int* cap){
    if(!data||(event!=SF_NOTIFY_READ_RAW_DATA&&event!=SF_NOTIFY_SEND_RAW_DATA))return false;
    auto p=(HTTP_FILTER_RAW_DATA*)data;
    if(ptr)*ptr=(intptr_t)p->pvInData;if(n)*n=p->cbInData;if(cap)*cap=p->cbInBuffer;return true;
}
static HTTP_FILTER_PREPROC_HEADERS* headerData(Filter& f){
    return f.event==SF_NOTIFY_PREPROC_HEADERS||f.event==SF_NOTIFY_SEND_RESPONSE?(HTTP_FILTER_PREPROC_HEADERS*)f.data:nullptr;
}
int Filter::status(int code){
    auto h=headerData(*this);if(!h)return 0;
    if(code>=0)h->HttpStatus=code;return h->HttpStatus;
}
Text Filter::header(const wchar_t* name){
    auto h=headerData(*this);if(!ctx||!h||!h->GetHeader)return {};
    auto k=narrow(name);return query([&](char* p,DWORD* n){return h->GetHeader((Context*)ctx,k.data(),p,n);});
}
bool Filter::set(const wchar_t* name,const wchar_t* value,bool add){
    auto h=headerData(*this);if(!ctx||!h||!clean(name)||!clean(value))return false;
    auto fn=add?h->AddHeader:h->SetHeader;auto k=narrow(name),v=narrow(value);
    return fn&&fn((Context*)ctx,k.data(),v.data());
}
bool Filter::auth(Output user,Output password){
    if(event!=SF_NOTIFY_AUTHENTICATION||!data)return false;
    auto p=(HTTP_FILTER_AUTHENT*)data;emit(user,p->pszUser);emit(password,p->pszPassword);return true;
}
bool Filter::authSet(const wchar_t* user,const wchar_t* password){
    if(event!=SF_NOTIFY_AUTHENTICATION||!data)return false;
    auto p=(HTTP_FILTER_AUTHENT*)data;
    auto u=narrow(user?user:L""),v=narrow(password?password:L"");
    if(user&&(!p->pszUser||u.size()>=p->cbUserBuff))return false;
    if(password&&(!p->pszPassword||v.size()>=p->cbPasswordBuff))return false;
    if(user)memcpy(p->pszUser,u.c_str(),u.size()+1);
    if(password)memcpy(p->pszPassword,v.c_str(),v.size()+1);return true;
}
Text Filter::mapping(const wchar_t* url,const wchar_t* path){
    if(event!=SF_NOTIFY_URL_MAP||!data)return {};
    auto p=(HTTP_FILTER_URL_MAP*)data;if(*url&&wide(p->pszURL)!=url)return {};
    if(path){
        auto v=narrow(path);if(!p->pszPhysicalPath||v.size()>=p->cbPathBuff)return {};
        memcpy(p->pszPhysicalPath,v.c_str(),v.size()+1);
    }
    return wide(p->pszPhysicalPath);
}
bool Filter::log(Output a,Output b,Output c,Output d,Output e,Output f,int* g,int* h,int* i,int* j,int* k){
    if(event!=SF_NOTIFY_LOG||!data)return false;
    auto p=(HTTP_FILTER_LOG*)data;
    emit(a,p->pszClientHostName);emit(b,p->pszClientUserName);emit(c,p->pszServerName);
    emit(d,p->pszOperation);emit(e,p->pszTarget);emit(f,p->pszParameters);
    if(g)*g=p->dwHttpStatus;if(h)*h=p->dwWin32Status;if(i)*i=p->dwBytesSent;
    if(j)*j=p->dwBytesRecvd;if(k)*k=p->msTimeForProcessing;return true;
}
bool Filter::logSet(const wchar_t* a,const wchar_t* b,const wchar_t* c,const wchar_t* d,const wchar_t* e,const wchar_t* f,int g,int h,int i,int j,int k){
    if(event!=SF_NOTIFY_LOG||!data)return false;
    auto p=(HTTP_FILTER_LOG*)data;
    auto change=[&](const char*& dest,const wchar_t* src){
        if(!src)return true;if(!clean(src))return false;
        auto s=narrow(src);auto buffer=(char*)allocate(int(s.size()+1));if(!buffer)return false;
        memcpy(buffer,s.c_str(),s.size()+1);dest=buffer;return true;
    };
    auto tmp=*p;
    if(!change(tmp.pszClientHostName,a)||!change(tmp.pszClientUserName,b)||!change(tmp.pszServerName,c)
       ||!change(tmp.pszOperation,d)||!change(tmp.pszTarget,e)||!change(tmp.pszParameters,f))return false;
    if(g>=0)tmp.dwHttpStatus=g;if(h>=0)tmp.dwWin32Status=h;if(i>=0)tmp.dwBytesSent=i;
    if(j>=0)tmp.dwBytesRecvd=j;if(k>=0)tmp.msTimeForProcessing=k;*p=tmp;return true;
}
bool Filter::denied(Output a,Output b,int* reason){
    if(event!=SF_NOTIFY_ACCESS_DENIED||!data)return false;
    auto p=(HTTP_FILTER_ACCESS_DENIED*)data;emit(a,p->pszURL);emit(b,p->pszPhysicalPath);
    if(reason)*reason=p->dwReason;return true;
}
