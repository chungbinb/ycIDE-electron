const child = name=>[name,'WS_CHILD | WS_TABSTOP']
const output=n=>Array.from({length:n},(_,i)=>'ycpages::out({'+(i+1)+'|nullptr})').join(',')
const menu={
  1:'=ycpages::get({widget}).add({0},{1|-1},{2|0})>=0',
  2:'row({0},{1|-1},{2|-1},{3|-1},{4|0})',3:'remove({0})',4:'remove({1|-1},{0})',
  5:'size()',6:'count({0|-1})',7:'name({0},-1)',8:'name({1|-1},{0})',
  9:'rename({0},-1,{1})',10:'rename({2|-1},{0},{1})',
  11:'field({0|-1},-1,1)',12:'field({1|-1},{0},1)',13:'=ycpages::get({widget}).set({0},-1,1,{1})!=-1',
  14:'set({2|-1},{0},1,{1})',15:'field({1|-1},{0},0)',16:'set({2|-1},{0},0,{1})',17:'clear()',
  18:'=ycpages::get({widget}).add({0},{2|-1},{3|0},-1,-1,-1,ycpages::handle({1}))>=0',
  19:'set({0},-1,0,{1})',20:'field({0},-1,0)',21:'=(ycpages::get({widget}).find({0}) && (ycpages::get({widget}).set({0},-1,3,{1|-1},{2|-1},{3|-1},{4|-1}),true))',
  22:'field({0},-1,3,'+output(4)+')',
  23:'flag({0},-1,false)',24:'flag({0},-1,false,{1})',25:'flag({0},{1},false)',26:'flag({0},{1},false,{2})',
  27:'flag({0},-1,true)',28:'flag({0},-1,true,{1})',29:'flag({0},{1},true)',30:'flag({0},{1},true,{2})',
  31:'add({0},{1|-1},0,{2|-1},{3|-1},{4|-1})',32:'remove({0})',39:'size()',40:'name({0},-1)',41:'rename({0},-1,{1})',
  50:'name({0},-1,true)',51:'rename({0},-1,{1},true)',60:'field({0|-1},-1,4,'+output(4)+')',
  67:'flag({0|-1},-1,false,{1|true})',68:'flag({0|-1},-1,false)',69:'flag({0},-1,true,{1|true})',
  70:'flag({0},-1,true)',71:'refresh()',91:'name({0},-1,true)',92:'rename({0},-1,{1},true)',
  93:'name({0},{1},true)',94:'rename({0},{1},{2},true)',
}
for(let i=0;i<4;i++){
  menu[42+i*2]='field({0},-1,'+i+','+output(3)+')'
  menu[43+i*2]='set({0|-1},-1,'+i+',{1|-1},{2|-1},{3|-1})'
}
export const extended={
  einterprocess:{
    description:'Windows 消息型命名管道、邮槽及共享文件映射。管道标识在本库内有效。',
    types:{邮槽服务器:'ycipc::Channel',邮槽客户机:'ycipc::Channel',内存映射文件:'ycipc::Channel'},
    calls:{
      0:'=ycipc::pipe({0})',1:'=ycipc::listen({0})',2:'=ycipc::connect({0},{1})',3:'=ycipc::receive({0},{1})',
      4:'=ycipc::send({0},{1})',5:'=ycipc::disconnect({0})',6:'=ycipc::close({0})',
      9:'server({0})',10:'receive({0})',11:'close()',14:'client({0},{1})',15:'send({0})',16:'close()',
      19:'create({0},{1},{2},{3|L""})',20:'open({0})',21:'map({0},{1})',22:'read({0},{1},{2})',
      23:'write({0},{1})',24:'unmap()',25:'close()',
    },
  },
  iext3:{
    description:'卷帘菜单和子夹。支持增删、状态、数值、提示文本与图标索引管理。',
    controls:{卷帘式菜单:child('YcAccordion'),高级选择夹:child('YcTabs')},
    properties:[['卷帘式菜单','现行选中菜单'],['高级选择夹','现行子夹']].map(([unit,member])=>({
      unit,member,get:'ycpages::get((void*){h}).selected',set:'ycpages::get((void*){h}).select({v})',
    })),
    types:{卷帘式菜单:'ycpages::Pages',高级选择夹:'ycpages::Pages'},prefix:()=> 'ycpages::get({widget})',calls:menu,
  },
  iext5:{
    description:'Windows 气球提示与 基础超文本。批量关联默认显示组件标题。',
    controls:{气球提示框:child('YcBalloon'),简单超文本框:child('YcSimpleHtml')},
    types:{气球提示框:'yctip::Tip'},prefix:()=> 'yctip::get({widget})',
    calls:{20:'attach((uintptr_t){0},{1},{2|-1},{3|0},{4|0},{5|0},{6|0})',21:'toolbar((uintptr_t){0})',
      24:'attach((uintptr_t){0})',26:'show({0},{1},{2},{3|-1},{4|true})'},
  },
  iext6:{
    description:'水平或垂直多功能条，支持鼠标拖动和方向键调节。进度条模式只读。',
    controls:{多功能条:child('YcSuperBar')},types:{多功能条:'ycbar::Bar'},calls:{},
    properties:'类型 方向 风格 页改变值 行改变值 最小位置 最大位置 位置 允许用户调节'.split(' ').map((member,i)=>({
      unit:'多功能条',member,get:'ycbar::get((void*){h}).get('+i+')',set:'ycbar::get((void*){h}).set('+i+',{v})',
    })),
  },
}

const scene={
  2:'line({0})',7:'format(false)',8:'apply({0},false)',9:'format(true)',10:'apply({0},true)',
  11:'paragraph()',12:'apply({0})',16:'search({0|0},{1|false},{2|false},{3})',
  22:'document()',23:'=ycmedia::convert({0})',
  24:'=ycmedia::append({0},{1},{2|-1})',25:'=ycmedia::merge({0},{1})',26:'=ycmedia::icon({0},{1},{2|0},{3|false})',
  27:'=ycmedia::icons({0})',28:'=ycmedia::erase({0},{1},{2|1})',29:'=ycmedia::count({0})',
  30:'=ycmedia::group({0},{1})',31:'=ycmedia::extract({0},{1},{2|-1})',32:'=ycmedia::plain({0})',
  35:'add(ycmedia::source({0|nullptr}),{1},{2},{3|true},{4|L""})',
  41:'label({0},{1},{3|-1})',42:'item({0}).text',44:'picture({0},{1|ycmedia::Bytes()},{2|-1},0,false)',
  54:'item({0}).extra=(const wchar_t*)({1|L""})',55:'item({0}).extra',
  61:'collision({0},{1},{2|ycmedia::Bytes()})',62:'item({0}).sound={1|ycmedia::Bytes()}',
  72:'move({0},{1},{2},{3|0},{4|0},{5|false},{6|0},{7|false},{8|ycmedia::Path()},{9|1})',
  80:'hit({0},{1|INT_MIN},{2|INT_MIN},{3|L""},{4|false})',83:'capture({0},{1},{2},{3},{4|-1})',
  85:'copy({0},{1|INT_MIN},{2|INT_MIN},{3|true},{4|L""})',87:'find({0})',
  88:'save()',89:'restore({0})',108:'polygon({0},{1|0})',
  110:'print(110,0,0,yc_value_to_text({0|L""}))',111:'print(111,0,0,yc_value_to_text({0|L""}))',
  112:'print(112,{0|0},{1|0},yc_value_to_text({2}))',113:'print(113,0,0,yc_value_to_text({0}))',
  114:'print(114,0,0,yc_value_to_text({0}))',117:'picture({0},{1},{2|-1},{3|100},true)',
}
extended.iext2={
  description:'RichEdit、图片组及 GDI+ 动画框。文档支持 RTF 和纯文本，布局数据使用本项目格式。',
  controls:{超级按钮:child('BUTTON'),高级影像框:child('SysAnimate32'),分隔条:['STATIC','WS_CHILD | 0x10'],
    超级编辑框:['RICHEDIT50W','WS_CHILD | WS_TABSTOP | WS_BORDER | WS_VSCROLL | 0x44'],
    IP编辑框:child('SysIPAddress32'),动画框:child('YcScene'),动画物体:child('YcSprite')},
  types:{超级编辑框:'ycmedia::Editor',动画框:'ycmedia::Scene',动画物体:'ycmedia::Scene',字符格式:'ycmedia::Chars',段落格式:'ycmedia::Para'},
  prefix:c=>c.ownerTypeName==='超级编辑框'?'ycmedia::editor({widget})':'ycmedia::scene({widget})',
  calls:scene,
  prepare(info,manifest){
    const defaults={4:[-1],5:[-1],47:[0,-1,0],52:[0,1],69:[0,0,-1],76:[-1,1,30,0,0,38,40,37,39,0,0],
      81:[0,'INT_MIN','INT_MIN'],82:[0,'INT_MIN','INT_MIN',0,0,1,1],92:[30],106:[0,0,0,0,0,-1],115:[0,0,0,0,0,0,1]}
    for(const c of manifest.commands){
      const i=c.commandIndex
      if(scene[i])continue
      const args=c.params.map((p,j)=>'{'+j+(p.optional?'|'+(defaults[i]?.[j]??0):'')+'}')
      scene[i]='op('+[i,...args].join(',')+')'
    }
  },
}
