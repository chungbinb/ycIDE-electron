#define _UNICODE
#include <iomanip>
#include <windows.h>
#include <commctrl.h>
#include <winhttp.h>
#include <wincrypt.h>
#include <bcrypt.h>
#include <optional/monocypher-ed25519.h>
#include <zstd.h>
#include <json.hpp>
#include <filesystem>
#include <fstream>
#include <thread>
#include <atomic>
#include <set>
#include <array>
#include <regex>
#include <sstream>
#include <algorithm>

namespace fs = std::filesystem;
using namespace std;
using Json = nlohmann::json;
using Bytes = vector<unsigned char>;
constexpr size_t Block = 65536;
constexpr auto Target = L"ycIDE.exe";
#ifdef YCIDE_INTERNAL
constexpr auto BuildChannel = "internal";
#else
constexpr auto BuildChannel = "stable";
#endif
const wchar_t* Title = L"ycIDE 更新程序";
HWND windowHandle;
atomic_bool cancelled{false};
bool installing = false;
void require(bool ok, string msg) { if (!ok) throw runtime_error(msg); }
wstring wide(const string& s) {
    int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), int(s.size()), nullptr, 0);
    require(n || s.empty(), "无效 UTF-8");
    wstring out(n,0);
    MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),out.data(),n);
    return out;
}
#include "ui.h"
struct Handle {
    HANDLE h;
    explicit Handle(HANDLE value):h(value){}
    Handle(const Handle&)=delete;
    ~Handle(){ if (h && h!=INVALID_HANDLE_VALUE) CloseHandle(h); }
};
struct Internet {
    HINTERNET h;
    explicit Internet(HINTERNET value):h(value){ require(h!=nullptr,"无法连接更新服务器"); }
    Internet(const Internet&)=delete;
    ~Internet(){ WinHttpCloseHandle(h); }
};
struct Hash {
    BCRYPT_HASH_HANDLE h=nullptr;
    Hash(){
        static const auto alg=[] {
            BCRYPT_ALG_HANDLE a=nullptr;
            require(!BCryptOpenAlgorithmProvider(&a,BCRYPT_SHA256_ALGORITHM,nullptr,0),"SHA-256 初始化失败");
            return a;
        }();
        require(!BCryptCreateHash(alg,&h,nullptr,0,nullptr,0,0),"创建摘要失败");
    }
    ~Hash(){BCryptDestroyHash(h);}
    void add(const unsigned char* data,size_t n){
        require(!BCryptHashData(h,const_cast<PUCHAR>(data),ULONG(n),0),"读取摘要失败");
    }
    string finish(){
        unsigned char digest[32];
        require(!BCryptFinishHash(h,digest,sizeof digest,0),"校验失败");
        string result;
        for(auto c:digest){result+="0123456789abcdef"[c>>4]; result+="0123456789abcdef"[c&15];}
        return result;
    }
};
string sha(const unsigned char* data,size_t n){Hash h; h.add(data,n); return h.finish();}
string sha(const Bytes& data){return sha(data.data(),data.size());}
string fileHash(const fs::path& file) {
    ifstream in(file,ios::binary);
    require(in.is_open(),"无法读取 "+file.u8string());
    Hash h;
    array<unsigned char,Block> buf;
    while(in.read((char*)buf.data(),buf.size()) || in.gcount()){
        h.add(buf.data(),in.gcount());
        if(cancelled) throw runtime_error("已取消");
    }
    require(in.eof(),"读取文件失败");
    return h.finish();
}
Bytes decode(const string& b64) {
    DWORD n=0;
    auto read=[&](BYTE* dst){return CryptStringToBinaryA(b64.c_str(),DWORD(b64.size()),CRYPT_STRING_BASE64,dst,&n,nullptr,nullptr);};
    require(read(nullptr) && n,"无效签名数据");
    Bytes out(n);
    require(read(out.data()),"签名解码失败");
    return out;
}
bool hexDigest(const string& s){return s.size()==64 && s.find_first_not_of("0123456789abcdef")==string::npos;}
vector<unsigned> versionParts(const string& v){
    static const regex format(R"(^([0-9]+)\.([0-9]+)\.([0-9]+)(?:-beta\.([0-9]+))?$)");
    smatch m;
    require(regex_match(v,m,format),"不支持此版本号");
    vector<unsigned> result;
    for(size_t i=1;i<m.size();i++) if(m[i].matched) result.push_back(stoul(m[i]));
    return result;
}
string versionOf(const fs::path& exe){
    DWORD ignored;
    Bytes data(GetFileVersionInfoSizeW(exe.c_str(),&ignored));
    require(!data.empty() && GetFileVersionInfoW(exe.c_str(),0,DWORD(data.size()),data.data()),"无法读取 ycIDE.exe 版本");
    struct Translation { WORD lang,cp; } *tr;
    UINT len;
    require(VerQueryValueW(data.data(),L"\\VarFileInfo\\Translation",(void**)&tr,&len) && len>=sizeof(*tr),"缺少版本资源");
    wchar_t field[80],*s;
    swprintf(field,80,L"\\StringFileInfo\\%04x%04x\\FileVersion",tr->lang,tr->cp);
    require(VerQueryValueW(data.data(),field,(void**)&s,&len) && len,"找不到版本号");
    wstring text(s);
    return string(text.begin(),text.end());
}
Json verifyLatest(const Bytes& bytes,const string& channel){
    require(channel=="internal" || channel=="beta" || channel=="stable","未知更新通道");
    auto env=Json::parse(bytes);
    auto payload=decode(env.at("payload")), sig=decode(env.at("signature"));
    const auto key=decode(channel!="stable" ? "MCowBQYDK2VwAyEA9dX6sMQgAQIYRgyDdagF6A3R+75I88NB1EWcyDZxS4s="
                                        : "MCowBQYDK2VwAyEAZY/JjJDSIMvC4cAPYsFTENjH2WVlfDOKkCUwYkPVULg=");
    require(sig.size()==64 && key.size()==44 && crypto_ed25519_check(sig.data(),key.data()+12,payload.data(),payload.size())==0,"更新签名无效");
    auto info=Json::parse(payload);
    string version=info.at("version"), digest=info.at("manifestSha256");
    require(info.at("schema")==1 && info.at("channel")==channel && info.at("platform")=="win-x64" &&
        (versionParts(version).size()==4)==(channel=="beta") && hexDigest(digest) &&
        info.at("manifest")=="manifests/win-x64/"+channel+"/"+version+"-"+digest+".json","发布信息不匹配");
    return info;
}
struct Server {
    Internet session{WinHttpOpen(L"ycIDE-Updater/1",WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,nullptr,nullptr,0)};
    Internet connection{WinHttpConnect(session.h,L"update.ycide.dev",65510,0)};
    size_t received=0,total=0;
    Bytes get(const string& path,size_t limit,size_t start=0,size_t objectSize=0){
        Internet req(WinHttpOpenRequest(connection.h,L"GET",wide("/"+path).c_str(),nullptr,nullptr,nullptr,
            WINHTTP_FLAG_SECURE|WINHTTP_FLAG_REFRESH));
        DWORD policy=WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
        require(WinHttpSetOption(req.h,WINHTTP_OPTION_REDIRECT_POLICY,&policy,sizeof(policy)),"无法配置 HTTPS");
        WinHttpSetTimeouts(req.h,10000,15000,15000,30000);
        auto range=to_wstring(start)+L"-"+to_wstring(start+limit-1);
        wstring headers;
        if(objectSize) {
            headers=L"Accept-Encoding: identity\r\nRange: bytes="+range+L"\r\n";
        } else {
            DWORD encoding=WINHTTP_DECOMPRESSION_FLAG_GZIP | WINHTTP_DECOMPRESSION_FLAG_DEFLATE;
            require(WinHttpSetOption(req.h,WINHTTP_OPTION_DECOMPRESSION,&encoding,sizeof(encoding)),"无法启用清单解压");
        }
        require(WinHttpSendRequest(req.h,headers.c_str(),DWORD(headers.size()),nullptr,0,0,0) &&
            WinHttpReceiveResponse(req.h,nullptr),"HTTPS 下载失败，请检查网络连接");
        DWORD status=0,n=sizeof(status);
        require(WinHttpQueryHeaders(req.h,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,nullptr,&status,&n,nullptr),"缺少 HTTP 状态");
        require(status==(objectSize?206:200),"更新服务器返回 HTTP "+to_string(status));
        if(objectSize){
            wchar_t value[128];
            n=sizeof(value);
            require(WinHttpQueryHeaders(req.h,WINHTTP_QUERY_CONTENT_RANGE,nullptr,value,&n,nullptr) &&
                L"bytes "+range+L"/"+to_wstring(objectSize)==value,"下载范围不匹配");
        }
        Bytes data;
        if(objectSize) data.reserve(limit);
        array<unsigned char,65536> buffer;
        DWORD got;
        for(;;){
            if(cancelled) throw runtime_error("已取消");
            require(WinHttpReadData(req.h,buffer.data(),DWORD(buffer.size()),&got),"下载中断");
            if(!got) break;
            require(data.size()+got<=limit,"响应超过预期大小");
            data.insert(data.end(),buffer.begin(),buffer.begin()+got);
            if(objectSize){
                auto prev=received;
                received+=got;
                if(received/262144!=prev/262144 || received==total)
                    progress(L"正在下载更新    "+to_wstring(received/1024)+L" / "+to_wstring(total/1024)+L" KiB",received,total);
            }
        }
        require(!objectSize || data.size()==limit,"下载不完整");
        return data;
    }
};


fs::path safePath(const fs::path& root,const string& name){
    require(!name.empty() && name.find_first_of("\\:*?\"<>|")==string::npos,"非法更新路径");
    fs::path target=root;
    size_t begin=0;
    static const regex reserved("^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\\..*)?$",regex::icase);
    for(;;){
        auto end=name.find('/',begin);
        auto part=name.substr(begin,end-begin);
        require(!part.empty() && part.back()!='.' && part.back()!=' ' &&
            !regex_match(part,reserved) && none_of(part.begin(),part.end(),[](unsigned char c){return c<32;}),"非法文件名");
        auto w=wide(part);
        require(begin || (_wcsicmp(w.c_str(),L"compiler") && _wcsnicmp(w.c_str(),L".ycide-update",13)),"禁止修改工具链和暂存目录");
        target/=w;
        DWORD attr=GetFileAttributesW(target.c_str());
        if(attr!=INVALID_FILE_ATTRIBUTES)
            require(!(attr&FILE_ATTRIBUTE_REPARSE_POINT) && bool(attr&FILE_ATTRIBUTE_DIRECTORY)==(end!=string::npos),"路径冲突或目录链接 "+name);
        else {
            auto error=GetLastError();
            require(error==ERROR_FILE_NOT_FOUND || error==ERROR_PATH_NOT_FOUND,"无法访问 "+name);
        }
        if(end==string::npos) return target;
        begin=end+1;
    }
}
struct Piece {size_t size, packed; string hash; bool local=false;};
struct File {
    string name,hash,object,compressedHash;
    size_t size,packed,offset,objectSize;
    vector<Piece> parts;
    fs::path target,stage,backup;
    bool existed=false;
};
File entry(const fs::path& root,const Json& f){
    File x;
    x.name=f.at("path"); x.hash=f.at("sha256"); x.object=f.at("object"); x.compressedHash=f.at("compressedSha256");
    x.size=f.at("size"); x.packed=f.at("compressedSize"); x.offset=f.at("offset"); x.objectSize=f.at("objectSize");
    require(x.size<=1ull<<31 && x.objectSize<=1ull<<31 && x.packed && x.packed<=x.objectSize &&
        x.offset<=x.objectSize-x.packed && hexDigest(x.hash) && hexDigest(x.compressedHash) &&
        x.object.size()==80 && x.object.substr(0,11)=="objects/v1/" && hexDigest(x.object.substr(11,64)) &&
        x.object.substr(75)==".pack","无效更新文件记录");
    x.target=safePath(root,x.name);
    if(f.contains("blocks")){
        size_t left=x.size, compressed=x.packed;
        for(const auto& block:f.at("blocks")){
            auto length=block.at(0).get<size_t>();
            string hash=block.at(1);
            require(left && length && length<=compressed && hexDigest(hash),"分块信息错误");
            x.parts.push_back({min(left,Block),length,hash});
            left-=x.parts.back().size;
            compressed-=length;
        }
        require(!left && !compressed,"分块总长度错误");
    } else x.parts.push_back({x.size,x.packed,x.hash});
    return x;
}
size_t plan(File& f) {
    f.existed=fs::exists(f.target);
    if(!f.existed || fs::file_size(f.target)!=f.size) return f.packed;
    if(f.parts.size()==1) {
        f.parts.front().local=fileHash(f.target)==f.hash;
        return f.parts.front().local ? 0 : f.packed;
    }
    ifstream in(f.target,ios::binary);
    array<unsigned char,Block> buf;
    size_t needed=0;
    Hash full;
    for(auto& p:f.parts){
        require(bool(in.read((char*)buf.data(),p.size)),"读取本地数据块失败");
        full.add(buf.data(),p.size);
        p.local=sha(buf.data(),p.size)==p.hash;
        if(!p.local) needed+=p.packed;
    }
    require(needed || full.finish()==f.hash,"分块与文件摘要不符");
    return needed;
}
template<class Source>
void stage(Source& server,const File& file){
    ifstream old(file.target,ios::binary);
    ofstream out(file.stage,ios::binary|ios::trunc);
    require(out.is_open(),"无法创建暂存文件，请检查安装目录权限");
    size_t raw=0,offset=file.offset;
    Hash packed;
    bool whole=true;
    for(size_t i=0;i<file.parts.size();){
        if(cancelled) throw runtime_error("已取消");
        auto& part=file.parts[i];
        if(part.local){
            whole=false;
            Bytes data(part.size);
            old.seekg(raw);
            require(bool(old.read((char*)data.data(),part.size)) && sha(data)==part.hash,"本地文件已改变，请重试");
            out.write((char*)data.data(),part.size);
            raw+=part.size; offset+=part.packed; ++i;
            continue;
        }
        size_t end=i, length=0;
        while(end<file.parts.size() && !file.parts[end].local && length<8*1024*1024)
            length+=file.parts[end++].packed;
        auto data=server.get(file.object,length,offset,file.objectSize);
        packed.add(data.data(),data.size());
        offset+=length;
        size_t at=0;
        for(;i<end;i++){
            auto& p=file.parts[i];
            Bytes bytes(p.size);
            auto n=ZSTD_decompress(bytes.data(),bytes.size(),data.data()+at,p.packed);
            require(!ZSTD_isError(n) && n==p.size && sha(bytes)==p.hash,"解压或摘要校验失败 "+file.name);
            out.write((char*)bytes.data(),bytes.size());
            raw+=p.size;
            at+=p.packed;
        }
    }
    out.close();
    require(out.good() && raw==file.size && (!whole || packed.finish()==file.compressedHash) &&
            fileHash(file.stage)==file.hash,"写入或整文件校验失败 "+file.name);
}
bool launch(const fs::path& exe){
    STARTUPINFOW si{sizeof(si)};
    PROCESS_INFORMATION pi{};
    if(!CreateProcessW(exe.c_str(),nullptr,nullptr,nullptr,FALSE,0,nullptr,exe.parent_path().c_str(),&si,&pi)) return false;
    CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
    return true;
}
void install(const fs::path& root,vector<File>& files,bool restart,bool& retain){
    size_t done=0;
    try {
        for(auto& f:files){
            require(safePath(root,f.name)==f.target && fileHash(f.stage)==f.hash,"安装前校验失败 "+f.name);
            fs::create_directories(f.target.parent_path());
            if(f.existed) fs::rename(f.target,f.backup);
            ++done;
            require(MoveFileW(f.stage.c_str(),f.target.c_str()),"无法替换 "+f.name);
        }
        if(restart) change([]{ui.phase=Restart;ui.detail=L"正在启动新版…";});
        if(restart) require(launch(root/Target),"新版启动失败");
    }catch(...){
        while(done){
            auto& f=files[--done];
            if(f.existed) {
                if(!MoveFileExW(f.backup.c_str(),f.target.c_str(),MOVEFILE_REPLACE_EXISTING)) retain=true;
            } else if(!fs::exists(f.stage) && !DeleteFileW(f.target.c_str())) retain=true;
        }
        require(!retain,"部分文件无法还原，请保留备份目录 "+files.front().backup.parent_path().u8string());
        if(restart) launch(root/Target);
        throw;
    }
}


struct FindWindowData {DWORD pid; HWND result=nullptr;};
BOOL CALLBACK findEditor(HWND hwnd,LPARAM data){
    auto& state=*reinterpret_cast<FindWindowData*>(data);
    DWORD pid;
    GetWindowThreadProcessId(hwnd,&pid);
    if(state.pid==pid && IsWindowVisible(hwnd) && !GetWindow(hwnd,GW_OWNER)){
        state.result=hwnd;
        return FALSE;
    }
    return TRUE;
}
constexpr UINT Done=WM_APP+2;
void update(const fs::path& root,DWORD parent,const string& expected){
    Handle editor(parent?OpenProcess(SYNCHRONIZE|PROCESS_QUERY_LIMITED_INFORMATION,FALSE,parent):nullptr);
    if(parent){
        wchar_t path[32768];
        DWORD len=size(path);
        require(editor.h && QueryFullProcessImageNameW(editor.h,0,path,&len) && fs::equivalent(path,root/Target),"无法识别运行中的 ycIDE");
    }
    progress(L"正在检查更新…");
    Server server;
    auto current=versionOf(root/Target);
    auto local=versionParts(current);
    string channel=local.size()==4 ? "beta" : BuildChannel;
    change([&]{ui.current=wide(current);ui.channel=channel;});
    auto info=verifyLatest(server.get(channel+"/latest.json",131072),channel);
    string version=info.at("version");
    bool latest=versionParts(version)<=local;
    change([&]{
        ui.target=wide(version);
        ui.notes=wide(info.value("notes",""));
        ui.verified=true;
        ui.phase=latest?Latest:Compare;
        ui.detail=L"正在比对本地文件…";
        if(versionParts(version)<local){
            ui.target.clear();ui.notes=L"当前版本高于服务器版本，无需更新。";
        }
    });
    if(latest) return;
    require(expected.empty() || info.at("manifestSha256")==expected,"发布版本刚刚发生变化，请重新检查");
    auto bytes=server.get(info.at("manifest"),32*1024*1024);
    require(sha(bytes)==info.at("manifestSha256"),"清单摘要校验失败");
    auto manifest=Json::parse(bytes);
    for(auto key:{"schema","version","channel","platform"})
        require(manifest.at(key)==info.at(key),"清单版本不一致");
    require(manifest.at("compression")=="zstd","压缩格式不支持");
    const auto& records=manifest.at("files");
    set<wstring> names;
    vector<File> files;
    vector<Row> rows;
    size_t count=0;
    for(const auto& f:records){
        if(count%64==0) progress(L"正在比对本地文件    "+to_wstring(count)+L" / "+to_wstring(records.size()),count,records.size());
        ++count;
        auto entryFile=entry(root,f);
        auto key=wide(entryFile.name);
        CharLowerBuffW(key.data(),DWORD(key.size()));
        require(names.insert(key).second,"文件名重复");
        auto amount=plan(entryFile);
        if(amount){rows.push_back({wide(entryFile.name),amount});server.total+=amount;files.push_back(std::move(entryFile));}
    }
    require(names.count(L"ycide.exe") && names.count(L"resources/app.asar") && !files.empty(),"缺少必要的更新文件");
    change([&]{ui.rows=std::move(rows);ui.value=0;ui.total=server.total;});
    if(!ask(Offer)) return;
    auto work=root/(L".ycide-update-"+to_wstring(GetCurrentProcessId())+L"-"+to_wstring(GetTickCount64()));
    require(fs::create_directory(work),"请确认安装目录可写");
    bool retain=false;
    try {
        size_t i=0;
        for(auto& file:files){
            file.stage=work/(to_string(i)+".new");
            file.backup=work/(to_string(i++)+".old");
            progress(L"下载并校验  "+wide(file.name),server.received,server.total);
            stage(server,file);
            change([&]{ui.index=i;});
        }
        if(!ask(Ready)){
            fs::remove_all(work);
            return;
        }

        if(parent && WaitForSingleObject(editor.h,0)==WAIT_TIMEOUT){
            progress(L"等待编辑器保存文件并退出…",1);
            FindWindowData state{parent};
            EnumWindows(findEditor,reinterpret_cast<LPARAM>(&state));
            require(state.result && PostMessageW(state.result,WM_CLOSE,0,0),"无法通知编辑器退出");
            require(WaitForSingleObject(editor.h,120000)==WAIT_OBJECT_0,"编辑器未退出，本次更新已取消");
        }
        progress(L"正在安装，请勿关闭计算机…",1);
        install(root,files,true,retain);
    }catch(...){
        error_code ec;
        if(!retain) fs::remove_all(work,ec);
        throw;
    }
    // Windows 允许重命名正在运行的映像，释放后再清理旧更新器。
    error_code ec;
    for(auto& file:files)
        if(!_wcsicmp(file.target.filename().c_str(),L"Updater.exe") && file.existed)
            fs::rename(file.backup,root/L".ycide-update-previous.exe",ec);
    fs::remove_all(work,ec);
}

#ifndef UPDATER_TEST
#include "window.h"
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int){
    SetProcessDPIAware();
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    wchar_t path[32768];
    if(!GetModuleFileNameW(nullptr,path,size(path))) return 1;
    auto root=fs::path(path).parent_path();
    Handle mutex(CreateMutexW(nullptr,FALSE,L"Local\\ycIDE.NativeUpdater"));
    if(!mutex.h || GetLastError()==ERROR_ALREADY_EXISTS) return 1;
    DeleteFileW((root/L".ycide-update-previous.exe").c_str());
    Handle gate(CreateEventW(nullptr,FALSE,FALSE,nullptr));
    decision=gate.h;
    if(!decision) return 1;
    appRoot=root;
    int argc=0;
    auto argv=CommandLineToArgvW(GetCommandLineW(),&argc);
    if(!argv || (argc!=1 && argc!=3 && argc!=4)) return 1;
    auto pidArg=argc>=3?wstring(argv[1]):wstring();
    auto arg=argc>=3?wstring(argv[2]):wstring();
    wchar_t roaming[32768]={};
    GetEnvironmentVariableW(L"APPDATA",roaming,size(roaming));
    themePath=(argc==4?fs::path(argv[3]):fs::path(roaming)/L"ycide")/L"theme-config.json";
    LocalFree(argv);
    reloadTheme(true);
    WNDCLASSW wc{};
    wc.hInstance=instance;wc.lpszClassName=L"ycIDE.Update";wc.lpfnWndProc=proc;
    wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);
    wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(101));
    RegisterClassW(&wc);
    auto screen=GetDC(nullptr);
    int dpi=GetDeviceCaps(screen,LOGPIXELSX);ReleaseDC(nullptr,screen);
    RECT area{};SystemParametersInfoW(SPI_GETWORKAREA,0,&area,0);
    double scale=min({dpi/96.,(area.right-area.left)/780.,(area.bottom-area.top)/443.});
    int w=int(780*scale),h=int(443*scale);
    windowHandle=CreateWindowW(wc.lpszClassName,Title,WS_POPUP|WS_SYSMENU|WS_MINIMIZEBOX,
        (area.right+area.left-w)/2,(area.bottom+area.top-h)/2,w,h,nullptr,nullptr,instance,nullptr);
    if(!windowHandle) return 1;
    SetTimer(windowHandle,1,1000,nullptr);
    ShowWindow(windowHandle,SW_SHOW);
    int result=0;
    thread worker([&]{
        try{
            update(root,pidArg.empty()?0:stoul(pidArg),string(arg.begin(),arg.end()));
        }catch(const exception& e){
            result=1;
            if(!cancelled) change([&]{ui.phase=Failed;try{ui.error=wide(e.what());}catch(...){ui.error=L"更新失败，请检查安装目录和网络。";}});
        }
        PostMessageW(windowHandle,Done,0,0);
    });
    MSG message;
    while(GetMessageW(&message,nullptr,0,0)>0){
        TranslateMessage(&message);DispatchMessageW(&message);
    }
    worker.join();

    return result;
}
#else
#include "test.inc"
#endif
