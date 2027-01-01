// Build adapters from repository-owned library protocols, never from user programs.
import { gzipSync } from 'node:zlib'
import { coreAdapter } from './krnln.mjs'
import fs from 'node:fs'
import { execFile, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import os from 'node:os'
import { promisify } from 'node:util'
process.chdir(fileURLToPath(new URL('../..', import.meta.url)))
const x86=process.argv.includes('--x86')
// 发布复核时将重建结果写到独立目录，避免在检查前覆盖待验证的库。
const outputArg = process.argv.slice(2).find(arg => arg.startsWith('--out-dir='))
const output = outputArg?.slice('--out-dir='.length) || (x86 ? 'resources/native/x86' : 'resources/native')
fs.mkdirSync(output,{recursive:true})
const config={
  regex:[], exmlparser:['ole32','oleaut32','crypt32','uuid'], sqlite3:[], sqlitedb:[],
}
const link='user32 ole32 oleaut32 gdi32 comdlg32 comctl32 shell32 uuid winmm msimg32 shlwapi advapi32 ws2_32 wininet winhttp crypt32 bcrypt secur32 odbc32 opengl32 glu32 gdiplus oleacc dwmapi urlmon'.replace(/[^\w ]/g,'').split(' ')
for(const id of 'vclbase jedi eexcel2000 eppt2000 eword2000 commobj deelxregex edirectx egrid iext iext2 iext3 iext5 einterprocess emmedia downlib edb edatastructure phonecortrol esslayer htmlview twain javalib mysql eapi opengl ecalc eoalib evectoraframe exmlrpc sock isapi pop3 btdownload bmpoperate ogrelib cncalendar codestyleedit'.split(' ')) config[id]=link
config.script=link
config.edirectx=[...link,'dsound','dxguid','xinput9_1_0']
config.eapi=[...link,'version','winspool','iphlpapi','mpr','netapi32']
config.sock=[...link,'iphlpapi']
config.ogrelib=[...link,'d3d9','d3dx9_43','dxguid']
config.esslayer=[...link,'ncrypt']
config.twain=[...link,'avicap32','windowscodecs']
config.phonecortrol=[...link,'tapi32']
config.codestyleedit=[...link,'imm32']
for(const id of ['console','edroptarget','espeechengine','ecompress','dp1','shell','eimgconverter','internet','erawsock','enetintercept'])config[id]=link
config.internet=[...link,'rasapi32']
config.espeechengine=x86?link:[...link,'sapi']
config.eimgconverter=[...link,'windowscodecs']
for(const i of ['extmenu','portio','ethread','shellex'])config[i]=link
config.krnln=[...link,'winspool','version','iphlpapi']
config.iext6=link
config.ycui=[...link,'d2d1','dwrite']
config.wnet=[...link,'mpr']
config.figures=link
config.echartbar=[...link,'winspool']
const controls=new Set(['iext2','iext3','cncalendar','egrid','evectoraframe','codestyleedit','figures','echartbar','iext','iext5','iext6','jedi','vclbase','htmlview','eoalib','ycui'])
const legacy={
  wnet:{MapRes:'ycwnet::mapRes({0},{1|nullptr},{2|nullptr},{3|nullptr},{4|0},{5|1})',
    CancelResMap:'ycwnet::cancelResMap({0},{1|0},{2|0})',
    OpenMapDlg:'ycwnet::openMapDlg({0|nullptr},{1|1},{2|1},{3|0},{4|0})',OpenCancelMapDlg:'ycwnet::openCancelMapDlg({0|0})',
    GetConnectionSpeed:'ycwnet::getConnectionSpeed({0})',GetResPath:'ycwnet::getResPath({0})',GetUNCPath:'ycwnet::getUNCPath({0},&a1,f.has(3)?&a2:nullptr,f.has(4)?&a3:nullptr)',GetLastError:'ycwnet::lastError()'},
  extmenu:{SetPic:'ycextmenu::setPic({0},{1})',SetBandPic:'ycextmenu::setBandPic({0},&a1,{2|0})',GetChildrenMenu:'std::move(*std::unique_ptr<std::vector<long long>>(ycextmenu::getChildrenMenu({0|0})))'},
  portio:{PortIn:'portio_PortIn({0})',CheckParallelPort:'std::move(*std::unique_ptr<std::vector<long long>>(static_cast<std::vector<long long>*>(portio_CheckParallelPort())))'},
  ethread:{
    SuspendThread:'ethread_SuspendThread({0})',ResumeThread:'ethread_ResumeThread({0})',
    ThreadPool_Init:'ythr::init(self,{0|0},{1|0})',ThreadPool_AddTask:'ythr::addTask(self,f.raw(1),{1|0})',
    ThreadPool_Destroy:'ythr::destroy(self,{0|0})',ThreadPool_GetVacant:'ythr::vacant(self)',
    ThreadPool_GetExecuteCount:'ythr::executeCount(self)',ThreadPool_GetQueueCount:'ythr::queueCount(self)',
    ThreadPool_size:'ythr::size(self)',ThreadPool_MaxSize:'ythr::maxSize(self)',ThreadPool_IsVacant:'ythr::isVacant(self)',
    ThreadPool_GetState:'ythr::state(self)',ThreadPool_Suspend:'ythr::suspend(self)',ThreadPool_Resume:'ythr::resume(self)',
    ThreadPool_GetInfo:'ythr::getInfo(self,&{0})',WaitThreadEx:'ethread_WaitThreadEx({0},{1|-1},{2|false})',
    CreateThreadEx:'ethread_CreateThreadEx(f.raw(0),{1|0},f.has(2)?&a2:nullptr,{3|0})',
    CreateThreadMsgLoop:'ethread_CreateThreadMsgLoop(f.raw(0))',QuitThreadMsgLoop:'ethread_QuitThreadMsgLoop({0})',
    PostThreadMsg:'ethread_PostThreadMsg({0},{1},{2|0},{3|0})',
    CreateCriticalSection:'ethread_CreateCriticalSection()',DeleteCriticalSection:'ethread_DeleteCriticalSection({0})',EnterCriticalSection:'ethread_EnterCriticalSection({0})',LeaveCriticalSection:'ethread_LeaveCriticalSection({0})',WaitThread:'ethread_WaitThread({0},{1|-1})',CloseThreadHandle:'ethread_CloseThreadHandle({0})',CreateThread:'ethread_CreateThread(f.raw(0),{1|0},f.has(2)?&a2:nullptr)'},
  shellex:{
    AddTooltip:'shellex_AddTooltip({0},(const char*)f.raw(1),{2|false},{3})',
    SetTooltipFont:'setTipFont({0},{1})',
    DelTooltip:'(shellex_DelTooltip({0}),tipFonts.erase((HWND)(intptr_t){0}))',SetTooltipText:'shellex_SetTooltipText({0},(const char*)f.raw(1))',
    SetTooltipBColor:'shellex_SetTooltipBColor({0})',SetTooltipTColor:'shellex_SetTooltipTColor({0})',
    SetTooltipTime:'shellex_SetTooltipTime({0})',SetTooltipIcon:'shellex_SetTooltipIcon({0},(const char*)f.raw(1))',
    DragFiles:'shellex_DragFiles({0},{1})',
    GetAddr:'shellex_GetAddr((const char*)f.raw(0))',RegHotKey:'shellex_RegHotKey({0},{1},{2},{3})',UnRegHotKey:'shellex_UnRegHotKey({0},{1})',SetDelayDisplay:'shellex_SetDelayDisplay({0})'},
  ecompress:{FolderToZip:'self.compress({0},{1})',BinToZip:'self.compressBytes({0},{1},{2})',ZipToFolder:'self.extract({0},{1})',GetZipText:'self.message()',SetUTF8Zip:'yczip::useUtf8({0})'},
  edroptarget:{RegisterDropTarget:'ycedrop::registerDropTarget({0})',UnRegisterDropTarget:'self.detach({0})'},
  espeechengine:{AddWord:'self.phrases({0})',Speek:'self.speak({0},{1},{2|0})',SpeekToWav:'self.save({0},{1},{2})',StopSpeek:'self.stop()',PauseSpeek:'self.pause()',ResumeSpeek:'self.resume()',SetVolume:'self.volume({0})',SetRate:'self.rate({0})',EnumAllVoice:'self.voices()',SetVoice:'self.select({0})',ReleaseSR:'self.stop()',Training:'self.train()',IsValid:'self.available()',ReCreateAndInit:'self.reset()'}
}
const inline=new Set(['portio','shellex','script'])
const cLibraries=new Set(['dp1','shell','eimgconverter','internet'])
const staticRuntime=process.argv.includes('--static')
const ids=process.argv.slice(2).filter(id=>id!==outputArg && !['--static','--x86'].includes(id))
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const catalog=fs.existsSync(output+'/catalog.json')?json(output+'/catalog.json'):{}
const scalar={长整数型:'long long',小数型:'float',双精度小数型:'double',日期时间型:'double',整数型:'int',短整数型:'int',字节型:'int',逻辑型:'bool',文本型:'Text',字节集:'Bytes'}
const staticPath = join(output, 'static.json')
const staticIndex = staticRuntime && ids.length && fs.existsSync(staticPath) ? json(staticPath) : {}
// Publish only after every selected adapter compiled and passed validation.
const pendingArchives = new Map()
const zig = promisify(execFile)
const tool = 'compiler/zig/zig.exe'
async function buildStaticArchive(id, temp, inputs, flags, symbol, register) {
  const dll = "yc-"+id+"-v1.dll"
  const objects = []
  for (const input of inputs) {
    const obj = join(temp, id + objects.length + '.obj')
    await zig(tool, ['c++','-std=c++17','-target',x86?'x86-windows-gnu':'x86_64-windows-gnu',
      '-Os','-g0','-c',input,...flags,'-o',obj], {windowsHide:true})
    objects.push(obj)
  }
  const archive = join(temp, id+'.lib')
  await zig(tool, ['ar','rcs',archive,...objects], {windowsHide:true})
  const bytes = gzipSync(fs.readFileSync(archive),{level:9})
  const file = 'yc-'+id+'.lib.gz'
  pendingArchives.set(file, bytes)
  staticIndex[dll]={file,symbol,register,libs:config[id],sha256:createHash('sha256').update(bytes).digest('hex')}
  console.log(file,bytes.length)
}

// These libraries are implemented directly by the Zig source backend and have no native DLL.
const staticOnly = new Set(['webview2', 'ycplugin'])
if (staticRuntime) {
  config.iconv=[]
  for (const id of staticOnly) {
    config[id]=link
    cLibraries.add(id)
  }
  controls.add('webview2')
}
async function generate(id) {
  if (staticRuntime && id==='iconv') {
    const dir = fs.mkdtempSync(join(os.tmpdir(),'yc-iconv-'))
    try { await buildStaticArchive(id, dir, ['scripts/native/static-iconv.cpp'], [], 'yc_static_iconv') }
    finally { fs.rmSync(dir,{recursive:true,force:true}) }
    return
  }
  const root='lib/'+id+'/', base=root+id
  const protocolFile=base+(['console','figures','echartbar'].includes(id)?'.window-units.json':'.compile-protocol.json')
  const protocol=fs.existsSync(protocolFile)?json(protocolFile):{}
  const data=json(base+'.library.json').dataTypes??[]
  if(id==='script')data.push({name:'脚本组件',nativeType:'YcScript'})
  if(id==='eoalib'||id==='shellex')data.push({name:'字体',nativeType:id==='eoalib'?'ycoa::Font':'ycbridge::TooltipFont',members:['字体大小','字体名称','加粗','倾斜','下划线','删除线'].map((name,i)=>({name,type:i===0?'整数型':i===1?'文本型':'逻辑型'}))})
  const enums=new Set(data.filter(t=>t.isEnum).map(t=>t.name))
  const constants=fs.existsSync(base+'.constants.json')?json(base+'.constants.json').constants:[]
  for(const t of data.filter(t=>t.isEnum))for(const m of t.members||[])constants.push({name:t.name+'.'+m.name,type:'number',value:m.value})
  const types=Object.fromEntries(data.filter(t=>t.nativeType).map(t=>[t.name,t.nativeType]))
  const commands=json(base+'.commands.ycmd.json').commands.filter(c=>!c.isHidden&&!c.interfaceOnly)
  // The v1 DLL is shared with older executables. Append new commands after
  // beta.73's operations even when their public commandIndex is in the middle.
  const appended = {
    ecalc: [79,80,98],
    eapi: [25,27,35,36,45,50,51,54,81,83,97],
    erawsock: [2,3,4,13,14]
  }[id]
  if(appended){
    const added=c=>Number(appended.includes(c.commandIndex))
    commands.sort((a,b)=>added(a)-added(b))
  }
  if(id==='wnet'){
    // Keep the original four operations at 2..5 for existing executables.
    const added=c=>Number([2,3,5,6,7,8].includes(c.commandIndex))
    commands.sort((a,b)=>added(a)-added(b))
  }
  const methods=[], constructors={}, unsupported=[]
  const units=[]
  const styles={CBS_OWNERDRAWFIXED:16,CBS_HASSTRINGS:512,WS_TABSTOP:65536,WS_BORDER:8388608,WS_CLIPCHILDREN:33554432,WS_CLIPSIBLINGS:67108864,CBS_DROPDOWN:2,WS_VSCROLL:2097152}
  if(fs.existsSync(base+'.window-units.json')){
    for(const t of json(base+'.window-units.json').windowUnits){
      if(!controls.has(id) && (t.className || !types[t.name]))continue
      const style=(t.style||'').split('|').reduce((v,part)=>v|(styles[part.trim()]||Number(part)),0)
      units.push({name:t.name,className:t.className||'',style})
    }
  }
  let code='#include "../scripts/native/bridge.hpp"\n#include "../'+root+'include/yc_'+id+'.hpp"\n'
  if(cLibraries.has(id)||inline.has(id))code='#include "../scripts/native/bridge.hpp"\n#include "../'+root+'impl/windows.cpp"\n'
  if(['ecalc','bmpoperate','opengl','iext2','mysql','edirectx','espeechengine','ogrelib','downlib'].includes(id))code+='#include "../scripts/native/numeric-array.hpp"\n'
  if(id==='dp1')code+='#include "../lib/krnln/impl/core-session.hpp"\n'
  if(id==='shellex')code+='#include "../scripts/native/tooltip.hpp"\n'
  if(id==='internet')code+='#include "../scripts/native/ftp-list.hpp"\n'
  if(id==='ycui')code='#include "../scripts/native/bridge.hpp"\n'
  if(controls.has(id))code+='extern "C" void '+id+'_register_window_units(HINSTANCE);extern "C" __declspec(dllexport) void yc_register(HINSTANCE h){'+id+'_register_window_units(h);}\n'
  code+='#define YC_TEXT(x) (x)\n#define yc_ary_from_text(x) (x)\n#define yc_table_from_text(x) (x)\n#define yc_ary_from_bin(x) (x)\n'
  if(id==='script')code+=`
    struct YcScript {
      std::wstring id=std::to_wstring((uintptr_t)this);
      ~YcScript(){script_dispose(id.c_str());}
    };
  `
  if(id==='eapi')code+='namespace yceapi {inline std::wstring* out(std::wstring& t){return &t;}}\n'
  if(id==='vclbase')code+='#include "../scripts/native/vcl-controls.hpp"\n'
  if(id==='iext')code+='#include <commctrl.h>\n'
  if(id==='cncalendar')code+='namespace yclunar {inline Text* text(Text& t){return &t;}}\n'
  if(id==='downlib')code+='namespace ycdown {inline std::wstring* textOut(std::wstring& s){return &s;}}\n'
  code+='using namespace ycbridge;\nextern "C" __declspec(dllexport) Word yc_invoke(int op,Arg* args,Hooks* hooks) noexcept {\ntry { Frame f{args,hooks};switch(op){\n'
  let op=0
  for(const [name,type] of Object.entries(types)){
    constructors[name]=++op
    code+='case '+op+': return f.create<'+type+'>();\n'
  }
  const fields = {sqlite3:['Sqlite字段信息'],sqlitedb:['Sqlite字段信息'],iext2:['字符格式','段落格式'],opengl:['像素格式'],shellex:['字体'],eoalib:['字体'],mysql:['字段信息类型'],edirectx:['调色板单元','矩形'],ethread:['线程池信息'],exmlrpc:['远程服务'],ogrelib:['平面','变换矩阵','设备参数','矩形','三维向量','二维向量','四维向量'],sock:['对方信息'],btdownload:['发布文件信息','下载设置信息','任务信息'],downlib:['任务参数'],eapi:['显示模式信息','网卡信息','文件版本信息','矩形数据','打印信息'],erawsock:['IP报头','TCP报头','ICMP报头','以太网头','ARP头']}
  const properties=[]
  if(id==='script'){
    const owner='脚本组件'
    for(const [name,type,idx] of [['语言','文本型',0],['错误信息','文本型',1],['超时','整数型',2]]){
      const read=++op,write=idx===1?0:++op
      properties.push({owner,name,type,read,write})
      const key='f.object<YcScript>(0).id.c_str()'
      code+='case '+read+':return '+(idx===2?'script_get_int('+key+',2)':'f.text(utf8ToWide(script_get_text('+key+','+idx+')))')+';\n'
      if(write)code+='case '+write+':'+(idx===2?'script_set_int('+key+',2,int(f.raw(1)))':'script_set_text('+key+',0,wide((void*)f.raw(1)).c_str())')+';return 0;\n'
    }
    for(const [name,ret,action] of [
      ['执行','逻辑型','return script_execute(key,wide((void*)f.raw(1)).c_str());'],
      ['清除','无返回值','script_reset(key);return 0;'],
      ['计算表达式','文本型','return f.text(utf8ToWide(script_calc_exp(key,wide((void*)f.raw(1)).c_str())));']
    ]){
      methods.push({op:++op,owner,name,ret,params:name==='清除'?[]:[['文本型',0,0,0]]})
      code+='case '+op+':{auto key=f.object<YcScript>(0).id.c_str();'+action+'}\n'
    }
    methods.push({op:++op,owner,name:'运行',ret:'文本型',variadic:true,params:[['文本型',0,0,0],['文本型',1,0,0]]})
    code+=`case ${op}:{
      std::vector<Text> values;
      for(int i=1;i<int(f.raw(1));i++)values.push_back(wide((void*)f.raw(i+2)));
      std::vector<const wchar_t*> argv;
      for(auto& s:values)argv.push_back(s.c_str());
      auto key=f.object<YcScript>(0).id.c_str();
      return f.text(utf8ToWide(script_run_list(key,wide((void*)f.raw(2)).c_str(),argv)));}
    `
    methods.push({op:++op,owner:'',name:'执行脚本表达式',ret:'文本型',params:[['文本型',0,0,0],['文本型',1,0,0]]})
    code+='case '+op+':return f.text(utf8ToWide(script_Eval((const char*)f.raw(0),f.has(1)?(const char*)f.raw(1):"JScript")));\n'
  }
  if(id==='ogrelib'){
    function component(owner,cpp,name,type='小数型'){
      const read=++op,write=++op
      properties.push({owner,name,type,read,write})
      const target='f.object<yc3::'+cpp+'>(0).'+name
      const integer=type==='整数型'
      code+='case '+read+':return '+(integer?target:'f.numeric(double('+target+'))')+';case '+write+':'+target+'='+(integer?'int(f.raw(1))':'float(f.number<double>(f.raw(1)))')+';return 0;\n'
    }
    for(const [owner,cpp] of [['灯光','Light'],['材质','Material']]){
      for(const color of ['漫射光颜色','环境光颜色','镜面光颜色',...(cpp==='Material'?['自发光颜色']:[])])
        {
          const read=++op,write=++op,target='f.object<yc3::'+cpp+'>(0).'+color
          properties.push({owner,name:color,type:'颜色',read,write})
          code+='case '+read+':return f.box('+target+');case '+write+':'+target+'=f.object<yc3::Color>(1);return 0;\n'
          for(const channel of ['红色','绿色','蓝色','透明'])component(owner,cpp,color+'.'+channel)
        }
    }
    component('灯光','Light','灯光类型','整数型')
    component('灯光','Light','距离')
    for(const key of ['方向','位置']){
      for(const axis of ['X','Y','Z'])component('灯光','Light',key+'.'+axis)
      methods.push({owner:'灯光',name:key+'.规格化向量',params:[['三维向量',0,0,0]],ret:'无返回值',op:++op})
      code+='case '+op+':D3DXVec3Normalize(yc3::ptr(f.object<yc3::Light>(0).'+key+'),yc3::ptr(f.object<yc3::V3>(1)));return 0;\n'
    }
    component('材质','Material','强度')
  }
  if(id==='edroptarget'){
    for(const [i,name] of ['接收文本','接收超文本','接收URL','接收文件'].entries()){
      const read=++op,write=++op
      properties.push({owner:'拖放对象',name,type:'逻辑型',read,write})
      code+='case '+read+':return f.object<ycedrop::DropTarget>(0).enabled['+i+'];case '+write+':f.object<ycedrop::DropTarget>(0).enabled['+i+']=!!f.raw(1);return 0;\n'
    }
    code+=`case 20001:{
      Word callbacks[]={f.raw(3),f.raw(4),f.raw(5),f.raw(6)};
      auto api=*hooks;auto form=(HWND)f.raw(2);
      return f.object<ycedrop::DropTarget>(0).attach(f.raw(1),[=](int i,const wchar_t* text)mutable{
        if(callbacks[i]){Frame input{nullptr,&api};reinterpret_cast<void(*)(HWND,Word)>(callbacks[i])(form,input.text(text));}
      });
    }\n`
  }
  if(id==='eword2000'){
    properties.push({owner:'Word程序',name:'显示',type:'逻辑型',read:20001,write:20002})
    code+='case 20001:return f.object<ycword::Word>(0).visible();case 20002:return f.object<ycword::Word>(0).visible(!!f.raw(1));\n'
  }
  if(id==='htmlview'){
    properties.push({owner:'超文本浏览框',name:'状态条文本',type:'文本型',read:++op,write:0})
    code+='case '+op+':return f.text(ychtml::browser((void*)f.raw(0)).status());\n'
    const read=++op,write=++op
    properties.push({owner:'超文本浏览框',name:'字体大小',type:'整数型',read,write})
    code+='case '+read+':return ychtml::browser((void*)f.raw(0)).zoom();case '+write+':return ychtml::browser((void*)f.raw(0)).zoom(int(f.raw(1)));\n'
  }
  if(id==='commobj')code+=`case 20003:return f.object<ycfast::Store>(0).legacyBuffer(int(f.raw(1)));
  case 20004:{
    ycfast::Buffer data;
    if(args[0].tag==3){data=ycfast::encode(wide((void*)f.raw(0)).c_str());data.push_back(0);}
    else data=ycfast::binary(bytes(f.raw(0)));
    return ycfast::Store::writeLegacy(int(f.raw(1)),data);
  }
  case 20001:case 20002:{
    bool binary=op==20002;
    ycfast::Buffer data;
    auto add=[&](int type,Word raw){
      auto put=[&](auto v){data+=binary?ycfast::binary(v):ycfast::text(v);};
      switch(type){
      case 1:put(int(raw));break;
      case 2:if(binary)put(int(!!raw));else put(bool(raw));break;
      case 3:data+=ycfast::encode(wide((void*)raw).c_str());if(binary)data.push_back(0);break;
      case 4:data+=ycfast::binary(bytes(raw));break;
      case 6:put(f.number<long long>(raw));break;
      case 7:put(f.number<double>(raw));break;
      case 9:put((unsigned char)raw);break;
      case 10:put(short(raw));break;
      case 11:put(float(f.number<double>(raw)));break;
      default:throw "unsupported buffer argument";
      }
    };
    for(int i=1;i<args[0].reserved;i++){
      int type=args[i].tag;
      if(type>0)add(type,f.raw(i));
      else{
        auto a=(Array*)f.raw(i);
        bool scalar=type==-1||type==-2||type==-9||type==-10;
        for(int j=0;j<a->size;j++)add(-type,scalar?Word(((int*)a->data)[j]):((Word*)a->data)[j]);
      }
    }
    return f.object<ycfast::Store>(0).append(data);
  }\n`
  if(id==='sqlite3'||id==='sqlitedb'){
    code+=`case 20003:{
      using namespace ycsql_${id};
      auto a=(Array*)f.raw(2);
      if(!a||a->size<1||a->size>32767)return 0;
      std::vector<Field> fields;
      for(int i=0;i<a->size;i++){
        auto b=((Box**)a->data)[i];
        if(!b||b->destroy!=drop<Field>)return 0;
        fields.push_back(*(Field*)b->pointer);
      }
      return f.object<Database>(0).createFields(wide((void*)f.raw(1)),fields);
    }\n`
  }
  if(id==='iext'){
    code+=`case 20014:{
      struct Drag {
        HWND form;Word handler;int from=-1,over=-1;
        bool scroll;int edge,step,delay;
        DWORD since=0;
        int notify(int stage,int index){
          return ((int(*)(HWND,int,int))handler)(form,stage,index);
        }
        static int hit(HWND h,LPARAM l){
          TVHITTESTINFO test{};test.pt={short(LOWORD(l)),short(HIWORD(l))};
          TreeView_HitTest(h,&test);
          auto& c=ycext::control(h,1);
          if(test.hItem)for(int i=0;i<c.size();i++)if(c.items[i].handle==test.hItem)return i;
          return -1;
        }
        static void move(HWND h,int from,int to){
          auto& c=ycext::control(h,1);
          if(!c.valid(from)||!c.valid(to)||from==to)return;
          c.sync();
          int last=from+1;
          while(c.valid(last)&&c.items[last].indent>c.items[from].indent)++last;
          if(to>=from&&to<last)return;
          int delta=c.items[to].indent+1-c.items[from].indent;
          std::vector<int> order,remap(c.size());
          for(int i=0;i<c.size();i++){
            if(i>=from&&i<last)continue;
            order.push_back(i);
            if(i==to)for(int j=from;j<last;j++)order.push_back(j);
          }
          for(int i=0;i<c.size();i++)remap[order[i]]=i;
          auto old=c.items;
          for(int i=0;i<c.size();i++){
            int prev=order[i];auto& item=c.items[i];item=old[prev];
            if(prev==from)item.parent=to;
            if(prev==to)item.expanded=true;
            if(prev>=from&&prev<last)item.indent+=delta;
            if(item.parent>=0)item.parent=remap[item.parent];
          }
          c.refresh();
        }
        static LRESULT CALLBACK proc(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR ref){
          auto self=(Drag*)ref;
          if(m==WM_NCDESTROY){
            RemoveWindowSubclass(h,proc,id);delete self;
          }else if(m==WM_LBUTTONDOWN){
            int i=hit(h,l);
            if(i>=0){
              self->from=i;self->over=-1;SetCapture(h);return 0;
            }
          }else if(m==WM_CAPTURECHANGED){
            self->from=-1;TreeView_SelectDropTarget(h,nullptr);
          }else if(m==WM_MOUSEMOVE&&self->from>=0&&(w&MK_LBUTTON)){
            if(self->over==-1){
              int stop=self->notify(0,self->from);
              if(!IsWindow(h))return 0;
              if(stop){ReleaseCapture();return 0;}
              self->over=-2;
            }
            RECT r{};GetClientRect(h,&r);int y=short(HIWORD(l));
            if(self->scroll&&(y<self->edge||y>r.bottom-self->edge))
              for(int n=0;n<self->step;n++)SendMessageW(h,WM_VSCROLL,y<self->edge?SB_LINEUP:SB_LINEDOWN,0);
            int i=hit(h,l);auto& c=ycext::control(h,1);
            if(i>=0&&i!=self->over){
              self->over=i;self->since=GetTickCount();
              TreeView_SelectDropTarget(h,(HTREEITEM)c.items[i].handle);
              self->notify(1,i);
            }else if(i>=0&&GetTickCount()-self->since>=DWORD(self->delay))
              TreeView_Expand(h,(HTREEITEM)c.items[i].handle,TVE_EXPAND);
            return 0;
          }else if(m==WM_LBUTTONUP&&self->from>=0){
            int i=hit(h,l),from=self->from;
            bool moved=self->over!=-1;ReleaseCapture();
            if(!moved){
              auto& c=ycext::control(h,1);
              if(c.valid(i))TreeView_SelectItem(h,(HTREEITEM)c.items[i].handle);
            }else if(i>=0){
              int stop=self->notify(3,i);
              if(!stop&&IsWindow(h))move(h,from,i);
              if(IsWindow(h))self->notify(2,i);
            }
            return 0;
          }
          return DefSubclassProc(h,m,w,l);
        }
      };
      auto tree=(HWND)f.raw(0);DWORD_PTR existing=0;
      if(GetWindowSubclass(tree,Drag::proc,20014,&existing))return 1;
      auto drag=new Drag{(HWND)f.raw(1),f.raw(2)};
      drag->scroll=!!f.raw(6);drag->edge=int(f.raw(7));drag->step=std::clamp(int(f.raw(8)),1,100);drag->delay=int(f.raw(9));
      if(SetWindowSubclass(tree,Drag::proc,20014,(DWORD_PTR)drag))return 1;
      delete drag;return 0;}
    case 20011:case 20012:{
      HWND tree=(HWND)f.raw(0);
      auto& c=ycext::control(tree,1);
      // A legacy integer cannot hold HTREEITEM on x64. Keep it in the tree.
      if(op==20012){
        int token=int(f.raw(2));
        if(token<0||token>c.size())return 0;
        return SendMessageW(tree,TVM_SELECTITEM,f.raw(1),token?LPARAM(c.items[token-1].handle):0);
      }
      TVHITTESTINFO info{};
      info.pt={*(int*)f.raw(1),*(int*)f.raw(2)};
      TreeView_HitTest(tree,&info);
      int token=0;
      if(info.hItem)for(int i=0;i<c.size();i++)if(c.items[i].handle==info.hItem){token=i+1;break;}
      f.out(3,int(info.flags));f.out(4,token);return token;
    }
    case 20202:{
      auto& list=ycext::control((HWND)f.raw(0),4);
      list.form=(void*)f.raw(1);
      list.listEvents={f.raw(2),f.raw(3),f.raw(4),f.raw(5),f.raw(6),f.raw(7),f.raw(8)};
      return 0;
    }
    case 20010:case 20013:case 20201:{
      bool isTree=op!=20013;
      HWND tree=(HWND)f.raw(0);
      auto& control=ycext::control(tree,isTree?1:4);
      control.form=(void*)f.raw(1);control.beginEdit=f.raw(2);control.endEdit=f.raw(3);
      if(op==20201)control.selectionChanged=f.raw(6);
      if(isTree){control.beforeExpand=f.raw(4);control.beforeCollapse=f.raw(5);}
      if(control.beginEdit||control.endEdit){
        if(isTree)SetWindowLongPtrW(tree,GWL_STYLE,GetWindowLongPtrW(tree,GWL_STYLE)|TVS_EDITLABELS);
        else control.listOption(ycext::ListOption::Editable,true,1);
      }
      SendMessageW(tree,CCM_SETUNICODEFORMAT,TRUE,0);
      return SetWindowSubclass(GetParent(tree),[](HWND parent,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR) CALLBACK ->LRESULT{
        if(msg==WM_NOTIFY&&l){
          auto header=(NMHDR*)l;
          if(header->hwndFrom==(HWND)id&&header->code==TVN_SELCHANGEDW){
            auto p=(ycext::Control*)GetPropW((HWND)id,L"ycIDE.iext");
            if(p&&!p->refreshing&&p->selectionChanged)
              reinterpret_cast<void(*)(void*,int)>(p->selectionChanged)(p->form,int(((NMTREEVIEWW*)l)->action));
          }
          if(header->hwndFrom==(HWND)id&&header->code==TVN_ITEMEXPANDINGW){
            auto p=(ycext::Control*)GetPropW((HWND)id,L"ycIDE.iext");
            if(!p||p->refreshing)return FALSE;
            auto info=(NMTREEVIEWW*)l;
            auto cb=info->action==TVE_EXPAND?p->beforeExpand:p->beforeCollapse;
            if(cb)for(int i=0;i<p->size();i++)if(p->items[i].handle==info->itemNew.hItem)
              return !reinterpret_cast<int(*)(void*,int)>(cb)(p->form,i);
          }
          if(header->hwndFrom==(HWND)id&&(header->code==LVN_BEGINLABELEDITW||header->code==LVN_ENDLABELEDITW)){
            auto& c=ycext::control((HWND)id,4);
            auto& item=((NMLVDISPINFOW*)l)->item;
            bool start=header->code==LVN_BEGINLABELEDITW;
            if(!start&&!item.pszText)return FALSE;
            int i=item.iItem;
            auto cb=start?c.beginEdit:c.endEdit;
            Text label=item.pszText?item.pszText:L"";
            bool allow=!cb||reinterpret_cast<int(*)(void*,int)>(cb)(c.form,i);
            if(!start&&allow&&IsWindow((HWND)id)){
              auto& updated=ycext::control((HWND)id,4);
              if(updated.valid(i))updated.items[i].label=label;
            }
            return start?!allow:allow;
          }
          if(header->hwndFrom==(HWND)id&&(header->code==TVN_BEGINLABELEDITW||header->code==TVN_ENDLABELEDITW)){
            auto& c=ycext::control(header->hwndFrom,1);
            auto& item=((NMTVDISPINFOW*)l)->item;
            bool start=header->code==TVN_BEGINLABELEDITW;
            if(!start&&!item.pszText)return FALSE;
            int index=0;
            while(index<c.size()&&c.items[index].handle!=item.hItem)++index;
            if(index==c.size())return start;
            auto cb=start?c.beginEdit:c.endEdit;
            auto handle=item.hItem;
            Text label=item.pszText?item.pszText:L"";
            bool allow=!cb||reinterpret_cast<int(*)(void*,int)>(cb)(c.form,index);
            if(!start&&allow&&IsWindow((HWND)id)){
              auto& updated=ycext::control((HWND)id,1);
              if(index<updated.size()&&updated.items[index].handle==handle)updated.items[index].label=label;
            }
            return start?!allow:allow;
          }
        }
        return DefSubclassProc(parent,msg,w,l);
      },UINT_PTR(tree),0);
    }\n`
    const treeRead=++op,treeWrite=++op
    properties.push({owner:'树型框',name:'项目',type:'字节集',read:treeRead,write:treeWrite})
    code+=`case ${treeRead}:case ${treeWrite}:{
      auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),1):f.object<ycext::Control>(0);
      Bytes data;
      if(op==${treeRead}){
        for(auto& item:c.items){
          int len=WideCharToMultiByte(936,0,item.label.c_str(),-1,nullptr,0,nullptr,nullptr);
          auto pos=data.size();data.resize(pos+len+20);
          WideCharToMultiByte(936,0,item.label.c_str(),-1,(char*)data.data()+pos,len,nullptr,nullptr);
          int fields[]={item.image,item.active,item.value,int(item.bold)|(item.expanded?2:0),item.parent};
          memcpy(data.data()+pos+len,fields,20);
        }
        return f.bin(data);
      }
      data=bytes(f.raw(1));std::vector<ycext::Item> items;
      for(size_t i=0;i<data.size();){
        auto end=std::find(data.begin()+i,data.end(),0)-data.begin();
        if(end+21>data.size())return 0;
        ycext::Item item;int fields[5];memcpy(fields,data.data()+end+1,20);
        if(fields[4]<-1||fields[4]>=int(items.size()))return 0;
        auto label=(char*)data.data()+i;
        item.label.resize(MultiByteToWideChar(936,0,label,int(end-i),nullptr,0));
        MultiByteToWideChar(936,0,label,int(end-i),item.label.data(),int(item.label.size()));
        item.image=fields[0];item.active=fields[1];item.value=fields[2];item.bold=fields[3]&1;
        item.expanded=fields[3]&2;item.parent=fields[4];item.indent=item.parent<0?0:items[item.parent].indent+1;items.push_back(item);i=end+21;
      }
      c.clear();c.items=std::move(items);c.refresh();return 0;
    }\n`
    properties.push({owner:'状态条',name:'项目',type:'字节集',read:20801,write:0})
    code+=`case 20801:{
      auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),2):f.object<ycext::Control>(0);
      Bytes data;
      auto add=[&](int v){auto p=data.size();data.resize(p+4);memcpy(data.data()+p,&v,4);};
      add(int(c.items.size()));
      for(auto& item:c.items){
        add(item.width);add(item.type);add(item.value);
        for(auto s:{&item.label,&item.tip}){
          add(int(s->size()));auto p=(const unsigned char*)s->data();
          data.insert(data.end(),p,p+2*s->size());
        }
      }
      return f.bin(data);}
    `
    const buttonRead=++op,buttonWrite=++op
    properties.push({owner:'工具条',name:'工具条按钮',type:'字节集',read:buttonRead,write:buttonWrite})
    code+=`case ${buttonRead}:case ${buttonWrite}:{
      auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),3):f.object<ycext::Control>(0);
      static constexpr BYTE styles[]={BTNS_BUTTON,BTNS_CHECK,BTNS_CHECKGROUP,BTNS_DROPDOWN,BTNS_SEP};
      auto state=[](BYTE v){return (v&3)|((v&4)?0:4)|(v&8)|(v&16);};
      if(op==${buttonRead}){
        Bytes data(4);
        int count=c.size();memcpy(data.data(),&count,4);
        auto add=[&](const Text& s){
          int n=WideCharToMultiByte(936,0,s.c_str(),-1,nullptr,0,nullptr,nullptr);
          auto pos=data.size();data.resize(pos+n);
          WideCharToMultiByte(936,0,s.c_str(),-1,(char*)data.data()+pos,n,nullptr,nullptr);
        };
        for(const auto& item:c.items){
          auto pos=data.size();data.resize(pos+6);memcpy(data.data()+pos,&item.image,4);
          data[pos+4]=state(item.state);data[pos+5]=styles[std::clamp(item.type,0,4)];
          add(item.label);add(item.tip);
        }
        return f.bin(data);
      }
      auto data=bytes(f.raw(1));
      if(data.empty()){c.clear();return 0;}
      if(data.size()<4)return 0;
      unsigned count;memcpy(&count,data.data(),4);
      if(count>(data.size()-4)/8)return 0;
      size_t pos=4;
      auto read=[&](Text& out){
        size_t start=pos;while(pos<data.size()&&data[pos])++pos;
        if(pos==data.size())return false;
        int n=int(pos++-start);if(!n)return true;
        auto ptr=(char*)data.data()+start;
        out.resize(MultiByteToWideChar(936,0,ptr,n,nullptr,0));
        return MultiByteToWideChar(936,0,ptr,n,out.data(),int(out.size()))>0;
      };
      std::vector<ycext::Item> items;
      for(unsigned i=0;i<count;i++){
        if(pos+6>data.size())return 0;
        ycext::Item item;
        memcpy(&item.image,data.data()+pos,4);item.state=state(data[pos+4]);
        auto style=data[pos+5]&15;pos+=6;
        auto found=std::find(styles,styles+5,style);
        if(found==styles+5||!read(item.label)||!read(item.tip))return 0;
        item.type=int(found-styles);items.push_back(std::move(item));
      }
      if(pos!=data.size())return 0;
      c.items=std::move(items);c.refresh();return 0;
    }\n`
    code+=`case 20005:{
      LVBKIMAGEW image{};
      image.ulFlags=UINT(f.raw(2));
      image.hbm=(HBITMAP)INT_PTR(int(f.raw(3)));
      auto path=wide((void*)f.raw(4));
      image.pszImage=path.data();image.cchImageMax=UINT(path.size()+1);
      image.xOffsetPercent=int(f.raw(6));image.yOffsetPercent=int(f.raw(7));
      return SendMessageW((HWND)f.raw(0),LVM_SETBKIMAGEW,WPARAM(f.raw(1)),(LPARAM)&image);
    }\n`
    methods.push({owner:'超级列表框',name:'发送信息',op:20004,params:Array.from({length:3},()=>['整数型',0,0,0]),ret:'整数型',array:false,table:false})
    code+=`case 20004:{
      HWND h=(HWND)f.raw(0);
      return SendMessageW(h,UINT(f.raw(1)),WPARAM(INT_PTR(int(f.raw(2)))),LPARAM(int(f.raw(3))));
    }\n`
    for(const [name,field] of [['文本颜色','TextColor'],['背景颜色','BkColor'],['文本背景色','TextBkColor']]){
      const read=++op,write=++op
      properties.push({owner:'超级列表框',name,type:'整数型',read,write})
      code+=`case ${read}:case ${write}:{
        auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),4):f.object<ycext::Control>(0);
        HWND h=(HWND)c.window;
        if(op==${read})return ListView_Get${field}(h);
        ListView_Set${field}(h,int(f.raw(1)));InvalidateRect(h,nullptr,TRUE);return 0;
      }\n`
    }
    for(const [owner,kind] of [['树型框',1],['工具条',3],['超级列表框',4]]){
      const read=++op,write=++op
      properties.push({owner,name:'图片组',type:'字节集',read,write})
      code+=`case ${read}:case ${write}:{
        auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),${kind}):f.object<ycext::Control>(0);
        if(op==${read})return f.bin(c.imageBytes);
        c.setImages(0,bytes(f.raw(1)));return 0;
      }\n`
    }
    for(const [owner,kind] of [['树型框',1],['超级列表框',4]]){
      const read=++op,write=++op
      properties.push({owner,name:'现行选中项',type:'整数型',read,write})
      code+=`case ${read}:case ${write}:{
        auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),${kind}):f.object<ycext::Control>(0);
        HWND h=(HWND)c.window;
        if(op==${read}){
          auto tree=h && ${kind}==1?TreeView_GetSelection(h):nullptr;
          for(int i=0;i<c.size();i++)if(h && ${kind}==1?tree && c.items[i].handle==tree:c.items[i].selected)return i;
          return -1;
        }
        // 多选时“现行选中项”只读，使用选择表项/取消表项选择修改各行。
        if(h && ${kind}==4 && !(GetWindowLongW(h,GWL_STYLE)&LVS_SINGLESEL))return 0;
        int n=int(f.raw(1));
        for(int i=0;i<c.size();i++)c.items[i].selected=i==n;
        if(h && ${kind}==1)TreeView_SelectItem(h,c.valid(n)?(HTREEITEM)c.items[n].handle:nullptr);
        else if(h){ListView_SetItemState(h,-1,0,LVIS_SELECTED);if(c.valid(n))ListView_SetItemState(h,n,LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);}
        return 0;
      }\n`
    }
  }
  if(id==='shell')code+=`case 20005:case 20006:case 20007:{
    auto files=(Array*)f.raw(1);
    if(!files||files->size<=0)return 0;
    std::string dest;
    if(op!=20005){
      auto dir=(const char*)f.raw(0);
      if(!dir||ycbridge::size(dir)<=0||memchr(dir,0,ycbridge::size(dir)))return 0;
      dest.assign(dir,ycbridge::size(dir));
    }
    for(int i=0;i<files->size;i++){
      auto data=((const char**)files->data)[i];
      if(!data||ycbridge::size(data)<=0||memchr(data,0,ycbridge::size(data)))return 0;
      std::string path(data,ycbridge::size(data));
      int ok=op==20005?shell_DeleteIntoRecycleBin(int(f.raw(0)),path.c_str()):
        op==20006?shell_ShellCopyFile(dest.c_str(),path.c_str()):shell_ShellMoveFile(dest.c_str(),path.c_str());
      if(!ok)return 0;
    }
    return 1;
  }\n`
  if(id==='opengl')code+='case 20004:{GLuint texture=0;glGenTextures(1,&texture);memcpy((void*)f.raw(0),&texture,sizeof(texture));return 0;}\n'
  if(id==='btdownload'){
    code+=`case 20141:case 20142:case 20143:{
      auto& logs=f.object<ycbt::Request>(0).logs;
      auto api=*hooks;auto form=(HWND)f.raw(1);auto cb=f.raw(2);
      using Six=Word(*)(HWND,Word,Word,Word,Word,Word,Word);
      if(op==20141){
        logs.server={};
        if(cb)logs.server=[=](int id,const Text& host,int port)mutable{
          if(!IsWindow(form))return;
          SYSTEMTIME now;GetLocalTime(&now);double date=0;SystemTimeToVariantTime(&now,&date);
          Frame in{nullptr,&api};reinterpret_cast<Six>(cb)(form,id,1,in.text(host),port,0,in.numeric(date));
        };
      }else if(op==20142){
        logs.peer={};
        if(cb)logs.peer=[=](int id,int event,int index,int rate,const Text& host)mutable{
          if(!IsWindow(form))return;
          Frame in{nullptr,&api};reinterpret_cast<Word(*)(HWND,Word,Word,Word,Word,Word)>(cb)(form,id,event,index,rate,in.text(host));
        };
      }else{
        logs.stop={};
        if(cb)logs.stop=[=](int id,int reason)mutable{
          if(!IsWindow(form))return;
          Frame in{nullptr,&api};reinterpret_cast<Six>(cb)(form,id,5,reason,0,in.text(L""),in.text(L""));
        };
      }
      return 0;}
    case 20010:case 20011:case 20012:{
      const auto& entries=f.object<ycbt::Info>(0).entries;
      if(op==20010)return entries.size();
      int i=int(f.raw(1));
      if(i<=0||size_t(i)>entries.size())throw "torrent file index out of range";
      const auto& item=entries[i-1];
      return op==20011?f.text(item.first):f.numeric(item.second);}\n`
  }
  if(id==='edb'){
    properties.push({owner:'记录集',name:'标记',type:'文本型',read:20006,write:20007})
    code+=`case 20005:{
      auto& a=f.object<ycdb::Records>(0);auto& b=f.object<ycdb::Records>(1);
      return (&a==&b||(a.rows&&a.rows==b.rows))!=bool(f.raw(2));}
    case 20006:return f.text(f.object<ycdb::Records>(0).tag);
    case 20007:f.object<ycdb::Records>(0).tag=wide((void*)f.raw(1));return 0;\n`
    code+='case 20004:return (f.object<ycdb::Connection>(0).db==f.object<ycdb::Connection>(1).db)!=bool(f.raw(2));\n'
    for(const [name,type,get] of [
      ['是否已连接','逻辑型','o.get(L"State")>0 && (o.get(L"State")&1)'],
      ['最后错误','文本型','f.text(o.lastError())'],
      ['引擎版本','文本型','f.text(o.property(L"Version"))'],
      ['对象提供者','文本型','f.text(o.property(L"Provider"))'],
      ['字段数量','整数型','o.fieldCount()'],
      ['首记录前','逻辑型','o.status(L"BOF",1)!=0'],
      ['尾记录后','逻辑型','o.status(L"EOF",1)!=0'],
      ['是否已打开','逻辑型','o.status(L"State",0)&1'],
      ['当前位置','整数型','o.status(L"AbsolutePosition",-1)-1'],
      ['记录数量','整数型','o.count()']
    ]){
      const rows=['字段数量','记录数量','当前位置','是否已打开','首记录前','尾记录后'].includes(name)
      properties.push({owner:rows?'记录集':'数据库连接',name,type,read:++op,write:0})
      code+='case '+op+':{auto& o=f.object<ycdb::'+(rows?'Records':'Connection')+'>(0);return '+get+';}\n'
    }
  }
  if(id==='eoalib'){
    for(const [name,key] of [['水平标尺','YcHorizontalRuler'],['垂直标尺','YcVerticalRuler']]){
      const read=++op,write=++op
      properties.push({owner:'办公组件',name,type:'逻辑型',read,write})
      code+='case '+read+':case '+write+':{auto h=(HWND)f.raw(0);auto key=L"'+key+'";if(op=='+read+')return !!GetPropW(h,key);if(f.raw(1))SetPropW(h,key,(HANDLE)1);else RemovePropW(h,key);InvalidateRect(h,nullptr,TRUE);return 0;}\n'
    }
    for(const owner of ['工作表接口','页面接口','对象接口','表格接口']){
      methods.push({owner,name:'是否为空',op:++op,params:[],ret:'逻辑型'})
      code+='case '+op+':return !f.object<ycoa::Document>(0).attached;\n'
    }
  }
  if(id==='iext5'){
    for(const [i,name] of ['背景颜色一','背景颜色二','背景颜色三','透明度','背景效果'].entries()){
      const read=++op,write=++op,key=i<3?'colors['+i+']':i===3?'transparency':'effect'
      properties.push({owner:'气球提示框',name,type:'整数型',read,write})
      code+='case '+read+':case '+write+':{auto& t=yctip::get((void*)f.raw(0));if(op=='+read+')return t.'+key+';t.'+key+'=int(f.raw(1));t.refresh();return 0;}\n'
    }
    const read=++op,write=++op
    properties.push({owner:'简单超文本框',name:'超文本',type:'字节集',read,write})
    code+=`case ${read}:{
      auto h=(HWND)f.raw(0);Text value(GetWindowTextLengthW(h)+1,0);
      value.resize(GetWindowTextW(h,value.data(),int(value.size())));
      return f.text(value);}
    case ${write}:{
      auto raw=bytes(f.raw(1));Text s;
      if(raw.size()){
        auto p=(char*)raw.data();int n=int(raw.size());
        int page=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,p,n,nullptr,0)?CP_UTF8:936;
        s.resize(MultiByteToWideChar(page,0,p,n,nullptr,0));MultiByteToWideChar(page,0,p,n,s.data(),int(s.size()));
      }
      SetWindowTextW((HWND)f.raw(0),s.c_str());return 0;}
    case 20015:{
      auto& t=yctip::get((void*)f.raw(0));auto form=(HWND)f.raw(1);auto api=*hooks;
      auto before=f.raw(2),hide=f.raw(3);
      if(before)t.before=[=](uintptr_t hwnd,int& x,int& y,Text& text)mutable{
        Frame input{nullptr,&api};Word s=input.text(text);
        bool result=reinterpret_cast<int(*)(HWND,int,int*,int*,Word*)>(before)(form,int(hwnd),&x,&y,&s)!=0;
        text=wide((void*)s);api.release((void*)s);return result;
      };
      if(hide)t.hide=[=](){reinterpret_cast<void(*)(HWND)>(hide)(form);};
      return 0;}
    `
  }
  if(id==='iext3'){
    const owner='高级选择夹', get='auto& p=args[0].tag==8?ycpages::get((void*)f.raw(0)):f.object<ycpages::Pages>(0);'
    code+='case 20012:{'+get+'p.form=(void*)f.raw(1);for(int i=0;i<5;i++)p.callbacks[i]=(void*)f.raw(i+2);return 0;}\n'
    properties.push({owner,name:'子夹数据',type:'字节集',read:0,write:++op})
    code+='case '+op+':{'+get+'auto data=bytes(f.raw(1));return p.loadTabs(data.data(),data.size());}\n'
    const colors=['正常标题颜色','点燃标题颜色','选中标题颜色','边框颜色','页面底色','正常表头底色','点燃表头底色','选中表头底色','正常渐变起始色','点燃渐变起始色','选中渐变起始色']
    const attributes={显示隐藏子夹:'showHidden',启用禁止子夹:'enableDisabled',表头方向:'direction',界面风格:'style',表头样式:'shape','字体.字体大小':'fontSize','字体.字体名称':'font',允许多行表头:'multi',隐藏表头:'hide',表头底色渐变:'gradient',指定渐变起始色:'customStart'}
    colors.forEach((key,i)=>attributes[key]='colors['+i+']')
    for(const [name,key] of Object.entries(attributes)){
      const read=++op,write=++op,type=key==='font'?'文本型':['showHidden','enableDisabled','multi','hide','gradient','customStart'].includes(key)?'逻辑型':'整数型'
      properties.push({owner,name,type,read,write})
      code+='case '+read+':case '+write+':{'+get+'if(op=='+read+')return '+(key==='font'?'f.text(p.font)':'p.'+key)+';p.'+key+'='+(key==='font'?'wide((void*)f.raw(1))':'int(f.raw(1))')+';p.refresh();return 0;}\n'
    }
    for(const [i,name] of ['页面区左边','页面区顶边','页面区宽度','页面区高度'].entries()){
      properties.push({owner,name,type:'整数型',read:++op,write:0})
      code+='case '+op+':{'+get+'int r[4];p.area(-1,r);return r['+i+'];}\n'
    }
    const read=++op,write=++op
    function menuProperty(name,type,expr,set){
      const read=++op,write=++op
      properties.push({owner:'卷帘式菜单',name,type,read,write})
      code+='case '+read+':case '+write+':{'+get+'if(op=='+read+')return '+expr+';'+set+';p.refresh();return 0;}\n'
    }
    menuProperty('项目','字节集','f.bin(p.writeItems())','p.readItems(bytes(f.raw(1)))')
    for(const [i,name] of ['项目图标图片组','项目列表图片组'].entries())
      menuProperty(name,'字节集','f.bin(p.images['+i+'])','p.images['+i+']=bytes(f.raw(1))')
    for(const [i,name] of ['背景颜色','菜单底色','菜单下按色','菜单悬停色','菜单选中色','菜单文本色','菜单下按文本色','菜单悬停文本色','菜单选中文本色','项目文本色','项目悬停文本色','项目选中文本色','亮边框色','暗边框色'].entries())
      menuProperty(name,'整数型','p.menuColors['+i+']','p.menuColors['+i+']=int(f.raw(1))')
    for(const [i,prefix] of ['菜单字体.','项目字体.'].entries()){
      const base='p.fonts['+i+'].'
      for(const [name,key] of Object.entries({加粗:'bold',倾斜:'italic',删除线:'strike',下划线:'underline',字体大小:'size'}))
        menuProperty(prefix+name,key==='size'?'整数型':'逻辑型',base+key,base+key+'=int(f.raw(1))')
      menuProperty(prefix+'字体名称','文本型','f.text('+base+'name)',base+'name=wide((void*)f.raw(1))')
    }
    for(const [name,key] of Object.entries({菜单高度:'height',菜单滚动速度:'speed',平面:'flat',排列方式:'layout',XP风格:'style'}))
      menuProperty(name,key==='flat'?'逻辑型':'整数型','p.'+key,'p.'+key+'=int(f.raw(1))')
    properties.push({owner:'卷帘式菜单',name:'现行选中项目',type:'整数型',read,write})
    code+=`case ${read}:case ${write}:{
      auto& p=args[0].tag==8?ycpages::get((void*)f.raw(0)):f.object<ycpages::Pages>(0);
      if(op==${read})return p.selectedRow;
      int i=int(f.raw(1));p.selectedRow=i>=0&&i<p.count(-1)?i:-1;p.refresh();return 0;
    }\n`
  }
  if(id==='jedi'){
    for(const [key,property] of ['高亮背景颜色','高亮字体颜色','字体预览','只列出Ansi字体','只列出全真字体','只列出定宽字体','只列出非OEM字体','只列出OEM字体'].entries()){
      const read=++op,write=++op
      properties.push({owner:'字体选择框',name:property,type:key<2?'整数型':'逻辑型',read,write})
      code+=`case ${read}:case ${write}:return ycjedi::fontOption((void*)f.raw(0),${key},op==${write},op==${write}?int(f.raw(1)):0);\n`
    }
    const name=++op,setName=++op,index=++op,setIndex=++op
    properties.push({owner:'字体选择框',name:'被选字体名称',type:'文本型',read:name,write:setName},
      {owner:'字体选择框',name:'被选字体索引',type:'整数型',read:index,write:setIndex})
    code+=`case ${name}:case ${setName}:case ${index}:case ${setIndex}:{
      HWND h=(HWND)f.raw(0);
      ycjedi::fontOption(h,0,false,0);
      if(op==${index})return SendMessageW(h,CB_GETCURSEL,0,0);
      if(op==${name}){
        Text s(GetWindowTextLengthW(h)+1,0);s.resize(GetWindowTextW(h,s.data(),int(s.size())));return f.text(s);
      }
      int i=op==${setIndex}?int(f.raw(1)):int(SendMessageW(h,CB_FINDSTRINGEXACT,-1,(LPARAM)wide((void*)f.raw(1)).c_str()));
      SendMessageW(h,CB_SETCURSEL,i,0);return 0;
    }\n`
  }
  if(id==='cncalendar'){
    const current='auto& c=args[0].tag==8?yclunar::control((void*)f.raw(0)):f.object<yclunar::Control>(0); HWND h=(HWND)c.hwnd;'
    for(const owner of ['农历日期框','农历月历'])for(const [name,type,get,set] of [
      ['公历日期','日期时间型','return f.numeric(c.date);','c.set(f.number<double>(f.raw(1)));'],
      ...Object.entries({农历年份:'%Y',农历月份:'%M',农历日份:'%D',属相:'%S'}).map(([k,v])=>[k,'文本型','return f.text(yclunar::format(c.date,L"'+v+'"));']),
      ['农历年','整数型','return l.year;'],['农历月','整数型','return l.month;'],['农历日','整数型','return l.day;'],
      ['格式化文本','文本型','return f.text(c.formatMask);','c.formatMask=wide((void*)f.raw(1));'],
      ['日期文本','文本型','return f.text(yclunar::format(c.date,c.formatMask.c_str()));'],
      ['是否闰月','逻辑型','return l.leap;','auto l=yclunar::lunar(c.date);auto d=yclunar::solar(l.year,l.month,l.day,!!f.raw(1));if(d>=-10000)c.set(d);'],['星期','整数型','return st.wDayOfWeek?st.wDayOfWeek:7;'],
      ['农历本月天数','整数型','return yclunar::days(l.year,l.month,l.leap);'],
      ['农历本年天数','整数型','return yclunar::yearDays(l.year);'],
      ['节气','文本型','const wchar_t* names=L"立春雨水惊蛰春分清明谷雨立夏小满芒种夏至小暑大暑立秋处暑白露秋分寒露霜降立冬小雪大雪冬至小寒大寒";for(int i=1;i<=24;i++)if(int(yclunar::term(st.wYear,i))==int(c.date))return f.text(Text(names+2*(i-1),2));return f.text(Text{});'],
      ['主视图','整数型','return SendMessageW(h,0x1016,0,0);','SendMessageW(h,0x1020,0,f.raw(1));'],
      ['是否显示表头','逻辑型','return c.header;','c.showHeader(!!f.raw(1));']
    ]){
      if(owner==='农历日期框' && ['主视图','是否显示表头'].includes(name))continue
      const read=++op,write=set?++op:0
      properties.push({owner,name,type,read,write})
      if(owner==='农历日期框'&&name==='日期文本')properties.push({owner,name:'显示文本',type,read,write})
      code+='case '+read+':{'+current+'SYSTEMTIME st{};if(h && SendMessageW(h,0x1001,0,(LPARAM)&st)=='+(owner==='农历日期框'?0:1)+')SystemTimeToVariantTime(&st,&c.date);VariantTimeToSystemTime(c.date,&st);auto l=yclunar::lunar(c.date);'+get+'}\n'
      if(set)code+='case '+write+':{'+current+set+'return 0;}\n'
    }
  }
  if(id==='pop3')code+=`case 20003:{
    auto notify=reinterpret_cast<void(*)(int,int,int)>(f.raw(0));
    if(!notify)return ycpop::setCallback({});
    return ycpop::setCallback([notify](int kind,int n,int size){notify(kind,n,size);return true;});
  }\n`
  if(id==='pop3')code+='case 20002:{ycpop::Integers values;bool ok=ycpop::sizes(int(f.raw(0)),values,int(f.raw(2)));if(ok)f.array(1,values);return ok;}\n'
  if(id==='twain'){
    const scanner='auto& o=f.object<ycvideo::Scanner>(0);'
    properties.push({owner:'数码设备',name:'错误信息',type:'文本型',read:++op,write:0})
    code+='case '+op+':{'+scanner+'return f.text(o.lastError);}\n'
    code+=`case 20016:{
      auto& o=f.object<ycvideo::Scanner>(0);auto cb=f.raw(3);auto form=(HWND)f.raw(2);
      return o.acquire(!!f.raw(1),[&](const Bytes& data,int w,int h){
        reinterpret_cast<void(*)(HWND,Word,int,int)>(cb)(form,f.bin(data),w,h);
      });}
    `
    for(const [name,member] of Object.entries({像素类型:'pixel',横向分辨率:'dx',纵向分辨率:'dy',图像左边:'left',图像顶边:'top',图像右边:'right',图像底边:'bottom',当前来源:'source-1',来源总数:'count()',来源名称:'name()'})){
      const real=name.startsWith('图像'),read=++op,write=member.endsWith('()')?0:++op
      const type=real?'双精度小数型':name==='来源名称'?'文本型':'整数型'
      properties.push({owner:'数码设备',name,type,read,write})
      code+='case '+read+':{'+scanner+'return f.pack(o.'+member+');}\n'
      if(write)code+='case '+write+':{'+scanner+(member==='source-1'?'o.select(false,int(f.raw(1))+1)':'o.'+member+'='+(real?'f.number<double>(f.raw(1))':'int(f.raw(1))'))+';return 0;}\n'
    }
    for(const [name,type,body] of [
      ['来源总数','整数型','return ycvideo::Video::sources();'],
      ['当前来源','整数型','return o.source;'],
      ['来源名称','文本型','Text s;ycvideo::Video::sources(o.source,&s);return f.text(s);'],
      ['错误信息','文本型','return f.text(o.lastError);']
    ]){
      const read=++op,write=name==='当前来源'?++op:0
      properties.push({owner:'视频设备',name,type,read,write})
      code+='case '+read+':{auto& o=f.object<ycvideo::Video>(0);'+body+'}\n'
      if(write)code+='case '+write+':f.object<ycvideo::Video>(0).selectSource(int(f.raw(1)));return 0;\n'
    }
  }
  if(id==='vclbase'){
    const state='auto h=(HWND)f.raw(0);auto& s=ycvclnative::State::get(h);'
    function member(owner,name,type,get,set){
      const read=++op,write=++op
      properties.push({owner,name,type,read,write})
      code+='case '+read+':{'+state+'return '+get+';}case '+write+':{'+state+set+'InvalidateRect(h,nullptr,TRUE);return 0;}\n'
    }
    member('掩码编辑框','掩码','文本型','f.text(s.mask)','s.mask=wide((void*)f.raw(1));')
    member('位图按钮','类型','整数型','s.kind',`s.kind=int(f.raw(1));
      static const wchar_t* titles[]={L"",L"确认",L"取消",L"帮助",L"是",L"否",L"关闭",L"中止",L"重试",L"忽略",L"全部"};
      if(s.kind>0&&s.kind<11)SetWindowTextW(h,titles[s.kind]);`)
    for(const owner of ['位图按钮','GIF动画按钮']){
      member(owner,'图片位置','整数型','s.align','s.align=int(f.raw(1));')
      for(const [i,name] of (owner==='位图按钮'?['图片']:['图片1','图片2']).entries())
        member(owner,name,'字节集','f.bin(s.pictures['+i+'].data)','s.load('+i+',bytes(f.raw(1)));')
    }
    properties.push({owner:'单一实例',name:'实例已存在',type:'逻辑型',read:++op,write:0})
    code+='case '+op+':{struct Instance{HANDLE h;bool exists;Instance(){wchar_t path[32768]{};GetModuleFileNameW(nullptr,path,32768);Text key(path);for(auto& c:key)if(c==92)c=95;h=CreateMutexW(nullptr,FALSE,key.c_str());exists=h&&GetLastError()==ERROR_ALREADY_EXISTS;}~Instance(){if(h)CloseHandle(h);}};static Instance instance;return instance.exists;}\n'
    for(const [name,type,body] of [['向下查找','逻辑型','o.findFlag(FR_DOWN)'],['区分大小写','逻辑型','o.findFlag(FR_MATCHCASE)'],['寻找文本','文本型','f.text(o.findText())']]){
      properties.push({owner:'寻找文本对话框',name,type,read:++op,write:0})
      code+='case '+op+':{auto& o=f.object<ycvcl::Control>(0);return '+body+';}\n'
    }
  }
  if(['egrid','htmlview','vclbase','iext3','codestyleedit'].includes(id)){
    const editorProps=id==='codestyleedit'?json(base+'.window-units.json').windowUnits[0].properties:[]
    for(const {unit:owner,member:name,get,set} of protocol.controlMemberBindings??[]){
      if(!get || properties.some(p=>p.owner===owner&&p.name===name))continue
      const type=id==='codestyleedit'?editorProps.find(p=>p.name===name).typeName:get.startsWith('YC_TEXT(')?'文本型':['静默','离线浏览','是否可编辑'].includes(name)||id==='egrid'&&["允许选择块","显示打印对话框","显示打印按钮","打印缩放至页宽","允许调整行高","允许调整列宽","响应表头被单击","选择整行"].includes(name)?'逻辑型':'整数型'
      const read=++op,write=set?++op:0
      const bind=s=>s.replaceAll('{h}',id==='codestyleedit'?'(HWND)f.raw(0)':'f.raw(0)').replaceAll('ycvcl::get({n})','f.object<ycvcl::Control>(0)')
        .replaceAll('{vtext}','wide((void*)f.raw(1)).c_str()').replaceAll('{v}','int(f.raw(1))').replace('YC_TEXT(','f.text(')
      properties.push({owner,name,type,read,write})
      code+='case '+read+':return '+bind(get)+';\n'
      if(set)code+='case '+write+':'+bind(set)+';return 0;\n'
    }
  }
  if(id==='iext2'){
    for(const [key,name] of ['播放','当前帧','全部帧数','仅播放一次'].entries()){
      const read=++op,write=key===2?undefined:++op
      properties.push({owner:'高级影像框',name,type:key===3?'逻辑型':'整数型',read,write})
      code+=`case ${read}:return ycmedia::videoControl((void*)f.raw(0),${key},false,0);\n`
      if(write)code+=`case ${write}:return ycmedia::videoControl((void*)f.raw(0),${key},true,int(f.raw(1)));\n`
    }
    const file=++op,setFile=++op,tip=++op,setTip=++op
    properties.push({owner:'高级影像框',name:'影像文件名',type:'文本型',read:file,write:setFile},
      {owner:'超级按钮',name:'提示文本',type:'文本型',read:tip,write:setTip})
    code+=`case ${file}:return f.text(ycmedia::videoFile((void*)f.raw(0),nullptr));
      case ${setFile}:ycmedia::videoFile((void*)f.raw(0),wide((void*)f.raw(1)).c_str());return 0;
      case ${tip}:return f.text(ycmedia::getTip((void*)f.raw(0)));
      case ${setTip}:ycmedia::setTip((void*)f.raw(0),wide((void*)f.raw(1)).c_str());return 0;\n`
    const scene='auto& s=args[0].tag==8?ycmedia::scene((void*)f.raw(0)):f.object<ycmedia::Scene>(0);'
    for(const [name,type,get,set] of [
      ['图片','字节集','f.bin(s.base.frames.empty()?Bytes{}:s.base.frames.front().bytes)','s.objects[0]=s.base;s.picture(0,bytes(f.raw(1)),-1,0,false);s.base=s.objects[0];'],
      ['旋转跟随','逻辑型','s.base.follow','s.base.follow=!!f.raw(1);'],
      ['角度','整数型','s.base.angle','s.base.angle=int(f.raw(1))%360;'],
      ['碰撞声音','字节集','f.bin(s.base.bump)','s.base.bump=bytes(f.raw(1));if(s.objects.count(0))s.objects[0].bump=s.base.bump;'],
      ['字体.字体名称','文本型','f.text(s.base.fontName)','s.base.fontName=wide((void*)f.raw(1));s.measureBase();'],
      ['字体.字体大小','整数型','s.base.fontSize','s.base.fontSize=std::clamp(int(f.raw(1)),1,4096);s.measureBase();'],
      ...['加粗','倾斜','下划线','删除线'].map((key,i)=>['字体.'+key,'逻辑型','!!(s.base.fontStyle&'+(1<<i)+')','s.base.fontStyle=(s.base.fontStyle&~'+(1<<i)+')|(f.raw(1)?'+(1<<i)+':0);s.measureBase();']),
      ['文字','文本型','f.text(s.base.text)','s.base.text=wide((void*)f.raw(1));s.base.frames.clear();s.measureBase();'],
      ['缩放比','整数型','s.base.sx','s.base.sx=s.base.sy=int(f.raw(1));'],
      ['类型值','整数型','s.base.type','s.base.type=int(f.raw(1));'],
      ['文本颜色','整数型','s.base.color','s.base.color=int(f.raw(1));']
    ]){
      const read=++op,write=++op
      properties.push({owner:'动画物体',name,type,read,write})
      code+='case '+read+':{'+scene+'return '+get+';}case '+write+':{'+scene+set+'s.refresh();return 0;}\n'
    }
    const read=++op,write=++op
    const getBg=++op,setBg=++op
    properties.push({owner:'动画框',name:'背景图片',type:'字节集',read:getBg,write:setBg})
    code+='case '+getBg+':{'+scene+'return f.bin(s.backdrop);}case '+setBg+':{'+scene+'s.setBackdrop(bytes(f.raw(1)));return 0;}\n'
    const getBrush=++op,setBrush=++op
    properties.push({owner:'动画框',name:'刷子颜色',type:'整数型',read:getBrush,write:setBrush})
    code+='case '+getBrush+':{'+scene+'return s.brushColor;}case '+setBrush+':{'+scene+'s.brushColor=int(f.raw(1));return 0;}\n'
    const startPos=++op,setStartPos=++op
    properties.push({owner:'超级编辑框',name:'起始选择位置',type:'整数型',read:startPos,write:setStartPos})
    code+=`case ${startPos}:{DWORD start=0;SendMessageW((HWND)f.raw(0),EM_GETSEL,(WPARAM)&start,0);return start;}
    case ${setStartPos}:SendMessageW((HWND)f.raw(0),EM_SETSEL,int(f.raw(1)),int(f.raw(1)));return 0;\n`
    const count=++op,setCount=++op
    properties.push({owner:'超级编辑框',name:'被选择字符数',type:'整数型',read:count,write:setCount})
    code+=`case ${count}:case ${setCount}:{
      HWND h=(HWND)f.raw(0);DWORD start=0,end=0;SendMessageW(h,EM_GETSEL,(WPARAM)&start,(LPARAM)&end);
      if(op==${count})return end-start;
      SendMessageW(h,EM_SETSEL,start,int(f.raw(1))<0?-1:LPARAM(start)+int(f.raw(1)));return 0;
    }\n`
    properties.push({owner:'超级编辑框',name:'被选择文本',type:'文本型',read,write})
    code+='case '+read+':{auto h=(HWND)f.raw(0);DWORD a=0,b=0;SendMessageW(h,EM_GETSEL,(WPARAM)&a,(LPARAM)&b);Text t(GetWindowTextLengthW(h)+1,0);t.resize(GetWindowTextW(h,t.data(),int(t.size())));return f.text(t.substr(std::min<size_t>(a,t.size()),b-a));}case '+write+':SendMessageW((HWND)f.raw(0),EM_REPLACESEL,TRUE,(LPARAM)wide((void*)f.raw(1)).c_str());return 0;\n'
  }
  if(id==='downlib')code+=`
    case 20041:case 20042:{
      auto& c=f.object<ycdown::Config>(0);
      HWND form=(HWND)f.raw(1);auto cb=f.raw(2);
      const bool gui=f.has(3)?f.raw(3)!=0:true;
      // x86 always passes a hidden HWND. x64 console procedures omit it.
      auto dispatch=[=](Word a,Word b,Word c,Word d,Word e){
        if(sizeof(void*)==8&&!gui)
          return reinterpret_cast<Word(*)(Word,Word,Word,Word,Word)>(cb)(a,b,c,d,e);
        return reinterpret_cast<Word(*)(HWND,Word,Word,Word,Word,Word)>(cb)(form,a,b,c,d,e);
      };
      if(op==20041){
        c.log={};auto api=*hooks;
        if(cb)c.log=[=](int tid,const Text& time,const Text& message,int kind,int id)mutable{
          if(gui&&!IsWindow(form))return;
          Frame input{nullptr,&api};
          dispatch(tid,input.text(time),input.text(message),kind,id);
        };
      }else{
        c.notify={};
        if(cb)c.notify=[=](int event,int tid,int a,int b,int id){
          if(!gui||IsWindow(form))dispatch(event,tid,a,b,id);
        };
      }
      return 0;}
  `
  if(id==='phonecortrol'){
    const read=++op,write=++op
    properties.push({owner:'电话控制',name:'线路号',type:'整数型',read,write})
    code+='case '+read+':return f.object<ycphone::Phone>(0).line();case '+write+':f.object<ycphone::Phone>(0).choose(int(f.raw(1)));return 0;\n'
  }
  // Preserve the original IP/ICMP field IDs and Get* IDs 40..45.
  const laterFields=[]
  function addFields(t){
    for(const m of t.members||[]){
      const type=scalar[m.type]
      if(!type||m.isArray||m.type==='子程序指针')continue
      const target='f.object<'+t.nativeType+'>(0).'+m.name
      const read=++op, write=++op
      properties.push({owner:t.name,name:m.name,type:m.type,read,write})
      const numeric=type==='float'||type==='double'||type==='long long'
      const kind=type==='long long'?'long long':'double'
      const get=numeric?'f.numeric(static_cast<'+kind+'>('+target+'))':'f.pack('+target+')'
      const set=numeric?'f.number<'+kind+'>(f.raw(1))':type==='Text'?'wide((void*)f.raw(1))':type==='Bytes'?'bytes(f.raw(1))':'int(f.raw(1))'
      code+='case '+read+':return '+get+';case '+write+':'+target+'='+set+';return 0;\n'
    }
  }
  for(const t of data.filter(t=>fields[id]?.includes(t.name))){
    if(id==='erawsock' && !['IP报头','ICMP报头'].includes(t.name)) laterFields.push(t)
    else addFields(t)
  }
  if(id==='iext6'||id==='ycui'){
    for(const [name,type,index] of id==='iext6'?[['最大位置','整数型',6],['位置','整数型',7]]:[['圆角半径','整数型',1],['主色模式','逻辑型',2]]){
      const read=++op, write=++op
      properties.push({owner:units[0].name,name,type,read,write})
      const get=id==='iext6'?'ycbar::get((void*)f.raw(0)).get('+index+')':'SendMessageW((HWND)f.raw(0),WM_APP+2,'+index+',0)'
      const set=id==='iext6'?'ycbar::get((void*)f.raw(0)).set('+index+',int(f.raw(1)))':'SendMessageW((HWND)f.raw(0),WM_APP+1,'+index+',f.raw(1))'
      code+='case '+read+':return '+get+';case '+write+':'+set+';return 0;\n'
    }
  }
  if(id==='echartbar'||id==='figures')for(const unit of units)types[unit.name]='HWND'
  if(id==='figures'){
    for(const {messageIndex:index,name,typeName,access} of protocol.windowUnits[0].properties){
      if(!index||!access?.set)continue
      const read=++op,write=++op
      properties.push({owner:'图形窗口',name,type:typeName==='颜色'?'整数型':typeName,read,write})
      code+='case '+read+':return ycfig::get((HWND)f.raw(0),'+index+');case '+write+':ycfig::set((HWND)f.raw(0),'+index+',int(f.raw(1)));return 0;\n'
    }
    properties.push({owner:'图形窗口',name:'图形个数',type:'整数型',read:++op,write:0})
    code+='case '+op+':return ycfig::get((HWND)f.raw(0),3);\n'
    methods.push({owner:'图形窗口',name:'取操作接口',params:[['整数型',0,0,0]],variadic:true,ret:'图形操作接口',op:++op})
    code+='case '+op+':{ycfig::Indices ids;for(int i=1;i<args[0].reserved;++i)ids.push_back(int(f.raw(i)));return f.box(ycfig::select((HWND)f.raw(0),ids));}\n'
    methods.push({owner:'图形窗口',name:'$all',params:[],ret:'图形操作接口',op:++op})
    code+='case '+op+':{auto h=(HWND)f.raw(0);return f.box(ycfig::select(h,ycfig::indices(h,false)));}\n'
  }
  if(id==='echartbar'){
    methods.push({owner:'打印机',name:'$dc',params:[],ret:'长整数型',op:++op})
    code+='case '+op+':return f.numeric(f.object<ycchart::Printer>(0).handle());\n'
    methods.push({owner:'打印机',name:'开始打印',params:[],ret:'逻辑型',op:++op})
    code+='case '+op+':return f.object<ycchart::Printer>(0).begin();\n'
    methods.push({owner:'打印机',name:'结束打印',params:[],ret:'无返回值',op:++op})
    code+='case '+op+':f.object<ycchart::Printer>(0).end();return 0;\n'
  }
  if(id==='eexcel2000'){
    const office='f.object<yceexcel2000::Office>(0)'
    for(const [owner,name,type,get,set] of [
      ['Excel程序','是否已创建','逻辑型','!!'+office+'.object(2)'],
      ['Excel工作簿','表格序号','整数型',office+'.sheetIndex()',office+'.selectSheet(int(f.raw(1)))'],
      ...['首单元格','尾单元格'].map((name,i)=>['Excel工作簿',name,'文本型','f.text('+office+'.cellAddress('+i+'))',office+'.cellAddress('+i+',wide((void*)f.raw(1)))']),
      ['Excel工作簿','内容','文本型','f.text('+office+'.content())',office+'.content(wide((void*)f.raw(1)))']
    ]){
      const read=++op,write=set?++op:0
      properties.push({owner,name,type,read,write})
      code+='case '+read+':return '+get+';\n'
      if(write)code+='case '+write+':'+set+';return 0;\n'
    }
  }
  if(id==='echartbar')for(const {name:owner} of units){
    const picture=++op
    properties.push({owner,name:'背景图片',type:'字节集',read:picture,write:++op})
    code+='case '+picture+':return f.bin(ycchart::background((HWND)f.raw(0)));case '+op+':ycchart::setBackground((HWND)f.raw(0),bytes(f.raw(1)));return 0;\n'
    for(const [prefix,id] of [['标题字体',9],['图例字体',18],['标注字体',13]]){
      if(id===13&&owner==='饼形图控件')continue
      for(const attr of ['字体名称','字体大小','加粗','倾斜','删除线','下划线','角度']){
        const type=attr==='字体名称'?'文本型':['字体大小','角度'].includes(attr)?'整数型':'逻辑型'
        const read=++op,write=++op,source='ycchart::font((HWND)f.raw(0),'+id+')'
        properties.push({owner,name:prefix+'.'+attr,type,read,write})
        const get=source+'.'+attr
        code+='case '+read+':return '+(type==='文本型'?'f.text('+get+')':get)+';\n'
        code+='case '+write+':{auto font='+source+';font.'+attr+'='+(type==='文本型'?'wide((void*)f.raw(1))':'int(f.raw(1))')+';ycchart::setFont((HWND)f.raw(0),'+id+',font);return 0;}\n'
      }
    }
    for(const {messageIndex:index,name,typeName,access} of protocol.windowUnits.find(u=>u.name===owner).properties){
      if(!access || !index || !/ycchart::(number|value|text)\(/.test(access.get))continue
      const type=typeName==='颜色'?'整数型':typeName
      const read=++op,write=++op,h='(HWND)f.raw(0)',args=h+','+index
      properties.push({owner,name,type,read,write})
      const get=index===27?'f.numeric(ycchart::value('+h+'))':type==='文本型'?'f.pack(ycchart::text('+args+'))':'ycchart::number('+args+')'
      const set=type==='文本型'?'ycchart::setText('+args+',wide((void*)f.raw(1)).c_str())':'ycchart::setNumber('+args+','+(index===27?'f.number<double>(f.raw(1))':'int(f.raw(1))')+')'
      code+='case '+read+':return '+get+';case '+write+':'+set+';return 0;\n'
    }
  }
  for(const c of commands){
    if(id==='script')continue
    const owner=c.ownerTypeName||'', name=c.displayName
    let call=owner ? protocol.controlMethodBindings?.find(x=>x.unit===owner&&x.member===name)?.call :
      protocol.commandBindings?.find(x=>x.command===name)?.nativeCall
    if(id==='figures'&&name==='取操作接口')continue
    if(id==='figures'){
      call=call?.replaceAll('ycfig::textOut','ycfig::out')
      if(call?.includes('.SetFont('))call='(f.has(1)?{h}.SetFont({0},{1|ycfig::skip}):{h}.SetFont(nullptr,{1|ycfig::skip}))'
    }
    if(id==='deelxregex'&&name==='创建W')call=call.replace('{2|false}','true')
    if(id==='ecalc'){
      // The optional second parameter of 实矩阵逆 is reserved by the source protocol.
      call=call?.replace(/krnln_UBound\(\(void\*\)&\{(\d+)\},2\)/g,(_,j)=>{
        const k=Number(j)+1+(c.returnType.endsWith('数组')?2:0)
        return '(args['+k+'].tag<0?-args['+k+'].tag:squareWidth({'+j+'}))'
      })
    }
    const symbol=c.commandId.split('.')[1]
    if(legacy[id])call=legacy[id][symbol]
    const event=id==='ecompress'?({FolderToZip:'压缩进度',BinToZip:'压缩进度',ZipToFolder:'解压缩进度'})[symbol]:
      id==='espeechengine'?({SetUpSR:'识别到语音',Speek:'反馈事件'})[symbol]:undefined
    if(symbol==='SetUpSR'&&event)call='self.start({0},{1})'
    if(event)call=call.slice(0,-1)+',notify)'
    if(id==='wnet'&&['GetSharedRes','GetServerName'].includes(symbol)){
      const params=c.params.map(p=>[p.type==='资源类型'?'整数型':p.type,Number(!!p.optional),0,Number(!!p.isArray)])
      methods.push({owner,name,params,op:++op,ret:c.returnType,array:false,table:false})
      code+='case '+op+':{std::vector<Text> names;'
      if(symbol==='GetSharedRes')code+='std::vector<int> types;ycwnet::getSharedRes(int(f.raw(1)),nullptr,nullptr,&names,&types);f.array(2,names);if(f.has(3))f.array(3,types);'
      else code+='Text all;ycwnet::getServerName(&all);for(size_t i=0;i<all.size();){auto end=all.find(L"\\n",i);names.push_back(all.substr(i,end-i));if(end==Text::npos)break;i=end+1;}f.array(1,names);'
      code+='return names.size();}\n'
      continue
    }
    if(id==='internet'&&symbol==='RasDial'){
      methods.push({owner,name,op:++op,params:c.params.map(p=>[p.type,Number(!!p.optional),0,0]),ret:c.returnType,array:false,table:false})
      code+='case '+op+':return internet_RasDial((const char*)f.raw(0),(const char*)f.raw(1),(const char*)f.raw(2),!!f.raw(3),(const char*)f.raw(4));\n'
      continue
    }
    if(id==='internet'&&symbol==='ListFtpDir'){
      const params=c.params.map(p=>[p.type,Number(!!p.optional),Number(!!p.isVariable),Number(!!p.isArray)])
      methods.push({owner,name,params,op:++op,ret:c.returnType,array:false,table:false})
      code+='case '+op+':return directoryEntries(f);\n'
      continue
    }
    if(id==='egrid'&&symbol==='PrintTo'){
      c.params[0].type='长整数型'
      call='([&](){auto dc=(HDC)(intptr_t){0};if(dc)ycgrid::get({widget}).draw(dc,GetDeviceCaps(dc,HORZRES),GetDeviceCaps(dc,VERTRES),true);})()'
    }
    if(id==='extmenu'){
      if(c.params[0])c.params[0].type='长整数型'
      if(symbol==='GetChildrenMenu')c.returnType='整数型数组'
      if(symbol==='SetBandPic')c.returnType='整数型'
    }
    if(id==='shellex'&&symbol==='CallPtr')continue // frontend resolves named subroutines directly
    if(id==='shellex'&&symbol==='GetAddr')c.params[0].type='文本型'
    if(id==='shellex'&&['AddTooltip','SetTooltipText','SetTooltipIcon'].includes(symbol))c.params[1].type='文本型'
    if(id==='ethread'&&['CreateThread','CreateThreadEx','ThreadPool_AddTask'].includes(symbol)){
      c.params[0].type='子程序指针'
      c.params[symbol==='CreateThreadEx'?3:1].type='整数型'
    }
    const format=id==='eapi'&&call?.includes('format({args})')
    const replace=id==='isapi'&&symbol==='TemplateReplace'
    const java=id==='javalib'&&call?.includes('ycjava::Args()')
    const cookie=id==='isapi'&&symbol==='SetCookie'
    if(cookie)call='([&](){if((args[0].reserved-7)%2)return false;Text s;for(int i=7;i<args[0].reserved;i+=2){if(i>7)s+=wchar_t(f.has(6)?a5:38);s+=self.encode(wide((void*)f.raw(i)).c_str(),43)+L"="+self.encode(wide((void*)f.raw(i+1)).c_str(),43);}return self.setCookie(a0,s,a1,a2,a3,a4);}())'
    if(format)call='yceapi::formatList({0},items)'
    if(replace)call='([&](){if((args[0].reserved-2)%2||self.before.empty()||self.after.empty())return false;for(int i=2;i<args[0].reserved;i+=2){auto k=self.before+wide((void*)f.raw(i))+self.after;auto at=a0.find(k);if(at!=a0.npos)a0.replace(at,k.size(),wide((void*)f.raw(i+1)));}return true;})()'
    if(java)call=call.replace(/\{\d+\|ycjava::Args\(\)\}/,'items')
    if(id==='dp1' && ['RSACheck','RSAEncrypt'].includes(symbol)){
      const params=c.params.map((_,i)=>i?'wide((void*)f.raw('+i+')).c_str()':'a0')
      call='yc_core::call('+(1000+c.commandIndex)+',{'+params.join(',')+'}).'+(symbol==='RSACheck'?'integer()':'text()')
    }
    if(cLibraries.has(id) && !['ListFtpDir','RasDial','RSACheck','RSAEncrypt'].includes(symbol)){
      const args=c.params.map((p,j)=>{
        if(p.type==='文本型')return '(const char*)f.raw('+j+')'
        if(p.type==='字节集')return '&a'+j
        const value=Number(p.defaultValue)
        return '{'+j+(p.optional?'|'+(Number.isFinite(value)?value:0):'')+'}'
      })
      call=id+'_'+symbol+'('+args.join(',')+')'
      if(c.returnType==='文本型')call='fromUtf8('+call+')'
      if(c.returnType==='字节集')call='takeBytes('+call+')'
    }
    if(id==='eoalib'&&c.returnType==='字体')call='ycoa::fontById('+call+')'
    if(id==='eoalib')c.params.forEach((p,i)=>{if(p.type==='字体')call=call.replace('{'+i+'}','ycoa::fontId({'+i+'})')})
    if(enums.has(c.returnType))c.returnType='整数型'
    if(id==='egrid'&&name==='取数据')c.returnType='文本型'
    if(id==='btdownload')call=call?.replace('ycbt::callback({6|nullptr})','progress')
    const array=c.returnType.endsWith('数组'), ret=c.returnType.replace(/数组$/,'')
    const table=call?.includes('yc_table_from_text')||false
    let prepare='', finish='', valid=!!call&&(!owner||!!types[owner])&&(scalar[ret]||types[ret]||ret==='无返回值')
    if(!valid){unsupported.push(name);continue}
    if(id==='btdownload'&&name==='重新检查完整性')prepare+=`
      ycbt::Callback progress;
      if(args[0].reserved>=8&&f.raw(6)){
        auto cb=f.raw(6);auto form=(HWND)f.raw(7);auto api=*hooks;
        progress=[=](int n)mutable{
          if(!IsWindow(form))return;
          Frame in{nullptr,&api};
          reinterpret_cast<Word(*)(HWND,Word,Word,Word,Word,Word,Word)>(cb)(form,0,4,n,0,in.text(L""),in.text(L""));
        };
      }`
    call=call.replaceAll('{phoneEvents}','{}').replaceAll(/\{pictureEvent:[^}]*\}/g,'{}').replaceAll('YC_DATE(','double(')
    if(id==='ogrelib'&&call.includes('yc3::loadMesh'))call='yc3::loadMesh({0},{1},{2},f.has(3)?&a3:nullptr,f.has(4)?&a4:nullptr,f.has(5)?&a5:nullptr,{6})'
    if(id==='ogrelib'&&call.includes('yc3::constants')&&c.params[1]?.isArray)c.params[1].isVariable=false
    if(id==='downlib'&&call.includes('.list(')){
      // Keep UTF-16 names separate from the legacy vector of integer slots.
      call='self.list({0|L""},&a1,&a2,&a3,&a4,[](const ycdown::Names& names){ycdown::Array out;for(auto& n:names)out.push_back((long long)new Text(n));return out;})'
    }
    if(id==='exmlrpc'||id==='edb')call=call.replaceAll('}.s','}').replaceAll('}.v','}')
    if(id==='egrid')call=call.replace('<YC_TEXT>','<Text>')
    if(id==='egrid'&&name==='置打印表头')call='('+call+',true)'
    if(id==='pop3'||id==='downlib')call=call.replace(/,\s*yc_ary_from_text\)/,', [](const auto& a){return a;})')
    if(id==='iext2')call=call.replace('ycmedia::source({0|nullptr})','(f.has(1)?ycmedia::source({0}):nullptr)')
    if(call.includes('{args}')){unsupported.push(name);continue}
    const h=(array?2:0)
    if(owner)call=call.replaceAll('{h}','self').replaceAll('{receiver}','self').replaceAll('{widget}','self')
    if(owner){
      const widget=call.match(/(\w+::\w+)\(self(,\d+)?\)/)
      const get=controls.has(id)&&widget?'args['+h+'].tag==8?'+widget[1]+'((void*)f.raw('+h+')'+(widget[2]||'')+'):':''
      if(types[owner]==='HWND')prepare+='HWND self=(HWND)f.raw('+h+');\n'
      else prepare+='auto& self='+get+'f.object<'+types[owner]+'>('+h+');\n'
    }
    if(event){
      const k=c.params.length+1
      prepare+='auto form=(HWND)f.raw('+k+');auto handler=f.raw('+(k+1)+');'
      if(id==='ecompress')prepare+='yczip::Progress notify;if(handler)notify=[=](int n){return reinterpret_cast<int(*)(HWND,int)>(handler)(form,n)!=0;};'
      else if(symbol==='SetUpSR')prepare+='auto api=*hooks;ycspeech::Recognized notify;if(handler)notify=[=](const wchar_t* text)mutable{Frame input{nullptr,&api};reinterpret_cast<void(*)(HWND,Word)>(handler)(form,input.text(text));};'
      else prepare+='ycspeech::Feedback notify;if(handler)notify=[=](int n){reinterpret_cast<int(*)(HWND,int,int)>(handler)(form,n,0);};'
    }
    if(format)prepare+='std::vector<yceapi::Argument> items;for(int i=1;i<args[0].reserved;i++){auto p=f.raw(i);switch(args[i].tag){case 3:items.emplace_back(wide((void*)p));break;case 6:items.emplace_back(f.number<long long>(p));break;case 7:items.emplace_back(f.number<double>(p));break;default:items.emplace_back(int(p));}}\n'
    if(java)prepare+='ycjava::Args items;for(int i='+c.params.length+';i<args[0].reserved;i++)if(f.has(i))items.push_back(f.jvalue<ycjava::Value>(i));\n'
    const params=c.params.map((p,j)=>{
      const k=h+Number(!!owner)+j, n='a'+j, raw='f.raw('+k+')'
      const t=enums.has(p.type)?'整数型':p.type, T=scalar[t]||types[t]
      let expr=n
      if((java||format||replace)&&j===c.params.length-1)return [replace?'文本型':'通用型',Number(!!p.optional),0,0]
      if((id==='iext5'||id==='iext3')&&t==='通用型'){
        call=call.replace('{'+j+'}','f.raw('+k+')')
        return ['窗口句柄',0,0,0]
      }
      if(id==='downlib'&&t==='子程序指针'){
        call=call.replace('{'+j+'|0}','0')
        return [t,1,0,0]
      }
      if(t==='子程序指针'&&id==='opengl'){
        call=call.replace('{'+j+'}','reinterpret_cast<void(*)()>('+raw+')')
        return [t,0,0,0]
      }
      if(t==='子程序指针'&&id==='pop3'){
        call='ycpop::setCallback(reinterpret_cast<bool(*)(int,int,int)>(f.raw(0)))'
        return [t,0,0,0]
      }
      if(t==='子程序指针'&&id==='esslayer'){
        const signature=name==='启动'?'':'int'
        call=call.replace('{'+j+'}','reinterpret_cast<void(*)('+signature+')>('+raw+')')
        return [t,0,0,0]
      }
      if(t==='子程序指针'&&id==='exmlrpc'){
        call=call.replace('{'+j+'|nullptr}','{'+j+'}').replace('{'+j+'}','reinterpret_cast<void(*)(int)>('+raw+')')
        return [t,Number(!!p.optional),0,0]
      }
      if(t==='子程序指针'&&id==='ethread')return [t,0,0,0]
      if(id==='ogrelib'&&symbol==='D3DXLoadMeshFromX'&&j===5){
        prepare+='yc3::Array a5;\n'
        finish+='if(v){std::vector<Text> files;for(auto p:a5){std::unique_ptr<wchar_t,decltype(&free)> s((wchar_t*)p,free);files.emplace_back(s?s.get():L"");}auto dst=(Array*)f.raw(5);if(dst&&dst->capacity<0){if(dst->size<0||files.size()>size_t(dst->size))return false;auto values=(Word*)dst->data;for(int i=0;i<dst->size;i++){auto next=i<files.size()?f.text(files[i]):0;f.hooks->release((void*)values[i]);values[i]=next;}}else f.array(5,files);}\n'
      }else if(id==='ogrelib'&&symbol==='D3DXSaveMeshToX'&&j===6){
        prepare+='auto paths=readValues<Text>(f,6);yc3::Array a6;for(auto& s:paths)a6.push_back((long long)s.c_str());\n'
      }else if(id==='downlib'&&symbol==='FtpGetDirList'&&p.isArray){
        prepare+='ycdown::Array '+n+';\n'
        if(j===1)finish+='if(v>=0){std::vector<Text> names;for(auto x:a1){std::unique_ptr<Text> p((Text*)x);names.push_back(std::move(*p));}f.array(2,names);}\n'
        else finish+='if(v>=0)'+(j===2?'f.array(':'writeDoubles(f,')+k+','+n+');\n'
      }else if(p.isArray&&!p.isVariable&&['mysql','espeechengine','edirectx','ogrelib'].includes(id)&&(types[t]||T==='Text')){
        prepare+='auto '+n+'=readValues<'+T+'>(f,'+k+');\n'
      }else if(p.isArray&&!p.isVariable&&['ecalc','bmpoperate','opengl','iext2','edirectx','ogrelib'].includes(id)&&['int','double','float'].includes(T)){
        prepare+='auto '+n+'=readSlots(f,'+k+','+(T!=='int')+');\n'
        if(id==='ecalc'&&!array)finish+='writeDoubles(f,'+k+','+n+');\n'
      }else if(p.isArray){
        if(!p.isVariable||!T) valid=false
        prepare+='std::vector<'+(T==='int'?'long long':T)+'> '+n+';\n'
        finish+='f.array('+k+','+n+');\n'
      }else if(types[t]){
        expr='f.object<'+T+'>('+k+')'
        if(id==='iext2'&&t==='动画物体')expr='(args['+k+'].tag==8?ycmedia::scene((void*)'+raw+'):'+expr+')'
        if(!p.optional){
          prepare+='auto& '+n+'='+expr+';\n'
          expr=n
        }
      }else if(t==='通用型'){
        if(id==='ogrelib'&&symbol==='SetTexture'){
          call='([&](){if(args[2].tag==1)return yc3::texture(self,a0,int(f.raw(2)));auto b=(Box*)f.raw(2);if(size(b)!=-1)return false;'+
            ['纹理','基础纹理','立体纹理','立方体纹理'].map(key=>'if(b->destroy==drop<'+types[key]+'>)return yc3::texture(self,a0,f.object<'+types[key]+'>(2));').join('')+'return false;}())'
        }else if(id==='eapi'&&symbol==='AddFont'){
          call='(args[0].tag==4?yceapi::installFont(bytes(f.raw(0))):yceapi::installFont(wide((void*)f.raw(0)).c_str()))'
        }else if(id==='eapi'&&symbol==='RemoveFont'){
          call='(args[0].tag==3?yceapi::uninstallFont(wide((void*)f.raw(0)).c_str()):yceapi::uninstallFont(int(f.raw(0))))'
        }else if(id==='eapi'&&symbol==='DeleteButtonFromIE'){
          call='(args['+k+'].tag==3?yceapi::deleteButtonFromIE(wide((void*)'+raw+').c_str()):false)'
        }else if(id==='eapi'&&symbol==='GetShortCutTarget'){
          prepare+='int key=0;Text label;\n'
          call=call.replace('yceapi::out({6|nullptr})','(args[6].tag==3?yceapi::HotKey(&label):yceapi::HotKey(&key))')
          finish+='if(args[6].tag==3)f.out(6,label);else f.out(6,key);\n'
        }else if(id==='iext2'&&call.includes('yc_value_to_text')){
          prepare+='Text '+n+';if(f.has('+k+'))switch(args['+k+'].tag){case 3:'+n+'=wide((void*)'+raw+');break;case 2:'+n+'='+raw+'?L"真":L"假";break;case 6:'+n+'=std::to_wstring(f.number<long long>('+raw+'));break;case 7:'+n+'=std::to_wstring(f.number<double>('+raw+'));break;default:'+n+'=std::to_wstring(int('+raw+'));}\n'
          call=call.replace(/yc_value_to_text\(\{\d+(?:\|[^}]*)?\}\)/,n+'.c_str()')
        }else if(id==='eapi'&&call.includes('yceapi::image(')){
          call=call.replace('yceapi::image({0})','(args[0].tag==4?yceapi::image(bytes(f.raw(0))):yceapi::image(wide((void*)f.raw(0)).c_str()))')
        }else if(id==='esslayer'){
          call=call.replace('yctls::binary({'+j+'})','(args['+k+'].tag==4?bytes('+raw+'):yctls::binary(wide((void*)'+raw+').c_str()))')
        }else if(id==='evectoraframe'||(id==='mysql'&&name!=='到MYSQL文本'&&!p.isVariable)){
          const key=id==='mysql'?'ycmy::Key':'ycvector::Key'
          expr='(args['+k+'].tag==3?'+key+'(wide((void*)'+raw+').c_str()):'+key+'(int('+raw+')))'
        }else if(id==='mysql'&&name==='读字段值'&&p.isVariable){
          const branches=['int','bool','Text','Bytes',null,'long long','double'].map((type,index)=>type?
            'case '+(index+1)+':{'+type+' tmp{};bool ok='+call.replace('{'+j+'}','tmp')+';if(ok)f.'+(index>=5?'wideOut':'out')+'('+k+',tmp);return ok;}':'')
          call='([&](){switch(args['+k+'].tag){'+branches.join('')+'default:return false;}}())'
        }else if(id==='ecalc'&&name==='导入数字'){
          call='(args[1].tag==3?self.number(wide((void*)f.raw(1)).c_str()):args[1].tag==7?self.number(f.number<double>(f.raw(1))):args[1].tag==6?self.number(f.number<long long>(f.raw(1))):self.number(int(f.raw(1))))'
        }else if(id==='figures'&&name==='置填充图片'){
          call='(args[2].tag==4?self.SetFillPic(f.has(1)?a0:ycfig::skip,bytes(f.raw(2))):self.SetFillPic(f.has(1)?a0:ycfig::skip,f.has(2)?wide((void*)f.raw(2)).c_str():nullptr))'
        }else if(id==='exmlrpc'){
          call=call.replace('ycrpc::Destination({'+j+'})','(args['+k+'].tag==3?ycrpc::Destination(wide((void*)'+raw+').c_str()):ycrpc::Destination(int('+raw+')))')
        }else if(id==='javalib'){
          if(p.isVariable){
            const original=call
            const branches=['int','bool','Text',null,null,'long long','double'].map((type,index)=>type?
              'case '+(index+1)+':{'+type+' tmp{};bool ok='+original.replace('{'+j+'}','tmp')+';if(ok) f.'+(index>=5?'wideOut':'out')+'('+k+',tmp);return ok;}':'')
            call='([&](){switch(args['+k+'].tag){'+branches.join('')+'default:return false;}}())'
          }else expr='f.jvalue<ycjava::Value>('+k+')'
        }else if(id==='exmlparser'){
          call='(args['+k+'].tag==4?self.load(bytes('+raw+')):self.load(wide((void*)'+raw+').c_str()))'
        }else if(id==='sqlite3'||id==='sqlitedb'){
          if(p.isVariable){
            const original=call
            const branches=['int','bool','Text','Bytes'].map((type,index)=>
              'case '+(index+1)+':{'+type+' tmp{};bool ok='+original.replace('{'+j+'}','tmp')+';if(ok) f.out('+k+',tmp);return ok;}')
            call='([&](){switch(args['+k+'].tag){'+branches.join('')+'default:return false;}}())'
          }else expr='f.any<ycsql_'+id+'::Value>('+k+')'
        }else if(id==='sock'){
          call=call.replace('ycsock::binary({'+j+'})','(args['+k+'].tag==4?bytes('+raw+'):ycsock::binary(wide((void*)'+raw+').c_str()))')
        }else if(id==='edatastructure'&&p.isVariable){
          call='([&](){if(args['+k+'].tag!=1)return false;int tmp=0;bool ok='+call.replace('{'+j+'}','tmp')+';if(ok)f.out('+k+',tmp);return ok;}())'
        }else if(id==='edatastructure'){
          call=call.replace('ycds::value({'+j+'})','(args['+k+'].tag==3?ycds::value(wide((void*)'+raw+')):args['+k+'].tag==4?ycds::value(bytes('+raw+')):args['+k+'].tag==2?ycds::value(bool('+raw+')):ycds::value(int('+raw+')))')
        }else if(id==='egrid'){
          const rawCall=call
          call='(args['+k+'].tag==3?'+rawCall.replace('{'+j+'}','wide((void*)'+raw+').c_str()')+':args['+k+'].tag==4?'+rawCall.replace('{'+j+'}','bytes('+raw+')')+':'+rawCall.replace('{'+j+'}','int('+raw+')')+')'
        }else if(id==='mysql'&&name==='到MYSQL文本'){
          call='(args['+k+'].tag==3?ycmy::literal(wide((void*)'+raw+').c_str(),{1|12}):args['+k+'].tag==7?ycmy::literal(f.number<double>('+raw+'),{1|12}):ycmy::literal(int('+raw+'),{1|12}))'
        }else if(id==='edb'){
          expr='(args['+k+'].tag==3?ycdb::Field(wide((void*)'+raw+').c_str()):ycdb::Field(int('+raw+')))'
        }else if(id==='commobj'){
          call=call.replace(new RegExp('ycfast::binary\\(\\{'+j+'(?:\\|[^}]*)?\\}\\)','g'),
            '(args['+k+'].tag==4?ycfast::binary(bytes('+raw+')):ycfast::binary(wide((void*)'+raw+').c_str()))')
          expr='wide((void*)'+raw+').c_str()'
        }else if(id==='deelxregex'){
          if(call.includes('ycdeelx::group({0})')){
            const sub='self.GetSubMatchText'
            const selected='(args['+k+'].tag==1?'+sub+'(int('+raw+')):args['+k+'].tag==4?'+sub+'(ycdeelx::group(bytes('+raw+'))):'+sub+'(ycdeelx::group(wide((void*)'+raw+').c_str())))'
            call=call.replace('self.GetSubMatchText(ycdeelx::group({0}))',selected)
          }
          call=call.replace(new RegExp('ycdeelx::Input\\(\\{'+j+'(?:\\|[^}]*)?\\}\\)','g'),
            '(args['+k+'].tag==4?ycdeelx::Input(bytes('+raw+')):ycdeelx::Input(f.has('+k+')?wide((void*)'+raw+').c_str():nullptr))')
          expr='wide((void*)'+raw+').c_str()'
        }else if(id==='eexcel2000'){
          call=call.replace('yceexcel2000::arg({'+j+'})','f.any<yceexcel2000::Arg>('+k+')')
          expr='int('+raw+')'
        }else valid=false
      }else if(!T&&p.optional&&!call.includes('{'+j)) {
        return [t,1,0,0]
      }else if(!T) valid=false
      else {
        const big=['long long','double','float'].includes(T)
        const num=T==='long long'?'long long':'double'
        const value=p.isVariable?'('+raw+'?*reinterpret_cast<'+(big||T==='Text'||T==='Bytes'?'Word':'int')+'*>('+raw+'):0)':raw
        const input=big?'f.number<'+num+'>('+value+')':T==='Text'?'wide((void*)'+value+')':T==='Bytes'?'bytes('+value+')':T+'('+value+')'
        prepare+=T+' '+n+'='+input+';\n'
        if(p.isVariable&&big)finish+='f.wideOut('+k+',static_cast<'+num+'>('+n+'));\n'
        else if(p.isVariable)finish+='f.out('+k+','+n+');\n'
        else if(T==='Text')expr=n+'.c_str()'
      }
      if(id==='deelxregex'&&T==='Bytes')call=call.replaceAll('ycdeelx::Input({'+j+'|nullptr})','(f.has('+k+')?ycdeelx::Input('+n+'):ycdeelx::Input())')
      if(id==='javalib'&&call.includes('{'+j+'|ycjava::Args()}'))valid=false
      call=call.replace(new RegExp('\\{'+j+'(?:\\|([^}]*))?\\}','g'),(_,fallback)=>{
        if(fallback===undefined||fallback==='nullptr'&&p.isVariable)return expr
        return '(f.has('+k+')?'+expr+':'+fallback+')'
      })
      return [t,Number(!!p.optional),Number(!!p.isVariable),Number(!!p.isArray)]
    })
    if(!valid || /\{\d+[\}|]/.test(call)){unsupported.push(name);continue}
    if(id==='opengl' && /^gl(?:(?:Light|LightModel|Material|Fog|TexEnv)f|TexGend)\(/.test(call)){
      const last=params.length-1
      const api=call.split('(')[0]+'v'
      const precision=api.endsWith('dv')?'GLdouble':'GLfloat'
      const prefix=(api==='glTexEnvfv'?'GL_TEXTURE_ENV,':'')+params.slice(0,last).map((_,i)=>'int(f.raw('+i+'))').join(',')
      methods.push({owner,name:'$vector'+name,op:++op,params:[...params.slice(0,last),[params[last][0],0,0,1]],ret,array:false,table:false})
      code+='case '+op+':{auto a=(Array*)f.raw('+last+');'+precision+' v[4]{};'+
        'if(!a||a->size<1||a->size>4)throw "invalid GL vector";'+
        'for(int i=0;i<a->size;i++)v[i]='+precision+'(f.number<double>(((Word*)a->data)[i]));'+api+'('+prefix+',v);return 0;}\n'
    }
    methods.push({owner,name,event,aliases:id==='mysql'&&['MySQL取错误文本','MySQL开始事务','MySQL回滚事务'].includes(name)?[...(c.aliases??[]),name.slice(5)]:c.aliases,op:++op,params,ret,array,table,variadic:format||java||replace||cookie||undefined})
    if(id==='egrid'&&name==='取数据'){
      code+='case 11001:{\n'+prepare+'auto v='+call+';\n'+finish+'return v.flag;}\n'
      code+='case 11002:{\n'+prepare+'auto v='+call+';\n'+finish+'return f.bin(v.image);}\n'
    }
    code+='case '+op+':{\n'+prepare+(ret==='无返回值'?'':'auto v=')+call+';\n'+finish
    if(array&&id==='ecalc')code+='writeDoubles(f,0,v);return 0;'
    else if(array)code+='f.array(0,v);'+(table?'f.out(1,v.columns);':'')+'return 0;'
    else if(ret==='无返回值')code+='return 0;'
    else if(ret==='文本型')code+='return f.text(v);'
    else if(ret==='字节集')code+='return f.bin(v);'
    else if(ret==='长整数型')code+='return f.numeric(static_cast<long long>(v));'
    else if(['小数型','双精度小数型','日期时间型'].includes(ret))code+='return f.numeric(double(v));'
    else if(types[ret])code+='return f.box(std::move(v));'
    else code+='return Word(v);'
    code+='}\n'
  }
  laterFields.forEach(addFields)
  // 追加到已有命令之后，保留 v1 的构造器、方法和属性编号。
  if(id==='iext'){
    for(const [name,key,type='逻辑型'] of [
      ['类型','View','整数型'],['边框','Border','整数型'],['图标对齐方式','Alignment','整数型'],
      ['自动排列图标','Arrange'],['标题自动换行','Wrap'],['无表头','HideHeader'],['表头可单击','HeaderButtons'],
      ['整行选择','FullRow'],['显示表格线','Grid'],['表列可拖动','DragHeader'],['热点跟踪','Track'],
      ['手形指针','Hand'],['标注非热点','UnderlineCold'],['标注热点','UnderlineHot'],['允许编辑','Editable'],
      ['排序方式','Sort','整数型'],['是否有检查框','Checks'],['平面滚动条','FlatScroll'],
      ['单一选择','Single'],['始终显示选择项','AlwaysShow']
    ]){
      const read=++op,write=++op
      properties.push({owner:'超级列表框',name,type,read,write})
      code+=`case ${read}:case ${write}:{
        auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),4):f.object<ycext::Control>(0);
        return c.listOption(ycext::ListOption::${key},op==${write},op==${write}?int(f.raw(1)):0);
      }\n`
    }
    for(const [name,readData,writeData] of [
      ['表头图片组','c.headerBytes','c.setImages(1,bytes(f.raw(1)))'],
      ['状态图片组','c.stateBytes','c.setImages(2,bytes(f.raw(1)))'],
      ['报表列','c.listData(true)','c.loadListData(bytes(f.raw(1)),true)'],
      ['表项','c.listData(false)','c.loadListData(bytes(f.raw(1)),false)']
    ]){
      const read=++op,write=++op
      properties.push({owner:'超级列表框',name,type:'字节集',read,write})
      code+=`case ${read}:case ${write}:{
        auto& c=args[0].tag==8?ycext::control((void*)f.raw(0),4):f.object<ycext::Control>(0);
        if(op==${read})return f.bin(${readData});
        ${writeData};return 0;
      }\n`
    }
  }
  // Sprites share the display element ABI with vector buttons.
  if(id==='evectoraframe'){
    for(const owner of ['矢量图形','精灵','矢量按钮','矢量编辑框']){
      if(!methods.some(m=>m.owner===owner && m.name==='取索引'))methods.push({...methods.find(m=>m.name==='取索引'),owner})
    }
    for(const method of methods.filter(m=>m.owner==='矢量按钮' && /^(取是否可视|置可视|[取置][宽高]度|[取置][横纵]向位置)$/.test(m.name))){
      for(const owner of ['精灵','矢量图形','矢量编辑框'])if(!methods.some(m=>m.owner===owner&&m.name===method.name))methods.push({...method,owner})
    }
  }
  if(['cncalendar','iext','egrid','iext2','evectoraframe','codestyleedit'].includes(id)){
    // Unwrap a borrowed HWND only for operations with a receiver. Arguments
    // are per-call copies, and the managed box stays owned by the caller.
    const cases=new Map()
    if(id==='iext'||id==='egrid'||id==='evectoraframe'||id==='codestyleedit'){
      if(id==='iext')cases.set(20005,0)
      if(id==='egrid'){
        cases.set(20002,0)
        code+='case 20002:ycgrid::get((void*)f.raw(0)).showPreview();return 0;\n'
      }
      code=code.replace('switch(op){','switch(op){case 20100:return f.raw(0)&&((Box*)f.raw(0))->destroy==drop<HWND>?Word(f.object<HWND>(0)):0;')
    }
    for(const m of methods)if(m.owner)cases.set(m.op,m.array?2:0)
    for(const p of properties)for(const n of [p.read,p.write])if(n)cases.set(n,0)
    const unwrap=[0,2].map(i=>{
      const labels=[...cases].filter(([,index])=>index===i).map(([n])=>'case '+n+':').join('')
      return labels?labels+'{auto& a=args['+i+'];if(a.tag==5 && a.raw && ((Box*)a.raw)->destroy==drop<HWND>){a.raw=Word(f.object<HWND>('+i+'));a.tag=8;}break;}':''
    }).join('')
    code=code.replace('switch(op){','switch(op){'+unwrap+'}switch(op){case 20001:return f.box((HWND)f.raw(0));')
  }
  code+='default:throw "unknown command";}}catch(...){ExitProcess(1);}}\n'
  if(id==='krnln'){
    if(!staticRuntime){
      const host=spawnSync('compiler/zig/zig.exe',['cc','-target','x86-windows-gnu','-Os','-s','scripts/native/core-host.c','-lbcrypt','-o',join(output,'yc-core-host.exe')],{encoding:'utf8',windowsHide:true})
      if(host.status!==0)throw Error(host.stderr)
      const hostHash=createHash('sha256').update(fs.readFileSync(join(output,'yc-core-host.exe'))).digest('hex')
      fs.writeFileSync(join(output,'core-host.json'),JSON.stringify({dll:'yc-core-host.exe',sha256:hostHash})+'\n')
    }
    const core=coreAdapter()
    constructors['对象']=10001
    constructors['变体型']=10002
    constructors['外部数据库']=10003
    constructors['外部数据提供者']=10004
    constructors['数据库提供者']=10004
    constructors['通用提供者']=10004
    constructors['数据源']=10004
    constructors['打印机']=10005
    constructors['字段信息']=10019
    for(const name of ['窗口','编辑框','标签','外形框','透明标签','图形按钮','选择框','单选框','超级按钮','按钮','滑块条','分隔条'])constructors[name]=10028
    constructors['通用对话框']=10048
    units.push({name:'通用对话框',className:'',style:0})
    constructors['时钟']=10031
    units.push({name:'时钟',className:'',style:0})
    constructors['组合框']=10035
    units.push({name:'组合框',className:'COMBOBOX',style:0x00210042})
    for(const name of ['驱动器框','目录框','文件框']){
      constructors[name]=10200
      units.push({name,className:name==='驱动器框'?'COMBOBOX':'LISTBOX',style:name==='驱动器框'?0x00210043:name==='目录框'?0x00a00141:0x00a00941})
    }
    constructors['选择列表框']=10023
    units.push({name:'选择列表框',className:'LISTBOX',style:0x00a00149})
    constructors['月历']=constructors['日期框']=constructors['选择夹']=10028
    units.push({name:'月历',className:'SysMonthCal32',style:0},{name:'日期框',className:'SysDateTimePick32',style:0},{name:'选择夹',className:'SysTabControl32',style:0},{name:'外部数据库',className:'',style:0})
    constructors['列表框']=10023
    units.push({name:'列表框',className:'LISTBOX',style:0x00a00141})
    constructors['图片框']=10020
    units.push({name:'图片框',className:'STATIC',style:0x100,click:true})
    constructors['画板']=10020
    units.push({name:'画板',className:'STATIC',style:0x100})
    constructors['字体']=10006
    constructors['打印设置信息']=10007
    constructors['表格']=10008
    constructors['数据报']=10011
    constructors['客户']=10012
    constructors['服务器']=10013
    constructors['端口']=10014
    core.properties.push({owner:'表格',name:'数据源',type:'数据源',read:10009,write:10010})
    properties.splice(0,properties.length,...core.properties)
    code=core.code
    methods.splice(0,methods.length,...core.methods)
    constants.splice(0,constants.length,...core.constants.map(([name,type,value])=>({name,type,value})))
    unsupported.splice(0,unsupported.length,...commands.filter(c=>!methods.some(m=>m.name===c.displayName)).map(c=>c.displayName))
  }
  const temp=fs.mkdtempSync(join(os.tmpdir(),'yc-bridge-'))
  try{
    const cpp=join(temp,'library.cpp')
    fs.writeFileSync(cpp,code.replaceAll('#include "../','#include "'+process.cwd().replaceAll('\\','/')+'/'))
    const dll='yc-'+id+'-v1.dll'
    const extras=['-I'+root+'include']
    if(id==='codestyleedit'){
      for (const dir of ['include','src','lexlib'])extras.push('-I'+root+'scintilla/'+dir)
      for (const dir of ['src','lexlib','lexers','win32']){
        const folder=root+'scintilla/'+dir
        for(const file of fs.readdirSync(folder).sort())if(file.endsWith('.cxx'))extras.push(join(folder,file))
      }
    }
    if(staticRuntime){
      // Keep implementations in separate translation units (some use private macros and typedefs).
      const symbol = 'yc_static_' + id
      const register = controls.has(id) ? symbol + '_register' : undefined
      const source = fs.readFileSync(cpp,'utf8').replaceAll('__declspec(dllexport)','')
        .replaceAll('yc_invoke',symbol).replaceAll('yc_register', register || 'yc_register')
      fs.writeFileSync(cpp,source)
      const inputs = [cpp]
      if (id !== 'krnln' && !inline.has(id) && !cLibraries.has(id)) inputs.push(root+'impl/windows.cpp')
      const flags = extras.filter(v=>v.startsWith('-I'))
      inputs.push(...extras.filter(v=>!v.startsWith('-I')))
      await buildStaticArchive(id, temp, inputs, flags, symbol, register)
      if (staticOnly.has(id)) {
        if (unsupported.length || methods.length !== commands.length) throw Error(id+' 静态命令不完整 '+unsupported.join(','))
        staticIndex[dll].definition = { constructors, methods, units, properties }
      }
      return
    }
    const result=spawnSync('compiler/zig/zig.exe',['c++','-std=c++17','-target',x86?'x86-windows-gnu':'x86_64-windows-gnu','-shared','-O1','-s',cpp,...(id==='krnln'||cLibraries.has(id)||inline.has(id)?[]:[root+'impl/windows.cpp']),...extras,...config[id].map(l=>'-l'+l),'-o',join(temp,dll)],{encoding:'utf8',windowsHide:true})
    if(result.status!==0){
      fs.writeFileSync(join(os.tmpdir(),id+'-adapter.log'),result.stderr||String(result.error))
      throw new Error(id+' '+result.stderr.slice(0,500))
    }
    const data=fs.readFileSync(join(temp,dll))
    fs.writeFileSync(join(output,dll),data)
    catalog[id]={dll,...(enums.size?{enums:[...enums]}:{}),sha256:createHash('sha256').update(data).digest('hex'),constructors,methods,properties,units,unsupported,constants:constants.map(c=>[c.name,c.type,c.value])}
    console.log(id,(commands.length-unsupported.length)+'/'+commands.length,[...new Set(unsupported)].join(','))
  }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
fs.mkdirSync('out',{recursive:true})
const queue = ids.length ? [...ids] : Object.keys(config)
if (staticRuntime) queue.sort((a,b)=>Number(b==='codestyleedit')-Number(a==='codestyleedit'))
async function work() {
  while (queue.length) {
    const id=queue.shift()
    if(!Object.hasOwn(config,id)) throw Error('unknown library '+id)
    try {
      await generate(id)
      if(!staticRuntime)fs.writeFileSync(join(output,'catalog.json'),JSON.stringify(catalog,null,1)+'\n')
    } catch(e) {
      console.error('FAILED',id,e.stderr||e.message)
      process.exitCode=1
    }
  }
}
await Promise.all(Array.from({length:staticRuntime?6:1},work))
if(staticRuntime && !process.exitCode) {
  const sorted=Object.fromEntries(Object.keys(staticIndex).sort().map(key=>[key,staticIndex[key]]))
  for (const [file, bytes] of pendingArchives) fs.writeFileSync(join(output, file), bytes)
  fs.writeFileSync(staticPath,JSON.stringify(sorted,null,2)+'\n')
}
