// 按原命令下标绑定。未声明的方法继续标记为仅接口。
const structures = {
  3:'put({0},ycds::value({1}),false)', 4:'erase({0})', 5:'put({0},ycds::value({1}),true)',
  6:'=({0}=yc_ary_from_text({h}.names()),true)', 7:'type({0},{1})',
  16:'nodes.empty()', 17:'=int({h}.nodes.size())', 18:'insert({0},{1|-1},0)',
  19:'=({h}.end(false) && {h}.remove({h}.current,false,0))',
  20:'=({h}.end(true) && {h}.remove({h}.current,false,0))',
  21:'clear()',22:'remove({h}.current,false,0)',23:'remove({0},false,0)',
  24:'modify({0},{1})',25:'modify({0},{h}.current)',26:'step(true)',27:'step(false)',
  28:'end(false)',29:'end(true)',30:'select({0})',31:'key({0})',
  32:'fetch({0},{h}.current)',33:'fetch({0},{1})',
  39:'nodes.clear()',40:'take({0},true,false)',41:'push({0})',42:'take({0},true,true)',
  48:'nodes.clear()',49:'take({0},false,false)',50:'push({0})',51:'take({0},false,true)',
  57:'depth()',58:'clear()',59:'move(1)',60:'move(2)',61:'select({0})',62:'select({h}.root)',63:'move(0)',
  64:'fetch({0},{h}.current)',65:'key({0})',66:'insert({0},{1|-1},1)',67:'modify({0},{1})',
  68:'modify({0},{h}.current)',69:'remove({0},{1|false},1)',70:'remove({h}.current,{0|false},1)',
  76:'clear()',77:'move(3)',78:'move(4)',79:'select({h}.root)',80:'move(0)',81:'fetch({0},{h}.current)',
  82:'count()',83:'insert({0},-1,2)',84:'modify({0},{h}.current)',85:'remove({h}.current,{0|false},2)',
  86:'index()',87:'=ycds::reason',91:'put({0},{1})',92:'fetch({0},{1})',93:'=int({h}.nodes.size())',
  94:'=yc_ary_from_bin({h}.keys())',95:'=ycds::check({h}.nodes.erase({0})>0)',96:'=({h}.nodes.clear(),true)',
}
for(let i=8;i<=12;i++) structures[i]='get({0},{1},'+(i-8)+')'
for(const i of [37,46,55,74]) { structures[i]=structures[16]; structures[i+1]=structures[17] }

import { extended } from './extended.mjs'
import { hosts } from './host-libraries.mjs'
import { remaining } from './remaining-libraries.mjs'
import { documents } from './document-libraries.mjs'
const configs = {
  ...documents,
  ...remaining,
  ...hosts,
  ...extended,
  evectoraframe: {
    description:'YCVA v1 矢量时间轴。可转换未压缩 FWS 的单色矢量路径与基础文本，不支持原版 EVA、脚本或压缩 SWF。',
    types:{矢量动画框:'ycvector::Movie',...Object.fromEntries('精灵 帧 层 矢量图形 矢量编辑框 矢量按钮 矢量声音'.split(' ').map(t=>[t,'ycvector::Object']))},
    controls:{矢量动画框:['YcVectorFrame','WS_CHILD | WS_TABSTOP']},
    prefix:c=>c.ownerTypeName==='矢量动画框'?'ycvector::movie({widget})':'{h}',
    prepare(info,manifest){
      info.dataTypes.push({name:'矢量声音',englishName:'VectorSound',isWindowUnit:false})
      manifest.commands[0].summary='读取未压缩的 FWS 基础图形和时间轴，输出本 IDE 的 YCVA v1 字节集。成功返回空文本。与原版 EVA 不互通。'
      manifest.commands[40].summary='加载 YCVA v1 动画数据。无效数据返回假并保留当前动画。'
    },
    calls:{
      0: '=ycvector::convert({0},{1})',
      1: 'get(1)',
      2: 'text(2)',
      3: 'rename({0})',
      4: 'get(4)',
      5: 'number(5,{0},{1|true})',
      6: 'get(6)',
      7: 'number(7,{0},{1|true})',
      8: 'get(8)',
      9: 'number(9,{0},{1|true})',
      10: 'get(10)',
      11: 'number(11,{0},{1|true})',
      12: 'get(12)',
      13: 'number(13,{0|true},{1|true})',
      14: 'get(14)',
      15: 'number(15,{0},{1|true})',
      16: 'get(16)',
      17: 'number(17,{0},{1|true})',
      18: 'angle()',
      19: 'number(19,{0},{1|true})',
      20: 'get(20)',
      21: 'number(21,{0},{1|true})',
      28: 'valid()',
      34: 'root',
      35: 'lookup({0},1)',
      36: 'lookup({0},2)',
      37: 'lookup({0},3)',
      38: 'lookup({0},4)',
      40: 'load({0})',
      41: 'clone({0},{1|-1},{2|0},{3|0})',
      42: 'erase({0},{1|0},{2|-1},{3|-1})',
      43: 'order({0},{1|-1},{2|0},{3|1})',
      46: 'get(46)',
      47: 'get(47)',
      48: 'play(true)',
      49: 'play(false)',
      50: 'jump({0})',
      51: 'get(51)',
      52: 'at({0})',
      53: 'get(53)',
      54: 'number(54,{0})',
      55: 'get(55)',
      56: 'number(56,{0})',
      57: 'get(57)',
      62: 'get(62)',
      63: 'at({0})',
      69: 'get(69)',
      70: 'get(70)',
      71: 'number(71,{0})',
      80: 'text(80)',
      81: 'rename({0},81)',
      82: 'get(82)',
      83: 'number(83,{0})',
      86: 'font({0},{1},{2|0})',
      87: 'text(87)',
      88: 'get(88)',
      89: 'get(89)',
      90: 'get(90)',
      91: 'number(91,{0|true})',
      92: 'get(92)',
      93: 'number(93,{0|true})',
      94: 'get(94)',
      95: 'number(95,{0|true})',
      96: 'get(96)',
      97: 'number(97,{0|true})',
      98: 'get(98)',
      99: 'number(99,{0})',
      100: 'get(100)',
      101: 'number(101,{0})',
      102: 'get(102)',
      103: 'number(103,{0})',
      104: 'text(104)',
      105: 'focus()',
      113: 'member({0},{1},2)',
      114: 'assign({0},{1},{2},2)',
      115: 'member({0},{1},3)',
      116: 'assign({0},{1},{2},3)',
      122: 'sound()',
      123: 'audio({0},{1},{2},{3})',
      124: 'listen({0|1})',
    },
  },
  iext: {
    description:'Windows 树型框、状态条、工具条、超级列表框和透明标签。索引从零开始。',
    types:Object.fromEntries(['树型框','状态条','工具条','超级列表框'].map(n=>[n,'ycext::Control'])),
    controls:{
      树型框:['SysTreeView32','WS_CHILD | WS_TABSTOP | 0x011F'],
      状态条:['msctls_statusbar32','WS_CHILD | 0x0800'],
      工具条:['ToolbarWindow32','WS_CHILD | 0x0900'],
      超级列表框:['SysListView32','WS_CHILD | WS_TABSTOP | 0x0209'],
      透明标签:['STATIC','WS_CHILD | SS_LEFT'],
    },
    prefix:c=>'ycext::control({widget},'+(['树型框','状态条','工具条','超级列表框'].indexOf(c.ownerTypeName)+1)+')',
    calls:{
      0: 'size()',
      1: 'number({0},1)',
      2: 'text({0},2)',
      3: 'number({0},3)',
      4: 'number({0},4)',
      5: 'number({0},5)',
      6: 'caption({0},6,{1})',
      7: 'write({0},7,{1})',
      8: 'write({0},8,{1})',
      9: 'write({0},9,{1|0})',
      10: 'action({0},10)',
      11: 'action({0},11)',
      12: 'action({0},12)',
      13: 'action({0},13)',
      14: 'action({0},14)',
      15: 'action({0},15)',
      16: 'tree({0|-1},{1},{2|0},{3|-1},{4|0},{5|false},{6|0})',
      17: 'erase({0})',
      18: 'clear()',
      19: 'clear()',
      20: 'part({0|L""},{1|50},{2|L""},{3|-1},{4|0})',
      21: 'erase({0})',
      22: 'size()',
      23: 'text({0},23)',
      24: 'text({0},24)',
      25: 'number({0},25)',
      26: 'number({0},26)',
      27: 'number({0},27)',
      28: 'position({0},28)',
      29: 'position({0},29)',
      30: 'position({0},30)',
      31: 'position({0},31)',
      32: 'caption({0},32,{1|L""})',
      33: 'caption({0},33,{1|L""})',
      34: 'write({0},34,{1|50})',
      35: 'write({0},35,{1|0})',
      36: 'write({0},36,{1|-1})',
      37: 'button({0|-1},{1|0},{2|-1},{3|L""},{4|L""},{5|0})',
      38: 'erase({0})',
      39: 'size()',
      40: 'text({0},40)',
      41: 'text({0},41)',
      42: 'number({0},42)',
      43: 'number({0},43)',
      44: 'number({0},44)',
      45: 'caption({0},45,{1|L""})',
      46: 'write({0},46,{1|0})',
      47: 'write({0},47,{1|0})',
      48: 'text({0},48,{1|0})',
      49: 'number({0},49,{1|0})',
      50: 'number({0},50)',
      51: 'number({0},51)',
      52: 'number({0},52)',
      53: 'caption({0},53,{2|L""},{1|0})',
      54: 'write({0},54,{2|-1},{1|0})',
      55: 'write({0},55,{1|-1})',
      56: 'write({0},56,{1|0})',
      57: 'write({0},57,{1|0})',
      58: 'selection()',
      59: 'selectedCount()',
      60: 'number({0},60)',
      61: 'action({0},61)',
      62: 'action({0},62)',
      63: 'size()',
      64: 'row({0|-1},{1|L""},{2|-1},{3|-1},{4|0},{5|0})',
      65: 'erase({0})',
      66: 'clear()',
      67: 'find({0},{1|0},{2|true},{3|0})',
      68: 'findValue({0|0},{1|0})',
      69: 'action({0},69)',
      70: 'arrange()',
      71: 'text({0},71)',
      72: 'number({0},72)',
      73: 'number({0},73)',
      74: 'number({0},74)',
      75: 'number({0},75)',
      76: 'caption({0},76,{1|L""})',
      77: 'write({0},77,{1|50})',
      78: 'write({0},78,{1|-1})',
      79: 'cols()',
      80: 'column({0|-1},{1|L""},{2|50},{3|0},{4|-1},{5|false})',
      81: 'dropColumn({0})',
      82: 'action({0},82)',
      83: 'number({0},83)',
      84: 'child({0})',
      85: 'number({0},85)',
      86: 'caption({0},86,{1|L""})',
      87: 'number({0},87)',
      88: 'number({0},88)',
      89: 'checks({0},{1},{2|false})',
    },
  },
  edb: {
    description:'Windows ADO 数据库连接与记录集。Access 与 SQL Server 需要对应位数的 OLE DB 提供者。',
    types:{ 数据库连接:'ycdb::Connection', 记录集:'ycdb::Records' },
    prepare(info,manifest,units){for(const u of units) Object.assign(u,{nonVisual:true,toolboxCategory:'功能组件',supportedTargets:['windows']})},
    prefix:c=>'ycdb::instance<'+(c.ownerTypeName==='记录集'?'ycdb::Records':'ycdb::Connection')+'>({receiver})',
    calls:{
      0:'connect({0})',1:'access({0},{1|L""})',2:'sql({0},{1},{2},{3})',3:'close()',4:'execute({0},{1|-1})',
      5:'get(L"Mode")',6:'set(L"Mode",{0})',7:'set(L"ConnectionTimeout",{0})',8:'get(L"ConnectionTimeout")',
      9:'begin()',10:'transaction(true)',11:'transaction(false)',12:'bind({0})',13:'connection',
      14:'open({0},{1},{2|3})',15:'filtered({0},{1},true)',16:'close()',17:'action(L"AddNew")',
      18:'action(L"Update")',19:'erase({0})',20:'write({0},(const wchar_t*)({1}))',21:'write({0},double({1}))',
      22:'write({0},double(float({1})))',23:'write({0},int({1}))',24:'write({0},bool({1}))',25:'date({0},{1},{2|0})',
      26:'read({0},{1}.s)',27:'read({0},{1})',28:'read({0},{1})',29:'read({0},{1})',30:'read({0},{1})',31:'read({0},{1}.v)',
      32:'save({0},true)',33:'save({0},false)',34:'move(L"MoveFirst")',35:'move(L"MoveLast")',36:'move(L"MoveNext")',
      37:'move(L"MovePrevious")',38:'go({0})',39:'name({0})',40:'info({0},L"Attributes")',41:'info({0},L"DefinedSize")',
      42:'info({0},L"ActualSize")',43:'info({0},L"Type")',44:'empty({0})',45:'find({0},{1})',46:'next()',47:'filter({0})',
      48:'filtered({0},{1},false)',49:'write({0},{1})',50:'read({0},{1})',51:'write({0},(long long)({1}))',52:'read({0},{1})',
      53:'persistent()',54:'set(L"CommandTimeout",{0})',55:'get(L"CommandTimeout")',
    },
  },
  cncalendar: {
    description:'农历 1880～2100 年，按北京时间近似推算节气。支持公历日期选择器和月历。',
    types:{ 农历日期框:'yclunar::Control', 农历月历:'yclunar::Control' },
    controls:{ 农历日期框:['SysDateTimePick32','WS_CHILD | WS_TABSTOP'], 农历月历:['SysMonthCal32','WS_CHILD | WS_TABSTOP'] },
    prefix:()=> 'yclunar::control({widget})',
    calls:{
      0:'=yclunar::toSolar({0},{1},{2},{3},{4})',1:'=yclunar::fromSolar({0},{1},{2},{3},{4})',
      2:'=yclunar::days({0},{1},{2})',3:'=yclunar::yearDays({0})',4:'=yclunar::leapMonth({0})',
      5:'=yclunar::festival({0},{1},{2},{3},yclunar::out({4|nullptr}))',
      6:'=yclunar::animal({0},yclunar::out({1|nullptr}))',7:'=yclunar::stems({0},{1})',8:'=yclunar::cycle({0})',
      9:'=yclunar::labels({0},yclunar::text({1|nullptr}),yclunar::text({2|nullptr}),yclunar::text({3|nullptr}),yclunar::text({4|nullptr}))',
      10:'=yclunar::pillars({0},yclunar::out({1|nullptr}),yclunar::out({2|nullptr}),yclunar::out({3|nullptr}),yclunar::out({4|nullptr}))',
      11:'=yclunar::element({0})',12:'=yclunar::format({0},{1|L""})',13:'=YC_DATE(yclunar::term({0},{1}))',
      14:'=yclunar::zodiac({0},yclunar::out({1|nullptr}))',
      30:'set(yclunar::solar({0},{1},{2},{3|false}))',31:'add({0|1})',32:'popup(true)',33:'popup(false)',34:'gregorian({0},{1},{2})',
      50:'set(yclunar::solar({0},{1},{2},{3|false}))',51:'gregorian({0},{1},{2})',52:'add({0|1})',
    },
  },
  edatastructure: {
    description:'节点支持数值、逻辑、日期、文本和字节集属性。提供有序链表、栈、队列、二叉搜索树、多叉树和字节集键表。',
    types:{ 节点:'ycds::Node', 链表:'ycds::Tree', 栈:'ycds::Sequence', 队列:'ycds::Sequence', 二叉树:'ycds::Tree', 树:'ycds::Tree', 表:'ycds::Table' },
    calls:structures,
  },
}
export const nextIds=Object.keys(configs)
export function configureNext(id,files) {
  const config=configs[id]
  if(!config) return
  const info=files[id+'.library.json'], manifest=files[id+'.commands.ycmd.json']
  const units=files[id+'.window-units.json']?.windowUnits || []
  config.prepare?.(info,manifest,units)
  for(const t of info.dataTypes) if(config.types[t.name]) {
    t.nativeType=config.types[t.name]
    if(id!=='iext2' && !['页面边距','Sqlite字段信息',...(config.structs||[])].includes(t.name)) delete t.members
  }
  const commandBindings=[],controlMethodBindings=[]
  for(const c of manifest.commands) {
    const i=c.commandIndex
    let call=config.calls[i]
    if(!call || c.isHidden) { c.interfaceOnly=true; continue }
    if(c.ownerTypeName && !config.types[c.ownerTypeName]) throw Error('未绑定类型 '+c.ownerTypeName)
    const prefix=config.prefix?.(c) || '{h}'
    call=call.startsWith('=')?call.slice(1):prefix+'.'+call
    if(id==='iext3'||id==='einterprocess'||id==='sqlite3'||id==='sqlitedb') c.params.forEach((p,j)=>{
      if(p.type==='文本型') call=call.replace('{'+j+'}','(const wchar_t*)({'+j+'})').replace('{'+j+'|L""}','(const wchar_t*)({'+j+'|L""})')
    })
    if(id==='edatastructure' && c.params[0]?.type==='文本型' && !c.params[0].isArray) call=call.replace('{0}','(const wchar_t*)({0})')
    if(c.returnType==='文本型') call='YC_TEXT('+call+')'
    if(c.ownerTypeName) controlMethodBindings.push({unit:c.ownerTypeName,member:c.displayName,memberEnglishName:c.commandId.split('.')[1],call})
    else commandBindings.push({command:c.displayName,nativeCall:call})
  }
  if(manifest.commands.some(c=>!c.isHidden && c.interfaceOnly)) files['plugin.json'].displayName=manifest.libraryDisplayName+='（部分实现）'
  files['plugin.json'].description=info.description=config.description
  if(id==='evectoraframe') {
    // 原表在一条命令中列出多个所属类型，导入时只保留了最后一个。
    for(const c of manifest.commands.filter(c=>c.commandIndex>=1 && c.commandIndex<=21 || c.commandIndex===28)){
      const binding=controlMethodBindings.find(b=>b.member===c.displayName)
      for(const unit of ['精灵','矢量图形','矢量编辑框','矢量按钮']){
        if(unit!==binding.unit)controlMethodBindings.push({...binding,unit})
      }
    }
  }
  for(const unit of units){
    const binding=config.controls?.[unit.name]
    if(binding) {
      [unit.className,unit.style]=binding
      unit.supportedTargets=['windows']
      unit.toolboxCategory={iext:'扩展界面控件',evectoraframe:'矢量动画控件',cncalendar:'农历控件'}[id] || '扩展界面控件'
    }
  }
  if(id==='iext5')controlMethodBindings.find(b=>b.member==='批量关联组件').callEach='yctip::get({widget}).attach((uintptr_t){arg})'
  files[id+'.compile-protocol.json']={version:'1.0',commandBindings,controlMethodBindings,controlMemberBindings:config.properties}
}
