#include <windows.h>
#include <shobjidl.h>
#include <cstring>
#include <cstdio>

// Test use only. This utility never opens or deletes the default jump list.
// Its only accepted identities have our test prefix and a fresh UUID v4.
int main(int argc,char** argv){
    constexpr char prefix[]="ycIDE.EC.Jump.";
    if(argc!=3||(strcmp(argv[1],"prepare")&&strcmp(argv[1],"cleanup")))return 10;
    if(strncmp(argv[2],prefix,sizeof(prefix)-1))return 11;
    const char* uuid=argv[2]+sizeof(prefix)-1;
    if(strlen(uuid)!=32||strspn(uuid,"0123456789abcdef")!=32||uuid[12]!='4'||
       !strchr("89ab",uuid[16]))return 12;
    wchar_t app[64]{};
    if(!MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,argv[2],-1,app,64))return 13;
    if(FAILED(SetCurrentProcessExplicitAppUserModelID(app)))return 14;
    PWSTR observed=nullptr;
    if(FAILED(GetCurrentProcessExplicitAppUserModelID(&observed))||!observed)return 15;
    bool same=wcscmp(observed,app)==0;
    CoTaskMemFree(observed);
    if(!same||FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 16;
    ICustomDestinationList* list=nullptr;
    HRESULT status=CoCreateInstance(__uuidof(DestinationList),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&list));
    if(SUCCEEDED(status)){
        status=list->SetAppID(app);
        if(SUCCEEDED(status)&&!strcmp(argv[1],"cleanup"))status=list->DeleteList(app);
        list->Release();
    }
    CoUninitialize();
    if(FAILED(status))fprintf(stderr,"Jump list %s failed (0x%08lx)\n",argv[1],(unsigned long)status);
    return FAILED(status)?17:0;
}
