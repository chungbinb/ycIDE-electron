import { moduleTemplate, moduleTestTemplate } from '../../src/shared/modules'
import { createInterface } from 'node:readline'
import { createServer } from 'node:http'
import { fork } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { basename,dirname,isAbsolute,join,relative,resolve,sep } from 'node:path'
import { existsSync,readdirSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { mcpProtocol,type McpTask } from '../../src/main/mcpProtocol'
import { executeTool,listTools,validToolArgs } from '../../src/main/openCodeTools'
import { agentProjectInfo } from '../../src/shared/agentProject'
import { parseEppFile } from '../../src/main/compilers/project'
import type { LibraryCommand,LibraryDataType,LibraryWindowUnit } from '../../src/main/libraryManager'
import { appendEvent,changeForm,readProperty,resolveUnit } from '../../src/renderer/src/workbench/agentDesigner'
import { queryLibrary } from '../../src/renderer/src/workbench/agentLibrary'
import { version } from '../../package.json'
import type { OpenCodeToolResult } from '../../src/shared/openCode'

const {values:flags,positionals}=parseArgs({allowPositionals:true,options:{
  approve:{type:'string'},workspace:{type:'string'},project:{type:'string'},arch:{type:'string',default:'x64'},
  'allow-write':{type:'boolean'},'allow-build':{type:'boolean'},static:{type:'boolean'},
  http:{type:'string'},help:{type:'boolean'}
}})
if(flags.help){
  console.error('node out/mcp/ycide-mcp.cjs serve --workspace DIR [--project RELATIVE.epp] [--approve ask|session|allow] [--allow-write] [--allow-build] [--static] [--arch x64|x86] [--http 0]')
  process.exit(0)
}
if(positionals.length>1||(positionals.length && positionals[0]!=='serve')||!flags.workspace||!['x64','x86'].includes(flags.arch))
  throw Error('请用 serve --workspace 指定工作区，--arch 可选 x86 或 x64。')
const root=realpathSync(flags.workspace)
if(!lstatSync(root).isDirectory())throw Error('工作区必须是现有目录。')
const appPath=resolve(__dirname,'../..')
type Catalog={units:LibraryWindowUnit[];commands:LibraryCommand[];types:LibraryDataType[]}
let cached:Catalog|undefined
function catalog():Catalog {
  return cached??=JSON.parse(readFileSync(join(__dirname,'catalog.json'),'utf8')) as Catalog
}
// Reserve stdout exclusively for JSON-RPC.
console.log=console.info=console.warn=console.error
let project=''
let latestDiagnostics:unknown=[]
const writable=new Set(['create_project','write_source','edit_source','set_property','add_control','add_event'])
const builds=new Set(['compile','get_errors'])
const approval=flags.approve??'ask'
if(!['ask','session','allow'].includes(approval))throw Error('无效审批模式。')
const interactive=flags.http!==undefined && (flags.approve!==undefined || !!process.stdin.isTTY)
const canRequest=interactive || approval==='allow'
const permissions={write:!!flags['allow-write']||canRequest,build:!!flags['allow-build']||canRequest}
const grants=new Set<string>()
async function authorize(name:string,input:Record<string,unknown>,task:McpTask){
  const kind=writable.has(name)?'write':builds.has(name)?'build':null
  if(!kind||approval==='allow'||flags[kind==='write'?'allow-write':'allow-build']||grants.has(kind))return
  if(!interactive||process.stdin.readableEnded)throw Error('没有可用的本地审批终端。')
  const lines=createInterface({input:process.stdin,terminal:false})
  const signal=AbortSignal.any([task.signal,AbortSignal.timeout(60000)])
  const close=()=>lines.close()
  signal.addEventListener('abort',close,{once:true})
  try{
    const prompt=JSON.stringify({root,project,name,input}).slice(0,1400)
    console.error('授权 '+(approval==='session'?'本次服务工作区全部 '+kind:'仅此次操作')+'？输入 yes 同意 '+prompt)
    const answer=await new Promise<string>(resolve=>{
      lines.once('line',resolve)
      lines.once('close',()=>resolve(''))
    })
    if(signal.aborted||answer.trim()!=='yes')throw Error('本地审批拒绝或超时。')
    if(approval==='session')grants.add(kind)
  }finally{
    signal.removeEventListener('abort',close)
    lines.close()
  }
}
const ok=(data:unknown)=>({ok:true,data})

function local(base:string,path:string) {
  if(!path||isAbsolute(path)||/[:\0]/.test(path)||path.split(/[\\/]/).some(p=>p==='..'||/[. ]$/.test(p)))
    throw Error('仅允许工作区内的相对路径。')
  const target=resolve(base,path)
  const rel=relative(base,target)
  if(!rel||isAbsolute(rel)||rel.startsWith('..'+sep))throw Error('超出工作目录。')
  let cursor=base
  for(const part of rel.split(sep)){
    cursor=join(cursor,part)
    const stat=lstatSync(cursor,{throwIfNoEntry:false})
    if(stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink>1))throw Error('不允许链接文件或目录。')
  }
  return target
}
function verify(file:string){
  if(!file)throw Error('请先创建或打开工程。')
  const safe=local(root,relative(root,file))
  if(!/\.epp$/i.test(safe)||!lstatSync(safe).isFile())throw Error('需要 .epp 文件。')
  const info=parseEppFile(safe)
  if(!info)throw Error('无法读取工程。')
  if(info.modules?.length)throw Error('独立服务暂不加载外部模块。')
  for(const f of info.files)local(info.projectDir,f.fileName)
  return info
}
function open(path:string){
  const file=local(root,path)
  verify(file)
  project=file
  latestDiagnostics=[]
  return ok({projectDir:dirname(file),eppPath:file})
}
if(flags.project)open(flags.project)
function create(input:Record<string,unknown>){
  const {name,type,uiProvider,module:options}=agentProjectInfo(input)
  const parent=input.path===undefined?root:local(root,String(input.path))
  const dir=local(parent,name)
  if(!lstatSync(parent).isDirectory()||existsSync(dir))throw Error('父目录无效或工程已存在，禁止覆盖。')
  mkdirSync(dir)
  const window=type==='windows-app'
  const source=options?'程序集1.eyc':window?'_启动窗口.eyc':name+'.eyc'
  const manifest=['# YiCode Project File','Version=1','ProjectName='+name,
    'OutputType='+(options?'Module':window?'WindowsApp':type==='console'?'Console':'DynamicLibrary'),'Platform=windows']
  if(options)manifest.push('Compiler=ycide.native','ModuleOptions='+JSON.stringify(options))
  if(window){
    writeFileSync(join(dir,'_启动窗口.efw'),JSON.stringify({type:'window',name:'_启动窗口',title:name,
      width:592,height:384,sourceFile:source,controls:[]},null,2),{flag:'wx'})
    manifest.push('UiProvider='+uiProvider,'File=EFW|_启动窗口.efw|1')
  }
  writeFileSync(join(dir,source),options?moduleTemplate(options.language):window?'.版本 2\n.程序集 窗口程序集_启动窗口\n\n':
    '.版本 2\n.程序集 程序集\n\n.子程序 _启动子程序\n\n',{flag:'wx'})
  manifest.push('File=EYC|'+source+'|'+(window?'0':'1'))
  if(options){
    writeFileSync(join(dir,'模块测试.eyc'),moduleTestTemplate(options.language),{flag:'wx'})
    manifest.push('ModuleTest=模块测试.eyc','File=EYC|模块测试.eyc|0')
  }
  const file=join(dir,name+'.epp')
  writeFileSync(file,manifest.join('\n')+'\n',{flag:'wx'})
  project=file
  latestDiagnostics=[]
  return ok({status:'created',projectDir:dir,eppPath:file,source})
}
function replace(file:string,before:Buffer,content:string){
  if(Buffer.byteLength(content)>1048576)throw Error('文件超过 1 MiB。')
  const temp=file+'.'+randomUUID()+'.tmp'
  writeFileSync(temp,content,{flag:'wx'})
  try{
    if(!before.equals(readFileSync(file)))throw Error('磁盘内容已变化，请重新读取。')
    renameSync(temp,file)
  } finally {if(existsSync(temp))unlinkSync(temp)}
  return ok({saved:true,path:relative(dirname(project),file)})
}
function build(checkOnly:boolean,staticLink:boolean,arch:string,task:McpTask,packageModule=false):Promise<OpenCodeToolResult>{
  if(packageModule)staticLink=false
  const info=verify(project)
  const projectDir=info.projectDir
  const directory=local(projectDir,'build/native/windows-'+arch)
  // Reject linked output subdirectories as well as linked source files.
  const scan=(dir:string)=>{
    if(!existsSync(dir))return
    for(const item of readdirSync(dir,{withFileTypes:true})){
      const path=local(projectDir,relative(projectDir,join(dir,item.name)))
      if(item.isDirectory())scan(path)
    }
  }
  scan(directory)
  return new Promise((resolveJob,reject)=>{
    const child=fork(join(__dirname,'compiler.cjs'),[],{cwd:appPath,stdio:['ignore','ignore','inherit','ipc']})
    let result:OpenCodeToolResult|undefined
    let failure:Error|undefined
    const stop=()=>child.kill()
    const timeout=setTimeout(()=>{failure=Error('编译超时，已终止编译进程。');stop()},120000)
    task.signal.addEventListener('abort',stop,{once:true})
    child.on('error',e=>{failure=e})
    child.on('message',(m:any)=>{
      if(m.progress)task.progress(m.progress)
      if(m.result)result={ok:checkOnly||!!m.result.success,data:{...m.result,diagnostics:m.result.diagnostics??[],staticLink,arch}}
    })
    child.once('close',()=>{
      clearTimeout(timeout)
      task.signal.removeEventListener('abort',stop)
      if(failure||!result||task.signal.aborted)reject(failure??Error('编译已终止。'))
      else { latestDiagnostics=(result.data as {diagnostics:unknown}).diagnostics; resolveJob(result) }
    })
    task.progress('启动原生编译进程 '+child.pid)
    child.send({projectDir,projectFile:basename(project),mode:'compile',arch,checkOnly,
      target:packageModule?{outputType:'Module',staticLink:false,packageModule:true}:staticLink?{outputType:'Project',staticLink:true}:undefined})
  })
}

const base=listTools().filter(t=>!['debug','run','save_file'].includes(t.name))
const tools:Array<{name:string;description:string;inputSchema:{type:string;required:string[];properties:Record<string,object>;additionalProperties:boolean}}> = [
  ...base.map(t=>{
    if(t.name==='create_project')return {...t,description:'在工作区下新建并打开 Windows 工程，path 可选，必须为已存在的相对父目录。'}
    if(t.name==='compile')return {...t,description:'原生编译当前磁盘工程，返回 outputFile 和诊断。packageModule=true 可生成 yc 模块本地分发包，outputFiles 包含全部产物。',inputSchema:{...t.inputSchema,
      properties:{...t.inputSchema.properties,arch:{type:'string',enum:['x86','x64']}}}}
    return {...t,description:t.description.replace('含编辑器未保存内容','从磁盘读取').replace('由 IDE 管理授权并应用到编辑器，不自动保存。','自动保存到磁盘。')}
  }),
  {name:'get_state',description:'当前工程、工作区与授权状态。',inputSchema:{type:'object',properties:{} as Record<string,object>,required:[],additionalProperties:false}},
  {name:'open_project',description:'打开工作区相对路径指定的 .epp 工程。',inputSchema:{type:'object',properties:{path:{type:'string'}} as Record<string,object>,required:['path'],additionalProperties:false}},
  {name:'write_source',description:'整体替换已登记的 UTF-8 源文件并保存，可用 expected 指定预期原文。',inputSchema:{
    type:'object',properties:{path:{type:'string'},content:{type:'string'},expected:{type:'string'}},required:['path','content'],additionalProperties:false}}
].filter(t=>(permissions.write||!writable.has(t.name))&&(permissions.build||!builds.has(t.name)))

async function call(name:string,input:Record<string,unknown>,task:McpTask):Promise<OpenCodeToolResult>{
  if(name==='latest_diagnostics')return ok(latestDiagnostics)
  const tool=tools.find(t=>t.name===name)
  if(!tool||!validToolArgs(tool.inputSchema,input))throw Error('工具未授权或参数无效。')
  await authorize(name,input,task)
  if(task.signal.aborted)throw Error('请求已取消。')
  if(name==='get_state')return ok({workspace:root,project,permissions,approval,grants:[...grants],arch:flags.arch,staticLink:!!flags.static})
  if(name==='open_project')return open(String(input.path))
  if(name==='create_project')return create(input)
  if(builds.has(name))return build(name==='get_errors',name==='compile'&&Boolean(input.staticLink??flags.static),String(input.arch??flags.arch),task,name==='compile'&&input.packageModule===true)
  const info=project?verify(project):null
  const projectDir=info?.projectDir??''
  if(!project && input.path!==undefined)throw Error('请先打开或创建项目。')
  const registered=new Set(info?.files.map(f=>local(projectDir,f.fileName)))
  if(name==='get_project')return ok(info?[basename(project),...info.files.map(f=>f.fileName)]:[])
  if(input.path!==undefined){
    const file=local(projectDir,String(input.path))
    if(!project || (!registered.has(file) && !(file===project&&name==='read_source')))throw Error('文件未登记到当前工程。')
  }
  if(name==='write_source'){
    const file=local(projectDir,String(input.path))
    if(!/\.(eyc|egv|edt|ecs|ell|erc)$/i.test(file))throw Error('仅允许源码文件。')
    if(lstatSync(file).size>1048576)throw Error('原文件超过 1 MiB。')
    const before=readFileSync(file)
    if(input.expected!==undefined&&input.expected!==before.toString('utf8'))throw Error('原文不匹配。')
    return replace(file,before,String(input.content))
  }
  return executeTool({id:randomUUID(),mode:'agent',model:'external',prompt:name,projectDir},name,input,async(verb,args)=>{
    const units=()=>catalog().units
    if(verb==='query_library'||verb==='search_library'){
      const result=await queryLibrary(verb==='search_library'?{kind:'commands',keyword:args.keyword}:args,'windows',projectDir,{
        getAllCommands:async()=>catalog().commands,
        getAllDataTypes:async()=>catalog().types,getWindowUnits:async()=>units()
      })
      return ok(verb==='search_library'?result.items:result)
    }
    const before=readFileSync(args.path)
    const text=new TextDecoder('utf-8',{fatal:true}).decode(before)
    if(verb==='read_source'||verb==='get_window')return ok(text)
    if(verb==='find_subroutine')return ok(text.split('\n').flatMap((line,i)=>line.includes('子程序')&&line.includes(args.keyword)?[{line:i+1,text:line}]:[]))
    if(verb==='edit_source'){
      const at=text.indexOf(args.oldText)
      if(at<0||at!==text.lastIndexOf(args.oldText))throw Error('原文不存在或不唯一。')
      return replace(args.path,before,text.slice(0,at)+args.newText+text.slice(at+args.oldText.length))
    }
    if(verb==='add_event'){
      const candidates=[...registered].filter(p=>/\.efw$/i.test(p)).flatMap(p=>{
        const form=JSON.parse(readFileSync(p,'utf8'))
        const source=resolve(dirname(p),form.sourceFile||basename(p).replace(/\.efw$/i,'.eyc'))
        return source===args.path && (form.name===args.target||form.controls.some((c:{name:string})=>c.name===args.target))?[form]:[]
      })
      if(candidates.length!==1)throw Error('找不到唯一关联窗口。')
      const form=candidates[0]
      const event=resolveUnit(form,args.target,units())?.events.find(e=>e.name===args.event)
      if(!event)throw Error('未知事件。')
      return replace(args.path,before,appendEvent(text,args,event,form.name===args.target))
    }
    if(verb==='get_property')return ok(readProperty(JSON.parse(text),args,units()))
    if(verb==='add_control'||verb==='set_property')return replace(args.path,before,JSON.stringify(changeForm(JSON.parse(text),verb,args,units()),null,2))
    throw Error('不支持该操作。')
  })
}

const rpc=mcpProtocol(tools,call,version,'独立服务。读写当前磁盘工程，所有编辑立即保存。仅编译，不执行生成程序。')
if(flags.http!==undefined){
  const port=Number(flags.http)
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('无效端口。')
  const path='/'+randomBytes(32).toString('hex')+'/mcp'
  let host=''
  const server=createServer((req,res)=>{
    if(req.headers.host!==host||req.headers.origin!==undefined||req.url!==path){res.writeHead(403).end();return}
    void rpc.http(req,res)
  })
  server.listen(port,'127.0.0.1',()=>{
    const address=server.address()
    if(address && typeof address!=='string'){
      host='127.0.0.1:'+address.port
      console.error('http://'+host+path)
    }
  })
  const stop=()=>{server.close();void rpc.close()}
  process.on('SIGINT',stop)
  process.on('SIGTERM',stop)
}else{
  const send=(msg:object)=>process.stdout.write(JSON.stringify(msg)+'\n')
  let pending=''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',(chunk:string)=>{
    pending+=chunk
    let i:number
    while((i=pending.indexOf('\n'))>=0){
      const line=pending.slice(0,i).trim()
      pending=pending.slice(i+1)
      if(!line)continue
      try{
        if(Buffer.byteLength(line)>1048576)throw Error('请求过大')
        void rpc.receive(JSON.parse(line),send,send)
      }catch{send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})}
    }
    if(pending.length>1048576)process.stdin.destroy()
  })
  process.stdin.once('end',()=>void rpc.close())
}
