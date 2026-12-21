// YCG1 stores UTF-16 cells, typed column metadata and merged ranges.
struct Archive {
    std::fstream f;
    bool writing;
    Archive(const wchar_t* path,bool save):f(std::filesystem::path(path),std::ios::binary|(save?std::ios::out:std::ios::in)),writing(save){
        f.exceptions(std::ios::badbit|std::ios::failbit);
    }
    void data(void* p,size_t n){
        if(!n)return;if(writing)f.write((char*)p,n);else f.read((char*)p,n);
    }
    template<class T> void scalar(T& v){static_assert(std::is_trivially_copyable_v<T>);data(&v,sizeof v);}
    int length(size_t size,int limit){
        int n=int(size);scalar(n);if(n<0||n>limit)throw 1;return n;
    }
    template<class T> void blob(T& s){
        int n=length(s.size(),16777216);
        if(!writing)s.resize(n);data(s.data(),n*sizeof(typename T::value_type));
    }
    template<class M,class F> void table(M& map,F fn){
        int n=length(map.size(),500000);
        auto row=[&](auto& key){
            if constexpr(std::is_same_v<typename M::key_type,int>)scalar(key);
            else{scalar(key.first);scalar(key.second);}
            fn(map[key]);
        };
        if(writing)for(auto& entry:map){auto key=entry.first;row(key);}
        else while(n--){typename M::key_type key{};row(key);}
    }
    void run(Grid& g){
        int magic=0x31474359;scalar(magic);if(magic!=0x31474359)throw 1;
        scalar(g.settings);
        for(int i=0;i<7;i++)if(g.settings[i]<(i<4?1:0)||g.settings[i]>(i<2?100000:4096))throw 1;
        scalar(g.stripes);scalar(g.margins);blob(g.title);blob(g.titleFace);scalar(g.titleSize);scalar(g.titleAlign);
        int bold=g.bold;scalar(bold);g.bold=bold!=0;
        auto dimension=[&](int& n){scalar(n);if(n<1||n>4096)throw 1;};
        table(g.heights,dimension);table(g.widths,dimension);
        table(g.columns,[&](Column& c){
            scalar(c.meta);if(c.meta[3]<-1||c.meta[3]>15)throw 1;
            blob(c.currency);c.options.resize(length(c.options.size(),100000));for(auto& s:c.options)blob(s);
        });
        table(g.cells,[&](Cell& c){scalar(c.type);scalar(c.style);blob(c.text);blob(c.face);blob(c.image);});
        table(g.merged,[&](Key& k){scalar(k.first);scalar(k.second);});
        for(auto& [a,b]:g.merged)if(!g.valid(a.first,a.second)||!g.valid(b.first,b.second)||a.first>b.first||a.second>b.second)throw 1;
        table(g.math,[&](auto& q){scalar(q);});
        table(g.sums,[&](auto& q){scalar(q);});
        for(auto& [c,q]:g.sums)if(!g.valid(q[0],c)||!g.valid(q[1],c)||!g.valid(q[2],c))throw 1;
        for(auto& [c,q]:g.math)if(!g.valid(0,c)||!g.valid(0,q[0])||!g.valid(0,q[1]))throw 1;
        f.close();
    }
};
bool Grid::save(const wchar_t* file){
    try{Archive(file,true).run(*this);return true;}catch(...){return false;}
}
bool Grid::load(const wchar_t* file){
    try{
        Grid next;Archive(file,false).run(next);next.window=window;*this=std::move(next);refresh();return true;
    }catch(...){return false;}
}
void Grid::clipboard(int op){
    if(!valid(top,left)||!OpenClipboard(window?(HWND)window:GetDesktopWindow()))return;
    if(op==2){
        HANDLE h=GetClipboardData(CF_UNICODETEXT);auto p=h?(const wchar_t*)GlobalLock(h):nullptr;
        if(p){
            std::wistringstream in(p);GlobalUnlock(h);Text line;
            for(int r=top;r<=rowsEnd()&&std::getline(in,line);r++){
                if(!line.empty()&&line.back()=='\r')line.pop_back();
                std::wistringstream parts(line);Text value;
                for(int c=left;c<=colsEnd()&&std::getline(parts,value,L'\t');c++)
                    if(!cell(r,c).style[8])cell(r,c).text=value;
            }
            calculate();refresh();
        }
    }else if(1LL*(bottom-top+1)*(right-left+1)<=500000){
        Text s;
        for(int r=top;r<=bottom;r++){
            if(r!=top)s+=L"\r\n";
            for(int c=left;c<=right;c++){if(c>left)s+=L'\t';s+=cell(r,c).text;}
        }
        size_t n=(s.size()+1)*sizeof(wchar_t);auto h=GlobalAlloc(GMEM_MOVEABLE,n);
        if(auto p=GlobalLock(h)){
            memcpy(p,s.c_str(),n);GlobalUnlock(h);EmptyClipboard();
            if(SetClipboardData(CF_UNICODETEXT,h)){if(op==1)clear(top,left,bottom,right);}
            else GlobalFree(h);
        }else if(h)GlobalFree(h);
    }
    CloseClipboard();
}
