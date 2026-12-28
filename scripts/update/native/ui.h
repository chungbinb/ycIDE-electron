#include <windowsx.h>
#include <functional>
#include <map>

enum Phase { Check, Compare, Offer, Download, Ready, Install, Restart, Latest, Failed };
struct Row { wstring name; size_t bytes; };
struct UpdateView {
    Phase phase=Check;
    wstring current,target,notes,error,detail;
    vector<Row> rows;
    size_t value=0,total=1,index=0;
    ULONGLONG started=0;
    string channel=BuildChannel;
    bool verified=false,showNotes=true,finished=false,follow=true;
    int scroll=0,limit=0,hover=0,focus=0;
} ui;

HANDLE decision;
constexpr UINT Change=WM_APP+3;
// All view state belongs to the UI thread. SendMessage completes before captured references expire.
void change(function<void()> fn){
    if(windowHandle) SendMessageW(windowHandle,Change,0,reinterpret_cast<LPARAM>(&fn));
}
void progress(const wstring& msg,size_t value=0,size_t total=1){
    if(cancelled) throw runtime_error("已取消");
    change([&]{ui.detail=msg;ui.value=value;ui.total=total;});
}
bool ask(Phase phase){
    change([&]{
        ui.phase=phase;
        ui.focus=0;
        if(phase==Offer && !ui.showNotes){ui.showNotes=true;ui.scroll=0;}
        if(IsIconic(windowHandle)) FlashWindow(windowHandle,TRUE);
    });
    if(cancelled || WaitForSingleObject(decision,INFINITE)!=WAIT_OBJECT_0 || cancelled) return false;
    change([&]{
        if(phase==Offer){
            ui.phase=Download;ui.started=GetTickCount64();
            ui.showNotes=false;ui.scroll=0;
        }else{
            installing=true;ui.phase=Install;
        }
    });
    return !cancelled;
}

struct Theme {
    map<string,COLORREF> colors;
    map<string,pair<COLORREF,bool>> gradients;
    COLORREF operator()(string key,COLORREF fallback) const {
        auto it=colors.find("--"+key);
        return it==colors.end()?fallback:it->second;
    }
    static optional<COLORREF> parse(const Json& value){
        if(!value.is_string()) return {};
        auto s=value.get<string>();
        if(s.size()==4 && s[0]=='#') s=string("#")+s[1]+s[1]+s[2]+s[2]+s[3]+s[3];
        if(s.size()!=7 || s[0]!='#' || s.find_first_not_of("0123456789abcdefABCDEF",1)!=string::npos) return {};
        auto n=stoul(s.substr(1),nullptr,16);
        return RGB(n>>16,n>>8,n);
    }
    void apply(const Json& data,const char* field){
        if(data.contains(field)) for(auto& [key,val]:data.at(field).items())
            if(auto c=parse(val)) colors[key]=*c;
        if(!data.contains("gradients")) return;
        gradients.clear();
        for(auto& group:data.at("gradients")){
            if(!group.is_object() || !group.value("enabled",false) || !group.contains("secondColors")) continue;
            for(auto& [key,val]:group.at("secondColors").items())
                if(auto c=parse(val)) gradients[key]={*c,group.value("type","")=="linear-down"};
        }
    }
    void load(fs::path root,fs::path config){
        auto read=[](fs::path p){
            error_code ec;
            if(fs::file_size(p,ec)>8388608 || ec) return Json::object();
            return Json::parse(ifstream(p),nullptr,false);
        };
        try{
            Theme next;
            next.apply(read(root/L"themes/默认深色.json"),"colors");
            auto data=read(config);
            string id=data.is_object()?data.value("currentThemeId","默认深色"):"默认深色";
            if(id.size()<256 && id.find_first_of("/\\:")==string::npos)
                next.apply(read(root/L"themes"/(wide(id)+L".json")),"colors");
            if(data.contains("themePayloads") && data.at("themePayloads").contains(id))
                next.apply(data.at("themePayloads").at(id),"tokenValues");
            *this=std::move(next);
        }catch(const exception&){ /* Keep the last usable palette during settings writes. */ }
    }
} theme;
fs::path themePath,appRoot;
fs::file_time_type themeTime;
void reloadTheme(bool force){
    error_code ec;
    auto time=fs::last_write_time(themePath,ec);
    if(force || time!=themeTime){
        themeTime=time;theme.load(appRoot,themePath);
        if(windowHandle) InvalidateRect(windowHandle,nullptr,FALSE);
    }
}

wstring amount(size_t n){
    wostringstream s;
    if(n<1024) s<<n<<L" B";
    else if(n<1048576) s<<fixed<<setprecision(n<102400?1:0)<<n/1024.<<L" KB";
    else s<<fixed<<setprecision(2)<<n/1048576.<<L" MB";
    return s.str();
}
wstring shortVersion(wstring v){
    auto dash=v.find(L'-');
    return dash==wstring::npos?v:v.substr(dash+1);
}
struct Canvas {
    HDC dc;
    void box(int x,int y,int w,int h,COLORREF c,string key=""){
        RECT r{x,y,x+w,y+h};
        auto it=theme.gradients.find("--"+key);
        if(it!=theme.gradients.end()){
            auto vertex=[](int x,int y,COLORREF c){
                return TRIVERTEX{x,y,COLOR16(GetRValue(c)<<8),COLOR16(GetGValue(c)<<8),COLOR16(GetBValue(c)<<8),0};
            };
            TRIVERTEX v[]={vertex(x,y,c),vertex(x+w,y+h,it->second.first)};
            GRADIENT_RECT g{0,1};
            GradientFill(dc,v,2,&g,1,it->second.second?GRADIENT_FILL_RECT_V:GRADIENT_FILL_RECT_H);
        }else{
            SetDCBrushColor(dc,c);FillRect(dc,&r,(HBRUSH)GetStockObject(DC_BRUSH));
        }
    }
    void text(int x,int y,int w,wstring str,COLORREF c,int px=13,int align=DT_LEFT,int weight=400){
        auto font=CreateFontW(-px,0,0,0,weight,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Microsoft YaHei UI");
        auto old=SelectObject(dc,font);
        SetTextColor(dc,c);
        RECT r{x,y-15,x+w,y+15};
        DrawTextW(dc,str.c_str(),int(str.size()),&r,DT_NOPREFIX|DT_SINGLELINE|DT_VCENTER|DT_END_ELLIPSIS|align);
        SelectObject(dc,old);DeleteObject(font);
    }
    void line(int x,int y,COLORREF c,initializer_list<POINT> pts){
        SetDCPenColor(dc,c);
        auto it=pts.begin();
        MoveToEx(dc,x+it->x,y+it->y,nullptr);
        for(++it;it!=pts.end();++it) LineTo(dc,x+it->x,y+it->y);
    }
    void tick(int x,int y,COLORREF c){ line(x,y,c,{{-4,0},{-1,3},{5,-3}}); }
    void arrow(int x,int y,COLORREF c){
        line(x,y,c,{{0,-7},{0,3},{-4,-1}});
        line(x,y,c,{{0,3},{5,-2}});
        line(x,y,c,{{-6,2},{-6,6},{6,6},{6,1}});
    }
    void paragraph(const wstring& str,COLORREF c){
        auto font=CreateFontW(-13,0,0,0,400,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Microsoft YaHei UI");
        int save=SaveDC(dc);
        SelectObject(dc,font);SetTextColor(dc,c);
        RECT r{222,0,752,0};
        UINT flags=DT_NOPREFIX|DT_WORDBREAK|DT_EDITCONTROL;
        DrawTextW(dc,str.c_str(),-1,&r,flags|DT_CALCRECT);
        ui.limit=max(0,int(r.bottom)-121);
        ui.scroll=min(ui.scroll,ui.limit);
        IntersectClipRect(dc,222,220,755,344);
        r.top=220-ui.scroll;r.bottom+=220-ui.scroll+20;r.right=752;
        DrawTextW(dc,str.c_str(),-1,&r,flags);
        RestoreDC(dc,save);DeleteObject(font);
    }
};

bool actionable(){return ui.phase==Offer || ui.phase==Ready || ui.phase==Download;}
void paint(HDC dc,int width,int height){
    int save=SaveDC(dc);
    SetMapMode(dc,MM_ANISOTROPIC);SetWindowExtEx(dc,780,443,nullptr);SetViewportExtEx(dc,width,height,nullptr);
    SetBkMode(dc,TRANSPARENT);SelectObject(dc,GetStockObject(DC_PEN));SelectObject(dc,GetStockObject(NULL_BRUSH));
    Canvas g{dc};
    auto fg=theme("text-primary",0xcccccc),muted=theme("text-secondary",0xa5a5a5);
    auto accent=theme("accent",RGB(0,120,212)),link=theme("text-accent",RGB(79,193,255));
    auto border=theme("border-color",0x3c3c3c),side=theme("bg-secondary",0x262525);
    auto success=theme("success",RGB(132,210,140)),white=RGB(255,255,255);
    auto foot=theme("statusbar-text",white),danger=theme("error",RGB(244,71,71));
    auto p=ui.phase;
    bool closing=cancelled && !ui.finished;
    g.box(0,0,780,443,theme("bg-primary",0x1e1e1e),"bg-primary");
    g.box(0,0,780,32,theme("titlebar-bg",0x333232),"titlebar-bg");
    static auto icon=LoadIconW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(101));
    DrawIconEx(dc,9,6,icon,20,20,0,nullptr,DI_NORMAL);

    g.text(37,16,260,Title,fg);
    if(ui.hover==5) g.box(684,0,48,32,theme("bg-hover",side));
    if(ui.hover==6) g.box(732,0,48,32,danger);
    g.box(701,16,12,1,fg);
    auto cross=ui.hover==6?white:fg;
    g.line(757,16,cross,{{-5,-5},{6,6}});g.line(757,16,cross,{{-5,5},{6,-6}});
    g.box(0,32,201,387,side,"bg-secondary");g.box(201,32,1,387,border);
    DrawIconEx(dc,19,54,icon,40,40,0,nullptr,DI_NORMAL);
    g.text(69,64,100,L"ycIDE",fg,18,0,700);g.text(69,86,100,L"软件更新",muted,12);
    const wchar_t* steps[]={L"检查版本",L"比对本地文件",L"下载更新",L"校验并安装",L"重启 ycIDE"};
    int active=p==Check?0:p==Compare || p==Offer?1:p==Download?2:p==Ready || p==Install?3:p==Restart?4:-1;
    for(int i=0;i<5;i++){
        int y=141+i*44;
        bool on=i==active,done=i<active || (i==0 && p==Latest);
        if(on){g.box(0,y-22,201,44,theme("bg-active",0x3d3737),"bg-active");g.box(0,y-22,2,44,accent);}
        SetDCPenColor(dc,on?accent:done?success:theme("text-disabled",muted));
        if(on){SelectObject(dc,GetStockObject(DC_BRUSH));SetDCBrushColor(dc,accent);}
        Ellipse(dc,20,y-10,40,y+10);SelectObject(dc,GetStockObject(NULL_BRUSH));
        if(done) g.tick(30,y,success);
        else g.text(20,y,20,to_wstring(i+1),on?white:muted,12,DT_CENTER);
        g.text(51,y,147,steps[i],on?fg:muted);
    }
    g.text(20,368,60,L"当前版本",muted,12);g.text(80,368,101,shortVersion(ui.current),fg,12,DT_RIGHT);
    g.text(20,391,60,L"目标版本",muted,12);g.text(80,391,101,shortVersion(ui.target),fg,12,DT_RIGHT);
    const wchar_t* titles[]={L"正在检查版本",L"正在比对本地文件",L"发现新版本  ",L"正在下载更新",L"已准备好安装",L"正在安装更新",L"正在重启 ycIDE",L"当前已是最新版本",L"更新失败"};
    wstring title=closing?L"正在取消…":titles[p];
    if(p==Offer) title+=ui.target;
    g.text(222,69,450,title,p==Failed?danger:fg,18,0,700);
    int percent=ui.total?int(100.*ui.value/ui.total):0;
    if(p==Latest || p==Ready || p==Restart) percent=100;
    if(p==Download || p==Compare || p==Ready) g.text(670,69,90,to_wstring(percent)+L"%",link,20,DT_RIGHT,600);
    g.box(222,93,538,7,theme("bg-input",border));g.box(222,93,538*percent/100,7,accent);
    wstring sub=ui.detail;
    if(p==Offer) sub=L"需更新 "+to_wstring(ui.rows.size())+L" 个文件，预计下载 "+amount(ui.total);
    if(p==Download){
        sub=amount(ui.value)+L" / "+amount(ui.total);
        double speed=1000.*ui.value/max<ULONGLONG>(1,GetTickCount64()-ui.started);
        if(speed>0){
            g.arrow(578,117,muted);
            g.text(590,117,170,amount(size_t(speed))+L"/s   |   剩余约 "+to_wstring(int((ui.total-ui.value)/speed)+1)+L" 秒",muted,12,DT_RIGHT);
        }
    }
    if(p==Ready) sub=L"文件已校验。请保存工作，安装后将重新启动 ycIDE。";
    if(p==Latest) sub=L"ycIDE  "+ui.current;
    if(p==Failed) sub=ui.error;
    g.text(222,117,p==Download?330:538,sub,muted,12);
    g.box(202,180,578,1,border);
    g.text(222,160,94,L"更新文件   "+to_wstring(ui.rows.size()),ui.hover==1||!ui.showNotes?fg:muted);
    g.text(317,160,90,L"更新说明",ui.hover==2||ui.showNotes?fg:muted);
    g.box(ui.showNotes?317:222,179,ui.showNotes?53:74,2,accent);
    if(!ui.rows.empty()) g.text(520,160,240,L"已完成 "+to_wstring(ui.index)+L" / "+to_wstring(ui.rows.size()),muted,12,DT_RIGHT);
    g.box(202,181,578,165,theme("table-bg",side),"table-bg");
    g.box(202,181,578,29,theme("table-header-bg",side),"table-header-bg");
    auto hdr=theme("table-header-text",fg);
    if(ui.showNotes){
        g.text(222,195,530,ui.target.empty()?L"更新说明":L"ycIDE  "+ui.target,hdr,13,0,600);
        g.paragraph(ui.notes.empty()?(ui.verified?L"此版本暂无更新说明。":p==Failed?ui.error:L"正在获取更新说明…"):ui.notes,theme("table-text",fg));
    }else{
        ui.limit=max(0,int(ui.rows.size())-4);
        if(ui.follow) ui.scroll=min(ui.limit,max(0,int(ui.index)-2));
        g.text(222,195,330,L"文件名称",hdr,12);g.text(562,195,93,L"下载大小",hdr,12,DT_RIGHT);g.text(679,195,90,L"状态",hdr,12);
        g.box(561,188,1,15,border);
        for(int i=0;i<4;i++){
            size_t j=i+ui.scroll;
            if(j>=ui.rows.size()) break;
            auto& row=ui.rows[j];int y=227+i*34;
            bool busy=p==Download && j==ui.index,done=j<ui.index;
            if(busy) g.box(202,y-16,578,33,theme("table-selection-bg",accent),"table-selection-bg");
            auto c=theme("table-text",fg);
            if(row.name.find(L".exe")!=wstring::npos)
                g.line(224,y-5,link,{{0,0},{13,0},{13,11},{0,11},{0,0},{0,3},{13,3}});
            else if(row.name.find(L".asar")!=wstring::npos)
                g.line(224,y-6,theme("syntax-keyword",link),{{0,3},{6,0},{12,3},{12,10},{6,13},{0,10},{0,3},{6,6},{12,3},{6,6},{6,13}});
            else g.line(225,y-6,muted,{{0,0},{7,0},{11,4},{11,13},{0,13},{0,0},{0,6},{9,6},{0,6},{0,9},{9,9}});
            g.text(248,y,310,row.name,c);g.text(562,y,93,amount(row.bytes),c,13,DT_RIGHT);
            if(done) g.tick(686,y,success);
            else if(busy) g.arrow(686,y,link);
            else{SetDCPenColor(dc,muted);Ellipse(dc,680,y-6,693,y+7);g.line(686,y,muted,{{0,-4},{0,0},{3,2}});}
            g.text(699,y,74,done?L"已校验":busy?L"下载中":L"等待中",c);
            g.box(202,y+17,578,1,theme("table-border",border));
        }
    }
    if(ui.limit) g.box(773,212+98*ui.scroll/ui.limit,4,33,muted);
    g.box(202,346,578,1,border);
    if(ui.verified){
        g.line(223,370,muted,{{0,2},{6,0},{11,2},{11,7},{6,13},{0,7},{0,2}});
        g.tick(229,376,muted);g.text(242,376,322,L"已验证更新清单签名",muted,12);
    }
    if(!installing && !closing){
        if(actionable()){
            g.box(604,362,60,28,theme(ui.hover==3?"bg-hover":"bg-input",border));
            g.text(604,376,60,p==Download?L"取消":L"稍后",fg,13,DT_CENTER);
        }
        g.box(674,362,86,28,theme(ui.hover==4?"accent-hover":"accent",accent));
        g.text(674,376,86,p==Offer?L"立即下载":p==Download?L"后台下载":p==Ready?L"安装并重启":p==Latest||p==Failed?L"关闭":L"取消",white,13,DT_CENTER);
        if(ui.focus){
            RECT f[]={ {},{218,146,313,178},{314,146,376,178},{601,359,667,393},{671,359,763,393} };
            DrawFocusRect(dc,&f[ui.focus]);
        }
    }
    g.box(0,419,780,24,theme("statusbar-bg",accent),"statusbar-bg");
    g.arrow(19,431,foot);g.text(32,431,120,L"增量更新",foot,12);
    g.text(480,431,287,ui.channel=="internal"?L"内测版   |   Windows x64":
        ui.channel=="beta"?L"开发测试版   |   Windows x64":L"正式版   |   Windows x64",foot,12,DT_RIGHT);
    RestoreDC(dc,save);
}
