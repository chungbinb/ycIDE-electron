bool Media::init(){p->initialized=true;return true;}
int Media::formats(){return p->initialized?32:0;}
int Media::sampleRate(int i){static int rates[]={8000,11025,16000,22050,24000,32000,44100,48000};return i>=0&&i<formats()?rates[i/4]:0;}
int Media::codecs(){return p->initialized?1:0;}
Text Media::name(int i){return i==0&&codecs()?L"PCM WAV":L"";}
bool Media::codec(const wchar_t* n){return codecs()&&name(0)==n;}
bool Media::convert(const wchar_t* src,const wchar_t* dst,int index){
    bool mono;int rate,bits;
    if(!info(index,mono,rate,bits)||!validPath(src)||!validPath(dst))return false;
    std::ifstream input(std::filesystem::path(src),std::ios::binary|std::ios::ate);
    if(!input||input.tellg()<44||input.tellg()>268435456)return false;
    std::vector<unsigned char> v(size_t(input.tellg()));input.seekg(0);
    if(!input.read((char*)v.data(),v.size()))return false;
    auto tag=[&](size_t i,const char* s){return !memcmp(v.data()+i,s,4);};
    auto word=[&](size_t i){return int(v[i])+(int(v[i+1])<<8);};
    auto dword=[&](size_t i){return unsigned(word(i))+(unsigned(word(i+2))<<16);};
    if(!tag(0,"RIFF")||!tag(8,"WAVE"))return false;
    int channels=0,freq=0,width=0;size_t start=0,len=0;
    for(size_t i=12;i+8<=v.size();){
        size_t n=dword(i+4);if(n>v.size()-i-8)return false;
        if(tag(i,"fmt ")&&n>=16){
            if(word(i+8)!=1)return false;
            channels=word(i+10);freq=dword(i+12);width=word(i+22);
        }else if(tag(i,"data")){start=i+8;len=n;}
        i+=8+n+(n&1);
    }
    if(channels<1||channels>2||freq<1000||freq>384000||(width!=8&&width!=16)||!len)return false;
    int stride=channels*width/8,outChannels=mono?1:2,block=bits/8*outChannels;
    size_t frames=len/stride,outFrames=frames*uint64_t(rate)/freq;
    if(!outFrames||outFrames>268435456/block)return false;
    input.close();
    std::ofstream output(std::filesystem::path(dst),std::ios::binary);
    if(!output)return false;
    auto write=[&](unsigned n,int size=4){output.write((char*)&n,size);};
    output.write("RIFF",4);write(36+outFrames*block);output.write("WAVEfmt ",8);write(16);write(1,2);
    write(outChannels,2);write(rate);write(rate*block);write(block,2);write(bits,2);output.write("data",4);write(outFrames*block);
    auto sample=[&](size_t f,int ch){
        size_t at=start+f*stride+std::min(ch,channels-1)*width/8;
        return width==8?(v[at]-128)*256:int(short(word(at)));
    };
    for(size_t i=0;i<outFrames;i++){
        auto pos=i*uint64_t(freq);size_t f=pos/rate;double frac=double(pos%rate)/rate;
        for(int c=0;c<outChannels;c++){
            auto read=[&](size_t j){return mono?(sample(j,0)+sample(j,1))/2:sample(j,c);};
            int value=int(read(f)*(1-frac)+read(std::min(f+1,frames-1))*frac);
            if(bits==8)write((value+32768)/256,1);else write(value,2);
        }
    }
    output.close();return bool(output);
}
