struct Archive {
    Bytes bytes;
    size_t pos=0,budget=64000000;
    bool read=false;
    void raw(void* p,size_t n){
        if(n>budget)throw 1;
        budget-=n;
        if(read){
            if(n>bytes.size()-pos)throw 1;
            if(n)memcpy(p,bytes.data()+pos,n);
            pos+=n;
        }else if(n)bytes.insert(bytes.end(),(unsigned char*)p,(unsigned char*)p+n);
    }
    template<class... T>void fields(T&... v){(io(v),...);}
    template<class T>void io(T& v){static_assert(std::is_arithmetic_v<T>);raw(&v,sizeof v);}
    void io(Text& s){
        unsigned n=s.size();io(n);if(n>8000000)throw 1;
        if(read)s.resize(n);raw(s.data(),2*n);
    }
    template<class T>void io(std::vector<T>& v){
        unsigned n=v.size();io(n);if(n>100000||n*sizeof(T)>budget)throw 1;
        budget-=n*sizeof(T);if(read)v.resize(n);for(auto& i:v)io(i);
    }
    template<class K,class V>void io(std::map<K,V>& v){
        unsigned n=v.size();io(n);if(n>100000||n*sizeof(V)>budget)throw 1;
        budget-=n*sizeof(V);
        if(read){v.clear();while(n--){K k;io(k);io(v[k]);}}
        else for(auto& i:v){K k=i.first;fields(k,i.second);}
    }
    void io(Key& k){fields(k.first,k.second);}
    void io(Cell& c){fields(c.name,c.text,c.note,c.choices,c.image,c.value,c.bg,c.fg,c.type,c.align,c.vertical,c.style,c.locked,c.font,c.rows,c.cols,c.menu);}
    void io(Object& o){
        fields(o.name,o.text,o.image,o.data,o.kind,o.x,o.y,o.w,o.h,o.page,o.selected,o.locked,o.group,o.behind,o.style,o.rows,o.cols,o.r,o.c,o.rx,o.ry,o.number,o.cells,o.heights,o.widths,o.menu);
        if(!o.valid(o.r,o.c)||o.rows>10000||o.cols>10000||o.rows*o.cols>100000)throw 1;
        for(auto& [k,c]:o.cells)if(!o.valid(k.first,k.second)||c.rows<1||c.cols<1||c.rows>o.rows||c.cols>o.cols)throw 1;
    }
    void io(Sheet& s){fields(s.name,s.text,s.pages,s.page,s.items);if(s.page<1||s.page>s.pages||s.pages>10000)throw 1;}
    void io(Change& c){fields(c.sheet,c.before,c.after,c.user);}
    void io(Book& b){
        auto& m=b.margin;
        fields(b.sheets,b.current,b.width,b.height,b.background,b.showMargins,b.headAlign,b.footAlign,b.protection,b.zoom,b.font,b.fontSize,b.fg,b.shade,b.align,b.indent,b.script,b.watermarkColor,b.watermarkFont,b.horizontal,b.tracking,b.aliases,b.backMode,m.左边距,m.上边距,m.右边距,m.下边距,b.header,b.footer,b.watermark,b.backgroundFile,b.user,b.insertColor,b.deleteColor,b.changes);
        if(b.current<0||b.current>=int(b.sheets.size())||b.width<=0||b.height<=0||b.width>50000||b.height>50000||b.zoom<1||b.zoom>500)throw 1;
    }
};
static Bytes protect(Bytes& b,const Text& key,bool decrypt){
    DATA_BLOB data{DWORD(b.size()),b.data()},entropy{DWORD(key.size()*2),(BYTE*)key.data()},out{};
    if(!(decrypt?CryptUnprotectData(&data,nullptr,&entropy,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&out):
        CryptProtectData(&data,L"YCOA",&entropy,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&out)))throw 1;
    Bytes result(out.pbData,out.pbData+out.cbData);LocalFree(out.pbData);return result;
}
static Bytes encode(Book& b,const Text& pass){
    Archive a;a.bytes={'Y','C','O','A',1};a.io(b);
    if(pass.empty())return a.bytes;
    auto bytes=protect(a.bytes,pass,false);bytes.insert(bytes.begin(),{'Y','C','P','1'});return bytes;
}
static Bytes utf8(Text t){
    int n=WideCharToMultiByte(CP_UTF8,0,t.data(),t.size(),nullptr,0,nullptr,nullptr);
    Bytes out(n);WideCharToMultiByte(CP_UTF8,0,t.data(),t.size(),(char*)out.data(),n,nullptr,nullptr);return out;
}
static Bytes readFile(const Text& name){
    std::ifstream f(fs::path(name),std::ios::binary|std::ios::ate);
    if(!f||f.tellg()<0||f.tellg()>64000000)throw 1;
    Bytes b((size_t)f.tellg());f.seekg(0);if(!f.read((char*)b.data(),b.size()))throw 1;return b;
}
static Text decode(const Bytes& b){
    if(b.empty())return {};
    int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,(char*)b.data(),b.size(),nullptr,0);
    if(!n)throw 1;
    Text t(n,0);MultiByteToWideChar(CP_UTF8,0,(char*)b.data(),b.size(),t.data(),n);
    if(t.find(wchar_t(0))!=Text::npos)throw 1;
    return t.front()==0xfeff?t.substr(1):t;
}
Value State::files(int k,const Args& v){
    Text name=v[0].text;
    if(k==9){
        if(window){
            int choice=MessageBoxW(window,L"是否启用只读保护？",caption.c_str(),MB_YESNOCANCEL);
            if(choice==IDCANCEL)return 0;book.protection=choice==IDYES;
        }else book.protection=!book.protection;
        return 1;
    }
    if(k==10){Text t;if(!input(window,L"本机文档密码",t,true))return 0;password=t;modified=true;return 1;}
    if(k==0||k==8||k==2){
        Book next;Text key=v[1].text;
        if(k!=2){
            if(!k&&name.empty()&&v[2].truth())name=choose(window,false);
            auto data=k?v[0].bytes:readFile(name);
            if(data.size()>=4&&!memcmp(data.data(),"YCP1",4)){
                if(key.empty())key=password;
                if(key.empty()&&v[3].truth())input(window,L"请输入密码",key,true);
                data.erase(data.begin(),data.begin()+4);data=protect(data,key,true);
            }else key.clear();
            if(data.size()>=5&&!memcmp(data.data(),"YCOA",4)){
                if(data[4]!=1)return 0;
                Archive a{std::move(data),5,64000000,true};a.io(next);if(a.pos!=a.bytes.size())return 0;
            }else if(!k&&fs::path(name).extension()==L".txt")next.sheet().text=decode(data);
            else return 0;
        }
        if(k==8){
            wchar_t path[MAX_PATH]{},temp[MAX_PATH]{};
            if(!GetTempPathW(MAX_PATH,path)||!GetTempFileNameW(path,L"YCO",0,temp))return 0;
            std::ofstream output(fs::path(temp),std::ios::binary);
            output.write((const char*)v[0].bytes.data(),v[0].bytes.size());output.close();
            if(!output){DeleteFileW(temp);return 0;}
            name=temp;
        }
        book=std::move(next);undo.clear();redo.clear();caret=anchor=0;revision=-1;
        modified=false;file=name;password=key;
        if(k==8){Value result(name);result.number=1;return result;}
        return 1;
    }
    auto bytes=k==4?utf8(allText(book.sheet())):encode(book,password);
    if(k==7)return bytes;
    if(k==5){
        auto net=InternetOpenW(L"YCOA",INTERNET_OPEN_TYPE_PRECONFIG,nullptr,nullptr,0);
        if(!net)return 0;
        auto host=InternetConnectW(net,name.c_str(),INTERNET_DEFAULT_FTP_PORT,v[1].text.c_str(),v[2].text.c_str(),INTERNET_SERVICE_FTP,INTERNET_FLAG_PASSIVE,0);
        auto f=host?FtpOpenFileW(host,v[3].text.c_str(),GENERIC_WRITE,FTP_TRANSFER_TYPE_BINARY,0):nullptr;
        DWORD n=0;bool ok=f&&InternetWriteFile(f,bytes.data(),bytes.size(),&n)&&n==bytes.size();
        if(f)InternetCloseHandle(f);if(host)InternetCloseHandle(host);InternetCloseHandle(net);return ok;
    }
    if(k==6){
        if(name.empty()||fs::path(name).filename()!=name||name.find(L':')!=Text::npos)return 0;
        name=(fs::temp_directory_path()/name).wstring();
    }
    if(name.empty()&&k==1&&fs::path(file).extension()!=L".txt")name=file;
    if(name.empty())name=choose(window,true);
    if(name.empty())return 0;
    std::ofstream f(fs::path(name),std::ios::binary);
    f.write((char*)bytes.data(),bytes.size());f.close();if(!f)return 0;
    if(k==6)return name;
    if(k==1||k==3){file=name;modified=false;}return 1;
}
