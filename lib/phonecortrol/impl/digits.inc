static std::vector<int> sequence(double number,int kind){
    std::vector<int> seq;
    if(!std::isfinite(number)||std::abs(number)>999999999999.99||(kind!=1&&kind!=2))return seq;
    if(number<0)seq.push_back(19);
    number=std::abs(number);
    if(kind==1){
        std::wostringstream s;s<<std::fixed<<std::setprecision(6)<<number;
        auto t=s.str();while(t.back()=='0')t.pop_back();if(t.back()=='.')t.pop_back();
        for(wchar_t c:t)seq.push_back(c=='.'?18:c-'0');
    }else{
        auto cents=llround(number*100);
        auto digits=std::to_wstring(cents/100);bool zero=false,group=false;
        for(size_t i=0;i<digits.size();i++){
            int n=digits[i]-'0',pos=int(digits.size()-i-1);
            if(n){
                if(zero)seq.push_back(0);zero=false;seq.push_back(n);group=true;
                if(pos%4)seq.push_back(9+pos%4);
            }else zero=true;
            if(pos>0&&pos%4==0&&group){seq.push_back(pos==8?14:13);group=false;}
        }
        if(cents<100)seq.push_back(0);
        seq.push_back(15);
        if(cents/10%10){seq.push_back(int(cents/10%10));seq.push_back(16);}
        if(cents%10){seq.push_back(int(cents%10));seq.push_back(17);}
    }
    return seq;
}
template<class T> struct Com {
    T* ptr=nullptr;
    ~Com(){if(ptr)ptr->Release();}
    bool create(REFCLSID id){return SUCCEEDED(CoCreateInstance(id,nullptr,CLSCTX_INPROC_SERVER,__uuidof(T),(void**)&ptr));}
    T* operator->(){return ptr;}
};
bool Phone::digits(double number,int kind,int voice,int delay){
    auto seq=sequence(number,kind);if(seq.empty()||delay<0||delay>3600||voice<1||voice>3)return p->fail(L"数字播放参数无效");
    UINT device=0;if(!p->wave(false,device))return false;
    struct Apartment{HRESULT hr=CoInitialize(nullptr);~Apartment(){if(SUCCEEDED(hr))CoUninitialize();}} apartment;
    Com<ISpVoice> speaker;Com<ISpMMSysAudio> output;
    if(voice!=1){
        Com<ISpObjectTokenCategory> category;Com<IEnumSpObjectTokens> list;Com<ISpObjectToken> token;
        if(!speaker.create(CLSID_SpVoice)||!output.create(CLSID_SpMMAudioOut)||FAILED(output->SetDeviceId(device))||
           FAILED(speaker->SetOutput(output.ptr,TRUE))||!category.create(CLSID_SpObjectTokenCategory)||
           FAILED(category->SetId(SPCAT_VOICES,FALSE))||
           FAILED(category->EnumTokens(voice==2?L"Language=804;Gender=Female":L"Language=804;Gender=Male",nullptr,&list.ptr))||
           list->Next(1,&token.ptr,nullptr)!=S_OK||FAILED(speaker->SetVoice(token.ptr)))return p->fail(L"未找到指定的中文语音或电话音频设备");
    }
    for(size_t i=0;i<seq.size();i++){
        if(i&&delay)Sleep(1000*delay);
        int n=seq[i];
        if(voice==1){
            if(!p->sounds.count(n))return p->fail(L"缺少数字提示音");
            if(!begin(*p,p->sounds[n].c_str(),-2,false)||!audio(L"play "+p->alias+L" wait"))return false;
            stop();
        }else{
            wchar_t t[]={L"零一二三四五六七八九十百千万亿元角分点负"[n],0};
            if(FAILED(speaker->Speak(t,SPF_IS_NOT_XML,nullptr)))return p->fail(L"播放失败");
        }
    }
    return true;
}
