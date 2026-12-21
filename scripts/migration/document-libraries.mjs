const result=i=>'ycxml::status({'+i+'|nullptr})'
const xml={
  0:'create({0})',1:'load({0})',2:'save({0},{1|L"gb18030"},{2|L"\\r\\n"},{3|L"\\t"})',3:'reset()',
  4:'output({0},0)',5:'size({0},{1})',7:'output({1},1,{0})',8:'binary({0},{1})',10:'output({2},2,{0},{1})',
  11:'insert({0},{1},{2},{3|false})',12:'attr({0},{1},{2},0)',13:'remove({0},false)',14:'attr({0},{1},L"",1)',
  15:'rename({0},{1})',16:'set({0},{1},{2|false},false)',17:'putBinary({0},{1})',18:'attr({0},{1},{2},2)',
  19:'attr({0},{1},{2},3)',20:'remove({0},true)',22:'set({0},{1},{2|false},true)',23:'=ycxml::Tree::match({0},{1})',
  30:'get(0,L"",L"",'+result(0)+')',31:'count({0},false,'+result(1)+')',33:'get(1,{0},L"",'+result(1)+')',
  34:'bytes({0},'+result(1)+')',35:'count({0},true,'+result(1)+')',37:'get(2,{0},{1},'+result(2)+')',
  38:'data({0|L"gb18030"},{2|L"\\r\\n"},{3|L"\\t"},'+result(1)+')',39:'get(3,{0},L"",'+result(1)+')',
}
for(const [i,k] of [[6,0],[9,1],[21,2]])xml[i]='=([&](){ bool ok=false; auto v={h}.list({0},'+k+',&ok); if(ok){1}=yc_ary_from_text(v); return ok; }())'
for(const [i,k] of [[32,0],[36,1]])xml[i]='=yc_ary_from_text({h}.list({0},'+k+','+result(1)+'))'
export const documents={
  exmlparser:{
    description:'MSXML 6 解析 XML，禁用 DTD 和外部实体。支持名称、@索引、批量通配符、CDATA 和 Base64。',
    types:{XML树:'ycxml::Tree'},calls:xml,
  },
}

function dispatchHandles(_,manifest){
  for(const c of manifest.commands)if(c.returnType==='对象'){
    c.returnType='长整数型'
    c.summary+=' 返回借用的 IDispatch 地址，在组件释放或切换对象后失效。'
  }
}
documents.eword2000={
  description:'使用本机 Microsoft Word 的 COM 自动化接口，需单独安装 Word。对象地址为长整数型。',
  types:{Word程序:'ycword::Word',Word文档集:'ycword::Word',Word图形:'ycword::Word'},
  prepare(info,m,units){
    dispatchHandles(info,m)
    for(const u of units)Object.assign(u,{nonVisual:true,toolboxCategory:'功能组件',supportedTargets:['windows']})
  },
  prefix:()=> 'ycword::instance({receiver})',
  calls:{
    0:'create()',1:'release()',2:'object(2)',3:'quit()',4:'activate()',5:'bind({0},{1|true})',6:'release()',7:'macro({0})',
    8:'object(8)',9:'object(9)',10:'object(10)',11:'add()',12:'open({0})',13:'save({0})',14:'preview(true)',15:'preview(false)',
    16:'print({0|true},{1|false},{2|0},{3|L""},{4|L""},{5|L""},{6|0},{7|1},{8|L""},{9|0},{10|false},{11|false},{12|1},{13|1},{14|0},{15|0})',
    18:'type({0|0},{1|L""})',19:'select()',20:'go({0},{1},{2},{3|L""})',
    21:'move(0,{0|1},{1|1},{2|0})',22:'move(1,{0|1},{1|1},{2|0})',23:'move(2,{0|5},{1|1},{2|0})',24:'move(3,{0|5},{1|1},{2|0})',
    25:'shapes({0})',26:'release()',27:'object(27)',28:'picture({0},{1|false},{2|true},{3|0},{4|0},{5|100},{6|100})',
    29:'shape({0|1},{1|0},{2|0},{3|100},{4|100})',30:'box({0},{1|3},{2|0},{3|0},{4|100},{5|100})',
    31:'art({0},{1|0},{2|L"宋体"},{3|36},{4|false},{5|false},{6|0},{7|0})',32:'close()',
  },
  properties:[['Word程序','是否已创建','object(2)!=0'],['Word程序','显示','visible()','visible({v})'],['Word程序','版本','version()'],
    ['Word文档集','文档数量','count()'],['Word文档集','内容','content()','content({vtext})']].map(([unit,member,get,set])=>{
      const prefix='ycword::instance({n}).'
      return {unit,member,get:['版本','内容'].includes(member)?'YC_TEXT('+prefix+get+')':prefix+get,set:set?prefix+set:undefined}
    }),
}
documents.htmlview={
  description:'Windows WebBrowser ActiveX 组件，依赖系统 MSHTML，支持导航、CHM、POST 和文档查询。',
  types:{超文本浏览框:'ychtml::Browser'},controls:{超文本浏览框:['YcHtmlView','WS_CHILD | WS_TABSTOP | WS_CLIPCHILDREN']},
  prefix:()=> 'ychtml::browser({widget})',prepare:dispatchHandles,
  calls:{0:'execute({0})',1:'navigate({0},{1|L""},{2|L""})',2:'type()',3:'busy()',4:'ready()',
    8:'post({0},{1},{2|L"Content-Type: application/x-www-form-urlencoded"})',11:'object(false)',12:'object(true)'},
  properties:[['地址','location(false)','navigate({vtext},L"",L"")'],['标题','location(true)'],['静默','flag(true)','flag(true,{v})'],['离线浏览','flag(false)','flag(false,{v})']].map(([member,get,set])=>{
    const p='ychtml::browser((void*){h}).'
    return {unit:'超文本浏览框',member,get:get.startsWith('location')?'YC_TEXT('+p+get+')':p+get,set:set?p+set:undefined}
  }),
}

documents.esslayer={
  description:'Windows Schannel TLS 保密通讯，服务端绑定 Windows CNG 密钥，客户端固定服务器证书。与原版 RSA/RC4/DES 协议不互通。',
  types:{保密服务器:'yctls::Endpoint',保密客户端:'yctls::Endpoint'},
  prepare(info,m){
    const set=(i,j,name,description)=>Object.assign(m.commands[i].params[j],{name,description})
    set(3,0,'证书文件','服务器 DER 证书文件路径。')
    set(3,1,'密钥名称','当前用户 Microsoft Software Key Storage Provider 中与证书匹配的密钥名。')
    set(15,0,'服务器证书','受信任的服务器 DER 编码证书文件路径，须通过可信渠道取得。')
    set(15,1,'服务器名称','与证书匹配的服务器 DNS 名称。')
    set(16,0,'TLS模式','0 为系统强加密模式，1 为 TLS 1.2。')
    for(const i of [3,15,16])m.commands[i].summary='使用 Windows Schannel。'+m.commands[i].params.map(p=>p.description).join('')
  },
  calls:{
    1:'start({0},{1})',2:'stop()',3:'credentials({0},{1},true)',4:'send({0},yctls::binary({1}))',
    5:'message()',6:'client()',7:'address({0})',8:'read({0})',9:'disconnect({0})',
    15:'credentials({0},{1},false)',16:'mode({0})',17:'connect({0},{1},{2},{3|0})',18:'stop()',19:'message()',20:'read({0})',21:'send(0,yctls::binary({0}))',
  },
}

const officeCalls={}
documents.eoalib={
  description:'办公组件提供工作表、页面、图形、表格与修订。支持本项目 YCOA 文件及 UTF-8 文本，不能直接读取旧 EWD。',
  controls:{办公组件:['YcOffice','WS_CHILD | WS_TABSTOP | WS_BORDER']},
  types:{办公组件:'ycoa::Document',页面接口:'ycoa::Document',工作表接口:'ycoa::Document',对象接口:'ycoa::Document',
    表格接口:'ycoa::Document',修订接口:'ycoa::Document',页面边距:'ycoa::Margin'},
  prefix:c=>c.ownerTypeName==='办公组件'?'ycoa::get({widget})':'{h}',
  calls:officeCalls,
  prepare(info,manifest,units){
    for(const u of [...units,...info.dataTypes])if(u.name==='办公组件')u.description=documents.eoalib.description
    manifest.commands[0].summary='打开本地 YCOA 文档或 UTF-8 文本文件。密码保护使用当前 Windows 用户的 DPAPI。'
    manifest.commands[9].summary='切换文档只读保护。'
    manifest.commands[6].params[0].description='临时目录中的文件名，不含目录。'
    for(const i of [248,249])manifest.commands[i].summary='返回本地印章标识，不提供旧版印章防伪认证。'
    for(const c of manifest.commands){
      if(c.isHidden)continue
      const i=c.commandIndex
      if(c.returnType.endsWith('接口')){officeCalls[i]='share()';continue}
      if(i===233){officeCalls[i]='=yc_ary_from_text(ycoa::fonts())';continue}
      const args=c.params.map((p,j)=>{
        const v='{'+j+(p.optional?'|'+(p.type==='文本型'?'L""':p.isVariable?'nullptr':p.defaultValue??'-1'):'')+'}'
        if(p.isVariable)return 'ycoa::output('+v+')'
        if(p.type==='文本型')return '(const wchar_t*)('+v+')'
        if(p.type==='字节集'||p.type==='页面边距')return v
        return '(double)('+v+')'
      })
      const field={文本型:'.text',逻辑型:'.truth()',字节集:'.bytes',页面边距:'.margin',双精度小数型:'.number',无返回值:''}[c.returnType]??'.integer()'
      officeCalls[i]='run('+i+',{'+args.join(',')+'})'+field
    }
  },
}
