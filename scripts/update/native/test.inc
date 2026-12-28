#include <iostream>
#include "window.h"
struct FixtureServer {
    Bytes data;
    size_t received=0;
    Bytes get(const string&,size_t length,size_t offset,size_t total){
        require(data.size()==total && offset+length<=total,"bad range");
        received+=length;
        return Bytes(data.begin()+offset,data.begin()+offset+length);
    }
};
void writeFile(const fs::path& path,const string& value){
    ofstream out(path,ios::binary);
    out<<value;
    require(bool(out),"fixture write");
}
void renderTest(){
    auto dc=CreateCompatibleDC(nullptr);
    BITMAPINFO b{};
    auto& h=b.bmiHeader;
    h.biSize=sizeof(h);h.biWidth=780;h.biHeight=-443;h.biPlanes=1;h.biBitCount=32;
    void* pixels=nullptr;
    auto bitmap=CreateDIBSection(dc,&b,DIB_RGB_COLORS,&pixels,nullptr,0);
    require(bitmap!=nullptr,"render bitmap");
    auto old=SelectObject(dc,bitmap);
    auto snapshot=[&](const char* path){
        paint(dc,780,443);GdiFlush();
        require(GetPixel(dc,4,430)==theme("statusbar-bg",0),"theme color");
        BITMAPFILEHEADER header{};
        header.bfType=0x4d42;header.bfOffBits=sizeof(header)+sizeof(h);
        header.bfSize=header.bfOffBits+780*443*4;
        ofstream out(path,ios::binary);
        out.write((char*)&header,sizeof(header)).write((char*)&h,sizeof(h)).write((char*)pixels,780*443*4);
    };
    ui.phase=Offer;ui.current=L"0.1.0";ui.target=L"0.1.1";ui.verified=true;
    ui.notes=L"• Windows 版改用独立 C++ Updater.exe 完成差异比对、下载、校验、安装和失败回滚。支持按 64 KiB 数据块更新 ycIDE.exe。\n\n• 更新窗口跟随 ycIDE 主题，可随时切换更新说明和文件列表，下载完成后再确认安装。";
    ui.rows={{L"ycIDE.exe",6962},{L"Updater.exe",524288},{L"resources/app.asar",4613734},{L"updater-licenses.txt",2150}};
    ui.total=5147134;
    theme.load(L"../..",L"missing.json");
    snapshot("notes.bmp");
    ui.phase=Download;ui.showNotes=false;ui.value=3294166;ui.started=GetTickCount64()-2450;ui.index=2;
    snapshot("download.bmp");
    theme.apply(Json::parse(ifstream(fs::path(L"../../themes/默认浅色.json"))),"colors");
    snapshot("light.bmp");
    ui.showNotes=true;ui.notes=wstring(1024,L'测');
    paint(dc,780,443);require(ui.limit>0,"notes scroll");
    SelectObject(dc,old);DeleteObject(bitmap);DeleteDC(dc);
    ui={};
    WNDCLASSW wc{};
    wc.hInstance=GetModuleHandleW(nullptr);wc.lpszClassName=L"ycIDE.TestUpdate";wc.lpfnWndProc=proc;
    require(RegisterClassW(&wc)!=0,"test class");
    windowHandle=CreateWindowW(wc.lpszClassName,Title,0,0,0,780,443,HWND_MESSAGE,nullptr,wc.hInstance,nullptr);
    Handle gate(CreateEventW(nullptr,FALSE,FALSE,nullptr));
    decision=gate.h;
    require(windowHandle && decision,"test window");
    change([]{ui.phase=Offer;});
    activate(windowHandle,4);
    require(ask(Offer) && ui.phase==Download && !ui.showNotes,"download confirmation");
    activate(windowHandle,2);
    require(ui.showNotes,"open notes while downloading");
    ui.limit=70;
    SendMessageW(windowHandle,WM_KEYDOWN,VK_DOWN,0);
    require(ui.scroll>0,"scroll notes");
    activate(windowHandle,1);
    require(!ui.showNotes && ui.scroll==0,"back to files");
    ui.phase=Ready;
    activate(windowHandle,3);
    require(!ask(Ready) && cancelled,"decline installation");
    DestroyWindow(windowHandle);
    windowHandle=nullptr;decision=nullptr;cancelled=false;ui={};
}
int wmain(int argc,wchar_t** argv){
    const auto dir=fs::current_path()/("fixture-"+to_string(GetCurrentProcessId()));
    try{
        if(argc==1) renderTest();
        if(argc==2){
            const fs::path root=argv[1];
            Server server;
            string channel=versionParts(versionOf(root/Target)).size()==4?"beta":BuildChannel;
            auto info=verifyLatest(server.get(channel+"/latest.json",131072),channel);
            auto data=server.get(info.at("manifest"),32*1024*1024);
            require(sha(data)==info.at("manifestSha256"),"manifest");
            auto m=Json::parse(data);
            size_t diff=0;
            auto stageDir=dir/"copy";
            require(fs::create_directory(dir),"fixture exists");
            fs::create_directory(stageDir);
            vector<File> changes;
            for(auto& item:m.at("files")){
                auto f=entry(root,item);
                size_t n=plan(f);
                if(!n) continue;
                require(f.name=="ycIDE.exe" || f.name=="resources/app.asar","unexpected input fixture");
                auto copy=stageDir/f.name;
                fs::create_directories(copy.parent_path());
                fs::copy_file(f.target,copy);
                f.target=copy;
                f.stage=dir/(to_string(diff)+".new");
                f.backup=dir/(to_string(diff)+".old");
                server.total+=n;
                changes.push_back(f);
                ++diff;
            }
            for(auto& f:changes) stage(server,f);
            bool keep=false;
            install(stageDir,changes,false,keep);
            for(auto& f:changes) require(fileHash(f.target)==f.hash,"installed hash");
            cout<<"Online Ed25519 OK: "<<versionOf(root/Target)<<", "<<m.at("files").size()<<" files, updated copies="<<diff<<", bytes="<<server.received<<endl;
            fs::remove_all(dir);
            return 0;
        }
        require(fs::create_directory(dir),"fixture exists");
        for(auto name:{"../x","a\\b","a/b.","aux.txt","compiler/x","b:x","/foo"}){
            bool failed=false;
            try{safePath(dir,name);}catch(...){failed=true;}
            require(failed,"unsafe path");
        }
        require(versionParts("1.0.0-beta.10")>versionParts("1.0.0-beta.9"),"version");
        require(versionParts("0.1.0").size()==3 && versionParts("0.1.10")>versionParts("0.1.9"),"internal version");
        auto a=dir/"a",b=dir/"b";
        writeFile(a,"old");writeFile(b,"locked");
        vector<File> updates;
        for(auto name:{"a","new","b"}){
            File f;
            f.name=name;f.target=dir/name;f.existed=fs::exists(f.target);
            f.stage=dir/(f.name+".stage");f.backup=dir/(f.name+".prev");
            writeFile(f.stage,"replacement");
            f.hash=fileHash(f.stage);
            updates.push_back(f);
        }
        bool failed=false,retain=false;
        {
            Handle lock(CreateFileW(b.c_str(),GENERIC_READ,0,nullptr,OPEN_EXISTING,0,nullptr));
            try{install(dir,updates,false,retain);}catch(...){failed=true;}
        }
        require(failed && !retain && fileHash(a)==sha(Bytes{'o','l','d'}) && !fs::exists(dir/"new"),"rollback");
        if(argc==4){
            ifstream index(argv[2]);
            auto f=entry(dir,Json::parse(index));
            fs::copy_file(argv[1],f.target);
            auto amount=plan(f);
            FixtureServer server;
            server.data.resize(f.objectSize);
            ifstream blob(argv[3],ios::binary);
            require(bool(blob.read((char*)server.data.data(),f.objectSize)),"pack");
            f.stage=dir/"rebuilt";
            stage(server,f);
            require(amount==server.received && amount<f.packed && fileHash(f.stage)==f.hash,"rebuild");
            cout<<"Rebuilt "<<f.size<<" bytes, downloaded "<<amount<<" bytes, full compressed "<<f.packed<<endl;
        }
        fs::remove_all(dir);
        cout<<"Native tests passed"<<endl;
        return 0;
    }catch(const exception& e){cerr<<e.what()<<endl;return 1;}
}
