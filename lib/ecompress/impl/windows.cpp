// 易语言压缩解压支持库 2.1。所有路径使用 Windows 宽字符，ZIP 内容按块传输。
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../include/yc_ecompress.hpp"
#include <windows.h>
#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <filesystem>
#include <limits>
#include <map>
#include <memory>
#include <set>
#include <share.h>
#include <sys/stat.h>
#include <utility>

// ycIDE 为每个库链接一个实现文件。在本单元编译上游发布的合并版。
#define MINIZ_NO_ZLIB_COMPATIBLE_NAMES
#include "../third_party/miniz/miniz.c"

namespace yczip {
namespace fs = std::filesystem;
using Path=fs::path;
using std::vector;
using std::wstring;
using std::string;
using Size=std::uint64_t;
static std::atomic<bool> utf8{false};
void useUtf8(bool enabled) { utf8.store(enabled); }
Archive& object(const wchar_t* name) {
    static thread_local std::map<wstring,Archive> objects;
    return objects[name?name:L""];
}

namespace {
struct Error { int code; wstring text; };
void check(bool ok,const wstring& why,int result=0) { if (!ok) throw Error{result,why}; }
Path absolutePath(const wchar_t* raw) {
    check(raw && *raw,L"文件或目录名不能为空",-1);
    Path p=fs::absolute(Path(raw)).lexically_normal();
    if (p.has_relative_path() && p.filename().empty()) p=p.parent_path();
    return p;
}
struct NameOrder {
    bool operator()(const wstring& a,const wstring& b) const {
        return CompareStringOrdinal(a.c_str(),-1,b.c_str(),-1,TRUE)==CSTR_LESS_THAN;
    }
};
bool same(const Path& a,const Path& b) {
    if (CompareStringOrdinal(a.c_str(),-1,b.c_str(),-1,TRUE)==CSTR_EQUAL) return true;
    std::error_code ec;
    return fs::equivalent(a,b,ec);
}
void simplePath(const Path& path) {
    DWORD flags=GetFileAttributesW(path.c_str());
    if (flags==INVALID_FILE_ATTRIBUTES) {
        auto error=GetLastError();
        check(error==ERROR_FILE_NOT_FOUND || error==ERROR_PATH_NOT_FOUND,L"无法检查路径 "+path.wstring());
        return;
    }
    check(!(flags&FILE_ATTRIBUTE_REPARSE_POINT),L"不处理链接或重解析点 "+path.wstring());
}
void checkParents(const Path& path) {
    Path p=path.root_path();
    for (const auto& part:path.relative_path()) { p/=part; simplePath(p); }
}
void directories(const Path& path) {
    checkParents(path);
    fs::create_directories(path);
    check(fs::is_directory(path),L"目标路径不是目录 "+path.wstring());
}

// 统一解析两种分隔符，拒绝驱动器、上级目录、设备名和 NTFS 命名数据流。
wstring entryName(wstring name,bool directory,int errorCode) {
    const auto reject=[&](){ throw Error{errorCode,L"压缩包内的名称无效或超出目标目录 "+name}; };
    if (name.empty() || name.size()>32760) reject();
    std::replace(name.begin(),name.end(),L'\\',L'/');
    if (name.front()==L'/' || (!directory && name.back()==L'/')) reject();
    wstring cleaned;
    for (size_t i=0;i<name.size();) {
        size_t end=name.find(L'/',i);
        wstring part=name.substr(i,end==wstring::npos?wstring::npos:end-i);
        i=end==wstring::npos?name.size():end+1;
        if (part.empty() || part==L".") continue;
        if (part.size()>255 || part==L".." || part.back()==L'.' || part.back()==L' ' ||
            part.find_first_of(L":<>\"|?*")!=wstring::npos ||
            std::any_of(part.begin(),part.end(),[](wchar_t c){return c<32;})) reject();
        wstring stem=part.substr(0,part.find(L'.'));
        while (!stem.empty() && stem.back()==L' ') stem.pop_back();
        for (auto& c:stem) if (c>=L'a' && c<=L'z') c-=32;
        if (stem==L"CON" || stem==L"NUL" || stem==L"PRN" || stem==L"AUX" || stem==L"CONIN$" || stem==L"CONOUT$" ||
            (stem.size()==4 && (stem.compare(0,3,L"COM")==0 || stem.compare(0,3,L"LPT")==0)
              && std::wcschr(L"0123456789¹²³",stem[3]))) reject();
        if (!cleaned.empty()) cleaned+=L'/';
        cleaned+=part;
    }
    if (cleaned.empty()) reject();
    return cleaned;
}

string encode(const wstring& name,bool unicode) {
    UINT cp=unicode?CP_UTF8:936;
    BOOL changed=FALSE;
    DWORD flags=unicode?WC_ERR_INVALID_CHARS:WC_NO_BEST_FIT_CHARS;
    auto cvt=[&](char* dst,int n) { return WideCharToMultiByte(cp,flags,name.data(),int(name.size()),dst,n,nullptr,unicode?nullptr:&changed); };
    int n=cvt(nullptr,0);
    check(n>0 && n<=65535,L"文件名无法写入 ZIP "+name);
    string s(n,0);
    check(cvt(s.data(),n)==n && !changed,L"GBK 无法表示文件名，请启用 UTF-8 "+name);
    return s;
}
wstring decode(mz_zip_archive& zip,mz_uint index,bool unicode) {
    auto len=mz_zip_reader_get_filename(&zip,index,nullptr,0);
    check(len>1,L"压缩包内存在空文件名");
    string name(len,0);
    check(mz_zip_reader_get_filename(&zip,index,name.data(),len)==len && name.find('\0')==len-1,L"无效的 ZIP 文件名");
    UINT cp=unicode?CP_UTF8:936;
    int n=MultiByteToWideChar(cp,MB_ERR_INVALID_CHARS,name.data(),int(len-1),nullptr,0);
    check(n>0,unicode?L"ZIP 内的文件名不是有效的 UTF-8":L"无法读取 GBK 文件名，请检查字符集");
    wstring result(n,0);
    check(MultiByteToWideChar(cp,MB_ERR_INVALID_CHARS,name.data(),int(len-1),result.data(),n)==n,L"无法转换文件名");
    return result;
}

struct Stream {
    std::unique_ptr<FILE,decltype(&std::fclose)> file{nullptr,std::fclose};
    Stream(const Path& path,bool write=false) {
        file.reset(_wfsopen(path.c_str(),write?L"wb":L"rb",_SH_DENYWR));
        check(bool(file),(write?L"无法创建文件 ":L"无法读取文件 ")+path.wstring());
    }
    void finish() { check(std::fclose(file.release())==0,L"文件写入未完成"); }
};
struct Zip {
    mz_zip_archive data{};
    bool writing;
    Zip(FILE* file,bool write,bool large=false) : writing(write) {
        if (writing) check(mz_zip_writer_init_cfile(&data,file,large?MZ_ZIP_FLAG_WRITE_ZIP64:0),L"无法创建 ZIP 压缩包");
        else check(mz_zip_reader_init_cfile(&data,file,0,MZ_ZIP_FLAG_DO_NOT_SORT_CENTRAL_DIRECTORY),L"无法读取 ZIP，文件损坏或格式不支持");
    }
    ~Zip() { if (writing) mz_zip_writer_end(&data); else mz_zip_reader_end(&data); }
    Zip(const Zip&)=delete;
};

struct Staging {
    Path dir;
    bool preserve=false;
    explicit Staging(const Path& parent) {
        static std::atomic<unsigned> seq{0};
        for (int i=0;i<128;++i) {
            auto path=parent/(L".yc-zip-"+std::to_wstring(GetCurrentProcessId())+L"-"+std::to_wstring(++seq));
            if (CreateDirectoryW(path.c_str(),nullptr)) { dir=std::move(path); return; }
            if (GetLastError()!=ERROR_ALREADY_EXISTS) break;
        }
        throw Error{0,L"无法在目标位置创建临时目录"};
    }
    Staging(const Staging&)=delete;
    ~Staging() {
        if (preserve || dir.empty()) return;
        std::error_code ec;
        fs::remove_all(dir,ec);
    }
};

struct Transfer {
    wstring& status;
    Progress callback;
    bool unicode=utf8.load(),reading=false,cancelled=false,failed=false;
    Size total=0,handled=0;
    int last=-1;
    wstring label;
    void add(Size n) {
        check(n<=std::numeric_limits<Size>::max()-total,L"压缩包数据量超出范围");
        total+=n;
    }
    bool report(int percent,bool force=false) {
        if (cancelled) return false;
        if (!force && last==percent) return true;
        last=percent;
        status=(reading?L"解压 ":L"压缩 ")+std::to_wstring(percent)+L"%  "+label;
        if (callback && !callback(percent)) cancelled=true;
        return !cancelled;
    }
    bool advance(Size n,bool force=false) {
        handled+=n;
        return report(total?std::min(99,int(100.*double(handled)/double(total))):0,force);
    }
    void start(const wstring& name) {
        label=name;
        check(advance(0,true),L"操作已取消");
    }
    void finish() { check(report(100),L"操作已取消"); }
};
struct Chunk {
    Transfer& progress;
    Size size;
    FILE* file=nullptr;
    const Bytes* bytes=nullptr;
    Size pos=0;
    static size_t read(void* opaque,mz_uint64 offset,void* dst,size_t available) noexcept {
        auto& c=*static_cast<Chunk*>(opaque);
        if (c.pos!=offset || offset>c.size) { c.progress.failed=true; return 0; }
        auto n=size_t(std::min<Size>(available,c.size-offset));
        if (!n || c.progress.cancelled) return 0;
        try {
            if (c.bytes) std::memcpy(dst,c.bytes->data()+offset,n);
            else if (std::fread(dst,1,n,c.file)!=n) { c.progress.failed=true; return 0; }
            c.pos+=n;
            return c.progress.advance(n)?n:0;
        } catch (...) { c.progress.failed=true; return 0; }
    }
    static size_t write(void* opaque,mz_uint64 offset,const void* src,size_t n) noexcept {
        auto& c=*static_cast<Chunk*>(opaque);
        if (c.pos!=offset || offset>c.size || n>c.size-offset) { c.progress.failed=true; return 0; }
        try {
            if (std::fwrite(src,1,n,c.file)!=n) { c.progress.failed=true; return 0; }
            c.pos+=n;
            return c.progress.advance(n)?n:0;
        } catch (...) { c.progress.failed=true; return 0; }
    }
};

struct Entry {
    wstring name;
    Path path;
    Size size;
    bool directory;
    const Bytes* memory=nullptr;
    mz_uint index=0;
    std::time_t modified=0;
};

vector<Entry> sources(const Path& root,const Path& destination) {
    checkParents(root);
    check(fs::exists(root),L"源文件或目录不存在 "+root.wstring(),-1);
    check(!same(root,destination),L"压缩文件不能覆盖源文件",-1);
    vector<Entry> list;
    auto collect=[&](const Path& p,const Path& name) {
        simplePath(p);
        if (same(p,destination)) return;
        bool directory=fs::is_directory(p);
        check(directory || fs::is_regular_file(p),L"源路径不是普通文件 "+p.wstring(),-1);
        Entry e{entryName(name.generic_wstring(),directory,-1),p,directory?0:fs::file_size(p),directory};
        struct _stat64 st{};
        if (_wstat64(p.c_str(),&st)==0) e.modified=st.st_mtime;
        list.emplace_back(std::move(e));
    };
    if (fs::is_directory(root)) {
        for (auto& item:fs::recursive_directory_iterator(root)) collect(item.path(),item.path().lexically_relative(root));
        std::sort(list.begin(),list.end(),[](const Entry& a,const Entry& b){return a.name<b.name;});
    } else collect(root,root.filename());
    return list;
}

void pack(Transfer& t,const Path& destination,const vector<Entry>& files) {
    check(!destination.filename().empty() && !fs::is_directory(destination),L"ZIP 文件名无效",-1);
    checkParents(destination);
    for (auto& e:files) t.add(e.size);
    directories(destination.parent_path());
    Staging stage(destination.parent_path());
    Path output=stage.dir/L"data";
    Stream file(output,true);
    {
        Zip writer(file.file.get(),true,t.total>=0xffffffffULL || files.size()>=65535);
        auto& zip=writer.data;
        mz_uint flags=t.unicode?0:MZ_ZIP_FLAG_ASCII_FILENAME;
        if (files.empty()) t.start(destination.filename().wstring());
        for (auto& e:files) {
            auto name=encode(e.name+(e.directory?L"/":L""),t.unicode);
            t.start(e.name);
            if (e.directory || !e.size) {
                check(mz_zip_writer_add_mem(&zip,name.c_str(),nullptr,0,flags),L"无法添加空文件或目录 "+e.name);
                continue;
            }
            std::unique_ptr<Stream> input;
            if (!e.memory) {
                checkParents(e.path);
                input=std::make_unique<Stream>(e.path);
                check(fs::file_size(e.path)==e.size,L"压缩过程中源文件已更改 "+e.name);
            }
            Chunk data{t,e.size,input?input->file.get():nullptr,e.memory};
            auto ok=mz_zip_writer_add_read_buf_callback(&zip,name.c_str(),Chunk::read,&data,e.size,
                e.modified?&e.modified:nullptr,nullptr,0,flags|MZ_DEFAULT_LEVEL|MZ_ZIP_FLAG_WRITE_HEADER_SET_SIZE,
                nullptr,0,nullptr,0);
            check(!t.cancelled,L"压缩已取消");
            check(ok && !t.failed && data.pos==e.size,L"压缩失败或读取不完整 "+e.name);
        }
        check(mz_zip_writer_finalize_archive(&zip),L"无法写完压缩包");
    }
    file.finish();
    t.finish();
    checkParents(destination);
    check(MoveFileExW(output.c_str(),destination.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH),
          L"无法保存 ZIP 文件，请检查目标是否被占用");
}

// 展开前先验证整个目录表及所有目标路径，禁止文件与目录之间的重名冲突。
vector<Entry> contents(Transfer& t,mz_zip_archive& zip,const Path& source,const Path& dest) {
    vector<Entry> files;
    std::map<wstring,bool,NameOrder> names;
    for (mz_uint i=0;i<mz_zip_reader_get_num_files(&zip);++i) {
        mz_zip_archive_file_stat st{};
        check(mz_zip_reader_file_stat(&zip,i,&st),L"无法读取 ZIP 目录");
        check(!st.m_is_encrypted,L"不支持加密 ZIP 文件");
        check(st.m_is_supported,L"不支持压缩包中的压缩方法");
        check(((st.m_external_attr>>16)&0170000)!=0120000 && !(st.m_external_attr&FILE_ATTRIBUTE_REPARSE_POINT),L"不支持解压链接条目");
        auto raw=decode(zip,i,t.unicode || (st.m_bit_flag&0x0800));
        bool dir=st.m_is_directory || raw.back()==L'/' || raw.back()==L'\\';
        check(!dir || !st.m_uncomp_size,L"目录条目包含文件内容");
        if (dir && (raw==L"./" || raw==L".\\")) continue;
        auto name=entryName(raw,dir,0);
        for (auto pos=name.find(L'/');pos!=wstring::npos;pos=name.find(L'/',pos+1)) {
            auto prefix=names.emplace(name.substr(0,pos),true);
            check(prefix.first->second,L"同名文件和文件夹冲突 "+name);
        }
        auto current=names.emplace(name,dir);
        check(current.second || (dir && current.first->second),L"压缩包内存在重名文件 "+name);
        Path path=dest/Path(name);
        checkParents(path);
        if (fs::exists(path)) {
            check(dir?fs::is_directory(path):fs::is_regular_file(path),L"目标文件和文件夹冲突 "+name);
            check(!same(source,path),L"解压路径与源 ZIP 冲突");
        }
        t.add(st.m_uncomp_size);
        files.push_back({name,path,st.m_uncomp_size,dir,nullptr,i,st.m_time});
    }
    return files;
}

void setTimestamp(const Path& path,std::time_t modified) {
    if (modified<=0 || modified>253402300799LL) return;
    HANDLE handle=CreateFileW(path.c_str(),FILE_WRITE_ATTRIBUTES,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
    if (handle==INVALID_HANDLE_VALUE) return;
    ULARGE_INTEGER value{};
    value.QuadPart=(Size(modified)+11644473600ULL)*10000000ULL;
    FILETIME time{value.LowPart,value.HighPart};
    SetFileTime(handle,nullptr,nullptr,&time);
    CloseHandle(handle);
}

// 每个输出文件先写入同卷的独立暂存目录。进度取消、CRC 失败都不会改动已有目标。
// 写入目标时如果发生冲突，按相反顺序还原本次已替换的文件。
void commit(Staging& stage,const vector<Entry>& entries) {
    struct Change { Path path, backup; bool installed=false, old=false; };
    vector<Change> changes;
    changes.reserve(entries.size());
    vector<Path> made;
    auto ensure=[&](const Path& path) {
        checkParents(path);
        vector<Path> parents;
        for (Path p=path; !p.empty() && !fs::exists(p);p=p.parent_path()) {
            check(p!=p.root_path(),L"目标驱动器不可用");
            parents.push_back(p);
        }
        for (auto i=parents.rbegin();i!=parents.rend();++i) if (fs::create_directory(*i)) made.push_back(*i);
        check(fs::is_directory(path),L"不能创建目标文件夹 "+path.wstring());
    };
    try {
        for (auto& e:entries) {
            if (e.directory) { ensure(e.path); continue; }
            ensure(e.path.parent_path());
            simplePath(e.path);
            auto id=std::to_wstring(e.index);
            changes.push_back({e.path,stage.dir/(L"old-"+id)});
            auto& change=changes.back();
            if (fs::exists(e.path)) {
                check(fs::is_regular_file(e.path) && !(GetFileAttributesW(e.path.c_str())&FILE_ATTRIBUTE_READONLY),
                      L"目标文件只读或已被占用 "+e.name);
                check(MoveFileW(e.path.c_str(),change.backup.c_str()),L"无法替换已有文件 "+e.name);
                change.old=true;
            }
            check(MoveFileW((stage.dir/(L"new-"+id)).c_str(),e.path.c_str()),L"无法写出文件 "+e.name);
            change.installed=true;
        }
    } catch (...) {
        for (auto i=changes.rbegin();i!=changes.rend();++i) {
            if (i->installed && !DeleteFileW(i->path.c_str())) stage.preserve=true;
            if (i->old && !MoveFileW(i->backup.c_str(),i->path.c_str())) stage.preserve=true;
        }
        for (auto i=made.rbegin();i!=made.rend();++i) RemoveDirectoryW(i->c_str());
        if (stage.preserve) throw Error{0,L"还原未全部完成，已保留临时文件 "+stage.dir.wstring()};
        throw;
    }
}

void unpack(Transfer& t,const Path& source,const Path& dest) {
    t.reading=true;
    checkParents(source);
    checkParents(dest);
    check(fs::is_regular_file(source),L"找不到 ZIP 文件 "+source.wstring(),-1);
    check(!fs::exists(dest) || fs::is_directory(dest),L"解压目标应为文件夹",-1);
    Stream input(source);
    Zip reader(input.file.get(),false);
    auto entries=contents(t,reader.data,source,dest);
    Path parent=dest;
    while (!fs::exists(parent) && parent!=parent.root_path()) parent=parent.parent_path();
    check(fs::is_directory(parent),L"目标目录不可用");
    check(fs::space(parent).available>=t.total,L"磁盘可用空间不足");
    Staging stage(parent);
    if (entries.empty()) t.start(source.filename().wstring());
    for (auto& e:entries) {
        auto rel=e.path.lexically_relative(parent);
        check(!rel.empty() && !same(parent/(*rel.begin()),stage.dir),L"压缩包中的文件名与暂存路径冲突");
        t.start(e.name);
        if (e.directory) continue;
        auto path=stage.dir/(L"new-"+std::to_wstring(e.index));
        Stream output(path,true);
        Chunk data{t,e.size,output.file.get()};
        bool ok=mz_zip_reader_extract_to_callback(&reader.data,e.index,Chunk::write,&data,0);
        check(!t.cancelled,L"解压已取消");
        check(ok && !t.failed && data.pos==e.size,L"解压或校验失败 "+e.name);
        output.finish();
        setTimestamp(path,e.modified);
    }
    t.finish();
    if (entries.empty()) directories(dest);
    else commit(stage,entries);
}
}

template<class Operation> int Archive::run(Progress callback,Operation operation) {
    if (busy) return 0;
    busy=true;
    struct End { bool& busy; ~End(){ busy=false; } } end{busy};
    Transfer t{text,callback};
    try {
        operation(t);
        text=t.reading?L"解压完成":L"压缩完成";
        return 1;
    } catch (const Error& error) { text=error.text; return error.code; }
      catch (const fs::filesystem_error& error) {
        text=L"文件操作失败 "+error.path1().wstring()+L"（"+std::to_wstring(error.code().value())+L"）";
      } catch (...) { text=L"压缩解压操作失败"; }
    return 0;
}
int Archive::compress(const wchar_t* source,const wchar_t* destination,Progress progress) {
    return run(progress,[&](Transfer& t) {
        auto output=absolutePath(destination);
        auto entries=sources(absolutePath(source),output);
        pack(t,output,entries);
    });
}
int Archive::compressBytes(const Bytes& bytes,const wchar_t* destination,const wchar_t* filename,Progress progress) {
    return run(progress,[&](Transfer& t) {
        auto name=entryName(filename?filename:L"",false,-1);
        pack(t,absolutePath(destination),{{name,{},bytes.size(),false,&bytes}});
    });
}
int Archive::extract(const wchar_t* source,const wchar_t* destination,Progress progress) {
    return run(progress,[&](Transfer& t) { unpack(t,absolutePath(source),absolutePath(destination)); });
}
}
