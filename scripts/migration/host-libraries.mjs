import { readFileSync } from 'node:fs'

const control = (name,style='WS_CHILD | WS_TABSTOP')=>[name,style]
const editor = {
  0:'text({0})',1:'send(2181,0,{0})',2:'line({0})',3:'send(2170,0,{0})',
  4:'range({0},{1})',5:'styled({0},{1})',7:'add(2001,{0},{1|-1})',8:'styles(2002,{0},{1|-1})',
  9:'add(2282,{0},{1|-1})',13:'character({0})',
  17:'find({0},{1},{2},{3},ycsci::out({4|nullptr}),ycsci::out({5|nullptr}))',
  18:'=(ycsci::editor({widget}).send(2366),true)',19:'send(2367,{0},{1})',24:'send(2180)',
  27:'add(2420,{0},-1)',38:'send(2370)',44:'selection(ycsci::out({0|nullptr}),ycsci::out({1|nullptr}))',
  60:'send(2155,0,{0})',62:'send(2157,0,{0})',86:'styles(2073,{1},{0})',
  126:'send(2358,0,{0})',128:'send(2376,0,{0})',129:'send(2377,0,{0})',
  135:'send(2105,0,{0})',136:'separator({0})',138:'send(2108,0,{0})',142:'send(2112,0,{0})',
  176:'property({0},{1})',177:'property({0})',178:'toggle({0})',179:'handle()',
  180:'bytePos({0})',181:'charPos({0})',182:'=int(ycsci::utf8({0}).size())',183:'underline({0},{1})',
}
export const hosts={
  codestyleedit:{
    description:'Scintilla 4.4.6 代码编辑框，使用 UTF-8 字节位置，文档指针及窗口句柄使用长整数型。',
    controls:{代码编辑框:control('Scintilla')},types:{代码编辑框:'ycsci::Editor'},prefix:()=> 'ycsci::editor({widget})',calls:editor,
    properties:[
      ['只读模式',2140,2171],['自动换行',2269,2268],['显示行结束标志',2355,2356],['光标宽度',2189,2188],
      ['光标颜色',2138,2069],['光标闪烁间隔',2075,2076],['显示缩进向导',2133,2132],
      ['光标所在行颜色模式',2095,2096],['光标所在行背景颜色',2097,2098],['行结束标志',2030,2031],
    ].map(([member,get,set])=>({unit:'代码编辑框',member,get:'(int)SendMessageW({h},'+get+',0,0)',set:'SendMessageW({h},'+set+',{v},0)'})),
    prepare(info,manifest){
      const header=readFileSync(new URL('../../lib/codestyleedit/scintilla/include/Scintilla.h',import.meta.url),'utf8')
      const messages=new Map(Array.from(header.matchAll(/^#define SCI_(\w+) (\d+)$/gm),m=>[m[1],m[2]]))
      for(const c of manifest.commands){
        const i=c.commandIndex
        if([125,127,179].includes(i))c.returnType='长整数型'
        if([126,128,129].includes(i))c.params[0].type='长整数型'
        if(c.isHidden)continue
        if(editor[i]){
          if(c.params.some(p=>p.type==='文本型'))editor[i]=editor[i].replace(/^send\(/,'sendText(')
          continue
        }
        const number=messages.get(c.commandId.split('.')[1].toUpperCase())
        if(!number)throw Error(c.commandId)
        editor[i]=(c.params.some(p=>p.type==='文本型')?'sendText(':'send(')+[number,...c.params.map((_,j)=>'{'+j+'}')].join(',')+')'
      }
    },
  },
}

function widen(manifest,table,results=[]){
  for(const [index,indices] of Object.entries(table))for(const i of indices)
    manifest.commands[index].params[i].type='长整数型'
  for(const i of results)manifest.commands[i].returnType='长整数型'
}
const refs=(n,from=0)=>Array.from({length:n},(_,i)=>'ychttp::out({'+(i+from)+'|nullptr})').join(',')
hosts.isapi={
  description:'Windows IIS ISAPI 扩展与筛选器。上下文、缓冲区和通知地址均使用长整数型，由宿主传入。',
  types:{互联网扩展:'ychttp::Request',互联网筛选器:'ychttp::Filter'},
  prepare(_,m){widen(m,{2:[0],3:[0],28:[1],62:[0],63:[0,2],71:[1,2,3],72:[0]},[70])},
  calls:{
    2:'version({0},{1})',3:'init({0})',4:'writeText({0})',5:'variable({0})',6:'field(0)',7:'field(1)',8:'field(2+{0})',9:'field(4)',
    10:'readText()',11:'decode({0},{1|43})',12:'key({0},{1},{2|38})',13:'marks({0|L""},{1|L""})',
    14:'getMarks('+refs(2)+')',15:'replace({args})',16:'cookie({args})',17:'cookieValue({0})',
    18:'start({0})',19:'end()',20:'reg({0},{1})',21:'has({0})',22:'erase({0})',23:'value({0})',24:'interval({0})',
    25:'encode({0},{1|43})',26:'read({0})',27:'redirect({0})',28:'support({0},{1},{2},{3|0})',29:'write({0})',
    30:'headers({0|L"200 OK"},{1|L""},{2|false})',
    62:'version({0},{1},{2})',63:'init({0},{1},{2})',64:'event',65:'secure()',66:'variable({0})',
    67:'add({0},{1})',68:'headers({0})',69:'write({0})',70:'allocate({0})',71:'support({0},{1},{2},{3})',
    72:'raw('+refs(3)+')',73:'status({0|-1})',74:'header({0})',75:'set({0},{1|L""},false)',76:'set({0},{1|L""},true)',
    77:'auth('+refs(2)+')',78:'authSet({0|nullptr},{1|nullptr})',79:'mapping({0},{1|nullptr})',
    80:'log('+refs(11)+')',81:'logSet('+Array.from({length:11},(_,i)=>'{'+i+'|'+(i<6?'nullptr':'-1')+'}').join(',')+')',
    82:'denied('+refs(3)+')',
  },
}

const grid={
  0:'cursor({0},{1})',1:'select({0},{1},{2|-1},{3|-1})',2:'all()',3:'row',4:'col',5:'top',6:'left',7:'bottom',8:'right',
  9:'put({0},{1},{2},{3})',10:'result<YC_TEXT>({0},{1})',11:'clipboard(1)',12:'clipboard(0)',13:'clipboard(2)',
  14:'stripe({0},{1},{2})',15:'cell({0},{1}).face',16:'font({0},{1},{2|-1},{3|-1},{4})',
  26:'print(0)',27:'preview()',28:'options.clear()',29:'options.emplace_back((const wchar_t*){0})',
  30:'column({0},0,{1})',31:'resize(true,{0},{1})',32:'resize(false,{0},{1})',33:'column({0},1,{1})',
  34:'currency({0},{1},{2|L""})',35:'column({0},2,{1})',36:'shift(true,{0},false,L"")',37:'shift(false,{0},false,L"")',
  38:'shift(true,{1|-1},true,{0|L""})',39:'shift(false,{1|-1},true,{0|L""})',
  40:'formula({0},{1},{2},{3})',41:'column({0},3,{1})',43:'size(true,{0})',44:'size(false,{0})',
  45:'option({0},{1})',46:'heading({0},{1},{2|14},{3|false},{4|2})',
  47:'style(9,{0},{1},-1,-1,{2|1})',48:'style(9,{0},{1},-1,-1,0)',
  55:'save({0})',56:'load({0})',57:'clearAll()',
  58:'merge({0},{1},{2|-1},{3|-1})',59:'split({0},{1})',60:'print((intptr_t){0})',
  61:'kind({0})',62:'clear({0},{1},{2|-1},{3|-1})',63:'extent(true,{0|-1},{1|-1})',64:'extent(false,{0|-1},{1|-1})',
  65:'margin({0},{1})',66:'sum({0},{1},{2},{3|-1})',68:'refresh()',69:'removeSum({0})',71:'editStyle({1|-1},{2|-1})',
}
for(const [i,[get,set,def]] of [[17,18,10],[19,20,0],[21,22,0],[23,24,16777215],[67,25,1],[null,42,1],[50,49,2],[52,51,0],[54,53,0]].entries()){
  if(get)grid[get]='cell({0},{1}).style['+i+']'
  grid[set]='style('+i+',{0},{1},{2|-1},{3|-1},{4|'+def+'})'
}
hosts.egrid={
  description:'Windows 高级表格，支持区域格式、列运算、纵向求和、打印与 YCG1 文件。',
  controls:{高级表格:control('YcGrid')},types:{高级表格:'ycgrid::Grid'},calls:grid,prefix:()=> 'ycgrid::get({widget})',
  properties:['行数','列数','行高','列宽','表头行数','表头列数','是否可编辑'].map((member,i)=>({
    unit:'高级表格',member,get:'ycgrid::get((void*){h}).settings['+i+']',set:'ycgrid::get((void*){h}).configure('+i+',{v})',
  })),
}

const components=units=>{for(const u of units)Object.assign(u,{nonVisual:true,toolboxCategory:'功能组件',supportedTargets:['windows']})}
hosts.emmedia={
  description:'Windows Mixer、MCI、MIDI、waveIn 录音与 PCM WAV 转换。需要可用的设备或媒体驱动。',
  types:Object.fromEntries('系统音量 录音 MIDI演奏 录音音波 CD播放 媒体播放 音频转换'.split(' ').map(t=>[t,'ycaudio::Media'])),
  prepare(_,m,units){components(units);widen(m,{60:[0],66:[1]},[59])},
  prefix:()=> 'ycaudio::instance({receiver})',
  calls:{
    0:'volumeOpen({0})',1:'volumeReady({0|2})',2:'volumeClose({0|2})',3:'mute()',4:'mute({0})',
    5:'limit(true)',6:'limit(false)',7:'volume({0},{1})',8:'setVolume({0},{1})',9:'device({0|0})',10:'deviceName({0|0})',
    11:'record()',12:'recording()',13:'audio(13)',14:'audio(14)',15:'audio(15)',16:'format({0|1},{1|44100},{2|16})',
    17:'getFormat({0},{1},{2})',18:'save({0},{1|false})',19:'position()',
    20:'midiCount()',21:'midiName({0})',22:'midi(22,{0})',23:'midi(23)',24:'midi(24)',
    25:'midi(25,{0},{1|0})',26:'midi(26,0,{0|0})',27:'instrumentCount()',28:'instrument({0})',
    29:'midi(29,{0},{1|0})',30:'midi(30,{0},{1|0})',31:'waveOpen()',32:'waveReady()',33:'waveClose()',
    36:'capacity()',37:'sample({0},{1})',38:'open({0},true)',39:'command(39)',41:'command(41)',42:'command(42)',
    43:'command(43)',44:'command(44)',45:'command(45)',46:'command(46)',47:'command(47)',48:'command(48)',
    49:'command(49,{0})',51:'track({0},{1})',52:'command(52)',53:'command(53,{0})',54:'command(54)',
    55:'alias()',56:'open({0},false)',57:'command(57)',58:'command(58)',59:'handle()',60:'attach({0})',
    61:'command(61)',62:'command(62)',63:'command(63)',64:'command(64)',65:'command(65)',66:'play({0|-1},{1|0})',
    67:'command(67)',68:'command(68)',69:'alias()',70:'command(70,{0|1})',
    71:'init()',72:'formats()',73:'info({0},{1},{2},{3})',74:'convert({0},{1},{2})',75:'codecs()',76:'name({0})',
    77:'name(0)',78:'codec({0})',79:'levels({0|-1},{1|-1})',80:'getLevels(ycaudio::out({0|nullptr}),ycaudio::out({1|nullptr}))',
  },
}
hosts.phonecortrol={
  description:'Windows TAPI 语音线路、传真服务及串口调制解调器。收发文件需要两端使用配套协议。',
  properties:['线路总数','线路名称','线路号','线路类型','错误信息'].map((member,i)=>({
    unit:'电话控制',member,get:['ycphone::instance({n}).lines()','YC_TEXT(ycphone::instance({n}).lineName())','ycphone::instance({n}).line()',
      'ycphone::instance({n}).lineType()','YC_TEXT(ycphone::instance({n}).error())'][i],
    set:i===2?'ycphone::instance({n}).choose({v})':i===3?'ycphone::instance({n}).setType({v})':undefined,
  })),
  types:{电话控制:'ycphone::Phone',文件传送与接收:'ycphone::Phone'},prepare(info,m,units){
    components(units)
    if(!info.dataTypes.some(t=>t.name==='文件传送与接收'))info.dataTypes.push({name:'文件传送与接收',englishName:'ModemFile',isWindowUnit:false})
  },prefix:()=> 'ycphone::instance({receiver})',
  calls:{0:'call({0},{1|0})',1:'drop()',2:'answer()',3:'play({0},{1})',4:'record({0},{1},{2})',5:'stop()',
    6:'monitor({0})',7:'tones({0})',8:'hold({0})',9:'transfer({0})',10:'gather({0},{1},{2},{3})',
    11:'init({phoneEvents})',12:'close()',13:'sound({0},{1})',14:'digits({0},{1},{2},{3})',
    15:'faxInit({0|1})',16:'faxSend({0},{1})',17:'faxReceive({0})',18:'faxClose()',
    19:'send({0},{1},{2},{3})',20:'receive({0},{1})',21:'error()'},
}
