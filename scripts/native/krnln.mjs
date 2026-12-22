// Bind only concrete Windows exports with a checked scalar or buffer ABI.
// Array layouts, reference arguments and variable tails need explicit adapters.
import fs from 'node:fs'
export function coreAdapter() {
  const load = name => JSON.parse(fs.readFileSync('lib/krnln/krnln.' + name + '.json','utf8'))
  const source = fs.readFileSync('lib/krnln/impl/windows.cpp','utf8')
  const signatures = new Map([...source.matchAll(/^extern "C" ([\w *]+?) (krnln_\w+)\(([^()]*?)\)\s*\{/gm)].map(m => [m[2],m]))
  const methods = [], properties=[]
  let code = `#include "../scripts/native/bridge.hpp"
#include "../lib/krnln/impl/windows.cpp"
#include "../lib/krnln/impl/core-session.hpp"
static thread_local std::vector<yc_core::Scan> scans;
static std::unordered_map<int,std::vector<unsigned char>> loadedPictures;
#include "../lib/krnln/include/yc_krnln.hpp"
#include "../lib/krnln/include/yc_canvas.hpp"
using namespace ycbridge;
#include <shellapi.h>
struct YcAppearance {
  Text note;
  Bytes picture;
  bool backdrop=false;
  int bg=-1,fg=-1,inputMode=0,gradient=0,colors[3]={0xffffff,0xcccccc,0};
  HBITMAP image=nullptr;
  HFONT font=nullptr;
  HBRUSH brush=nullptr;
  ~YcAppearance(){if(font)DeleteObject(font);if(image)DeleteObject(image);if(brush)DeleteObject(brush);}
  static LRESULT CALLBACK cleanup(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR p){
    auto self=(YcAppearance*)p;
    if(m==WM_PAINT && self->gradient>0 && self->gradient<=8 && self->picture.empty()){
      PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);RECT r{};GetClientRect(h,&r);
      Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
      if(Gdiplus::GdiplusStartup(&token,&options,nullptr)==Gdiplus::Ok){
        {
          Gdiplus::Graphics g(dc);
          Gdiplus::Color c[3];for(int i=0;i<3;i++)c[i].SetFromCOLORREF(self->colors[i]);
          int dir=self->gradient-1;if(dir>=4)std::swap(c[0],c[2]);
          Gdiplus::LinearGradientMode modes[]={Gdiplus::LinearGradientModeVertical,Gdiplus::LinearGradientModeHorizontal,Gdiplus::LinearGradientModeForwardDiagonal,Gdiplus::LinearGradientModeBackwardDiagonal};
          Gdiplus::Rect rect(0,0,r.right,r.bottom);
          Gdiplus::LinearGradientBrush b(rect,c[0],c[2],modes[dir%4]);
          float stops[]={0,0.5f,1};b.SetInterpolationColors(c,stops,3);g.FillRectangle(&b,rect);
        }
        Gdiplus::GdiplusShutdown(token);
      }
      SendMessageW(h,WM_PRINTCLIENT,(WPARAM)dc,PRF_CLIENT);
      EndPaint(h,&ps);return 0;
    }
    if(m==WM_ERASEBKGND&&self->backdrop&&!self->picture.empty()){
      auto result=DefSubclassProc(h,m,w,l);
      Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
      if(Gdiplus::GdiplusStartup(&token,&options,nullptr)==Gdiplus::Ok){
        if(auto input=yc_window::stream(self->picture)){
          {Gdiplus::Bitmap image(input);Gdiplus::Graphics graphics((HDC)w);graphics.DrawImage(&image,0,0,(int)image.GetWidth(),(int)image.GetHeight());}
          input->Release();
        }
        Gdiplus::GdiplusShutdown(token);
      }
      return result;
    }
    if(m==WM_NCDESTROY){
      RemoveWindowSubclass(h,cleanup,id);RemovePropW(h,L"ycAppearance");delete (YcAppearance*)p;
    }
    return DefSubclassProc(h,m,w,l);
  }
  static LRESULT CALLBACK color(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    if(m==WM_NCDESTROY)RemoveWindowSubclass(h,color,id);
    auto result=DefSubclassProc(h,m,w,l);
    if(m>=WM_CTLCOLOREDIT&&m<=WM_CTLCOLORSTATIC){
      auto p=(YcAppearance*)GetPropW((HWND)l,L"ycAppearance");
      if(p){
        if(p->gradient){SetBkMode((HDC)w,TRANSPARENT);return (LRESULT)GetStockObject(NULL_BRUSH);}
        if(p->fg!=-1)SetTextColor((HDC)w,p->fg);
        if(p->brush){SetBkColor((HDC)w,p->bg);return (LRESULT)p->brush;}
      }
    }
    return result;
  }
  static YcAppearance& get(HWND h){
    if(auto p=GetPropW(h,L"ycAppearance"))return *(YcAppearance*)p;
    auto p=new YcAppearance();
    if(!SetPropW(h,L"ycAppearance",p)||!SetWindowSubclass(h,cleanup,1,(DWORD_PTR)p)){
      RemovePropW(h,L"ycAppearance");delete p;throw "invalid control";
    }
    if(GetParent(h))SetWindowSubclass(GetParent(h),color,1,0);
    return *p;
  }
};
struct YcMenuState {
  struct Item {HMENU parent,sub;int pos;};
  std::map<int,Item> items;
  std::vector<HMENU> detached;
  NOTIFYICONDATAW tray{};
  void(*callback)(HWND,int)=nullptr;
  void removeIcon(){
    if(tray.hIcon){Shell_NotifyIconW(NIM_DELETE,&tray);DestroyIcon(tray.hIcon);tray.hIcon=nullptr;}
  }
  ~YcMenuState(){removeIcon();for(auto h:detached)DestroyMenu(h);}
  static LRESULT CALLBACK dispatch(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr){
    auto self=(YcMenuState*)ptr;
    if(msg==WM_APP+0x18a&&self->callback){
      int op=l==WM_LBUTTONUP?1:l==WM_LBUTTONDBLCLK?2:l==WM_RBUTTONUP?3:l==WM_RBUTTONDBLCLK?4:0;
      if(op)self->callback(h,op);
      return 0;
    }
    if(msg==WM_NCDESTROY){RemoveWindowSubclass(h,dispatch,id);RemovePropW(h,L"ycMenuState");delete self;}
    return DefSubclassProc(h,msg,w,l);
  }
  static YcMenuState& get(HWND h){
    if(auto ptr=GetPropW(h,L"ycMenuState"))return *(YcMenuState*)ptr;
    auto state=new YcMenuState();
    if(!SetPropW(h,L"ycMenuState",state)||!SetWindowSubclass(h,dispatch,1,(DWORD_PTR)state)){RemovePropW(h,L"ycMenuState");delete state;throw "menu window unavailable";}
    return *state;
  }
};
struct FilePicker {
  HWND h=nullptr;
  int kind=0;
  Text root,pattern=L"*.*";
  Text item(int i) const {
    auto len=SendMessageW(h,kind==0?CB_GETLBTEXTLEN:LB_GETTEXTLEN,i,0);
    if(len<0)return {};
    Text s(len+1,0);
    SendMessageW(h,kind==0?CB_GETLBTEXT:LB_GETTEXT,i,(LPARAM)s.data());
    s.resize(len);return s;
  }
  Text selected() const {
    if(kind==0)return item(int(SendMessageW(h,CB_GETCURSEL,0,0)));
    if(kind==1){
      auto sub=item(int(SendMessageW(h,LB_GETCURSEL,0,0)));
      if(sub.empty())return root;
      wchar_t full[32768]{};
      auto n=GetFullPathNameW((root+L"\\\\"+sub).c_str(),32768,full,nullptr);
      return n&&n<32768?Text(full):root;
    }
    Text result;
    int n=int(SendMessageW(h,LB_GETCOUNT,0,0));
    for(int i=0;i<n;i++)if(SendMessageW(h,LB_GETSEL,i,0)>0){
      if(!result.empty())result+=L";";
      result+=item(i);
    }
    return result;
  }
  void refresh(){
    if(kind==0){
      DWORD mask=GetLogicalDrives();
      for(int i=0;i<26;i++)if(mask&(1u<<i)){
        wchar_t letter[]={wchar_t('A'+i),0};
        SendMessageW(h,CB_ADDSTRING,0,(LPARAM)letter);
      }
      SendMessageW(h,CB_SELECTSTRING,-1,(LPARAM)root.substr(0,1).c_str());
      return;
    }
    SendMessageW(h,LB_RESETCONTENT,0,0);
    if(root.size()==2&&root.back()==':')root+=L"\\\\";
    if(root.empty())return;
    auto filter=kind==1||pattern.empty()?Text(L"*.*"):pattern;
    size_t start=0;
    while(start<filter.size()){
      auto end=filter.find(';',start);
      WIN32_FIND_DATAW fd{};
      auto search=FindFirstFileW((root+L"\\\\"+filter.substr(start,end-start)).c_str(),&fd);
      if(search!=INVALID_HANDLE_VALUE){
        do{
          if(((fd.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)==(kind==1)&&wcscmp(fd.cFileName,L"."))
            SendMessageW(h,LB_ADDSTRING,0,(LPARAM)fd.cFileName);
        }while(FindNextFileW(search,&fd));
        FindClose(search);
      }
      if(end==Text::npos)break;
      start=end+1;
    }
  }
};

static std::string stringArg(Frame& f,int i) {
  auto p=(const char*)f.raw(i);
  return p?std::string(p,ycbridge::size(p)):std::string();
}
static void channelHooks(Frame& f,yc_automation::Channel& channel,int start){
  Word window=f.raw(start);
  auto callback=[&](int i)->std::function<void()>{
    auto fn=f.raw(start+i);
    if(!fn)return {};
    return [window,fn](){
      if(window)reinterpret_cast<void(*)(Word)>(fn)(window);
      else reinterpret_cast<void(*)()>(fn)();
    };
  };
  channel.state->onData=callback(1);channel.state->onEnter=callback(2);channel.state->onLeave=callback(3);
}
extern "C" __declspec(dllexport) Word yc_invoke(int op,Arg* args,Hooks* hooks) noexcept {
 try { Frame f{args,hooks};switch(op){
`
  properties.push({owner:'端口',name:'事件字符',type:'文本型',read:10231,write:10232})
  methods.push({owner:'选择列表框',name:'取焦点项目',op:10085,params:[],ret:'整数型'},
    {owner:'列表框',name:'取焦点项目',op:10230,params:[],ret:'整数型'})
  code+=`case 10230:return SendMessageW(f.object<yc_window::ListBox>(0).window,LB_GETCARETINDEX,0,0);
    case 10231:return f.text(f.object<yc_automation::Serial>(0).eventChar);
    case 10232:f.object<yc_automation::Serial>(0).eventChar=wide((void*)f.raw(1));return 0;
    `
  code+=`case 10233:return IsWindow((HWND)f.raw(0));
    case 10234:{HWND h=(HWND)f.raw(0);HMENU menu=GetMenu(h);if(f.raw(1))menu=GetSubMenu(menu,int(f.raw(1))-1);
      if(!menu)return 0;bool ok=DeleteMenu(menu,int(f.raw(2)),MF_BYPOSITION);DrawMenuBar(h);return ok;}`
  const custom = {
    InsText:`Bytes data;for(int i=2;i<=int(f.raw(0));i++){auto s=wideToUtf8(f.any<yc_automation::Value>(i).text().c_str());data.insert(data.end(),s.begin(),s.end());}return krnln_InsBin(int(f.raw(1)),&data);`,
    InsBin:`Bytes data;for(int i=2;i<=int(f.raw(0));i++){auto part=bytes(f.raw(i));data.insert(data.end(),part.begin(),part.end());}return krnln_InsBin((int)f.raw(1),&data);`,
    CompPY:'return ycComparePinyin(wide((void*)f.raw(0)),wide((void*)f.raw(1)),!!f.raw(2),!!f.raw(3),0);',
    CompPYCode:'return ycComparePinyin(wide((void*)f.raw(0)),wide((void*)f.raw(1)),!!f.raw(2),false,f.has(3)?int(f.raw(3)):3);',
    beep:'krnln_beep();return 0;',
    LoadPic:`auto b=args[0].tag==4?bytes(f.raw(0)):takeBytes(krnln_ReadFile(stringArg(f,0).c_str()));
      if(!yc_window::Canvas::pictureOp(b,nullptr,0))return 0;
      int id=nextImageHandleId()++;loadedPictures[id]=std::move(b);
      if(args[0].tag==3)imageHandleTable()[id]=stringArg(f,0);
      return id;`,
    UnloadPic:'loadedPictures.erase(int(f.raw(0)));krnln_UnloadPic(int(f.raw(0)));return 0;',
    SetWaitCursor:'krnln_SetWaitCursor();return 0;',
    RestroeCursor:'krnln_RestroeCursor();return 0;',
    ToByte:'return (unsigned char)int(f.any<yc_automation::Value>(0).number());',
    ToShort:'return (short)int(f.any<yc_automation::Value>(0).number());',
    feof:'return krnln_feof(int(f.raw(0)),int(f.raw(1)));',
    ReplaceText:'return f.text(fromUtf8(krnln_ReplaceText(stringArg(f,0).c_str(),int(f.raw(1)),int(f.raw(2)),stringArg(f,3).c_str())));',
    IsDebugVer:'return 0;', // Native build currently only produces release executables.
    ToTime:`if(args[0].tag==3)return f.numeric(krnln_ToTime(stringArg(f,0).c_str()));
      if(args[0].tag==7)return f.numeric(f.number<double>(f.raw(0)));
      return f.numeric(double(f.any<yc_automation::Value>(0).number()));`,
    WriteBin:`for(int i=2;i<=int(f.raw(0));i++){auto b=bytes(f.raw(i));if(!krnln_WriteBin(int(f.raw(1)),&b))return 0;}return 1;`,
    WriteText:`for(int i=2;i<=int(f.raw(0));i++){auto s=f.any<yc_automation::Value>(i).text();if(!krnln_WriteText(int(f.raw(1)),wideToUtf8(s.c_str()).c_str()))return 0;}return 1;`,
    WriteLine:`Text s;for(int i=2;i<=int(f.raw(0));i++)s+=f.any<yc_automation::Value>(i).text();
      return krnln_WriteLine(int(f.raw(1)),wideToUtf8(s.c_str()).c_str());`,
    write:`auto fp=getFileById(int(f.raw(1)));if(!fp)return 0;
      auto put=[&](const void* data,size_t size){return !size||std::fwrite(data,1,size,fp)==size;};
      for(int i=2;i<=int(f.raw(0));i++){
        switch(args[i].tag){
          case 1:case 2:{int n=int(f.raw(i));if(!put(&n,4))return 0;break;}
          case 3:{auto s=stringArg(f,i);if(!put(s.c_str(),s.size()+1))return 0;break;}
          case 4:{auto b=bytes(f.raw(i));int n=int(b.size());if(!put(&n,4)||!put(b.data(),n))return 0;break;}
          case 6:case 7:{auto n=f.number<long long>(f.raw(i));if(!put(&n,8))return 0;break;}
          default:return 0;
        }
      }return 1;`,
    ...Object.fromEntries(['band','bor','bxor'].map(key=>[key,
      'int value=int(f.raw(1));for(int i=2;i<=int(f.raw(0));++i)value=krnln_'+key+'(value,int(f.raw(i)));return value;'])),
    val:`switch(args[0].tag){
      case 3:return f.numeric(yc_core::numeric(wide((void*)f.raw(0))));
      case 6:return f.numeric(double(f.number<long long>(f.raw(0))));
      case 7:return f.numeric(f.number<double>(f.raw(0)));
      default:return f.numeric(double(f.any<yc_automation::Value>(0).number()));
    }`,
    randomize:'krnln_randomize(int(f.raw(0)));return 0;',
    rnd:'return krnln_rnd(int(f.raw(0)),f.has(1)?int(f.raw(1)):INT_MAX);',
    MsgBox:`auto msg=args[0].tag==3?wide((void*)f.raw(0)):f.any<yc_automation::Value>(0).text();
      auto title=f.has(2)?wide((void*)f.raw(2)):L"信息";
      HWND parent=nullptr;
      if(args[3].tag==8||args[3].tag==1)parent=(HWND)f.raw(3);
      return MessageBoxW(parent,msg.c_str(),title.c_str(),UINT(f.raw(1)))-1;`,
    SaveRegItem: `auto path=stringArg(f,1); int root=int(f.raw(0));
      if(args[2].tag==3){auto text=stringArg(f,2);return krnln_SaveRegItem(root,path.c_str(),7,text.c_str());}
      if(args[2].tag==4){auto data=bytes(f.raw(2));return krnln_SaveRegItem(root,path.c_str(),8,&data);}
      if(args[2].tag!=1)return 0;
      int num=int(f.raw(2));return krnln_SaveRegItem(root,path.c_str(),1,&num);`,
    PlayMusic: `if(args[0].tag==4){auto data=bytes(f.raw(0));return krnln_PlayMusic(nullptr,&data,int(f.raw(1)));}
      return args[0].tag==3 && krnln_PlayMusic(stringArg(f,0).c_str(),nullptr,int(f.raw(1)));`,
    SyncPlayMP3: `if(f.has(2))throw "MP3 feedback requires a window";
      krnln_SyncPlayMP3(stringArg(f,0).c_str(),f.has(1)?int(f.raw(1)):0,nullptr,nullptr);return 0;`,
    PlayMP3: `int n=int(f.raw(0));std::vector<std::string> files;std::vector<const char*> names;
      for(int i=2;i<=n;i++)files.push_back(stringArg(f,i));
      for(auto& s:files)names.push_back(s.c_str());
      krnln_PlayMP3(f.has(1)?int(f.raw(1)):1,int(names.size()),names.data());return 0;`,
    PlayMID: `int n=int(f.raw(0));std::vector<MusicTrack> tracks;
      for(int i=3;i<=n;i++){if(args[i].tag==4){auto data=bytes(f.raw(i));tracks.push_back(makeTrack(nullptr,&data));}
      else if(args[i].tag==3)tracks.push_back(makeTrack(stringArg(f,i).c_str(),nullptr));}
      music().play(std::move(tracks),f.has(1)?int(f.raw(1)):1,int(f.raw(2)));return 0;`,
  }
  const valid = {'文本型':['const char*'],'字节集':['const void*'],'逻辑型':['int','bool'],'整数型':['int'],'字节型':['int'],'短整数型':['int'],'长整数型':['long long'],'小数型':['double','float'],'双精度小数型':['double'],'日期时间型':['double']}
  for(const [owner,read] of [['数据报',10015],['服务器',10017]]){
    properties.push({owner,name:'端口',type:'整数型',read,write:read+1})
    code+=`case ${read}:return f.object<yc_automation::Channel>(0).port();
      case ${read+1}:channelHooks(f,f.object<yc_automation::Channel>(0),2);return f.object<yc_automation::Channel>(0).bindPort(int(f.raw(1)),${owner==='数据报'});\n`
  }
  code+=`case 10020:return f.create<yc_window::Canvas>();
    case 10021:f.object<yc_window::Canvas>(0).attach((HWND)f.raw(1));return 0;
    case 10022:return f.object<yc_window::Canvas>(0).handle();\n`
  methods.push({op:10022,name:'取窗口句柄',owner:'画板',params:[],ret:'整数型',array:false,table:false})
  code+=`case 10023:return f.create<yc_window::ListBox>();
    case 10024:f.object<yc_window::ListBox>(0).window=(HWND)f.raw(1);return 0;
    case 10025:return f.object<yc_window::ListBox>(0).add(wide((void*)f.raw(2)),int(f.raw(3)));
    case 10026:return f.object<yc_window::ListBox>(0).size();
    case 10027:return f.text(f.object<yc_window::ListBox>(0).text(int(f.raw(2))));\n`
  methods.push(
    {op:10025,name:'加入项目',owner:'列表框',params:[['文本型',0,0,0],['整数型',1,0,0]],ret:'整数型',array:false,table:false},
    {op:10026,name:'取项目数',owner:'列表框',params:[],ret:'整数型',array:false,table:false},
    {op:10027,name:'取项目文本',owner:'列表框',params:[['整数型',0,0,0]],ret:'文本型',array:false,table:false})
  for (const owner of ['组合框','列表框']) {
    methods.push({op:10249,name:'置项目数值',owner,params:[['整数型',0,0,0],['整数型',0,0,0]],ret:'逻辑型',array:false,table:false})
    if(owner==='组合框')methods.push({op:10250,name:'选择',owner,params:[['文本型',0,0,0]],ret:'整数型',array:false,table:false})
    methods.push({op:10066,name:'取项目数值',owner,params:[['整数型',0,0,0]],ret:'整数型',array:false,table:false},
      {op:10067,name:'插入项目',owner,params:[['整数型',0,0,0],['文本型',0,0,0],['整数型',1,0,0]],ret:'整数型',array:false,table:false},
      {op:10068,name:'选择项目',owner,params:[['整数型',0,0,0],['逻辑型',1,0,0]],ret:'逻辑型',array:false,table:false})
    methods.push({op:10044,name:'删除项目',owner,params:[['整数型',0,0,0]],ret:'无返回值',array:false,table:false})
    methods.push({op:10036,name:'清空',owner,params:[],ret:'无返回值',array:false,table:false})
    properties.push({owner,name:'现行选中项',type:'整数型',read:10037,write:10038})
  }
  for(const method of methods.filter(m=>m.owner==='列表框' && m.op>=10025 && m.op<=10027)) {
    methods.push({...method,owner:'组合框'})
  }
  for(const m of methods.filter(m=>m.owner==='列表框'))methods.push({...m,owner:'选择列表框'})
  const index=['整数型',0,0,0], str=['文本型',0,0,0]
  for(const owner of ['目录框','文件框'])properties.push({owner,name:'目录',type:'文本型',read:10202,write:10203})
  properties.push({owner:'驱动器框',name:'驱动器',type:'文本型',read:10202,write:10204},
    {owner:'文件框',name:'被选择文件',type:'文本型',read:10202},
    {owner:'文件框',name:'通配符',type:'文本型',read:10205,write:10206})
  properties.find(p=>p.owner==='文件框'&&p.name==='目录').read=10207
  code+=`case 10200:return f.create<FilePicker>();
    case 10201:{auto& o=f.object<FilePicker>(0);o.h=(HWND)f.raw(1);o.kind=int(f.raw(2));wchar_t dir[32768]{};GetCurrentDirectoryW(32768,dir);o.root=dir;o.refresh();return 0;}
    case 10202:return f.text(f.object<FilePicker>(0).selected());
    case 10203:{auto& o=f.object<FilePicker>(0);o.root=wide((void*)f.raw(1));o.refresh();return 0;}
    case 10204:return SendMessageW(f.object<FilePicker>(0).h,CB_SELECTSTRING,-1,(LPARAM)wide((void*)f.raw(1)).substr(0,1).c_str());
    case 10205:return f.text(f.object<FilePicker>(0).pattern);
    case 10206:{auto& o=f.object<FilePicker>(0);o.pattern=wide((void*)f.raw(1));o.refresh();return 0;}
    case 10207:return f.text(f.object<FilePicker>(0).root);
    `
  for(const [op,name,n,required] of [[10211,'取图片宽度',1,1],[10212,'取图片高度',1,1],[10213,'画图片',6,3],[10214,'复制',8,0],[10215,'取点',2,2]]){
    methods.push({op,name,owner:'画板',params:Array.from({length:n},(_,i)=>[op===10214&&i===4?'画板':'整数型',Number(i>=required),0,0]),ret:op===10213||op===10214?'无返回值':'整数型'})
  }
  methods.push({op:10216,owner:'画板',name:'写出',params:[['通用型',1,0,0]],variadic:true,ret:'无返回值'})
  code+=`case 10211:case 10212:case 10213:{
    auto it=loadedPictures.find(int(f.raw(2)));if(it==loadedPictures.end())return 0;
    if(op!=10213)return yc_window::Canvas::pictureOp(it->second,nullptr,op);
    return yc_window::Canvas::pictureOp(it->second,&f.object<yc_window::Canvas>(0),op,int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(6)),int(f.raw(7)));}
    case 10214:{auto& src=f.object<yc_window::Canvas>(0);src.copyTo(f.has(6)?f.object<yc_window::Canvas>(6):src,int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),int(f.raw(7)),int(f.raw(8)),int(f.raw(9)));return 0;}
    case 10215:return f.object<yc_window::Canvas>(0).pixel(int(f.raw(2)),int(f.raw(3)));
    case 10216:{auto& c=f.object<yc_window::Canvas>(0);Text s;for(int i=2;i<2+int(f.raw(1));i++)s+=f.any<yc_automation::Value>(i).text();c.write(c.cursorX,c.cursorY,s);return 0;}
    `
  code+=`case 10220:{
    HWND h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    int id=int(f.raw(1)),parent=int(f.raw(2)),pos=int(f.raw(3));
    HMENU menu=parent?state.items.at(parent).sub:GetMenu(h);
    HMENU sub=GetSubMenu(menu,pos);
    state.items[id]={menu,sub,pos};
    if(f.raw(4)&&sub&&RemoveMenu(menu,pos,MF_BYPOSITION)){state.detached.push_back(sub);DrawMenuBar(h);}
    return 0;}
  case 10221:case 10222:case 10223:case 10224:case 10225:{
    HWND h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    auto found=state.items.find(int(f.raw(1)));if(found==state.items.end())return 0;
    auto item=found->second;
    if(op==10221){POINT pt{};GetCursorPos(&pt);
      if(f.has(2))pt.x=int(f.raw(2));if(f.has(3))pt.y=int(f.raw(3));
      SetForegroundWindow(h);
      auto cmd=TrackPopupMenu(item.sub,TPM_RETURNCMD|TPM_RIGHTBUTTON,pt.x,pt.y,0,h,nullptr);
      if(cmd)SendMessageW(h,WM_COMMAND,cmd,0);if(IsWindow(h))PostMessageW(h,WM_NULL,0,0);return cmd;}
    auto flags=GetMenuState(item.parent,item.pos,MF_BYPOSITION);
    if(op==10222)return !!(flags&MF_CHECKED);
    if(op==10224)return !!(flags&(MF_DISABLED|MF_GRAYED));
    if(op==10223)CheckMenuItem(item.parent,item.pos,MF_BYPOSITION|(f.raw(2)?MF_CHECKED:MF_UNCHECKED));
    else EnableMenuItem(item.parent,item.pos,MF_BYPOSITION|(f.raw(2)?MF_GRAYED:MF_ENABLED));
    DrawMenuBar(h);return 0;}
  case 10226:{
    HWND h=(HWND)f.raw(0);auto& state=YcMenuState::get(h);
    auto b=bytes(f.raw(1));state.removeIcon();if(b.empty())return 1;
    auto& t=state.tray;t.cbSize=sizeof(t);t.hWnd=h;t.uID=1;t.uFlags=NIF_ICON|NIF_MESSAGE|NIF_TIP;
    t.uCallbackMessage=WM_APP+0x18a;state.callback=(void(*)(HWND,int))f.raw(3);
    auto tip=wide((void*)f.raw(2));lstrcpynW(t.szTip,tip.c_str(),128);
    size_t off=0,len=b.size();
    if(len>=22&&b[0]==0&&b[1]==0&&b[2]==1&&b[3]==0){
      DWORD n=0,start=0;memcpy(&n,b.data()+14,4);memcpy(&start,b.data()+18,4);
      if(start>len||n>len-start)return 0;off=start;len=n;
    }
    t.hIcon=CreateIconFromResourceEx(b.data()+off,DWORD(len),TRUE,0x30000,16,16,LR_DEFAULTCOLOR);
    return t.hIcon&&Shell_NotifyIconW(NIM_ADD,&t);}
  `
  for (const owner of ['列表框','组合框']){
    methods.push({op:10227,owner,name:'置项目文本',params:[index,str],ret:'逻辑型'},
      {op:10228,owner,name:'取顶端可见项目',params:[],ret:'整数型'},
      {op:10229,owner,name:'置顶端可见项目',params:[index],ret:'逻辑型'})
  }
  code+=`case 10227:case 10228:case 10229:{
    auto& o=f.object<yc_window::ListBox>(0);auto h=o.window;bool c=o.combo;
    if(op==10228)return SendMessageW(h,c?CB_GETTOPINDEX:LB_GETTOPINDEX,0,0);
    int i=int(f.raw(2));
    if(op==10229)return SendMessageW(h,c?CB_SETTOPINDEX:LB_SETTOPINDEX,i,0)>=0;
    if(i<0||i>=o.size())return 0;
    auto text=wide((void*)f.raw(3));if(!h){o.items[i].first=text;return 1;}
    auto value=SendMessageW(h,c?CB_GETITEMDATA:LB_GETITEMDATA,i,0);int sel=o.selection();
    if(SendMessageW(h,c?CB_INSERTSTRING:LB_INSERTSTRING,i,(LPARAM)text.c_str())<0)return 0;
    SendMessageW(h,c?CB_DELETESTRING:LB_DELETESTRING,i+1,0);
    SendMessageW(h,c?CB_SETITEMDATA:LB_SETITEMDATA,i,value);o.select(sel);return 1;}
    `
  code+=`case 10235:{
    auto file=getFileById(int(f.raw(0)));if(!file)return 0;
    auto read=[&](void* data,size_t size){return !size||std::fread(data,1,size,file)==size;};
    for(int i=1;i<args[0].reserved;i++){
      int type=args[i].tag;
      if(type==-1||type==-2){
        auto a=(Array*)f.raw(i);if(!a||a->size<0||!read(a->data,size_t(a->size)*4))return 0;
      }else if(type==1||type==2){
        int n;if(!read(&n,4))return 0;f.out(i,n);
      }else if(type==3){
        std::string s;int c;while((c=fgetc(file))>0){if(s.size()>=16777216)return 0;s+=char(c);}
        if(c<0)return 0;f.out(i,fromUtf8(ycFileTextToUtf8(s).c_str()));
      }else if(type==4){
        int n;if(!read(&n,4)||n<0||n>268435456)return 0;
        Bytes b(n);if(!read(b.data(),b.size()))return 0;f.out(i,b);
      }else if(type==6||type==7){long long n;if(!read(&n,8))return 0;f.wideOut(i,n);}
      else return 0;
    }return 1;}
  case 10236:{
    auto a=(Array*)f.raw(1);std::vector<const char*> files;
    for(int i=0;i<a->size;i++)files.push_back(((const char**)a->data)[i]);
    krnln_PlayMP3(int(f.raw(0)),int(files.size()),files.data());return 0;}
  case 10237:{
    auto b=bytes(f.raw(0));int i=int(f.raw(1));if(i<1||size_t(i)>b.size())throw "byte index";
    b[i-1]=unsigned(f.raw(2))&255;return f.bin(b);}
  case 10238:{
    auto h=(HWND)f.raw(0);auto menu=GetMenu(h);
    if(f.raw(1))menu=GetSubMenu(menu,int(f.raw(1))-1);
    if(!menu)return 0;
    bool ok=InsertMenuW(menu,int(f.raw(2)),UINT(f.raw(3)),UINT_PTR(f.raw(4)),wide((void*)f.raw(5)).c_str());
    DrawMenuBar(h);return ok;}
  `
  properties.push({owner:'图片框',name:'播放动画',type:'逻辑型',read:10239,write:10240})
  code+='case 10239:return f.object<yc_window::Canvas>(0).playing();case 10240:f.object<yc_window::Canvas>(0).play(f.raw(1)!=0);return 0;\n'
  methods.push({owner:'窗口',name:'置外形图片',op:10241,params:[['字节集',1,0,0],['整数型',1,0,0]],ret:'逻辑型'},
    {owner:'',name:'调用关于窗口',op:10242,params:[['整数型',0,0,0],['文本型',0,0,0],['文本型',1,0,0],['整数型',1,0,0],['文本型',1,0,0],['整数型',1,0,0]],ret:'逻辑型'})
  code+=`case 10241:{
    auto h=f.object<yc_window::Unit>(0).h;
    auto data=bytes(f.raw(2));if(data.empty())return SetWindowRgn(h,nullptr,TRUE);
    yc_window::Canvas c;
    int width=c.pictureOp(data,nullptr,10211),height=c.pictureOp(data,nullptr,10212);
    if(width<=0||height<=0||width>16384||height>16384||width*height>16777216)return 0;
    c.resize(width,height);c.setPicture(std::move(data));
    auto key=f.has(3)?int(f.raw(3)):c.pixel(0,0);
    HRGN shape=CreateRectRgn(0,0,0,0);
    for(int y=0;y<height;y++){
      int start=-1;
      for(int x=0;x<=width;x++){
        if(x<width&&c.pixel(x,y)!=key){if(start<0)start=x;}
        else if(start>=0){
          HRGN span=CreateRectRgn(start,y,x,y+1);
          CombineRgn(shape,shape,span,RGN_OR);DeleteObject(span);start=-1;
        }
      }
    }
    if(SetWindowRgn(h,shape,TRUE))return 1;DeleteObject(shape);return 0;}
  case 10242:{
    auto path=wide((void*)f.raw(4));auto icon=path.empty()?nullptr:ExtractIconW(GetModuleHandleW(nullptr),path.c_str(),UINT(f.raw(5)));
    if((UINT_PTR)icon<=1)icon=nullptr;
    auto ok=ShellAboutW((HWND)f.raw(0),wide((void*)f.raw(1)).c_str(),wide((void*)f.raw(2)).c_str(),icon);
    if(icon)DestroyIcon(icon);return ok;}
  case 10243:{
    auto a=(Array*)f.raw(2);std::vector<MusicTrack> tracks;
    for(int i=0;i<a->size;i++)tracks.push_back(makeTrack(((const char**)a->data)[i],nullptr));
    music().play(std::move(tracks),int(f.raw(0)),int(f.raw(1)));return 0;}
  case 10244:{
    auto name=wide((void*)f.raw(0));int size=int(f.raw(2));if(size<=0||size>32768)return 0;
    Text result(size,0);auto n=GetShortPathNameW(name.c_str(),result.data(),size);
    if(n&&n<DWORD(size)){result.resize(n);f.out(1,result);}return n;}
  `
  const listOwner='选择列表框'
  for(const [op,name,params,ret] of [
    [10080,'选中项目',[index,['逻辑型',1,0,0]],'逻辑型'],[10081,'是否被选中',[index],'逻辑型'],
    [10082,'置项目数值',[index,index],'逻辑型'],[10083,'置项目文本',[index,str],'逻辑型'],
    [10084,'置顶端可见项目',[index],'逻辑型']
  ])methods.push({op,name,params,ret,owner:listOwner})
  properties.push({owner:listOwner,name:'现行选中项',type:'整数型',read:10085,write:10086},
    {owner:'月历',name:'今天',type:'日期时间型',read:10245,write:10246},
    {owner:'日期框',name:'今天',type:'日期时间型',read:10088,write:10089},
    {owner:'选择夹',name:'现行子夹',type:'整数型',read:10090,write:10091})
  methods.push({op:10092,name:'取子夹数目',owner:'选择夹',params:[],ret:'整数型'},
    {op:10093,name:'取子夹名称',owner:'选择夹',params:[index],ret:'文本型'})
  code+=`case 10080:case 10081:case 10082:case 10083:case 10084:case 10085:case 10086:{
    auto h=f.object<yc_window::ListBox>(0).window;int i=int(f.raw(2));
    switch(op){
    case 10080:return SendMessageW(h,LB_SETSEL,!f.has(3)||f.raw(3),i)!=LB_ERR;
    case 10081:return SendMessageW(h,LB_GETSEL,i,0)>0;
    case 10082:return SendMessageW(h,LB_SETITEMDATA,i,f.raw(3))!=LB_ERR;
    case 10083:{auto data=SendMessageW(h,LB_GETITEMDATA,i,0);auto sel=SendMessageW(h,LB_GETSEL,i,0);
      if(sel==LB_ERR||SendMessageW(h,LB_INSERTSTRING,i,(LPARAM)wide((void*)f.raw(3)).c_str())<0)return 0;
      SendMessageW(h,LB_DELETESTRING,i+1,0);SendMessageW(h,LB_SETITEMDATA,i,data);SendMessageW(h,LB_SETSEL,sel,i);return 1;}
    case 10084:return SendMessageW(h,LB_SETTOPINDEX,i,0)!=LB_ERR;
    case 10085:return SendMessageW(h,LB_GETCARETINDEX,0,0);
    default:SendMessageW(h,LB_SETCARETINDEX,f.raw(1),0);return 0;}}
    case 10087:f.object<yc_window::Unit>(0).h=(HWND)f.raw(1);return 0;
    case 10245:{SYSTEMTIME st{};double date=0;if(SendMessageW(f.object<yc_window::Unit>(0).h,MCM_GETTODAY,0,(LPARAM)&st))SystemTimeToVariantTime(&st,&date);return f.numeric(date);}
    case 10246:{SYSTEMTIME st{};if(VariantTimeToSystemTime(f.number<double>(f.raw(1)),&st))SendMessageW(f.object<yc_window::Unit>(0).h,MCM_SETTODAY,0,(LPARAM)&st);return 0;}
    case 10380:case 10381:case 10382:case 10383:{
      auto r=yc_core::call(392,{args[1].tag==3?yc_core::Value(wide((void*)f.raw(1)).c_str()):yc_core::Value(int(f.raw(1)))});
      if(op==10383)return f.bin(r.data);
      double n=r.type==0x80000601||r.type==0x80000003?r.date():r.type==0x80000004?wcstod(r.text().c_str(),nullptr):r.integer();
      if(op==10382)return f.numeric(n);
      return op==10380?n!=0:int(n);
    }
    case 10247:return krnln_like(stringArg(f,0).c_str(),stringArg(f,1).c_str());
    case 10088:{SYSTEMTIME st{};double date=0;if(SendMessageW(f.object<yc_window::Unit>(0).h,DTM_GETSYSTEMTIME,0,(LPARAM)&st)==GDT_VALID)SystemTimeToVariantTime(&st,&date);return f.numeric(date);}
    case 10089:{SYSTEMTIME st{};if(VariantTimeToSystemTime(f.number<double>(f.raw(1)),&st))SendMessageW(f.object<yc_window::Unit>(0).h,DTM_SETSYSTEMTIME,GDT_VALID,(LPARAM)&st);return 0;}
    case 10090:return TabCtrl_GetCurSel(f.object<yc_window::Unit>(0).h);
    case 10091:TabCtrl_SetCurSel(f.object<yc_window::Unit>(0).h,int(f.raw(1)));return 0;
    case 10092:return TabCtrl_GetItemCount(f.object<yc_window::Unit>(0).h);
    case 10093:{wchar_t s[1024]{};TCITEMW t{};t.mask=TCIF_TEXT;t.pszText=s;t.cchTextMax=1024;SendMessageW(f.object<yc_window::Unit>(0).h,TCM_GETITEMW,f.raw(2),(LPARAM)&t);return f.text(std::wstring(s));}
    case 10094:{auto h=f.object<yc_window::Unit>(0).h;auto text=wide((void*)f.raw(1));TCITEMW t{};t.mask=TCIF_TEXT;t.pszText=text.data();return SendMessageW(h,TCM_INSERTITEMW,TabCtrl_GetItemCount(h),(LPARAM)&t);}
    `
  properties.push({owner:'组合框',name:'内容',type:'文本型',read:10039,write:10040})
  code+=`case 10035:return f.create<yc_window::ListBox>();
    case 10047:yc_window::GraphButton::attach((HWND)f.raw(0),bytes(f.raw(1)));return 0;
    case 10043:SetFocus((HWND)f.raw(0));return 0;
    case 10044:{auto& o=f.object<yc_window::ListBox>(0);int i=int(f.raw(2));
      if(i>=0 && i<o.size()){
        if(o.window)SendMessageW(o.window,o.combo?CB_DELETESTRING:LB_DELETESTRING,i,0);
        else o.items.erase(o.items.begin()+i);
      }return 0;}
    case 10036:f.object<yc_window::ListBox>(0).clear();return 0;
    case 10037:return f.object<yc_window::ListBox>(0).selection();
    case 10038:f.object<yc_window::ListBox>(0).select(int(f.raw(1)));return 0;
    case 10039:{auto h=f.object<yc_window::ListBox>(0).window;std::wstring s(GetWindowTextLengthW(h)+1,0);
      s.resize(GetWindowTextW(h,s.data(),int(s.size())));return f.text(s);}
    case 10040:SetWindowTextW(f.object<yc_window::ListBox>(0).window,wide((void*)f.raw(1)).c_str());return 0;
    case 10041:{auto& o=f.object<yc_window::ListBox>(0);o.window=(HWND)f.raw(1);o.combo=true;return 0;}
    case 10042:return f.object<yc_window::ListBox>(0).add(wide((void*)f.raw(1)),0);\n`
  code+=`case 10028:return f.create<yc_window::Unit>();
    case 10029:return f.box(yc_window::Unit{(HWND)f.raw(0)});\n`
  methods.push({op:10045,name:'置写出位置',owner:'画板',params:[['整数型',0,0,0],['整数型',0,0,0]],ret:'无返回值',array:false,table:false})
  methods.push({op:10046,name:'滚动写行',owner:'画板',params:[['通用型',1,0,0]],variadic:true,ret:'无返回值',array:false,table:false})
  code+=`case 10045:{auto& o=f.object<yc_window::Canvas>(0);o.cursorX=int(f.raw(2));o.cursorY=int(f.raw(3));return 0;}
    case 10046:{std::wstring s;for(int i=2;i<2+int(f.raw(1));++i)if(f.has(i))s+=f.any<yc_automation::Value>(i).text();
      f.object<yc_window::Canvas>(0).writeLine(s);return 0;}\n`
  methods.push({op:10050,name:'打开',owner:'通用对话框',params:[],ret:'逻辑型',array:false,table:false})
  code+=`case 10048:return f.create<yc_window::CommonDialog>();
    case 10049:f.object<yc_window::CommonDialog>(0).owner=(HWND)f.raw(1);return 0;
    case 10050:return f.object<yc_window::CommonDialog>(0).open();\n`
  let dialogOp=10500
  for (const [type,fields] of Object.entries({
    整数型:{类型:'type',初始过滤器:'index',字体颜色:'color',字体大小:'size'},
    逻辑型:{创建时提示:'create',文件必须存在:'exists',文件覆盖提示:'overwrite',目录必须存在:'pathExists',不改变目录:'keepDir',加粗:'bold',倾斜:'italic',删除线:'strike',下划线:'underline'},
    文本型:{标题:'title',文件名:'file',过滤器:'filter',初始目录:'directory',默认文件后缀:'extension',字体名称:'face'}
  })) for(const [name,key] of Object.entries(fields)){
    const read=dialogOp++,write=dialogOp++,field='f.object<yc_window::CommonDialog>(0).'+key
    properties.push({owner:'通用对话框',name,type,read,write})
    code+='case '+read+':return '+(type==='文本型'?'f.text('+field+')':field)+';\n'
    code+='case '+write+':'+field+'='+(type==='文本型'?'wide((void*)f.raw(1))':'int(f.raw(1))')+';return 0;\n'
  }
  for (const [op,name] of [[10051,'重画'],[10052,'允许重画'],[10053,'禁止重画']]){
    methods.push({op,name,owner:'画板',params:[],ret:'无返回值',array:false,table:false})
  }
  code+=`case 10051:case 10052:case 10053:{
    auto& o=f.object<yc_window::Canvas>(0);HWND h=o.nativeWindow();
    if(!h)return 0;
    if(op!=10051){o.redraw=op==10052;SendMessageW(h,WM_SETREDRAW,o.redraw,0);}
    if(op!=10053)RedrawWindow(h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);
    return 0;}\n`
  code+=`case 10057:{
    auto d=new yc_window::Decoration{};
    d->kind=int(f.raw(1));d->background=int(f.raw(2));d->shape=int(f.raw(3));d->style=int(f.raw(4));
    d->width=int(f.raw(5));d->stroke=int(f.raw(6));d->fill=int(f.raw(7));d->visitedColor=int(f.raw(8));
    d->hoverColor=int(f.raw(9));d->address=wide((void*)f.raw(10));
    yc_window::Decoration::attach((HWND)f.raw(0),d);return 0;}
    case 10058:{
      HWND h=(HWND)f.raw(0);
      SendMessageW(h,TBM_SETRANGEMIN,FALSE,int(f.raw(1)));
      SendMessageW(h,TBM_SETRANGEMAX,FALSE,int(f.raw(2)));
      SendMessageW(h,TBM_SETPAGESIZE,0,int(f.raw(3)));
      SendMessageW(h,TBM_SETLINESIZE,0,int(f.raw(4)));
      SendMessageW(h,TBM_SETTICFREQ,int(f.raw(5)),0);
      SendMessageW(h,TBM_SETPOS,TRUE,int(f.raw(6)));return 0;}
    case 10059:{MSG m{};while(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){
      if(m.message==WM_QUIT){PostQuitMessage(int(m.wParam));break;}
      TranslateMessage(&m);DispatchMessageW(&m);
    }return 0;}\n`
  methods.push({op:10059,name:'处理事件',owner:'',params:[],ret:'无返回值',array:false,table:false})
  methods.push({op:10060,name:'取命令行',owner:'',params:[['文本型',0,1,1]],ret:'无返回值',array:false,table:false})
  code+=`case 10060:{
    int count=0;
    auto argv=CommandLineToArgvW(GetCommandLineW(),&count);
    if(!argv)throw "CommandLineToArgvW failed";
    struct Args { LPWSTR* ptr; ~Args(){LocalFree(ptr);} } guard{argv};
    std::vector<Text> values;
    for(int i=1;i<count;++i)values.emplace_back(argv[i]);
    f.array(0,values);
    return 0;}\n`
  methods.push(
    {op:10061,name:'标准输入',owner:'',params:[['逻辑型',1,0,0]],ret:'文本型',array:false,table:false},
    {op:10062,name:'标准输出',owner:'',params:[['整数型',1,0,0],['通用型',0,0,0]],variadic:true,ret:'无返回值',array:false,table:false})
  code+=`case 10061:{
    HANDLE h=GetStdHandle(STD_INPUT_HANDLE);
    DWORD mode=0,n=0;
    Text line;
    if(GetConsoleMode(h,&mode)){
      wchar_t buf[2050];
      const bool hide=f.has(0)&&!f.raw(0);
      if(hide&&!SetConsoleMode(h,mode&~ENABLE_ECHO_INPUT))return f.text(line);
      BOOL ok=ReadConsoleW(h,buf,2050,&n,nullptr);
      if(hide)SetConsoleMode(h,mode);
      if(ok)line.assign(buf,n);
    }else{
      std::string bytes;
      char ch;
      while(ReadFile(h,&ch,1,&n,nullptr)&&n){
        if(ch==10)break;
        if(bytes.size()<8192)bytes+=ch;
      }
      line=fromUtf8(bytes.c_str());
    }
    while(!line.empty()&&(line.back()==10||line.back()==13))line.pop_back();
    if(line.size()>2048)line.resize(2048);
    return f.text(line);}
  case 10062:{
    HANDLE h=GetStdHandle(f.has(1)&&f.raw(1)==2?STD_ERROR_HANDLE:STD_OUTPUT_HANDLE);
    Text s;
    for(int i=2;i<=int(f.raw(0));++i){
      if(args[i].tag==3)s+=wide((void*)f.raw(i));
      else if(args[i].tag==2)s+=f.raw(i)?L"真":L"假";
      else s+=f.any<yc_automation::Value>(i).text();
    }
    DWORD mode=0,n=0;
    if(GetConsoleMode(h,&mode)){
      for(size_t pos=0;pos<s.size();pos+=n)
        if(!WriteConsoleW(h,s.data()+pos,DWORD(s.size()-pos),&n,nullptr)||!n)break;
    }else{
      std::string bytes(WideCharToMultiByte(CP_UTF8,0,s.data(),int(s.size()),nullptr,0,nullptr,nullptr),0);
      WideCharToMultiByte(CP_UTF8,0,s.data(),int(s.size()),bytes.data(),int(bytes.size()),nullptr,nullptr);
      for(size_t pos=0;pos<bytes.size();pos+=n)
        if(!WriteFile(h,bytes.data()+pos,DWORD(bytes.size()-pos),&n,nullptr)||!n)break;
    }
    return 0;}\n`
  methods.push({op:10063,name:'分割文本',owner:'',params:[['文本型',0,0,0],['文本型',1,0,0],['整数型',1,0,0]],ret:'文本型',array:true,table:false})
  code+=`case 10063:{
    Text src=wide((void*)f.raw(2));
    Text sep=f.has(3)?wide((void*)f.raw(3)):L",";
    int limit=int(f.raw(4));
    std::vector<Text> parts;
    if(!src.empty()){
      size_t pos=0;
      while(!sep.empty()&&(limit<=0||int(parts.size())<limit-1)){
        auto next=src.find(sep,pos);
        if(next==Text::npos)break;
        parts.push_back(src.substr(pos,next-pos));
        pos=next+sep.size();
      }
      parts.push_back(src.substr(pos));
    }
    f.array(0,parts);
    return 0;}\n`
  // Conversion intrinsics called directly by the typed native frontend.
  code+=`case 10064:{
    auto a=(Array*)f.raw(0);
    const int width=int(f.raw(1));
    if(!a||a->size<0||(width!=1&&width!=2&&width!=4)||a->size>0x3fffffff/width)throw "invalid integer array";
    Bytes data(size_t(a->size)*width);
    for(int i=0;i<a->size;i++)memcpy(data.data()+size_t(i)*width,static_cast<int*>(a->data)+i,width);
    return f.bin(data);}
  case 10254:{
    HWND parent=(HWND)f.raw(0);
    for(int i=1;i<=int(f.raw(2));i++){
      auto h=GetDlgItem(parent,i);
      auto p=h?(YcAppearance*)GetPropW(h,L"ycAppearance"):nullptr;
      if(p && !p->note.empty() && wcstol(p->note.c_str(),nullptr,10)==int(f.raw(1)))return f.box(yc_window::Unit{h});
    }
    return f.create<yc_window::Unit>();
  }
  case 10253:SendMessageW((HWND)f.raw(0),BM_CLICK,0,0);return 0;
  case 10252:return wide((void*)f.raw(0)).compare(wide((void*)f.raw(1)));
  case 10251:{
    const auto data=bytes(f.raw(0));
    int* cursor=args[1].tag==8?(int*)f.raw(1):nullptr;
    int pos=cursor?*cursor:int(f.raw(1));
    double result=0;
    if(pos>0 && size_t(pos)+7<=data.size()){
      memcpy(&result,data.data()+pos-1,8);
      if(cursor)*cursor=size_t(pos)+7<data.size()?pos+8:-1;
    }else if(cursor)*cursor=-1;
    return f.numeric(result);
  }
  case 10065:{
    auto data=bytes(f.raw(0));
    int* cursor=f.raw(2)?(int*)f.raw(1):nullptr;
    int pos=cursor?*cursor:int(f.raw(1));
    if(pos<1||size_t(pos)>data.size()){if(cursor)*cursor=-1;return f.text(L"");}
    size_t start=size_t(pos-1),end=start;
    while(end<data.size()&&data[end])++end;
    if(cursor)*cursor=end+1>=data.size()?-1:int(end+2);
    const char* src=(const char*)data.data()+start;
    int size=int(end-start);
    if(size>=3&&!memcmp(src,"\\xef\\xbb\\xbf",3)){src+=3;size-=3;}
    if(!size)return f.text(L"");
    UINT page=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,src,size,nullptr,0)?CP_UTF8:936;
    Text result(MultiByteToWideChar(page,0,src,size,nullptr,0),0);
    if(!result.empty())MultiByteToWideChar(page,0,src,size,result.data(),int(result.size()));
    return f.text(result);}\n`
  code+=`case 10250:{
    auto& o=f.object<yc_window::ListBox>(0);auto text=wide((void*)f.raw(2));
    if(o.window)return SendMessageW(o.window,CB_SELECTSTRING,-1,(LPARAM)text.c_str());
    for(int i=0;i<o.size();i++)if(!o.items[i].first.find(text)){o.select(i);return i;}
    return -1;}
  case 10249:case 10066:case 10067:case 10068:{
    auto& o=f.object<yc_window::ListBox>(0);int i=int(f.raw(2));
    if(op==10067){
      if(i<0||i>o.size())i=o.size();
      Text text=wide((void*)f.raw(3));int data=int(f.raw(4));
      if(!o.window){o.items.insert(o.items.begin()+i,{text,data});if(o.selected>=i)o.selected++;return i;}
      int result=int(SendMessageW(o.window,o.combo?CB_INSERTSTRING:LB_INSERTSTRING,i,(LPARAM)text.c_str()));
      if(result>=0)SendMessageW(o.window,o.combo?CB_SETITEMDATA:LB_SETITEMDATA,result,data);
      return result;
    }
    if(i<0||i>=o.size())return 0;
    if(op==10249){
      if(o.window)return SendMessageW(o.window,o.combo?CB_SETITEMDATA:LB_SETITEMDATA,i,f.raw(3))!=-1;
      o.items[i].second=int(f.raw(3));return 1;
    }
    if(op==10066)return o.window?SendMessageW(o.window,o.combo?CB_GETITEMDATA:LB_GETITEMDATA,i,0):o.items[i].second;
    bool on=!f.has(3)||f.raw(3);
    if(!o.combo&&o.window&&(GetWindowLongW(o.window,GWL_STYLE)&(LBS_MULTIPLESEL|LBS_EXTENDEDSEL)))
      return SendMessageW(o.window,LB_SETSEL,on,i)!=LB_ERR;
    if(on||o.selection()==i)o.select(on?i:-1);
    return (o.selection()==i)==on;}
  case 10069:{
    HWND h=(HWND)f.raw(0);
    if(!h)return 0;
    auto cb=[](HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ptr)->LRESULT{
      if(msg==id){
        HWND form=GetParent(h);
        int mods=(GetKeyState(VK_SHIFT)<0)+2*(GetKeyState(VK_CONTROL)<0)+4*(GetKeyState(VK_MENU)<0);
        int result=0;
        if(msg>=WM_LBUTTONDOWN&&msg<=WM_RBUTTONDBLCLK)result=((int(*)(HWND,int,int,int))ptr)(form,short(LOWORD(l)),short(HIWORD(l)),mods);
        else if(msg==WM_CHAR)result=((int(*)(HWND,int))ptr)(form,int(w));
        else result=((int(*)(HWND,int,int))ptr)(form,int(w),mods);
        if(!IsWindow(h))return 0;
        if(msg==WM_CHAR){if(result<0)return 0;if(result>0)w=result;}
        else if(result)return 0;
      }
      return DefSubclassProc(h,msg,w,l);
    };
    return SetWindowSubclass(h,cb,UINT_PTR(f.raw(1)),DWORD_PTR(f.raw(2)));}
  \n`
  methods.push({op:10078,name:'取所有发音',owner:'',params:[['文本型',0,0,0]],ret:'文本型',array:true,table:false})
  code+='case 10078:f.array(0,ycPinyinOf(f.raw(2)?(const char*)f.raw(2):""));return 0;\n'
  methods.push({op:10070,name:'取默认底色',owner:'',params:[],ret:'整数型'},
    {op:10071,name:'输入框',owner:'',params:[['文本型',1,0,0],['文本型',1,0,0],['文本型',1,0,0],['文本型',0,1,0],['整数型',1,0,0],['整数型',1,0,0]],ret:'逻辑型'},
    {op:10079,name:'调整层次',owner:'窗口',params:[['整数型',1,0,0]],ret:'无返回值'},
    {op:10072,name:'发送信息',owner:'窗口',params:Array.from({length:3},()=>['整数型',0,0,0]),ret:'整数型'})
  code+=`case 10070:return GetSysColor(COLOR_BTNFACE);
  case 10071:{yc_window::Password p{wide((void*)f.raw(2)),-1,wide((void*)f.raw(0)),f.has(1)?wide((void*)f.raw(1)):L"请输入：",int(f.raw(4))};
    if(!yc_window::inputBox(p,(HWND)f.raw(5)))return 0;
    switch(args[3].tag){
      case 1:f.out(3,int(wcstol(p.value.c_str(),nullptr,10)));break;
      case 6:f.wideOut(3,wcstoll(p.value.c_str(),nullptr,10));break;
      case 7:f.wideOut(3,wcstod(p.value.c_str(),nullptr));break;
      default:f.out(3,p.value);
    }return 1;}
  case 10079:{int z=int(f.raw(2));SetWindowPos(f.object<yc_window::Unit>(0).h,z==2?HWND_BOTTOM:z==3?HWND_TOPMOST:z==4?HWND_NOTOPMOST:HWND_TOP,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE);return 0;}
  case 10072:return SendMessageW(f.object<yc_window::Unit>(0).h,UINT(f.raw(2)),WPARAM(f.raw(3)),LPARAM(f.raw(4)));\n`
  for(const [i,name] of ['画矩形','画椭圆','画圆角矩形'].entries()){
    methods.push({op:10073+i,name,owner:'画板',params:Array.from({length:i===2?6:4},(_,j)=>['整数型',Number(j===5),0,0]),ret:'无返回值'})
    code+='case '+(10073+i)+':f.object<yc_window::Canvas>(0).shape('+i+',int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)),'+(i===2?'int(f.raw(6)),int(f.has(7)?f.raw(7):f.raw(6))':'0,0')+');return 0;\n'
  }
  for(const [i,name] of ['取宽度','取高度'].entries()){
    methods.push({op:10076+i,name,owner:'画板',params:[['文本型',0,0,0]],ret:'整数型'})
    code+='case '+(10076+i)+':return f.object<yc_window::Canvas>(0).measure(wide((void*)f.raw(2)),'+i+');\n'
  }
  methods.push({op:10046,name:'写文本行',owner:'画板',params:[['通用型',1,0,0]],variadic:true,ret:'无返回值'})
  let standardOp=10600
  for(const [owner,name,member] of [['外形框','填充颜色','fill'],['外形框','背景颜色','background'],['外形框','线条颜色','stroke'],
      ['超级链接框','Internet地址','address'],['超级链接框','背景颜色','background'],['颜色选择器','颜色','fill']]){
    const read=standardOp++,write=standardOp++,str=member==='address'
    properties.push({owner,name,type:str?'文本型':'整数型',read,write})
    const get='auto h=f.object<yc_window::Unit>(0).h;auto d=yc_window::Decoration::find(h);'
    code+=`case ${read}:{${get}return ${str?'f.text(d?d->address:L"")':'d?d->'+member+':0'};}
      case ${write}:{${get}if(d){d->${member}=${str?'wide((void*)f.raw(1))':'int(f.raw(1))'};InvalidateRect(h,nullptr,FALSE);}return 0;}\n`
  }
  for(const [owner,name,type,get,set] of [
    ...['渐变背景方式','渐变背景颜色1','渐变背景颜色2','渐变背景颜色3'].map((name,i)=>{
      const member=i?'colors['+(i-1)+']':'gradient'
      return ['窗口',name,'整数型','return YcAppearance::get(h).'+member+';','YcAppearance::get(h).'+member+'=v;InvalidateRect(h,nullptr,TRUE);']
    }),
    ['按钮','图片','字节集','return f.bin(YcAppearance::get(h).picture);',`auto& p=YcAppearance::get(h);p.picture=bytes(f.raw(1));
      HBITMAP image=nullptr;Gdiplus::GdiplusStartupInput options;ULONG_PTR token;
      if(Gdiplus::GdiplusStartup(&token,&options,nullptr)==Gdiplus::Ok){
        if(auto s=yc_window::stream(p.picture)){{Gdiplus::Bitmap b(s);b.GetHBITMAP(Gdiplus::Color::White,&image);}s->Release();}
        Gdiplus::GdiplusShutdown(token);
      }
      SetWindowLongW(h,GWL_STYLE,GetWindowLongW(h,GWL_STYLE)|BS_BITMAP);SendMessageW(h,BM_SETIMAGE,IMAGE_BITMAP,(LPARAM)image);
      if(p.image)DeleteObject(p.image);p.image=image;`],
    ['编辑框','被选择文本','文本型',`DWORD a=0,b=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);
      Text s(GetWindowTextLengthW(h)+1,0);s.resize(GetWindowTextW(h,s.data(),int(s.size())));
      return f.text(a<b&&a<s.size()?s.substr(a,b-a):Text{});`,'SendMessageW(h,EM_REPLACESEL,TRUE,(LPARAM)wide((void*)f.raw(1)).c_str());'],
    ['编辑框','字体','字体',`LOGFONTW lf{};auto font=(HFONT)SendMessageW(h,WM_GETFONT,0,0);
      GetObjectW(font?font:GetStockObject(DEFAULT_GUI_FONT),sizeof lf,&lf);
      yc_automation::Font r;r.字体名称=lf.lfFaceName;r.角度=lf.lfEscapement;r.加粗=lf.lfWeight>=FW_BOLD;
      r.下划线=lf.lfUnderline;r.倾斜=lf.lfItalic;r.删除线=lf.lfStrikeOut;
      auto dc=GetDC(h);r.字体大小=MulDiv(abs(lf.lfHeight),72,GetDeviceCaps(dc,LOGPIXELSY));ReleaseDC(h,dc);return f.box(r);`,
      `const auto& r=f.object<yc_automation::Font>(1);
      auto dc=GetDC(h);int height=-MulDiv(r.字体大小,GetDeviceCaps(dc,LOGPIXELSY),72);ReleaseDC(h,dc);
      auto fnt=CreateFontW(height,0,r.角度,r.角度,r.加粗?FW_BOLD:FW_NORMAL,r.倾斜,r.下划线,r.删除线,DEFAULT_CHARSET,0,0,0,0,r.字体名称.c_str());
      if(fnt){auto& p=YcAppearance::get(h);SendMessageW(h,WM_SETFONT,(WPARAM)fnt,TRUE);if(p.font)DeleteObject(p.font);p.font=fnt;}`],
    ['编辑框','输入方式','整数型','return YcAppearance::get(h).inputMode;',`YcAppearance::get(h).inputMode=v;
      SendMessageW(h,EM_SETREADONLY,v==1,0);SendMessageW(h,EM_SETPASSWORDCHAR,v==2?42:0,0);
      auto style=GetWindowLongW(h,GWL_STYLE);SetWindowLongW(h,GWL_STYLE,(v==3||v==5)?style|ES_NUMBER:style&~ES_NUMBER);InvalidateRect(h,nullptr,TRUE);`],
    ['超级列表框','整行选择','逻辑型','return !!(ListView_GetExtendedListViewStyle(h)&LVS_EX_FULLROWSELECT);','ListView_SetExtendedListViewStyleEx(h,LVS_EX_FULLROWSELECT,v?LVS_EX_FULLROWSELECT:0);'],
    ['超级列表框','类型','整数型','return GetWindowLongW(h,GWL_STYLE)&LVS_TYPEMASK;','SetWindowLongW(h,GWL_STYLE,(GetWindowLongW(h,GWL_STYLE)&~LVS_TYPEMASK)|(v&LVS_TYPEMASK));'],
    ['选择框','选中','逻辑型','return SendMessageW(h,BM_GETCHECK,0,0)==BST_CHECKED;', 'SendMessageW(h,BM_SETCHECK,v?BST_CHECKED:BST_UNCHECKED,0);'],
    ['编辑框','起始选择位置','整数型','DWORD a=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,0);return a;', 'SendMessageW(h,EM_SETSEL,v,v);'],
    ['编辑框','被选择字符数','整数型','DWORD a=0,b=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);return b-a;', 'DWORD a=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,0);SendMessageW(h,EM_SETSEL,a,v<0?-1:a+v);'],
    ['滑块条','最小位置','整数型','return SendMessageW(h,TBM_GETRANGEMIN,0,0);','SendMessageW(h,TBM_SETRANGEMIN,TRUE,v);'],
    ['滑块条','最大位置','整数型','return SendMessageW(h,TBM_GETRANGEMAX,0,0);','SendMessageW(h,TBM_SETRANGEMAX,TRUE,v);'],
    ['滑块条','位置','整数型','return SendMessageW(h,TBM_GETPOS,0,0);','SendMessageW(h,TBM_SETPOS,TRUE,v);'],
    ['进度条','最小位置','整数型','return SendMessageW(h,PBM_GETRANGE,TRUE,0);','SendMessageW(h,PBM_SETRANGE32,v,SendMessageW(h,PBM_GETRANGE,FALSE,0));'],
    ['进度条','最大位置','整数型','return SendMessageW(h,PBM_GETRANGE,FALSE,0);','SendMessageW(h,PBM_SETRANGE32,SendMessageW(h,PBM_GETRANGE,TRUE,0),v);'],
    ['进度条','位置','整数型','return SendMessageW(h,PBM_GETPOS,0,0);','SendMessageW(h,PBM_SETPOS,v,0);'],
    ['超级列表框','现行选中项','整数型','return ListView_GetNextItem(h,-1,LVNI_SELECTED);','ListView_SetItemState(h,-1,0,LVIS_SELECTED);if(v>=0)ListView_SetItemState(h,v,LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);'],
    ['窗口','背景颜色','整数型','return YcAppearance::get(h).bg;','auto& p=YcAppearance::get(h);p.bg=v;if(p.brush)DeleteObject(p.brush);p.brush=v<0?nullptr:CreateSolidBrush(v);InvalidateRect(h,nullptr,TRUE);'],
    ['窗口','文本颜色','整数型','return YcAppearance::get(h).fg;','YcAppearance::get(h).fg=v;InvalidateRect(h,nullptr,TRUE);'],
    ['窗口','边框','整数型','auto s=GetWindowLongW(h,GWL_STYLE);return (s&WS_THICKFRAME)?2:(s&WS_CAPTION)?1:0;',`auto s=GetWindowLongW(h,GWL_STYLE)&~(WS_CAPTION|WS_THICKFRAME);
      if(v)s|=WS_CAPTION;if(v==2||v==4)s|=WS_THICKFRAME;
      SetWindowLongW(h,GWL_STYLE,s);SetWindowPos(h,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOSIZE|SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);`],
    ['窗口','最小化按钮','逻辑型','return !!(GetWindowLongW(h,GWL_STYLE)&WS_MINIMIZEBOX);','auto style=GetWindowLongW(h,GWL_STYLE);SetWindowLongW(h,GWL_STYLE,v?style|WS_MINIMIZEBOX:style&~WS_MINIMIZEBOX);SetWindowPos(h,nullptr,0,0,0,0,SWP_FRAMECHANGED|SWP_NOSIZE|SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);'],
    ['窗口','总在最前','逻辑型','return !!(GetWindowLongW(h,GWL_EXSTYLE)&WS_EX_TOPMOST);','SetWindowPos(h,v?HWND_TOPMOST:HWND_NOTOPMOST,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE);'],
    ['窗口','底图','字节集','return f.bin(YcAppearance::get(h).picture);','auto& p=YcAppearance::get(h);p.picture=bytes(f.raw(1));p.backdrop=true;InvalidateRect(h,nullptr,TRUE);'],
    ['图形按钮','正常图片','字节集','return f.bin(YcAppearance::get(h).picture);','auto& p=YcAppearance::get(h);p.picture=bytes(f.raw(1));Bytes b(20,0);DWORD len=DWORD(p.picture.size());memcpy(b.data()+16,&len,4);b.insert(b.end(),p.picture.begin(),p.picture.end());yc_window::GraphButton::attach(h,b);'],
    ['窗口','标记','文本型','return f.text(YcAppearance::get(h).note);','YcAppearance::get(h).note=wide((void*)f.raw(1));'],
    ['窗口','禁止','逻辑型','return !IsWindowEnabled(h);','EnableWindow(h,!v);']
  ]){
    const read=standardOp++,write=standardOp++
    properties.push({owner,name,type,read,write})
    code+=`case ${read}:{auto h=f.object<yc_window::Unit>(0).h;${get}}
      case ${write}:{auto h=f.object<yc_window::Unit>(0).h;int v=int(f.raw(1));${set}return 0;}\n`
  }
  for (const [op,name,fn] of [[10054,'寻找文本','krnln_InStr'],[10055,'倒找文本','krnln_InStrRev']]){
    methods.push({op,name,owner:'',params:[['文本型',0,0,0],['文本型',0,0,0],['整数型',1,0,0],['逻辑型',1,0,0]],ret:'整数型',array:false,table:false})
    code+=`case ${op}:return ${fn}(stringArg(f,0).c_str(),stringArg(f,1).c_str(),int(f.raw(2)),int(f.raw(3)));\n`
  }
  methods.push({op:10056,name:'画直线',owner:'画板',params:Array.from({length:4},()=>['整数型',0,0,0]),ret:'无返回值',array:false,table:false})
  code+='case 10056:f.object<yc_window::Canvas>(0).line(int(f.raw(2)),int(f.raw(3)),int(f.raw(4)),int(f.raw(5)));return 0;\n'
  let fieldOp=11000
  properties.push({owner:'时钟',name:'时钟周期',type:'整数型',read:10033,write:10034})
  code+=`case 10031:return f.create<yc_window::Clock>();
    case 10032:{auto& t=f.object<yc_window::Clock>(0);t.owner=(HWND)f.raw(1);t.id=f.raw(2);return 0;}
    case 10033:return f.object<yc_window::Clock>(0).interval;
    case 10034:f.object<yc_window::Clock>(0).set(int(f.raw(1)));return 0;\n`
  methods.push({owner:'画板',name:'移动',op:10030,params:Array.from({length:4},()=>['整数型',1,0,0]),ret:'无返回值',array:false,table:false})
  code+=`case 10030:{
    auto& canvas=f.object<yc_window::Canvas>(0);
    yc_window::Unit o{canvas.nativeWindow()};
    int x=f.has(2)?int(f.raw(2)):o.dimension(0),y=f.has(3)?int(f.raw(3)):o.dimension(1);
    canvas.resize(f.has(4)?int(f.raw(4)):canvas.width,f.has(5)?int(f.raw(5)):canvas.height);
    if(o.h)SetWindowPos(o.h,nullptr,x,y,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE);
    return 0;
  }\n`

  for(const owner of ['窗口','编辑框','标签']){
    for(const [name,type,get,set] of [
      [owner==='编辑框'?'内容':'标题','文本型','f.text(o.title())','SetWindowTextW(o.h,wide((void*)f.raw(1)).c_str())'],
      ['可视','逻辑型','IsWindowVisible(o.h)','ShowWindow(o.h,v?SW_SHOWNA:SW_HIDE)'],
      ['位置','整数型','o.position','o.position=v'],
      ...['左边','顶边','宽度','高度'].map((n,i)=>[n,'整数型','o.dimension('+i+')','o.set('+i+',v)'])
    ]){
      const read=fieldOp++,write=fieldOp++
      properties.push({owner,name,type,read,write})
      code+=`case ${read}:{auto& o=f.object<yc_window::Unit>(0);return ${get};}
        case ${write}:{auto& o=f.object<yc_window::Unit>(0);int v=int(f.raw(1));${set};return 0;}\n`
    }
    for(const [name,ret,action] of [
      ['取窗口句柄','整数型','return int((INT_PTR)o.h);'],
      ['取用户区宽度','整数型','RECT r{};GetClientRect(o.h,&r);return r.right;'],
      ['取用户区高度','整数型','RECT r{};GetClientRect(o.h,&r);return r.bottom;'],
      ['允许重画','无返回值','SendMessageW(o.h,WM_SETREDRAW,TRUE,0);return 0;'],
      ['禁止重画','无返回值','SendMessageW(o.h,WM_SETREDRAW,FALSE,0);return 0;'],
      ['重画','无返回值','RedrawWindow(o.h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);return 0;'],
      ['刷新显示','无返回值','RedrawWindow(o.h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);return 0;'],
      ['移动','无返回值','int a[4];for(int i=0;i<4;i++)a[i]=f.has(i+2)?int(f.raw(i+2)):o.dimension(i);MoveWindow(o.h,a[0],a[1],a[2],a[3],TRUE);return 0;']
    ]){
      const op=methods.length+1
      methods.push({owner,name,op,params:name==='移动'?Array.from({length:4},()=>['整数型',1,0,0]):[],ret,array:false,table:false})
      code+=`case ${op}:{auto& o=f.object<yc_window::Unit>(0);${action}}\n`
    }
  }
  for(const [name,type,get,set] of [
    ['宽度','整数型','o.width','o.resize(v,o.height)'],
    ['高度','整数型','o.height','o.resize(o.width,v)'],
    ['画板背景色','整数型','o.background','o.background=v;o.clear(0,0,o.width,o.height)'],
    ['画笔颜色','整数型','o.strokeColor','o.strokeColor=v'],
    ['画板宽度','整数型','o.width','o.resize(v,o.height)'],
    ['画板高度','整数型','o.height','o.resize(o.width,v)'],
    ['文本颜色','整数型','o.textColor','o.textColor=v'],
    ['画笔类型','整数型','o.strokeStyle','o.strokeStyle=v'],
    ['刷子类型','整数型','o.brushStyle','o.brushStyle=v'],
    ['画笔粗细','整数型','o.pen','o.pen=v'],
    ['刷子颜色','整数型','o.brush','o.brush=v'],
    ['可视','逻辑型','o.visible','o.show(v)'],
    ['自动重画','逻辑型','o.redraw','o.redraw=v'],
    ['底图','字节集','f.pack(o.picture())','o.setPicture(bytes(f.raw(1)))']
  ]){
    const read=fieldOp++,write=fieldOp++
    properties.push({owner:'画板',name,type,read,write})
    code+=`case ${read}:{auto& o=f.object<yc_window::Canvas>(0);return ${get};}
    case ${write}:{auto& o=f.object<yc_window::Canvas>(0);int v=int(f.raw(1));${set};return 0;}\n`
  }
  for(const field of properties.filter(p=>p.owner==='画板' && ['底图','宽度','高度','可视','画板背景色'].includes(p.name))) {
    properties.push({...field,owner:'图片框',name:field.name==='底图'?'图片':field.name==='画板背景色'?'背景颜色':field.name})
  }
  for(const method of methods.filter(m=>m.owner==='画板' && ['移动','取窗口句柄'].includes(m.name))) {
    methods.push({...method,owner:'图片框'})
  }
  for(const [index,name] of ['左边','顶边'].entries()){
    const read=fieldOp++,write=fieldOp++
    properties.push({owner:'图片框',name,type:'整数型',read,write})
    code+=`case ${read}:return yc_window::Unit{f.object<yc_window::Canvas>(0).nativeWindow()}.dimension(${index});
      case ${write}:yc_window::Unit{f.object<yc_window::Canvas>(0).nativeWindow()}.set(${index},int(f.raw(1)));return 0;\n`
  }
  for(const item of load('library').dataTypes.filter(t=>['字体','打印设置信息','端口','字段信息'].includes(t.name))){
    for(const {name,type} of item.members){
      const read=fieldOp++, write=fieldOp++, field=`f.object<${item.nativeType}>(0).${name}`
      properties.push({owner:item.name,name,type,read,write})
      code+=`case ${read}:return ${type==='文本型'?'f.text('+field+')':'Word('+field+')'};
        case ${write}:${field}=${type==='文本型'?'wide((void*)f.raw(1))':'int(f.raw(1))'};return 0;\n`
    }
  }
  for (const cmd of load('commands.ycmd').commands) {
    const {displayName:name,params=[],returnType:ret}=cmd
    if (cmd.interfaceOnly || cmd.isHidden || !cmd.supportedPlatforms?.includes('windows'))continue
    if(cmd.ownerTypeName==='画板'&&[281,291,299,454].includes(cmd.commandIndex)){
      const op=methods.length+1
      const action={
        281:'o.clear(x,y,f.has(4)?int(f.raw(4)):o.width,f.has(5)?int(f.raw(5)):o.height);return 0;',
        291:'o.fill(x,y,int(f.raw(4)),int(f.raw(5)),o.brush);return 0;',
        299:'o.write(x,y,f.any<yc_automation::Value>(4).text());return 0;',
        454:'return f.pack(o.snapshot(x,y));'
      }[cmd.commandIndex]
      methods.push({op,name,owner:'画板',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret,array:false,table:false})
      code+=`case ${op}:{auto& o=f.object<yc_window::Canvas>(0);int x=int(f.raw(2)),y=int(f.raw(3));${action}}\n`
      continue
    }
    if(cmd.ownerTypeName==='打印机' && [322,636,637].includes(cmd.commandIndex)){
      const op=methods.length+1
      const body={
        322:'auto a=(Array*)f.raw(2); if(a&&a->size>0){auto p=(int*)a->data;f.object<yc_automation::Printer>(0).polygon(std::vector<int>(p,p+a->size),f.has(3)?int(f.raw(3)):-1);}return 0;',
        636:'std::array<int*,6> out{};for(int i=0;i<6;i++)if(f.has(i+3))out[i]=(int*)f.raw(i+3);return !yc_automation::Printer::papers(wide((void*)f.raw(2)),out).empty();',
        637:'f.array(0,yc_automation::Printer::papers());return 0;'
      }[cmd.commandIndex]
      code+='case '+op+':{'+body+'}\n'
      methods.push({op,name,owner:cmd.ownerTypeName,params:params.map(p=>[p.type,+!!p.optional,+!!p.isVariable,+!!p.isArray]),ret:cmd.commandIndex===637?'文本型':ret,array:cmd.commandIndex===637,table:false})
      continue
    }
    const structured={
      603:'f.object<yc_automation::Value>(0).createFont(f.object<yc_automation::Font>(2))',
      605:'f.box(f.object<yc_automation::Value>(0).getFont())',
      521:'f.box(f.object<yc_automation::Grid>(0).state->settings)',
      522:'f.object<yc_automation::Grid>(0).apply(f.object<yc_automation::PrintSettings>(2))'
    }[cmd.commandIndex]
    if(structured && cmd.ownerTypeName){
      const op=methods.length+1
      code+='case '+op+':return '+structured+';\n'
      methods.push({op,name,owner:cmd.ownerTypeName,params:params.map(p=>[p.type,0,0,0]),ret,array:false,table:false})
      continue
    }
    if (cmd.commandIndex===509 && cmd.ownerTypeName==='数据源') {
      const op=methods.length+1
      code+=`case ${op}:return f.object<yc_automation::Grid>(0).append(f.object<yc_automation::Grid>(2),f.has(3)?int(f.raw(3)):1,f.has(4)?int(f.raw(4)):-1);\n`
      methods.push({op,name,owner:cmd.ownerTypeName,params:[['数据源',0,0,0],['整数型',1,0,0],['整数型',1,0,0]],ret,array:false,table:false})
      continue
    }
    if (cmd.ownerTypeName && ['对象','变体型','外部数据库','数据源','打印机','表格','客户','服务器','数据报','端口'].includes(cmd.ownerTypeName)) {
      const op=methods.length+1
      const type=ret==='通用型'?'文本型':ret==='变体类型'?'整数型':ret
      const convert=type==='无返回值'?'0':type==='文本型'?'f.text(r.text())':type==='字节集'?'f.bin(r.bytes())':
        type==='整数型'?'Word(r.integer())':type==='逻辑型'?'Word(r.truth())':['日期时间型','双精度小数型'].includes(type)?'f.numeric(r.number())':'f.box(r)'
      if(cmd.commandIndex===554)code+='case 10384:case 10385:case 10386:case 10387:'
      code+=`case ${op}:{
        auto& obj=f.object<yc_automation::${cmd.ownerTypeName==='外部数据库'?'Database':cmd.ownerTypeName==='数据源'?'Grid':cmd.ownerTypeName==='打印机'?'Printer':cmd.ownerTypeName==='表格'?'Table':cmd.ownerTypeName==='端口'?'Serial':['数据报','客户','服务器'].includes(cmd.ownerTypeName)?'Channel':'Value'}>(0);
        std::vector<yc_automation::Value> a;
        for(int i=2;i<2+int(f.raw(1));i++){
          switch(args[i].tag){
            case 0:a.emplace_back();break;
            case 1:a.emplace_back(int(f.raw(i)));break;
            case 2:a.emplace_back(bool(f.raw(i)));break;
            case 3:a.emplace_back(wide((void*)f.raw(i)).c_str());break;
            case 4:a.emplace_back(bytes(f.raw(i)));break;
            case 5:a.push_back(f.object<yc_automation::Value>(i));break;
            case 6:a.emplace_back(f.number<long long>(f.raw(i)));break;
            case 7:a.emplace_back(f.number<double>(f.raw(i)));break;
            default:throw "unsupported automation argument";
          }
        }
        while(!a.empty() && !f.has(1+int(a.size())))a.pop_back();
        ${cmd.commandIndex===438?'channelHooks(f,obj,4);':''}
        auto r=obj.call(${cmd.commandIndex},a);
        ${cmd.commandIndex===554?'if(op==10384)return r.truth();if(op==10385)return r.integer();if(op==10386)return f.numeric(r.number());if(op==10387)return f.bin(r.bytes());':''}
        return ${convert};}
      `
      methods.push({op,name,owner:cmd.ownerTypeName,params:params.map(p=>[p.type==='变体类型'?'整数型':p.type,+!!p.optional,0,0]),ret:type,array:false,table:false,variadic:params.some(p=>p.repeatable)})
      continue
    }
    if(cmd.ownerTypeName || name.includes('.'))continue
    const key=cmd.commandId.slice(6), sym='krnln_'+key
    if([370,371,372,373,374,375,376,378,379,399].includes(cmd.commandIndex)){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret,array:false,table:false,variadic:cmd.commandIndex===379||cmd.commandIndex===378})
      code+=`case ${op}:{
        auto& scan=scans.emplace_back(${cmd.commandIndex});
        if(scan.op==379||scan.op==378){
          scan.path=f.any<yc_core::Value>(0);
          scan.ascending=!f.has(1)||f.raw(1);
          for(int i=2;i<args[0].reserved;i++)if(f.has(i))scan.fields.push_back(f.any<yc_core::Value>(i));
        }
        return scan.begin();
      }\n`
      continue
    }
    if(cmd.commandIndex===361){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:[['整数型',0,0,0]],ret:'文本型',array:true,table:false})
      code+=`case ${op}:f.array(0,yc_core::call(361,{yc_core::Value(int(f.raw(2)))}).texts());return 0;\n`
      continue
    }
    if(cmd.commandIndex===662)continue // polymorphic copy lowered by frontend
    if(cmd.commandIndex===569){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:[['文本型',0,1,0],['整数型',1,0,0]],ret,array:false,table:false})
      code+=`case ${op}:{Text text;if(!yc_window::password(text,int(f.raw(1))))return 0;f.out(0,text);return 1;}\n`
      continue
    }
    if(cmd.commandIndex===339){
      const op=methods.length+1
      methods.push({op,name,owner:'',params:[['文本型',0,0,0],['字段信息',0,0,1]],ret,array:false,table:false})
      code+=`case ${op}:{
        auto a=(Array*)f.raw(1);
        if(!a||a->size<1||a->size>1024)return 0;
        std::vector<yc_automation::Field> fields;
        for(int i=0;i<a->size;i++){
          auto b=((Box**)a->data)[i];
          if(!b||b->destroy!=drop<yc_automation::Field>)return 0;
          fields.push_back(*(yc_automation::Field*)b->pointer);
        }
        auto schema=yc_core::Value::fields(fields);
        return schema.type&&yc_core::call(339,{yc_core::Value(wide((void*)f.raw(0)).c_str()),schema}).integer();
      }\n`
      continue
    }
    if (/^Core\d+_/.test(key)) {
      if (ret.endsWith('数组') || params.some(p=>p.isVariable || p.isArray))
        throw new Error('兼容进程未实现此参数布局 ' + name)
      const op=methods.length+1
      const result=ret==='通用型'?'文本型':ret
      methods.push({op,name,owner:'',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret:result,array:false,table:false,
        coreHost:true,variadic:params.some(p=>p.repeatable)})
      code+=`case ${op}:{
        std::vector<yc_core::Value> a;
        for(int i=1;i<=int(f.raw(0));i++){
          switch(args[i].tag){
            case 0:a.emplace_back();break;
            case 1:a.emplace_back(int(f.raw(i)));break;
            case 2:a.emplace_back(bool(f.raw(i)));break;
            case 3:a.emplace_back(wide((void*)f.raw(i)).c_str());break;
            case 4:a.emplace_back(bytes(f.raw(i)));break;
            case 7:a.emplace_back(f.number<double>(f.raw(i)));break;
            default:throw "unsupported core argument";
          }
        }
        auto result=yc_core::call(${cmd.commandIndex},a);
        return ${result==='文本型'?'f.text(result.text())':result==='日期时间型'?'f.numeric(result.date())':'Word(result.integer())'};}
      `
      continue
    }
    const sig=signatures.get(sym)
    if(!sig || (!custom[key] && sig[3].includes('...')))continue
    let body=custom[key]
    if(!body){
      const types=sig[3].trim()?sig[3].split(',').map(t=>t.trim().replace(/\s+\w+$/,'').trim()):[]
      if(types.length!==params.length || params.some((p,i)=>p.isVariable||p.isArray||p.repeatable||!valid[p.type]?.includes(types[i])))continue
      if(!(ret==='无返回值'?sig[1]==='void':ret==='字节集'?sig[1]==='void*':valid[ret]?.includes(sig[1])))continue
      const pre=[]
      const args=params.map((p,i)=>{
        const raw='f.raw('+i+')'
        if(p.type==='文本型')return '(f.has('+i+')?stringArg(f,'+i+').c_str():'+(key==='SetKeyText'||key==='split'?'nullptr':'""')+')'
        if(p.type==='字节集'){pre.push('auto bin'+i+'=bytes('+raw+');');return '(f.has('+i+')?&bin'+i+':nullptr)'}
        if(types[i]==='long long')return 'f.number<long long>('+raw+')'
        if(['float','double'].includes(types[i]))return 'f.number<double>('+raw+')'
        if(key==='dir'&&i===1)return '(f.has(1)?int(f.raw(1)):-1)'
        return 'int('+raw+')'
      })
      const call=sym+'('+args.join(',')+')'
      const expr=ret==='文本型'?'f.text(fromUtf8('+call+'))':ret==='字节集'?'f.bin(takeBytes('+call+'))':ret==='长整数型'?'f.numeric('+call+')':['日期时间型','小数型','双精度小数型'].includes(ret)?'f.numeric(double('+call+'))':ret==='无返回值'?'('+call+',0)':call
      body=pre.join('')+'return '+expr+';'
    }
    const op=methods.length+1
    methods.push({op,name,owner:'',params:params.map(p=>[p.type,+!!p.optional,0,0]),ret,array:false,table:false,...(params.some(p=>p.repeatable)?{variadic:true}:{})})
    code+='case '+op+':{'+body+'}\n'
  }
  code+=`case 10011:case 10012:case 10013:return f.create<yc_automation::Channel>();
    case 10014:return f.create<yc_automation::Serial>();
    case 10008:return f.create<yc_automation::Table>();
    case 10009:return f.box(f.object<yc_automation::Table>(0).数据源);
    case 10010:f.object<yc_automation::Table>(0).数据源=f.object<yc_automation::Grid>(1);return 0;\n`
  code+=`case 10208:{
    auto a=(Array*)f.raw(0);if(!a||a->size<2)return 0;
    bool asc=f.raw(2)!=0;
    if(f.raw(1)==1){auto p=(int*)a->data;std::sort(p,p+a->size,[=](int x,int y){return asc?x<y:x>y;});}
    else{auto p=(Word*)a->data;std::stable_sort(p,p+a->size,[&](Word x,Word y){
      if(!asc)std::swap(x,y);
      if(f.raw(1)==6)return f.number<long long>(x)<f.number<long long>(y);
      double l=f.number<double>(x),r=f.number<double>(y);
      return l==l&&(r!=r||l<r);
    });}
    return 0;}
    `
  code+=`case 10104:{
    auto a=(Array*)f.raw(1);int n=a->size;
    if(f.raw(2)==3){std::vector<Text> v;for(int i=0;i<n;i++)v.push_back(wide(((void**)a->data)[i]));f.array(0,v);}
    else if(f.raw(2)==4){std::vector<Bytes> v;for(int i=0;i<n;i++)v.push_back(bytes(((Word*)a->data)[i]));f.array(0,v);}
    else if(f.raw(2)==6||f.raw(2)==7){std::vector<long long> v;for(int i=0;i<n;i++)v.push_back(f.number<long long>(((Word*)a->data)[i]));f.array(0,v);}
    else {std::vector<int> v;for(int i=0;i<n;i++)v.push_back(((int*)a->data)[i]);f.array(0,v);}
    return 0;
  }
  case 10101:scans.back().accept(args[0].tag==3?yc_core::numeric(wide((void*)f.raw(0))):args[0].tag==7?f.number<double>(f.raw(0)):args[0].tag==6?double(f.number<long long>(f.raw(0))):double(int(f.raw(0))));return 0;
  case 10102:return scans.back().next();
  case 10103:{auto& scan=scans.back();auto result=scan.finish();bool scalar=scan.op>=376;scans.pop_back();return scalar?Word(int(result)):f.numeric(result);}\n`
  code+='case 10019:return f.create<yc_automation::Field>();case 10006:return f.create<yc_automation::Font>();case 10007:return f.create<yc_automation::PrintSettings>();case 10005:return f.create<yc_automation::Printer>();case 10004:return f.create<yc_automation::Grid>();case 10003:return f.create<yc_automation::Database>();case 10001:case 10002:return f.create<yc_automation::Value>();\n'
  code+='default:throw "unknown core operation";}}catch(...){ExitProcess(1);}}\n'
  const parity=properties.find(p=>p.owner==='端口'&&p.name==='奇偶校验')
  if(parity){
    properties.push({...parity,name:'奇偶校验方案'})
    Object.assign(parity,{type:'逻辑型',read:10209,write:10210})
    code=code.replace('case 10014:', 'case 10209:return f.object<yc_automation::Serial>(0).奇偶校验!=0;case 10210:{auto& v=f.object<yc_automation::Serial>(0).奇偶校验;v=f.raw(1)?(v?v:1):0;return 0;}case 10014:')
  }
  return {code,methods,properties,constants:load('constants').constants.map(c=>[c.name.replace(/^#/,''),c.type,c.value])}
}
