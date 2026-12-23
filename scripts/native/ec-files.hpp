#pragma once
#include <shlwapi.h>
#include <winioctl.h>

namespace yc_files {
struct Handle {
    HANDLE h;
    ~Handle(){if(h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
inline bool makeDir(const Text& path){
    if(path.empty())return false;
    wchar_t full[32768]{};
    DWORD n=GetFullPathNameW(path.c_str(),32768,full,nullptr);
    if(!n||n>=32768)return false;
    const auto error=SHCreateDirectoryExW(nullptr,full,nullptr);
    if(error==ERROR_SUCCESS)return true;
    DWORD attr=GetFileAttributesW(full);
    return attr!=INVALID_FILE_ATTRIBUTES&&(attr&FILE_ATTRIBUTE_DIRECTORY);
}
inline int create(const Text& path,int count){
    if(count<0||path.empty())return ERROR_INVALID_PARAMETER;
    auto last=path.find_last_of(L"\\/");
    if(last!=Text::npos&&last>0)makeDir(path.substr(0,last));
    Handle file{CreateFileW(path.c_str(),GENERIC_WRITE,0,nullptr,OPEN_ALWAYS,FILE_ATTRIBUTE_ARCHIVE,nullptr)};
    if(file.h==INVALID_HANDLE_VALUE)return GetLastError();
    LARGE_INTEGER size{};size.QuadPart=count;
    if(!SetFilePointerEx(file.h,size,nullptr,FILE_BEGIN)||!SetEndOfFile(file.h))return GetLastError();
    return 1;
}
inline bool parseTime(const Text& s,FILETIME& time){
    if(s.empty())return true;
    SYSTEMTIME st{};
    if(swscanf(s.c_str(),L"%hu-%hu-%hu %hu:%hu:%hu",&st.wYear,&st.wMonth,&st.wDay,&st.wHour,&st.wMinute,&st.wSecond)!=6)return false;
    SYSTEMTIME utc{};
    return TzSpecificLocalTimeToSystemTime(nullptr,&st,&utc)&&SystemTimeToFileTime(&utc,&time);
}
inline bool setTime(const Text& path,const Text& created,const Text& modified,const Text& accessed){
    FILETIME c{},m{},a{};
    if(!parseTime(created,c)||!parseTime(modified,m)||!parseTime(accessed,a))return false;
    Handle file{CreateFileW(path.c_str(),FILE_WRITE_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS,nullptr)};
    return file.h!=INVALID_HANDLE_VALUE&&SetFileTime(file.h,created.empty()?nullptr:&c,accessed.empty()?nullptr:&a,modified.empty()?nullptr:&m);
}
inline Text measure(const Text& path,bool friendly){
    auto size=yc_ec::fileSize(yc_ec::utf16(path));
    if(!friendly||!size)return std::to_wstring(size);
    wchar_t buf[128]{};
    if(!StrFormatByteSizeW(size,buf,128))return {};
    Text result(buf);
    for(auto unit:{L"字节",L"bytes",L"Bytes"}){
        auto pos=result.find(unit);if(pos!=Text::npos)result.replace(pos,wcslen(unit),L"B");
    }
    return result;
}
inline Text version(const Text& file,int kind){
    static const wchar_t* names[]={L"FileVersion",L"CompanyName",L"FileDescription",L"InternalName",
        L"LegalCopyright",L"LegalTrademarks",L"OriginalFilename",L"ProductName",L"Comments",L"PrivateBuild",L"SpecialBuild",L"",L"ProductVersion"};
    if(kind<0||kind>12||file.empty())return {};
    DWORD unused=0,n=GetFileVersionInfoSizeW(file.c_str(),&unused);
    if(!n||n>64*1024*1024)return {};
    Bytes block(n);
    if(!GetFileVersionInfoW(file.c_str(),0,n,block.data()))return {};
    UINT len=0;
    auto query=[&](const wchar_t* path,size_t unit)->void*{
        void* p=nullptr;
        if(!VerQueryValueW(block.data(),path,&p,&len)||!p)return nullptr;
        auto ptr=uintptr_t(p),base=uintptr_t(block.data());
        if(ptr<base||ptr-base>n||len>(n-(ptr-base))/unit)return nullptr;
        return p;
    };
    if(kind==0){
        auto info=static_cast<VS_FIXEDFILEINFO*>(query(L"\\",1));
        if(info&&len>=sizeof(*info)&&info->dwSignature==0xFEEF04BD){
            DWORD a=info->dwFileVersionMS,b=info->dwFileVersionLS;
            return std::to_wstring(HIWORD(a))+L"."+std::to_wstring(LOWORD(a))+L"."+std::to_wstring(HIWORD(b))+L"."+std::to_wstring(LOWORD(b));
        }
    }
    auto langs=static_cast<WORD*>(query(L"\\VarFileInfo\\Translation",1));
    if(!langs)return {};
    const UINT pairs=len/4;
    for(UINT i=0;i<pairs;i++){
        wchar_t path[160]{};
        if(kind==11){VerLanguageNameW(langs[2*i],path,160);return path;}
        swprintf(path,160,L"\\StringFileInfo\\%04x%04x\\%ls",langs[2*i],langs[2*i+1],names[kind]);
        auto value=static_cast<wchar_t*>(query(path,2));
        if(value&&len)return Text(value,len-(value[len-1]==0));
    }
    return {};
}
inline bool is64(const Text& path){
    DWORD kind=0;
    if(GetBinaryTypeW(path.c_str(),&kind))return kind==SCS_64BIT_BINARY;
    // GetBinaryType rejects DLLs. Read only the PE header, never load the image.
    Handle file{CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,0,nullptr)};
    if(file.h==INVALID_HANDLE_VALUE||GetFileType(file.h)!=FILE_TYPE_DISK)return false;
    DWORD count=0,signature=0;
    IMAGE_DOS_HEADER dos{};IMAGE_FILE_HEADER header{};WORD magic=0;
    auto read=[&](void* p,DWORD n){return ReadFile(file.h,p,n,&count,nullptr)&&count==n;};
    if(!read(&dos,sizeof dos)||dos.e_magic!=IMAGE_DOS_SIGNATURE||dos.e_lfanew<int(sizeof dos))return false;
    LARGE_INTEGER pos{};pos.QuadPart=dos.e_lfanew;
    return SetFilePointerEx(file.h,pos,nullptr,FILE_BEGIN)&&read(&signature,sizeof signature)&&signature==IMAGE_NT_SIGNATURE&&
           read(&header,sizeof header)&&header.SizeOfOptionalHeader>=sizeof(IMAGE_OPTIONAL_HEADER64)&&
           read(&magic,sizeof magic)&&magic==IMAGE_NT_OPTIONAL_HDR64_MAGIC;
}
inline Bytes symlink(const Text& path){
    Handle file{CreateFileW(path.c_str(),0,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_BACKUP_SEMANTICS,nullptr)};
    if(file.h==INVALID_HANDLE_VALUE)return {};
    Bytes data(MAXIMUM_REPARSE_DATA_BUFFER_SIZE);
    DWORD n=0,tag=0;
    if(!DeviceIoControl(file.h,FSCTL_GET_REPARSE_POINT,nullptr,0,data.data(),DWORD(data.size()),&n,nullptr)||n<20)return {};
    memcpy(&tag,data.data(),4);
    if(tag!=IO_REPARSE_TAG_SYMLINK&&tag!=IO_REPARSE_TAG_MOUNT_POINT)return {};
    WORD offset=0,len=0;
    memcpy(&offset,data.data()+8,2);
    memcpy(&len,data.data()+10,2);
    const size_t start=(tag==IO_REPARSE_TAG_SYMLINK?20:16)+offset;
    if((len&1)||start+len>n)return {};
    Bytes text(data.begin()+start,data.begin()+start+len);text.resize(len+2);
    return text;
}
inline Bytes guid(){
    GUID value{};
    if(FAILED(CoCreateGuid(&value)))return {};
    Bytes data(sizeof value);memcpy(data.data(),&value,sizeof value);return data;
}
inline Text guidText(const Bytes& data,bool braces){
    if(data.size()!=sizeof(GUID))return {};
    GUID value{};memcpy(&value,data.data(),sizeof value);
    wchar_t text[40]{};
    if(!StringFromGUID2(value,text,40))return {};
    return braces?Text(text):Text(text+1,36);
}
}
