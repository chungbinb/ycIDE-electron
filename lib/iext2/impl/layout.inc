// Store only stable object data. Active timers and playback positions are transient.
struct Packet {
    Bytes data;size_t pos=0;
    void put(const void* p,size_t n){
        if(n>67108864-data.size())throw 1;
        auto b=(const unsigned char*)p;if(n)data.insert(data.end(),b,b+n);
    }
    void num(int n){put(&n,4);}
    void get(void* p,size_t n){
        if(n>data.size()-pos)throw 1;
        if(n)memcpy(p,data.data()+pos,n);pos+=n;
    }
    int num(){int n;get(&n,4);return n;}
    template<class T> void write(const T& s){num(int(s.size()));put(s.data(),s.size()*sizeof(typename T::value_type));}
    template<class T> void read(T& s){
        unsigned n=num();size_t width=sizeof(typename T::value_type);
        if(n>(data.size()-pos)/width)throw 1;
        s.resize(n);get(s.data(),n*width);
    }
};
Bytes Scene::save(){
    try{
        Packet p;p.num(0x31414359);p.num(px);p.num(py);p.num(serial);p.num(int(objects.size()));
        for(auto& [id,s]:objects){
            p.num(id);p.put(static_cast<Props*>(&s),sizeof(Props));
            p.write(s.text);p.write(s.extra);p.write(s.sound);p.write(s.bump);
            p.num(int(s.frames.size()));
            for(auto& f:s.frames){p.num(f.key);p.num(f.delay);p.write(f.bytes);}
        }
        return std::move(p.data);
    }catch(...){return {};}
}
bool Scene::restore(const Bytes& b){
    if(b.size()>67108864)return false;
    try{
        Packet p{b};if(p.num()!=0x31414359)return false;
        int x=p.num(),y=p.num(),last=p.num(),count=p.num();
        if(last<0||count<0||count>100000)return false;
        std::map<int,Sprite> updated;
        while(count--){
            int id=p.num();if(id<=0||id>last||updated.count(id))return false;
            auto& s=updated[id];p.get(static_cast<Props*>(&s),sizeof(Props));
            if(s.alpha<0||s.alpha>100||s.w<0||s.h<0)return false;
            p.read(s.text);p.read(s.extra);p.read(s.sound);p.read(s.bump);
            int n=p.num();if(n<0||n>65535)return false;
            while(n--){Frame f;f.key=p.num();f.delay=p.num();p.read(f.bytes);s.frames.push_back(std::move(f));}
        }
        if(p.pos!=b.size())return false;
        px=x;py=y;serial=last;objects.swap(updated);refresh();return true;
    }catch(...){return false;}
}
