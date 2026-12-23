import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const here = dirname(fileURLToPath(import.meta.url))
const baseProperties = ['左边','顶边','宽度','高度','标记','可视','禁止','鼠标指针']
const guid = /^[a-f0-9-]{36}$/i
export function convertNpk(text, lib) {
  const header = /^@@ TypeLib\s*=\s*\{([^}]+)\},([\d.]+)/mi.exec(text)
  const ocx = /^@@ (?:OCX|组件)\s*=\s*\{([^}]+)\},/mi.exec(text)
  if ((!header && !ocx) || (header && (header[1].toLowerCase() !== lib.guid || header[2] !== lib.version)) ||
      (!header && /^@@ TypeLib\s*=/mi.test(text)))
    throw Error('NPK 与类型库的 GUID 或版本不匹配')
  const rows = [...text.matchAll(/^([012]),\s*\{([^}]+)\},\s*([^,]+),\s*\{([^}]*)\},\s*\{([^}]*)\},\s*\{([^}]*)\}/gm)]
  if (!rows.length) throw Error('没有可转换的 NPK 接口')
  if (ocx || /^@@ (?:OCX|组件)\s*=/mi.test(text)) {
    // Legacy ActiveX packages identify the control by CLSID, not the LIBID.
    const id=ocx?.[1].toLowerCase()
    if(!id || !guid.test(id) || !rows.some(r=>r[1]==='1' && r[2].toLowerCase()===id) ||
       !lib.types.some(t=>t.guid===id && t.kind==='TKIND_COCLASS'))
      throw Error('NPK 与 OCX 的控件 CLSID 不匹配')
  }
  const types=[], commands={}, constants=[], eventTypes=[], bindings=[]
  let next=0
  const byName=new Map(lib.types.map(t=>[t.name,t]))
  for (const [,kind,rawId,name,...lists] of rows) {
    const id=rawId.toLowerCase()
    const type=kind==='2'?byName.get(name):lib.types.find(t=>t.guid===id)
    if(!type && kind==='0' && /^@@ 组件\s*=/m.test(text)){
      types.push({name:'',members:[]})
      next+=9+(lists[0].match(/-?\d+/g)??[]).length
      continue
    }
    if(!type) throw Error('找不到接口 '+name)
    const main=type.interfaces.find(i=>!(i.flags&2))
    const iface=main?byName.get(main.name):type
    const source=byName.get(type.interfaces.find(i=>i.flags&2)?.name)
    const [methods,props,events]=lists.map(s=>(s.match(/-?\d+/g)??[]).map(Number))
    const members=[]
    const owner=types.length
    const entry={name,members}
    types.push(entry)
    if(kind==='2'){
      for(const key of props) members.push(type.constants.find(c=>c.id===key)?.name??'')
      continue
    }
    if(kind==='0'){
      // NPK reserves nine operations for each automation object, including aliases.
      for(const [offset,method] of [[1,'释放对象'],[3,'挂接事件'],[5,'是否为空'],[6,'取对象']])
        commands[next+offset]=method
      next+=9
    }else{
      members.push(...baseProperties)
      while(members.length<13)members.push('')
    }
    const seen=new Set()
    for(const key of methods){
      const choices=iface.members.filter(m=>m.id===key)
      const member=choices.find(m=>seen.has(key)?m.invoke>=4:m.invoke<=2)??choices[0]
      if(!member && /^@@ 组件\s*=/m.test(text)){next++;continue}
      if(!member)throw Error(name+' 找不到方法 '+key)
      seen.add(key)
      commands[next]=member.invoke>=4?'置'+member.name:member.name
      bindings.push({owner,command:next++,id:key,invoke:member.invoke})
    }
    for(const key of props){
      const prop=iface.members.find(m=>m.id===key)
      // Legacy Chinese descriptors may contain properties retired by the installed control.
      // Keep their numeric slots vacant so later property references retain their IDs.
      if(!prop && /^@@ 组件\s*=/m.test(text)){members.push('');continue}
      if(!prop)throw Error(name+' 找不到属性 '+key)
      members.push(prop.name)
    }
    if(events.length && !source)throw Error(name+' 缺少事件接口')
    if(events.length && kind==='0')eventTypes.push({name:name+'事件',members:[]})
  }
  types.push(...eventTypes)
  const eventAliases=Object.fromEntries(Array.from(text.matchAll(/^##1[ \t]+(\w+\.\w+)[ \t]*=[ \t]*([^\r\n]+)/gm),m=>[m[1],m[2].trim()]))
  return {index:{types,commands,constants},bindings,...(Object.keys(eventAliases).length?{eventAliases}:{})}
}

// A standalone type library has no legacy numeric command order to preserve.
export function fromTypeLibrary(lib, visual){
  const index={types:[],commands:{},constants:[]},bindings=[]
  const controls=lib.types.filter(t=>t.kind==='TKIND_COCLASS')
  for(const t of lib.types){
    if(!['TKIND_COCLASS','TKIND_DISPATCH','TKIND_ENUM'].includes(t.kind))continue
    if(t.kind==='TKIND_DISPATCH'&&controls.some(c=>c.interfaces.some(i=>i.name===t.name&&(i.flags&2))))continue
    const main=t.interfaces.find(i=>!(i.flags&2))
    const iface=main?lib.types.find(i=>i.name===main.name):t
    if(!iface||iface.name==='IUnknown')continue
    const owner=index.types.length
    const members=visual&&t.kind==='TKIND_COCLASS'?[...baseProperties]:[]
    index.types.push({name:t.name,members})
    if(t.kind==='TKIND_ENUM'){
      members.push(...t.constants.map(c=>c.name))
      continue
    }
    for(const m of iface.members){
      if(m.id>=0x60000000 || !m.name)continue
      if(m.invoke===1){
        const command=bindings.length
        index.commands[command]=m.name
        bindings.push({owner,command,id:m.id,invoke:m.invoke})
      }else if(!members.includes(m.name))members.push(m.name)
    }
  }
  if(!index.types.length)throw Error('组件没有可公开的自动化接口')
  return {index,bindings}
}

function nativeAdapters(packages){
  const operations={},libraries={}
  let serial=1
  function operation(op,n,ret,details){
    if(n>31)throw Error('COM 参数过多')
    const code=32*(serial++)+n
    operations[code]={op,ret,...details}
    return code
  }
  for(const {key,lib,converted} of packages){
    const constructors=Object.create(null),methods=[],units=[],properties=[],constants=[],surfaces={},notifications={}
    const {types,commands}=converted.index
    const find=name=>lib.types.find(t=>t.name===name)
    const kind=d=>{
      if(d.name==='IGridppReport')return 'GridppReport'
      if(d.type==='VT_PTR')return kind(d.element)
      if(d.type==='VT_USERDEFINED' && ['TKIND_DISPATCH','TKIND_COCLASS'].includes(find(d.name)?.kind))return d.name
      return ({VT_BSTR:'文本型',VT_BOOL:'逻辑型',VT_R4:'双精度小数型',VT_R8:'双精度小数型',VT_VOID:'无返回值'})[d.type]??'整数型'
    }
    const ret=t=>({'文本型':'text','逻辑型':'int','整数型':'int','无返回值':'int','双精度小数型':'real'})[t]??'object'
    for(const [i,{name,members}] of types.entries()){
      const t=find(name)
      if(!t){
        if(name.endsWith('事件')){
          constructors[name]=operation('empty',0,'object',{})
          units.push({name,className:'',style:0})
        }
        continue
      }
      if(t.kind==='TKIND_ENUM'){
        for(const c of t.constants)constants.push([name+'.'+c.name,'整数型',String(c.value)])
        continue
      }
      if(!['TKIND_DISPATCH','TKIND_COCLASS'].includes(t.kind))continue
      const iface=t.interfaces.length?find(t.interfaces.find(it=>!(it.flags&2)).name):t
      const aliases={Initialize:'初始化事件',FetchRecord:'请求记录数据',BeforePostRecord:'提交记录之前',BeforeSort:'排序之前',ProcessBegin:'开始处理事件',ProcessEnd:'结束处理事件',GroupBegin:'开始分组事件',GroupEnd:'结束分组事件',ProcessRecord:'处理记录事件',SectionFormat:'格式化报表节',FieldGetDisplayText:'请求字段显示文字',TextBoxGetDisplayText:'请求文字框显示文字',Click:'被单击事件',ContentCellClick:'内容格被单击事件',ContentCellDblClick:'内容格被双击事件',ChartDblClickLegend:'图表图例被双击事件',ChartDblClickSeries:'图表图形被双击事件',CloseButtonClick:'关闭按钮事件',StatusChange:'状态改变'}
      const source=find(t.interfaces.find(it=>it.flags&2)?.name)
      notifications[name]=[]
      for(const m of source?.members??[]){
        const a=m.args.map(arg=>kind(arg.value))
        const mode=!a.length?0:m.name==='FetchRecord'?1:a.length===4&&a.every(x=>x==='整数型')?2:
          a.length===1&&ret(a[0])==='object'?3:a.length===1&&a[0]==='文本型'?4:
          a.length===1&&a[0]==='整数型'?6:
          a.length===3&&ret(a[0])==='object'&&a[1]==='整数型'&&a[2]==='整数型'?5:-1
        if(mode<0)continue
        const code=operation('listen',1,'int',{iid:source.guid,eventId:m.id,arity:a.length})
        notifications[name].push({name:m.name,alias:converted.eventAliases?.[source.name+'.'+m.name]||aliases[m.name],op:code,id:m.id,mode,type:a[0],params:m.args.map((arg,i)=>({name:arg.name||'参数'+(i+1),type:a[i]}))})
      }
      if(members[0]==='左边'){
        constructors[name]=operation('empty',0,'object',{})
        units.push({name,className:'STATIC',style:0x02000000})
        surfaces[name]=operation('surface',1,'int',{clsid:t.guid})
      }else constructors[name]=operation(t.kind==='TKIND_COCLASS'?'create':'empty',0,'object',{clsid:t.guid})
      if(!surfaces[name]){
        methods.push({owner:name,name:'取COM引用',op:operation('reference',1,'object',{}),params:[],ret:'COM引用',array:false,table:false})
        methods.push({owner:name,name:'释放对象',op:operation('release',1,'int',{}),params:[],ret:'无返回值',array:false,table:false})
        methods.push({owner:name,name:'是否为空',op:operation('isNull',1,'int',{}),params:[],ret:'逻辑型',array:false,table:false})
      }
      for(const b of converted.bindings.filter(b=>b.owner===i)){
        const member=iface.members.find(m=>m.id===b.id&&m.invoke===b.invoke)
        const result=member.result.type==='VT_VARIANT'?'COM变体':kind(member.result)
        const params=member.args.map(a=>{
          let t=a.value
          while(t.type==='VT_PTR')t=t.element
          return [t.type==='VT_VARIANT'||t.type==='VT_DISPATCH'?'通用型':kind(t),Number(!!(a.flags&16)),0,0]
        })
        const op=operation(b.invoke===1?'call':b.invoke===2?'get':'put',1+params.length,ret(result),{id:b.id})
        methods.push({owner:name,name:commands[b.command],paramNames:member.args.map(a=>a.name),op,params,ret:result,array:false,table:false})
      }
      for(const prop of members){
        const get=iface.members.find(m=>m.name===prop&&m.invoke===2)
        const set=iface.members.find(m=>m.name===prop&&m.invoke>=4)
        if(!get&&!set)continue
        const type=kind(get?.result??set.args.at(-1).value)
        properties.push({owner:name,name:prop,type,read:get?operation('get',1,ret(type),{id:get.id}):0,write:set?operation('put',2,'int',{id:set.id}):0})
      }
    }
    libraries[key]={dll:'yc-com-v1.dll',methods,units,properties,constants,constructors,surfaces,notifications}
  }
  libraries['yccom.npk']={dll:'yc-com-v1.dll',constructors:{'COM引用':operation('empty',0,'object',{})},methods:[{name:'是否相等',owner:'COM引用',params:[['COM引用',0,0,0]],op:operation('compare',2,'int',{}),ret:'逻辑型',array:false,table:false}],surfaces:{}}
  const variant=libraries['yccom.npk']
  variant.constructors.COM变体=operation('empty',0,'object',{})
  for(const [name,type,ret] of [['取文本','文本型','text'],['取数值','双精度小数型','real'],['取字节集','字节集','bytes']])
    variant.methods.push({name,owner:'COM变体',params:[],op:operation('variant',1,ret,{}),ret:type,array:false,table:false})
  const db='COM外部数据库'
  const core=JSON.parse(readFileSync(join(here,'../../resources/native/catalog.json'),'utf8')).krnln
  const methods=core.methods.filter(m=>[471,472,473,474,475,476,478,479,480,481,484,485,486,487].includes(m.op)).map(m=>({...m,owner:db,op:operation('query',m.params.length+1,m.ret==='文本型'?'text':'int',{id:m.op})}))
  methods.push({name:'读小数',owner:db,params:[['整数型',0,0,0],['通用型',0,0,0]],op:operation('query',3,'real',{id:485}),ret:'双精度小数型',array:false,table:false})
  methods.push({name:'读整数',owner:db,params:[['整数型',0,0,0],['通用型',0,0,0]],op:operation('query',3,'int',{id:485}),ret:'整数型',array:false,table:false})
  methods.push({name:'读字节集',owner:db,params:[['整数型',0,0,0],['通用型',0,0,0]],op:operation('query',3,'bytes',{id:485}),ret:'字节集',array:false,table:false})
  libraries['ycjet.npk']={dll:'yc-com-v1.dll',constructors:{[db]:operation('database',0,'object',{})},methods,units:[],surfaces:{}}
  const edb=JSON.parse(readFileSync(join(here,'../../resources/native/catalog.json'),'utf8')).edb
  const records='COM记录集',conn='COM数据库连接'
  const linked=libraries['ycjet.npk']
  linked.constructors[records]=operation('records',0,'object',{})
  linked.constructors[conn]=operation('database',0,'object',{})
  linked.properties=[{owner:records,name:'尾记录后',type:'逻辑型',read:operation('record',1,'int',{id:480}),write:0}]
  for(const [name,id,type] of [['首记录前',479,'逻辑型'],['字段数量',500,'整数型']])
    linked.properties.push({owner:records,name,type,read:operation('record',1,'int',{id}),write:0})
  for(const m of edb.methods.filter(m=>[14,16,25,27,29,39,40,42,43,44,47,49,52,57,58].includes(m.op))){
    const byRef=[39,40,42,43,44].includes(m.op)
    const type=({39:'text',52:'text',40:'real',44:'real'})[m.op]??'int'
    const op=operation('record',m.params.length+1,type,{id:m.op})
    if(byRef){operations[op+0x1000000]=operations[op];delete operations[op]}
    linked.methods.push({...m,op:byRef?op+0x1000000:op,owner:m.owner==='记录集'?records:conn,
      params:m.params.map(([t,...flags])=>[t==='数据库连接'?conn:t,...flags])})
  }
  return {libraries,operations}
}

export function buildHost(dir, files, arch='x86') {
  if(!['x86','x64'].includes(arch))throw Error('不支持的架构')
  const xml=files.filter(f=>!f.system).map(({file,lib})=>{
    if(!/^[\w.\u4e00-\u9fff -]+$/.test(file)||!guid.test(lib.guid)||!/^\d+\.\d+$/.test(lib.version))throw Error('无效的类型库清单')
    const classes=lib.types.filter(t=>t.kind==='TKIND_COCLASS').map(t=>{
      if(!guid.test(t.guid))throw Error('无效的 CLSID')
      return '<comClass clsid="{'+t.guid+'}" threadingModel="Apartment"/>'
    })
    return '<file name="'+file+'">'+classes.join('')+'<typelib tlbid="{'+lib.guid+'}" version="'+lib.version+'" helpdir=""/></file>'
  })
  const manifest=join(dir,'yc-com-host.manifest')
  writeFileSync(manifest,'<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1"><assemblyIdentity name="yc.ComHost" version="1.0.0.0" type="win32" processorArchitecture="'+(arch==='x64'?'amd64':arch)+'"/>'+xml.join('')+'</assembly>')
  compile('ComHost.cs',join(dir,'yc-com-host.exe'),arch,['/win32manifest:'+manifest,'/resource:'+join(dir,'operations.json')+',ops'])
}
function compile(source,out,arch,options=[]){
  const csc=join(process.env.SystemRoot,'Microsoft.NET/Framework/v4.0.30319/csc.exe')
  execFileSync(csc,['/nologo','/platform:'+arch,'/r:System.Web.Extensions.dll','/out:'+out,...options,join(here,source)],{windowsHide:true,stdio:'inherit'})
}
export function scan(binary,arch='x86'){
  const dir=mkdtempSync(join(tmpdir(),'yc-com-'))
  try {
    const exe=join(dir,'scan.exe'),out=join(dir,'library.json')
    compile('ComCatalog.cs',exe,arch)
    execFileSync(exe,[resolve(binary),out],{timeout:30000,windowsHide:true})
    return JSON.parse(readFileSync(out,'utf8'))
  } finally {rmSync(dir,{recursive:true,force:true})}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [out,...inputs]=process.argv.slice(2)
  const jetOnly=inputs.length===1 && inputs[0]==='--jet'
  if(jetOnly)inputs.pop()
  if(!out||inputs.length%2||(!inputs.length&&!jetOnly))throw Error('用法: node scripts/native/convert-com.mjs 输出目录 组件文件 配套.npk [...]')
  mkdirSync(out,{recursive:true})
  const files=[],index={}
  let arch=jetOnly?'x86':undefined
  for(let i=0;i<inputs.length;i+=2){
    const file=basename(inputs[i]),raw=inputs[i+1]==='-'
    const key=raw?file.toLowerCase().replace(/\.(ocx|dll)$/i,'.npk'):basename(inputs[i+1]).toLowerCase()
    if(!/^[\w-]+\.npk$/i.test(key)||Object.hasOwn(index,key))throw Error('无效或重复的 NPK 文件名')
    if(!/^[\w.\u4e00-\u9fff -]+\.(dll|ocx)$/i.test(file)||files.some(f=>f.file.toLowerCase()===file.toLowerCase()))throw Error('组件文件名无效或重复')
    const binary=readFileSync(inputs[i])
    if(binary.length<64||binary.readUInt16LE(0)!==0x5a4d)throw Error('不是 Windows 组件 '+file)
    const offset=binary.readUInt32LE(60)
    if(offset>binary.length-6||binary.readUInt32LE(offset)!==0x4550)throw Error('PE 头无效 '+file)
    const cpu=binary.readUInt16LE(offset+4)
    const current=cpu===0x14c?'x86':cpu===0x8664?'x64':undefined
    if(!current)throw Error('仅支持 x86/x64 组件 '+file)
    if(arch&&current!==arch)throw Error('同一组组件必须使用相同位数，请分开转换')
    arch=current
    const lib=scan(inputs[i],arch)
    const converted=raw?fromTypeLibrary(lib,/\.ocx$/i.test(file)):convertNpk(new TextDecoder('gbk').decode(readFileSync(inputs[i+1])),lib)
    index[key]=converted.index
    const sha256=createHash('sha256').update(readFileSync(inputs[i])).digest('hex')
    writeFileSync(join(out,key+'.json'),JSON.stringify({file,sha256,lib,...converted}))
    const system=resolve(inputs[i]).toLowerCase()===resolve(process.env.SystemRoot,arch==='x86'?'SysWOW64':'System32','wmp.dll').toLowerCase()
    if(!system && resolve(inputs[i])!==resolve(out,file))copyFileSync(inputs[i],join(out,file))
    files.push({file,lib,key,converted,sha256,system})
  }
  const {libraries,operations}=nativeAdapters(files)
  writeFileSync(join(out,'operations.json'),JSON.stringify(operations))
  buildHost(out,files,arch)
  const hash=name=>createHash('sha256').update(readFileSync(join(out,name))).digest('hex')
  const dll='yc-com-v1.dll',host='yc-com-host.exe'
  const runtime=resolve(here,'../../resources/native',dll)
  if(!existsSync(join(here,'com-bridge.cpp'))&&existsSync(runtime))copyFileSync(runtime,join(out,dll))
  else execFileSync(resolve(here,'../../compiler/zig/zig.exe'),['c++','-std=c++17','-target','x86_64-windows-gnu','-shared','-O1','-s',join(here,'com-bridge.cpp'),'-luser32','-lcomctl32','-lole32','-o',join(out,dll)],{windowsHide:true,stdio:'inherit'})
  const hashes={[dll]:hash(dll),[host]:hash(host)}
  for(const {file,sha256,system} of files)if(!system)hashes[file]=sha256
  writeFileSync(join(out,'com-package.json'),JSON.stringify({version:1,arch,libraries,hashes}))
  writeFileSync(join(out,'com-index.json'),JSON.stringify(index))
}
