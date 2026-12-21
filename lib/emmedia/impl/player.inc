static bool validPath(const wchar_t* file){
    return file&&*file&&!wcspbrk(file,L"\"\r\n");
}
bool Media::format(int n,int rate,int bits){
    if(p->opened||n<1||n>2||rate<1000||rate>192000||(bits!=8&&bits!=16))return false;
    p->channelsIn=n;p->rate=rate;p->bits=bits;return true;
}
bool Media::getFormat(int& n,int& r,int& bits){n=p->channelsIn;r=p->rate;bits=p->bits;return true;}
bool Media::record(){
    if(p->opened)command(57);
    p->opened=cmd(L"open new type waveaudio alias "+p->alias);
    if(!p->opened)return false;
    int block=p->channelsIn*p->bits/8;
    Text setup=L"set "+p->alias+L" time format milliseconds format tag pcm channels "+std::to_wstring(p->channelsIn)
        +L" samplespersec "+std::to_wstring(p->rate)+L" bitspersample "+std::to_wstring(p->bits)
        +L" alignment "+std::to_wstring(block)+L" bytespersec "+std::to_wstring(p->rate*block);
    if(!cmd(setup)||!cmd(L"record "+p->alias)){command(57);return false;}return true;
}
bool Media::recording(){Text mode;return p->opened&&cmd(L"status "+p->alias+L" mode",&mode)&&mode==L"recording";}
bool Media::audio(int op){return p->opened&&cmd(Text(op==13?L"pause ":op==14?L"resume ":L"stop ")+p->alias);}
bool Media::save(const wchar_t* file,bool overwrite){
    if(!validPath(file)||!p->opened||(!overwrite&&GetFileAttributesW(file)!=INVALID_FILE_ATTRIBUTES))return false;
    return cmd(L"save "+p->alias+L" \""+file+L"\"");
}
int Media::position(){return command(63);}
bool Media::open(const wchar_t* file,bool cd){
    if(!validPath(file))return false;
    if(p->opened)command(57);
    Text path=file;if(cd&&path.size()==1)path+=L":";
    p->cd=cd;
    p->opened=cmd(L"open \""+path+L"\""+(cd?L" type cdaudio":L"")+L" alias "+p->alias);
    if(p->opened)cmd(L"set "+p->alias+L" time format milliseconds");return p->opened;
}
Text Media::alias(){return p->opened?p->alias:L"";}
int Media::command(int op,int n){
    if(!p->opened)return 0;
    Text a=p->alias,s,query=L"status "+a+L" ";
    switch(op){
    case 39:case 57:if(!cmd(L"close "+a))return false;p->opened=false;return true;
    case 41:case 42:return cmd(L"set "+a+(op==41?L" door open":L" door closed"));
    case 43:return cmd(query+L"media present",&s)&&s==L"true";
    case 44:case 61:
        if(!cmd(query+L"mode",&s))return 0;
        if(op==44&&!command(43))return 3;
        return s==L"playing"?1:s==L"stopped"?2:s==L"paused"?3:0;
    case 45:return play(-1,0);
    case 46:case 67:return audio(13);
    case 47:return audio(14);
    case 48:case 68:return audio(15);
    case 49:return cmd(query+L"position track "+std::to_wstring(n),&s)&&cmd(L"seek "+a+L" to "+s);
    case 52:query+=L"number of tracks";break;
    case 53:query+=L"length track "+std::to_wstring(n);break;
    case 54:case 62:query+=L"length";break;
    case 58:return cmd(L"capability "+a+L" has video",&s)&&s==L"true";
    case 63:query+=L"position";break;
    case 64:return command(62)/1000;
    case 65:query+=L"frame rate";break;
    case 70:query+=L"position track "+std::to_wstring(n);break;
    default:return 0;
    }
    return cmd(query,&s)?_wtoi(s.c_str()):0;
}
bool Media::track(int& n,int& pos){
    Text s;if(!p->opened||!cmd(L"status "+p->alias+L" current track",&s))return false;
    n=_wtoi(s.c_str());pos=position()-command(70,n);return true;
}
intptr_t Media::handle(){return (intptr_t)p->target;}
bool Media::attach(intptr_t w){
    if(!IsWindow((HWND)w))return false;
    if(p->opened&&!cmd(L"window "+p->alias+L" handle "+std::to_wstring(w)))return false;
    p->target=(HWND)w;return true;
}
bool Media::play(int from,intptr_t w){
    if(!p->opened)return false;
    if(w&&IsWindow((HWND)w))attach(w);else if(p->target)attach(handle());
    return cmd(L"play "+p->alias+(from<0?Text():L" from "+std::to_wstring(from)));
}
bool Media::levels(int a,int b){
    if(!p->opened)return false;
    int args[]={a,b};
    for(int i=0;i<2;i++)if(args[i]>=0&&args[i]<=100){
        if(!cmd(L"setaudio "+p->alias+(i?L" right":L" left")+L" volume to "+std::to_wstring(args[i]*10)))return false;
        p->levels[i]=args[i];
    }
    return true;
}
bool Media::getLevels(int* a,int* b){
    if(!p->opened)return false;
    for(int i=0;i<2;i++){
        auto dest=i?b:a;if(!dest)continue;
        Text s;if(!cmd(L"status "+p->alias+(i?L" right":L" left")+L" volume",&s))return false;
        *dest=_wtoi(s.c_str())/10;
    }
    return true;
}
