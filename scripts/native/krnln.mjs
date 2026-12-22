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
#include "../lib/krnln/include/yc_krnln.hpp"
#include "../lib/krnln/include/yc_canvas.hpp"
using namespace ycbridge;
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
  const custom = {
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
    methods.push({op:10044,name:'删除项目',owner,params:[['整数型',0,0,0]],ret:'无返回值',array:false,table:false})
    methods.push({op:10036,name:'清空',owner,params:[],ret:'无返回值',array:false,table:false})
    properties.push({owner,name:'现行选中项',type:'整数型',read:10037,write:10038})
  }
  for(const method of methods.filter(m=>m.owner==='列表框' && m.op>=10025 && m.op<=10027)) {
    methods.push({...method,owner:'组合框'})
  }
  properties.push({owner:'组合框',name:'内容',type:'文本型',read:10039,write:10040})
  code+=`case 10035:return f.create<yc_window::ListBox>();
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
  let fieldOp=11000
  properties.push({owner:'时钟',name:'时钟周期',type:'整数型',read:10033,write:10034})
  code+=`case 10031:return f.create<yc_window::Clock>();
    case 10032:{auto& t=f.object<yc_window::Clock>(0);t.owner=(HWND)f.raw(1);t.id=f.raw(2);return 0;}
    case 10033:return f.object<yc_window::Clock>(0).interval;
    case 10034:f.object<yc_window::Clock>(0).set(int(f.raw(1)));return 0;\n`
  methods.push({owner:'画板',name:'移动',op:10030,params:Array.from({length:4},()=>['整数型',1,0,0]),ret:'无返回值',array:false,table:false})
  code+=`case 10030:{
    auto& canvas=f.object<yc_window::Canvas>(0);
    yc_window::Unit o{(HWND)(INT_PTR)canvas.handle()};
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
  return {code,methods,properties,constants:load('constants').constants.map(c=>[c.name.replace(/^#/,''),c.type,c.value])}
}
