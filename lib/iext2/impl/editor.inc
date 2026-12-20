Editor& editor(void* w){
    static thread_local Editor e;e.window=w;return e;
}
void* Editor::handle(){
    init();
    if(!window){
        window=CreateWindowExW(0,L"RICHEDIT50W",L"",WS_POPUP|ES_MULTILINE,0,0,800,600,nullptr,nullptr,GetModuleHandle(nullptr),nullptr);
        owned.reset(window,[](void* h){if(h)DestroyWindow((HWND)h);});
    }
    return window;
}
int Editor::op(int k,int n){
    HWND h=(HWND)handle();
    switch(k){
        case 0:return GetWindowTextLengthW(h);
        case 1:return SendMessageW(h,EM_GETLINECOUNT,0,0);
        case 3:return SendMessageW(h,EM_GETFIRSTVISIBLELINE,0,0);
        case 4:return SendMessageW(h,EM_LINEINDEX,n,0);
        case 5:return SendMessageW(h,EM_EXLINEFROMCHAR,0,n);
        case 6:return SendMessageW(h,EM_LINESCROLL,0,n);
        case 13:return SendMessageW(h,EM_UNDO,0,0);
        case 14:return SendMessageW(h,EM_CANUNDO,0,0);
        case 15:return SendMessageW(h,EM_EMPTYUNDOBUFFER,0,0);
        case 17:return SendMessageW(h,WM_COPY,0,0);
        case 18:return SendMessageW(h,WM_CUT,0,0);
        case 19:return SendMessageW(h,WM_CLEAR,0,0);
        case 20:return SendMessageW(h,WM_PASTE,0,0);
        case 21:return SendMessageW(h,EM_CANPASTE,0,0);
    }
    return 0;
}
Text Editor::line(int i){
    int pos=op(4,i);if(pos<0)return {};
    HWND h=(HWND)handle();
    int len=SendMessageW(h,EM_LINELENGTH,pos,0);
    Text t(len+1,0);TEXTRANGEW range{{pos,pos+len},t.data()};
    t.resize(SendMessageW(h,EM_GETTEXTRANGE,0,(LPARAM)&range));return t;
}
Chars Editor::format(bool sel){
    CHARFORMATW f{sizeof(f)};SendMessageW((HWND)handle(),EM_GETCHARFORMAT,sel?SCF_SELECTION:SCF_DEFAULT,(LPARAM)&f);
    return {f.szFaceName,int(f.yHeight/20),int(f.yOffset/20),int(f.dwEffects&31),f.dwEffects&CFE_AUTOCOLOR?-1:int(f.crTextColor)};
}
void Editor::apply(Chars t,bool sel){
    CHARFORMATW f{sizeof(f)};f.dwMask=CFM_COLOR|CFM_SIZE|CFM_OFFSET|31;
    if(!t.字体名称.empty()){f.dwMask|=CFM_FACE;lstrcpynW(f.szFaceName,t.字体名称.c_str(),LF_FACESIZE);}
    f.yHeight=t.字体大小*20;f.yOffset=t.纵向偏移*20;f.dwEffects=t.效果&31;
    if(t.文本颜色==-1)f.dwEffects|=CFE_AUTOCOLOR;else f.crTextColor=t.文本颜色;
    SendMessageW((HWND)handle(),EM_SETCHARFORMAT,sel?SCF_SELECTION:SCF_DEFAULT,(LPARAM)&f);
}
Para Editor::paragraph(){
    PARAFORMAT p{sizeof(p)};SendMessageW((HWND)handle(),EM_GETPARAFORMAT,0,(LPARAM)&p);
    return {p.wNumbering!=0,int(p.dxStartIndent),int(p.dxOffset),int(p.dxRightIndent),p.wAlignment-1};
}
void Editor::apply(Para t){
    PARAFORMAT p{sizeof(p)};p.dwMask=PFM_NUMBERING|PFM_STARTINDENT|PFM_OFFSET|PFM_RIGHTINDENT|PFM_ALIGNMENT;
    p.wNumbering=t.项目符引导;p.dxStartIndent=t.首行缩进;p.dxOffset=t.非首行缩进;p.dxRightIndent=t.右边缩进;p.wAlignment=t.对齐方式+1;
    SendMessageW((HWND)handle(),EM_SETPARAFORMAT,0,(LPARAM)&p);
}
int Editor::search(int start,bool match,bool words,const wchar_t* t){
    FINDTEXTEXW f{{start,-1},const_cast<wchar_t*>(t)};
    return SendMessageW((HWND)handle(),EM_FINDTEXTEXW,FR_DOWN|(match?FR_MATCHCASE:0)|(words?FR_WHOLEWORD:0),(LPARAM)&f);
}
static DWORD CALLBACK collect(DWORD_PTR p,LPBYTE buffer,LONG size,LONG* used){
    ((std::string*)p)->append((char*)buffer,size);*used=size;return 0;
}
Text Editor::document(){
    wchar_t path[MAX_PATH]{};
    OPENFILENAMEW f{sizeof(f)};f.lpstrFile=path;f.nMaxFile=MAX_PATH;f.Flags=OFN_FILEMUSTEXIST|OFN_NOCHANGEDIR;
    f.lpstrFilter=L"RTF / TXT\0*.rtf;*.txt\0\0";
    if(!GetOpenFileNameW(&f))return {};
    auto file=CreateFileW(path,GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,0,nullptr);
    if(file==INVALID_HANDLE_VALUE)return {};
    DWORD n=GetFileSize(file,nullptr),got=0;
    if(n>67108864){CloseHandle(file);return {};}
    std::string s(n+2,0);BOOL ok=ReadFile(file,s.data(),n,&got,nullptr);CloseHandle(file);
    if(!ok||got!=n)return {};
    SETTEXTEX st{ST_DEFAULT,CP_UTF8};
    if(s.compare(0,5,"{\\rtf")==0)st.codepage=CP_ACP;
    const char* data=s.data();
    if(s.compare(0,2,"\xff\xfe")==0){st.codepage=1200;data+=2;}
    else if(s.compare(0,3,"\xef\xbb\xbf")==0)data+=3;
    else if(!MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,data,n,nullptr,0))st.codepage=CP_ACP;
    SendMessageW((HWND)handle(),EM_SETTEXTEX,(WPARAM)&st,(LPARAM)data);return path;
}
Text convertText(Text& out){
    Editor e;auto path=e.document();if(path.empty())return {};
    std::string bytes;EDITSTREAM s{(DWORD_PTR)&bytes,0,collect};
    SendMessageW((HWND)e.handle(),EM_STREAMOUT,SF_RTF,(LPARAM)&s);
    out.assign(bytes.begin(),bytes.end());return s.dwError?Text():path;
}
Text plain(const wchar_t* rtf){
    Editor e;HWND h=(HWND)e.handle();
    int n=WideCharToMultiByte(CP_ACP,0,rtf,-1,nullptr,0,nullptr,nullptr);
    std::string bytes(n,0);WideCharToMultiByte(CP_ACP,0,rtf,-1,bytes.data(),n,nullptr,nullptr);
    SETTEXTEX st{ST_DEFAULT,CP_ACP};SendMessageW(h,EM_SETTEXTEX,(WPARAM)&st,(LPARAM)bytes.data());
    Text s(GetWindowTextLengthW(h)+1,0);s.resize(GetWindowTextW(h,s.data(),int(s.size())));return s;
}
