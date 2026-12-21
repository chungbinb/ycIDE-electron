import { direct3d } from './direct3d.mjs'
export const remaining={ogrelib:direct3d}
for(const id of ['sqlite3','sqlitedb']){
  const calls={
    29:'alive()',30:'open({0|L""},{1|false})',31:'close()',32:'exec({0})',33:'statement({0})',
    36:'timeout({0})',37:'error()',38:'message()',39:'last()',44:'transaction(0,{0|L""})',
    45:'transaction(1,{0|L""})',46:'transaction(2,{0|L""})',50:'exists({0})',
    51:'=yc_ary_from_text({h}.tables({0|true},{1|true},{2|false}))',
    52:'=yc_ary_from_text({h}.query(L"SELECT * FROM "+ycsql::quote({0})).all({1|false}))',
    53:'definition({0})',54:'first({0},{2|L""}).read({1},{3})',61:'create({0},{1})',
    63:'exec(L"DROP TABLE "+ycsql::quote({0}))',64:'exec(L"DELETE FROM "+ycsql::quote({0}))',80:'exec(L"VACUUM")',
    104:'opened',105:'table({0},{1})',106:'close()',107:'go(0)',108:'go(int({h}.rows.size())-1)',
    109:'go({h}.pos+1)',110:'go({h}.pos-1)',111:'go({h}.pos+{0|1})',112:'go({0}-1)',113:'pos<0',114:'end()',
    120:'edit(false)',121:'edit(true)',122:'erase()',123:'submit()',124:'cancel()',125:'refresh()',126:'find({0})',
    135:'read({0},{1})',136:'write({0},ycsql::Value({1}))',148:'name',149:'pos+1',150:'intCount()',
    151:'=yc_ary_from_text({h}.all({0|false}))',152:'columns()',153:'=yc_ary_from_text({h}.names)',
    184:'prepare({0},{1})',185:'paramCount()',186:'=yc_ary_from_text({h}.params)',187:'bind({0},ycsql::Value({1|nullptr}))',
    189:'opened',190:'open()',191:'close()',192:'read({0},{1})',198:'go({h}.pos+1)',200:'pos<0',201:'end()',
    208:'intCount()',209:'=yc_ary_from_text({h}.all({0|false}))',210:'columns()',211:'=yc_ary_from_text({h}.names)',
  }
  for(const n of [137,215])['text','integer()','real()','real()','bytes','integer()!=0','real()','integer()','integer()','integer()'].forEach((field,i)=>{
    const expr='get({0},ycsql::Status({1|nullptr})).'+field
    calls[n+i]=i===6?'=YC_DATE({h}.'+expr+')':expr
  })
  for(const key of [52,151,209])calls[key]=calls[key].replace('yc_ary_from_text','yc_table_from_text')
  for(const key of Object.keys(calls))calls[key]=calls[key].replaceAll('ycsql','ycsql_'+id)
  remaining[id]={description:'使用 Windows SQLite 3 引擎。支持事务、参数、可编辑表和记录集。两个同名接口库请择一启用。',types:{Sqlite数据库:'ycsql_'+id+'::Database',Sqlite表:'ycsql_'+id+'::Rows',Sqlite记录集:'ycsql_'+id+'::Rows',Sqlite字段信息:'ycsql_'+id+'::Field'},calls}
}


for(const id of ['eexcel2000','eppt2000']){
  const excel=id==='eexcel2000',ns='yc'+id,app=excel?'Excel程序':'PPT程序'
  const names=excel?[app,'Excel工作簿','Excel图表']:[app,'PPT文稿','PPT播放']
  const calls={}
  remaining[id]={
    description:'通过 IDispatch 使用本机 '+(excel?'Excel':'PowerPoint')+'，需安装对应 Office 桌面应用。对象地址仅在绑定有效时可用。',
    types:Object.fromEntries(names.map(t=>[t,ns+'::Office'])),calls,prefix:()=>ns+'::instance({receiver})',
    prepare(_,m,units){
      for(const u of units)Object.assign(u,{nonVisual:true,toolboxCategory:'功能组件',supportedTargets:['windows']})
      for(const c of m.commands){
        if(c.isHidden)continue
        const i=c.commandIndex
        if(c.returnType==='对象'){c.returnType='长整数型';calls[i]='object('+i+')';continue}
        if(i===0){calls[i]='create()';continue}
        if(c.displayName==='释放'){calls[i]='release()';continue}
        if(i===(excel?6:5)||i===(excel?31:33)){calls[i]='bind({0},'+(i>30?'2':excel?'1':'{1|true}?1:0')+')';continue}
        const args=c.params.map((p,j)=>{
          const fallback=p.type==='文本型'?'L""':p.defaultValue??(p.type==='逻辑型'?'false':'-1')
          const v='{'+j+(p.optional?'|'+fallback:'')+'}'
          return p.type==='文本型'?'(const wchar_t*)('+v+')':p.type==='通用型'?ns+'::arg('+v+')':p.type==='逻辑型'?'bool('+v+')':p.type==='小数型'?'double('+v+')':'int('+v+')'
        })
        calls[i]='run('+i+',{'+args.join(',')+'})'
      }
    },
    properties:[{unit:app,member:'显示',get:ns+'::instance({n}).visible()',set:ns+'::instance({n}).visible({v})'}],
  }
}


const style='WS_CHILD | WS_TABSTOP | WS_BORDER'
const vclCalls={0:'hint({0})',1:'cell({0},{1}).text',2:'write({0},{1},{2})',3:'cell({0},{1}).data',4:'data({0},{1},{2})',
  5:'add({0},{1|-1},{2|-1},{3|0},{4|0})',6:'get({0},{1|nullptr},{2|nullptr},{3|nullptr},{4|nullptr},{5|nullptr})',
  7:'modify({0},{1|nullptr},{2|-2},{3|-2},{4|-2},{5|-2})',8:'count()',9:'color()',10:'find()',11:'dismiss()',
  12:'write({0},{1},{2})',13:'cell({0},{1}).text',26:'set({0},{1})',27:'value({0})',
  28:'select({0},{1},{2},{3})',29:'selection({0},{1},{2},{3})',30:'hasList({0})',31:'erase({0})',32:'locate({0})',
  33:'insert({0},{1},{2})',34:'file()'}
for(const [j,key] of ['type','choices','locked','mask','key','limit'].entries()){
  vclCalls[14+j*2]='change({0},&ycvcl::Row::'+key+',{1})'
  vclCalls[15+j*2]='row({0}).'+key
}
for(const id of ['vclbase','jedi']){
  const v=id==='vclbase',ns=v?'ycvcl':'ycjedi',types={},controls={},properties=[]
  const classes=v?{VCL表格:'YcVclGrid',键值编辑器:'YcVclKeys',VCL高级组合框:'COMBOBOX',带标签编辑框:'EDIT',掩码编辑框:'EDIT',位图按钮:'BUTTON',单选分组框:'BUTTON',GIF动画按钮:'BUTTON',热键框:'msctls_hotkey32'}:
    {文件名编辑框:'YcJediFile',目录编辑框:'YcJediDir',带按钮编辑框:'YcJediEdit',字体选择框:'COMBOBOX',鼠标手势框:'YcJediGesture'}
  const dialogs=['选择颜色对话框','寻找文本对话框','打开图片文件对话框','每日一贴','单一实例']
  remaining[id]={
    description:v?'Win32 表格、键值编辑器、组合框、颜色与文件对话框。':'鼠标手势跟踪、路径选择、提示文件及带按钮编辑框。',
    types,controls,properties,
    calls:v?vclCalls:{0:'start({0},{1})',1:'finish()',2:'track({0},{1})',3:'press(0)',4:'press(1)',5:'load({0})',6:'save({0})',7:'show()',8:'press(2)'},
    prefix:c=>ns+'::get('+(dialogs.includes(c.ownerTypeName)?'{receiver}':'{widget}')+')',
    prepare(_,m,units){
      for(const u of units){
        types[u.name]=ns+'::Control'
        if(dialogs.includes(u.name))Object.assign(u,{nonVisual:true,toolboxCategory:'功能组件',supportedTargets:['windows']})
        else{
          const cls=classes[u.name]||'STATIC'
          controls[u.name]=[cls,style+(cls==='COMBOBOX'?' | CBS_DROPDOWN | WS_VSCROLL':cls==='EDIT'?' | ES_AUTOHSCROLL':u.name==='单选分组框'?' | BS_GROUPBOX':'')]
        }
      }
      for(const [unit,member,field,text] of v?[['选择颜色对话框','颜色','rgb'],['寻找文本对话框','寻找文本','needle',1],['打开图片文件对话框','文件名','path',1],['VCL表格','行数','rows'],['VCL表格','列数','cols']]:
        [['每日一贴','提示内容','tips',1],['每日一贴','窗口标题','title',1],['鼠标手势框','正在检测','tracking'],['鼠标手势框','检测单位','unit'],['鼠标手势框','手势','gesture',1]]){
        const target=ns+'::get('+(dialogs.includes(unit)?'{n}':'(void*){h}')+').'+field
        properties.push({unit,member,get:text?'YC_TEXT('+target+')':target,set:target+'='+(text?'{vtext}':'{v}')})
      }
    }
  }
}


const glCalls={}
remaining.opengl={
  types:{像素格式:'ycgl::Format'},structs:['像素格式'],description:'Win32 WGL、OpenGL 1.1 与 GLU。设备及绘图上下文使用长整数。',calls:glCalls,
  prepare(_,m){
    const overrides={0:'choose',1:'set',2:'create',3:'current',4:'destroy',5:'dc',7:'release',18:'load',19:'multiply',26:'clip',29:'stipple',38:'swap',61:'tex1',62:'tex2',65:'textures',67:'bitmap',75:'lists',77:'bits',79:'align',81:'lead',82:'font',101:'error',103:'model',108:'curve',112:'surface',117:'remove',122:'pick',123:'project',124:'unproject',125:'tga'}
    const rename={10:'glTranslated',11:'glRotated',12:'glScaled',23:'glVertex3d',24:'glRectd',48:'glColor4d',49:'glIndexf',52:'glLightf',53:'glLightModelf',54:'glMaterialf',56:'glFogf',57:'glNormal3d',60:'glTexParameterf',63:'glTexCoord2d',64:'glTexEnvf',66:'glTexGend',76:'glRasterPos2d',109:'glEvalCoord1d',110:'glMapGrid1d',113:'glEvalCoord2d',114:'glMapGrid2d'}
    for(const c of m.commands){
      const k=c.commandIndex;if(c.isHidden)continue
      if(k===2||k===5)c.returnType='长整数型'
      if(k===117)c.params[1].isArray=true
      if(k===65)c.params[1].isArray=true
      if([0,1,2,3,4,5,7,38,82].includes(k))c.params[0].type='长整数型'
      if([3,7].includes(k))c.params[1].type='长整数型'
      const args=c.params.map((p,i)=>'{'+i+(p.optional?'|'+(p.defaultValue??(k===12||k===45||k===48&&i===3?1:0)):'')+'}')
      const fn=overrides[k]?'ycgl::'+overrides[k]:rename[k]||c.commandId.split('.')[1]
      let call=fn+'('+args.join(',')+')'
      if(k===64)call='glTexEnvf(GL_TEXTURE_ENV,{0},{1})'
      if(k>=83&&k<=100||k===104||k===105)call='ycgl::solid('+[k,...args].join(',')+')'
      if([71,73,74,78,80,106,118,121].includes(k))call='('+call+',glGetError()==GL_NO_ERROR)'
      glCalls[k]='='+call
    }
  }
}


const javaCalls={
  1:'create({0|L""},{1|L""})',5:'version()',7:'find({0})',8:'define({0},{1|0},{2})',9:'ref(10,{0})',10:'ref(27,{0})',
  11:'construct({0},{1},{2|ycjava::Args()})',12:'ref(31,{0})',13:'test(32,{0},{1})',14:'test(24,{0},{1})',15:'test(11,{0},{1})',
  16:'ref(21,{0})',17:'drop(22,{0})',18:'drop(23,{0})',
  40:'string({0|L""})',41:'length({0},164)',42:'text({0},ycjava::Status({1|nullptr}))',48:'length({0},171)',
  49:'array({0},{1})',50:'element({0},{1},{2})',51:'store({0},{1},{2})',
  52:'objects({0},{1},{2})',53:'at({0},{1})',54:'assign({0},{1},{2})',
  55:'action(13,{0})',56:'raise({0|0},{1|L""})',57:'pending()',58:'exception()',59:'clear(true)',60:'message()',61:'clear(false)',
  62:'fatal({0|L""})',63:'action(217,{0})',64:'action(218,{0})'
}
for(const [i,slot] of [[19,94],[24,144],[29,33],[36,113]])javaCalls[i]='id('+slot+',{0},{1},{2})'
for(const i of [20,22,25,27]){
  javaCalls[i]='read({0},{1},{2})'
  javaCalls[i+1]='write({0},{1},{2})'
}
for(const i of [30,33,37]){
  const prefix=i===33?'{0},{1},{2}':'{0},0,{1}',n=i===33?3:2
  for(let j=0;j<3;j++)javaCalls[i+j]='invoke('+prefix+','+(j===2?'nullptr':'{'+n+'}')+',{'+(j===2?n:n+1)+'|ycjava::Args()})'
}
remaining.javalib={description:'Windows x64 JNI。运行时通过 JAVA_HOME 或 JDK_HOME 定位 jvm.dll。引用编号仅限当前线程。',types:{Java虚拟机:'ycjava::Java',Java本地接口:'ycjava::Java'},calls:javaCalls,
  prepare(_,m){for(const c of m.commands)if([11,30,31,32,33,34,35,37,38,39].includes(c.commandIndex))c.params.at(-1).repeatable=true}
}


const mysqlCalls={
  1:'connect({0|L"localhost"},{1|L""},{2|L""},{3|L""},{4|3306})',2:'close({0})',3:'query({0},{1})',4:'result({0})',5:'freeResult({0})',
  6:'read({0},{1},{2})',7:'count({0})',10:'move({0},0,1)',11:'move({0},{1},0)',12:'move({0},0,0)',13:'move({0},0,2)',
  14:'columns({0})',15:'column({0},{1},{2})',16:'index({0},{1},{2})',17:'selectRows({0},{1},{2},{3},{4})',
  18:'query({0},L"INSERT INTO "+ycmy::name({1})+L" SET "+(const wchar_t*)({2}))',
  19:'query({0},L"UPDATE "+ycmy::name({1})+L" SET "+(const wchar_t*)({2})+ycmy::where({3}))',
  20:'query({0},L"DELETE FROM "+ycmy::name({1})+ycmy::where({2}))',21:'width({0},{1})',22:'type({0},{1})',
  23:'info({0},0,{1})',24:'info(0,1,{0})',25:'query({0},L"CREATE DATABASE "+ycmy::name({1}))',
  26:'query({0},L"DROP DATABASE "+ycmy::name({1}))',27:'exists({0},L"SHOW DATABASES",{1})',28:'query({0},L"SHOW DATABASES")',
  29:'create({0},{1},{2})',30:'alter({0},{1},{2},{3},{4})',31:'query({0},L"DROP TABLE "+ycmy::name({1}))',
  32:'exists({0},L"SHOW TABLES",{1})',33:'query({0},L"SHOW TABLES")',34:'user({0},0,{2},{1},{3},{4},{5},{6})',
  35:'user({0},1,{1},{2})',36:'user({0},2,{1},{2})',37:'query({0},L"SELECT User,Host FROM mysql.user")',38:'user({0},3,{1},{2},L"",{3},{4},{5})',
  39:'query({0},L"CREATE INDEX "+ycmy::name({3})+L" ON "+ycmy::name({1})+L" ("+ycmy::name({2})+L")")',
  40:'query({0},L"DROP INDEX "+ycmy::name({2})+L" ON "+ycmy::name({1}))',41:'info({0},2,{1})',
  42:'query({0},L"START TRANSACTION")',43:'query({0},L"COMMIT")',44:'query({0},L"ROLLBACK")',
  45:'literal({0},{1|12})',46:'blob({0},{1},{2},{3|L""},{4|ycmy::Bytes()})',47:'null({0},{1})',
  48:'query({0},L"USE "+ycmy::name({1}))',49:'close({0})',51:'affected({0})'
}
remaining.mysql={
  types:{字段信息类型:'ycmy::Field',表更改信息类型:'ycmy::Alter'},structs:['字段信息类型','表更改信息类型'],
  description:'通过系统已注册的 64 位 MySQL Unicode ODBC 驱动访问 MySQL。记录位置和字段序号从 0 开始。',calls:mysqlCalls,
  prepare(_,m){
    for(const c of m.commands){
      if([41,42,44].includes(c.commandIndex))c.displayName='MySQL'+c.displayName
      for(const p of c.params)p.type=p.type.replace(/^字段信息类$/,'字段信息类型').replace(/^表更改信息类$/,'表更改信息类型')
    }
    for(const k of Object.keys(mysqlCalls))if(!mysqlCalls[k].startsWith('='))mysqlCalls[k]='=ycmy::'+mysqlCalls[k]
  },
}


const dxCalls={}, dxTypes={矩形:'ycdx::Rect',调色板单元:'ycdx::Color'}
remaining.edirectx={
  description:'Win32 位图页面、软件精灵和滚动绘制，输入使用 XInput，声音使用 DirectSound 和 MCI。',
  types:dxTypes,structs:['矩形','调色板单元'],calls:dxCalls,
  prefix:c=>c.ownerTypeName==='输入设备'?'ycdx::device({receiver})':'{h}',
  prepare(info,m,units){
    for(const u of units)Object.assign(u,{nonVisual:true,toolboxCategory:'功能组件',supportedTargets:['windows']})
    for(const c of m.commands)if(!c.isHidden)dxTypes[c.ownerTypeName]='ycdx::Object'
    for(const c of m.commands){
      if(c.isHidden)continue
      const k=c.commandIndex,t=c.ownerTypeName
      if(!info.dataTypes.some(v=>v.name===t))info.dataTypes.push({name:t,isWindowUnit:false,englishName:'DX'+k})
      dxTypes[t]='ycdx::Object'
      if([14,33,34,63,64,195,213].includes(k))c.params[0].type='长整数型'
      const args=c.params.map((p,i)=>{
        const d=p.type==='矩形'?'ycdx::Rect()':p.defaultValue??([149,150].includes(k)?1:[142,143,144,145,153].includes(k)?128:0)
        const v='{'+i+(p.optional?'|'+d:'')+'}'
        if(p.isVariable&&p.type==='文本型')return 'ycdx::output('+v+')'
        if(p.isVariable&&!p.isArray)return 'ycdx::out('+v+')'
        if(p.type==='文本型')return '(const wchar_t*)('+v+')'
        if(p.isArray||p.type==='矩形'||dxTypes[p.type])return v
        return '(double)('+v+')'
      })
      dxCalls[k]='run('+k+',{'+args.join(',')+'})'+({'逻辑型':'.ok()','无返回值':'','页面':'.object','精灵':'.object','字节型数组':'.array','小数型':'.n','双精度小数型':'.n'}[c.returnType]??'.integer()')
    }
  }
}


remaining.btdownload={
  types:{BT下载:'ycbt::Task',任务信息:'ycbt::Request',下载设置信息:'ycbt::Config',发布文件信息:'ycbt::Info'},
  structs:['任务信息','下载设置信息','发布文件信息'],
  description:'本地制做、分析及校验 v1 发布文件。下载需启动本机 aria2 XML-RPC 服务（6800）并配置 YC_ARIA2_SECRET。',
  calls:{2:'start({0})',3:'action(3)',4:'resume({0|ycbt::Bytes()})',5:'action(5)',6:'connections(1,{0|L""},{1|0})',7:'connections(-1,L"",0)',
    8:'speed(false)',9:'speed(true)',13:'=ycbt::inspect({0})',14:'=ycbt::make({0|2},{1},{2},{3},{4},{5|L""},{6|L"ebit"})',
    18:'limit(false,{0})',19:'limit(true,{0})',20:'=ycbt::configure({0})',21:'snapshot({0})',
    22:'=ycbt::verify({0},{1},{2|L""},{3},{4},{5},ycbt::callback({6|nullptr}))',23:'number()',24:'stopped()',25:'=ycbt::proxy({0},{1|80})',26:'tracker({0},{1|0})'}
}
