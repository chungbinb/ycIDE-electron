#pragma once
#include "ec-local-file.hpp"

namespace yc_rar {
// Use the built-in Windows libarchive. The 32-bit system DLL exports
// decorated stdcall names, unlike the 64-bit one. Only enable RAR readers.
#ifdef _WIN64
#define YC_ARCHIVE_NAME(name,count) #name
#else
#define YC_ARCHIVE_NAME(name,count) "_" #name "@" #count
#endif
#define YC_ARCHIVE_FN(result,name,count,...) \
    using type_##name=result(WINAPI*)(__VA_ARGS__); \
    type_##name name=dll?reinterpret_cast<type_##name>(GetProcAddress(dll,YC_ARCHIVE_NAME(name,count))):nullptr

struct Api {
    HMODULE dll=LoadLibraryExW(L"archiveint.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    YC_ARCHIVE_FN(void*,archive_read_new,0);
    YC_ARCHIVE_FN(int,archive_read_free,4,void*);
    YC_ARCHIVE_FN(int,archive_read_support_format_rar,4,void*);
    YC_ARCHIVE_FN(int,archive_read_support_format_rar5,4,void*);
    YC_ARCHIVE_FN(int,archive_read_open_filename_w,12,void*,const wchar_t*,size_t);
    YC_ARCHIVE_FN(int,archive_read_next_header,8,void*,void**);
    YC_ARCHIVE_FN(intptr_t,archive_read_data,12,void*,void*,size_t);
    YC_ARCHIVE_FN(int,archive_read_close,4,void*);
    YC_ARCHIVE_FN(unsigned short,archive_entry_filetype,4,void*);
    YC_ARCHIVE_FN(int64_t,archive_entry_size,4,void*);
    YC_ARCHIVE_FN(int,archive_entry_size_is_set,4,void*);
    YC_ARCHIVE_FN(const wchar_t*,archive_entry_pathname_w,4,void*);
    YC_ARCHIVE_FN(const wchar_t*,archive_entry_hardlink_w,4,void*);
    YC_ARCHIVE_FN(const wchar_t*,archive_entry_symlink_w,4,void*);
    YC_ARCHIVE_FN(int,archive_entry_is_encrypted,4,void*);
    bool ready()const{
        return archive_read_new&&archive_read_free&&archive_read_support_format_rar&&
            archive_read_support_format_rar5&&archive_read_open_filename_w&&archive_read_next_header&&
            archive_read_data&&archive_read_close&&archive_entry_filetype&&archive_entry_size&&
            archive_entry_size_is_set&&archive_entry_pathname_w&&archive_entry_hardlink_w&&
            archive_entry_symlink_w&&archive_entry_is_encrypted;
    }
};
#undef YC_ARCHIVE_FN
#undef YC_ARCHIVE_NAME

struct Reader {
    const Api& api;
    void* archive;
    ~Reader(){if(archive)api.archive_read_free(archive);}
};
using yc_local_file::File;
using yc_local_file::OrdinalLess;
using yc_local_file::component;
using yc_local_file::relative;
using yc_local_file::localPath;
using yc_local_file::Paths;

// libarchive builds shipped with some Windows versions do not verify RAR4
// payload CRCs. Check every header and file independently before any writes.
struct Invalid {};
inline void check(bool ok){if(!ok)throw Invalid{};}
inline DWORD crc(const void* data,size_t length){
    using Compute=DWORD(WINAPI*)(DWORD,const void*,DWORD);
    static auto fn=reinterpret_cast<Compute>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"),"RtlComputeCrc32"));
    check(fn&&length<=MAXDWORD);
    return length?fn(0,data,DWORD(length)):0;
}
struct Cursor {
    const unsigned char *p,*end;
    size_t remaining()const{return size_t(end-p);}
    const unsigned char* take(uint64_t count){
        check(count<=remaining());
        auto start=p;p+=size_t(count);return start;
    }
    unsigned byte(){return *take(1);}
    unsigned u16(){auto s=take(2);return s[0]+(unsigned(s[1])<<8);}
    DWORD u32(){DWORD n;memcpy(&n,take(4),4);return n;}
    uint64_t var(){
        uint64_t n=0;
        for(int shift=0;shift<63;shift+=7){
            unsigned b=byte();
            n|=uint64_t(b&127)<<shift;
            if(!(b&128))return n;
        }
        throw Invalid{};
    }
    Text text(uint64_t length,UINT cp){
        check(length&&length<=65535);
        auto raw=reinterpret_cast<const char*>(take(length));
        check(!memchr(raw,0,size_t(length)));
        int n=MultiByteToWideChar(cp,MB_ERR_INVALID_CHARS,raw,int(length),nullptr,0);
        check(n>0);
        Text result(n,0);
        check(MultiByteToWideChar(cp,MB_ERR_INVALID_CHARS,raw,int(length),result.data(),n)==n);
        return result;
    }
};
struct Entry {
    Text name;
    bool dir;
    DWORD checksum;
    size_t size,offset;
};
struct Manifest {
    bool v5;
    std::vector<Entry> entries;
    std::set<Text,OrdinalLess> paths;
    size_t total=0,nameUnits=0;
    int files=0;
    void add(Text name,bool dir,uint64_t size,DWORD checksum){
        std::replace(name.begin(),name.end(),L'/',L'\\');
        if(dir&&!name.empty()&&name.back()==L'\\')name.pop_back();
        nameUnits+=name.size();
        check(nameUnits<=16*1024*1024);
        check(relative(name)&&entries.size()<65536&&paths.insert(name).second);
        check(size<=256u*1024*1024-total&&(!dir||size==0));
        entries.push_back({std::move(name),dir,checksum,size_t(size),total});
        total+=size_t(size);
        if(!dir)++files;
    }
    void parse4(Cursor c){
        bool main=false;
        while(c.remaining()){
            auto sum=c.u16();
            auto start=c.p;
            auto type=c.byte(),flags=c.u16(),length=c.u16();
            check(length>=7&&length-7<=c.remaining()&&(crc(start,length-2)&65535)==sum);
            Cursor body{c.p,c.p+length-7};
            c.take(length-7);
            uint64_t packed=flags&0x8000?body.u32():0;
            if(type==0x73){
                check(!main&&!(flags&0x81)); // no volume sets or encrypted headers
                main=true;
            }else if(type==0x74){
                check(main&&!(flags&7)); // no split files or encrypted data
                uint64_t size=body.u32();
                auto host=body.byte();
                auto checksum=body.u32();
                body.take(6);
                auto nameLen=body.u16();
                auto attributes=body.u32();
                check(host==3?((attributes&0170000)==0100000||(attributes&0170000)==0040000):!(attributes&FILE_ATTRIBUTE_REPARSE_POINT));
                if(flags&0x100){
                    packed|=uint64_t(body.u32())<<32;
                    size|=uint64_t(body.u32())<<32;
                }
                check(nameLen<=body.remaining());
                auto zero=static_cast<const unsigned char*>(memchr(body.p,0,nameLen));
                check(!zero||(flags&0x200));
                // The Unicode variant carries an OEM fallback followed by
                // compressed Unicode. Use the system reader's decoded name.
                auto label=body.text(zero?size_t(zero-body.p):nameLen,(flags&0x200)&&!zero?CP_UTF8:CP_OEMCP);
                add(label,(flags&0xe0)==0xe0,size,checksum);
            }else if(type==0x7b){
                check(main&&!(flags&1)&&!packed&&!c.remaining());
                return;
            }else check(main&&(type==0x75||type==0x7a));
            c.take(packed);
        }
        throw Invalid{};
    }
    void parse5(Cursor c){
        bool main=false;
        while(c.remaining()){
            auto sum=c.u32();
            auto start=c.p;
            auto length=c.var();
            check(length&&length<=2*1024*1024&&length<=c.remaining());
            Cursor h{c.p,c.p+size_t(length)};
            c.take(length);
            check(crc(start,size_t(c.p-start))==sum);
            auto type=h.var(),flags=h.var();
            check(!(flags&0x18));
            auto extra=flags&1?h.var():0;
            auto packed=flags&2?h.var():0;
            check(extra<=h.remaining());
            h.end-=size_t(extra);
            if(type==1){
                check(!main&&!(h.var()&1));
                main=true;
            }else if(type==2){
                check(main);
                auto info=h.var(),size=h.var(),attributes=h.var();
                check(!(info&8)&&((info&4)||(info&1)));
                if(info&2)h.take(4);
                auto checksum=info&4?h.u32():0;
                h.var(); // compression information
                auto host=h.var();
                check(host==1?((attributes&0170000)==0100000||(attributes&0170000)==0040000):!(attributes&FILE_ATTRIBUTE_REPARSE_POINT));
                auto name=h.text(h.var(),CP_UTF8);
                Cursor fields{h.end,c.p};
                while(fields.remaining()){
                    auto n=fields.var();
                    check(n&&n<=fields.remaining());
                    Cursor item{fields.p,fields.p+size_t(n)};
                    auto id=item.var();
                    check(id!=1&&id!=5); // encryption, filesystem redirection
                    fields.take(n);
                }
                add(name,(info&1)!=0,size,checksum);
            }else if(type==5){
                check(main&&!packed&&!c.remaining()&&!(h.var()&1));
                return;
            }else check(main&&type==3);
            c.take(packed);
        }
        throw Invalid{};
    }
    void parse(const unsigned char* data,size_t length){
        check(length>=8&&!memcmp(data,"Rar!\x1a\x07",6)&&(!data[6]||(data[6]==1&&!data[7])));
        v5=data[6]==1;
        if(v5)parse5({data+8,data+length});
        else parse4({data+7,data+length});
        check(!entries.empty());
    }
};

inline bool decode(const Api& api,const Text& archive,Manifest& manifest,Bytes& data){
    if(!api.ready())return false;
    Reader reader{api,api.archive_read_new()};
    auto r=reader.archive;
    if(!r||api.archive_read_support_format_rar(r)!=0||api.archive_read_support_format_rar5(r)!=0||
       api.archive_read_open_filename_w(r,archive.c_str(),65536)!=0)return false;
    void* entry=nullptr;
    std::set<Text,OrdinalLess> names;
    for(auto& item:manifest.entries){
        if(api.archive_read_next_header(r,&entry)||!entry)return false;
        check(!api.archive_entry_is_encrypted(entry)&&!api.archive_entry_symlink_w(entry)&&
              !api.archive_entry_hardlink_w(entry));
        unsigned type=api.archive_entry_filetype(entry);
        check(type==(item.dir?0040000u:0100000u));
        if(!manifest.v5){
            auto raw=api.archive_entry_pathname_w(entry);
            check(raw!=nullptr);
            Text name(raw);
            std::replace(name.begin(),name.end(),L'/',L'\\');
            if(item.dir&&!name.empty()&&name.back()==L'\\')name.pop_back();
            check(relative(name)&&names.insert(name).second);
            item.name=std::move(name);
        }
        if(item.dir)continue;
        check(api.archive_entry_size_is_set(entry)&&api.archive_entry_size(entry)==int64_t(item.size));
        size_t got=0;
        while(got<item.size){
            auto n=api.archive_read_data(r,data.data()+item.offset+got,item.size-got);
            if(n<=0||size_t(n)>item.size-got)return false;
            got+=size_t(n);
        }
        unsigned char extra;
        if(api.archive_read_data(r,&extra,1)!=0)return false;
    }
    return api.archive_read_next_header(r,&entry)==1&&api.archive_read_close(r)==0;
}

// Older Windows libarchive versions cannot decode some ordinary RAR5
// Huffman tables. Use only the installed console UnRAR in print mode.
// No shell, environment-based executable lookup, member names or extraction
// destination go into the command. The helper never writes output files.
inline bool printArchive(const Text& archive,Bytes& data){
    wchar_t sys[MAX_PATH];
    auto n=GetSystemWindowsDirectoryW(sys,MAX_PATH);
    if(n<3||n>=MAX_PATH)return false;
    Text dir=Text(sys,3)+L"Program Files\\WinRAR";
    Text exe=dir+L"\\UnRAR.exe";
    Paths install;
    if(!install.folder(dir,false))return false;
    DWORD attr=GetFileAttributesW(exe.c_str());
    if(attr==INVALID_FILE_ATTRIBUTES||(attr&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))return false;
    Text cmd=L"\""+exe+L"\" p -cfg- -inul -p- -- \""+archive+L"\"";
    SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
    File input,output,sink;
    if(!CreatePipe(&input.h,&output.h,&sa,65536)||!SetHandleInformation(input.h,HANDLE_FLAG_INHERIT,0))return false;
    sink.h=CreateFileW(L"NUL",GENERIC_READ|GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,nullptr);
    if(sink.h==INVALID_HANDLE_VALUE)return false;
    STARTUPINFOEXW si{};
    si.StartupInfo.cb=sizeof(si);
    si.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput=si.StartupInfo.hStdError=sink.h;
    si.StartupInfo.hStdOutput=output.h;
    SIZE_T length=0;
    InitializeProcThreadAttributeList(nullptr,1,0,&length);
    Bytes storage(length);
    si.lpAttributeList=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
    if(!InitializeProcThreadAttributeList(si.lpAttributeList,1,0,&length))return false;
    PROCESS_INFORMATION pi{};
    HANDLE list[]={sink.h,output.h};
    bool started=UpdateProcThreadAttribute(si.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,list,sizeof(list),nullptr,nullptr)&&
        CreateProcessW(exe.c_str(),cmd.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,
                       nullptr,dir.c_str(),&si.StartupInfo,&pi);
    DeleteProcThreadAttributeList(si.lpAttributeList);
    if(!started)return false;
    File process{pi.hProcess},thread{pi.hThread};
    size_t used=0;
    auto begin=GetTickCount64();
    while(GetTickCount64()-begin<60000){
        DWORD available=0;
        if(!PeekNamedPipe(input.h,nullptr,0,nullptr,&available,nullptr)||available>data.size()-used)break;
        if(available){
            DWORD got=0;
            if(!ReadFile(input.h,data.data()+used,available,&got,nullptr)||!got)break;
            used+=got;
        }else if(WaitForSingleObject(process.h,1)==WAIT_OBJECT_0){
            DWORD code=1;
            if(!GetExitCodeProcess(process.h,&code)||code)return false;
            if(!PeekNamedPipe(input.h,nullptr,0,nullptr,&available,nullptr))return false;
            if(!available)return used==data.size();
        }
    }
    TerminateProcess(process.h,1);
    WaitForSingleObject(process.h,1000);
    return false;
}

struct View {
    const unsigned char* data;
    ~View(){if(data)UnmapViewOfFile(data);}
};
inline int run(int mode,const Text& input,const Text& target){
    try{
        if(mode<0||mode>2)return 0;
        const Text archive=localPath(input);
        if(archive.size()<=3)return 0;
        Paths paths;
        Text parent=archive.substr(0,archive.rfind(L'\\')+1);
        if(!paths.folder(parent,false))return 0;
        File lock{CreateFileW(archive.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
                              FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
        BY_HANDLE_FILE_INFORMATION info{};
        if(lock.h==INVALID_HANDLE_VALUE||!GetFileInformationByHandle(lock.h,&info)||
            (info.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||
            info.nFileSizeHigh||info.nFileSizeLow<8)return 0;
        File map{CreateFileMappingW(lock.h,nullptr,PAGE_READONLY,0,0,nullptr)};
        if(!map.h)return 0;
        View view{static_cast<const unsigned char*>(MapViewOfFile(map.h,FILE_MAP_READ,0,0,0))};
        if(!view.data)return 0;
        Manifest manifest;
        manifest.parse(view.data,info.nFileSizeLow);
        // Hold the complete bounded payload until both directory information
        // and integrity checks succeed. Never extract partially verified data.
        Bytes data(manifest.total+1);
        static const Api api;
        if(!decode(api,archive,manifest,data)){
            data.resize(manifest.total);
            if(!printArchive(archive,data))return 0;
            data.resize(manifest.total+1);
        }
        for(const auto& item:manifest.entries)if(!item.dir&&crc(data.data()+item.offset,item.size)!=item.checksum)return 0;
        if(mode==0)return 1;
        if(mode==1)return manifest.files;
        auto root=target.empty()?parent:localPath(target);
        if(root.empty())return 0;
        if(root.back()!=L'\\')root+=L'\\';
        for(const auto& item:manifest.entries){
            Text dest=root+item.name;
            if(dest.size()>32760||!paths.folder(item.dir?dest:dest.substr(0,dest.rfind(L'\\')),true))return 0;
            if(item.dir)continue;
            auto file=CreateFileW(dest.c_str(),GENERIC_WRITE|DELETE,0,nullptr,CREATE_NEW,
                                  FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
            if(file==INVALID_HANDLE_VALUE)return 0;
            paths.items.push_back({file,true});
            DWORD got=0;
            if(!WriteFile(file,data.data()+item.offset,DWORD(item.size),&got,nullptr)||got!=item.size)return 0;
        }
        paths.committed=true;
        return 1;
    }catch(const Invalid&){return 0;}
    catch(const std::bad_alloc&){return 0;}
}
}
