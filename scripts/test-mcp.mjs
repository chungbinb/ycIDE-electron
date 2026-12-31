import assert from 'node:assert/strict'
import { spawn,spawnSync,execFileSync } from 'node:child_process'
import AdmZip from 'adm-zip'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtempSync,rmSync,existsSync,copyFileSync,readFileSync,mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join,resolve,dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const keep=process.argv.includes('--keep')
const workspace=mkdtempSync(join(keep?resolve('outputs'):tmpdir(),'MCP-'))
const portable=process.argv.includes('--portable')?mkdtempSync(join(tmpdir(),'yc-mcp-portable-')):''
if(portable)new AdmZip(resolve('outputs/ycIDE-MCP-Windows.zip')).extractAllTo(portable)
const entry=resolve(portable||'.','out/mcp/ycide-mcp.cjs')
const start=(...args)=>spawn(process.execPath,[entry,'serve','--workspace',workspace,...args],{
  windowsHide:true,cwd:workspace,stdio:['pipe','pipe','pipe']
})
const modern='2026-07-28'
const meta={'io.modelcontextprotocol/protocolVersion':modern,'io.modelcontextprotocol/clientInfo':{name:'smoke',version:'1'},'io.modelcontextprotocol/clientCapabilities':{}}
const taskMeta={...meta,'io.modelcontextprotocol/clientCapabilities':{extensions:{'io.modelcontextprotocol/tasks':{}}}}
const server=spawn(process.execPath,[entry,'serve','--workspace',workspace,'--allow-write','--allow-build'],{
  windowsHide:true,cwd:workspace,env:{...process.env,USERPROFILE:workspace,HOME:workspace,YCIDE_MCP_LOG:'1'}
})
server.stderr.pipe(process.stderr)
const events=[],pending=new Map()
const send=data=>server.stdin.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
let id=0
createInterface({input:server.stdout}).on('line',line=>{
  const msg=JSON.parse(line)
  if(msg.id==='watch'&&msg.result?.resultType==='complete')return
  if(msg.method?.startsWith('notifications/')&&msg.method!=='notifications/progress'){
    events.push(msg)
    return
  }
  if(msg.method==='notifications/progress'){
    events.push(msg.params)
    if(msg.params.progressToken==='cancel'&&msg.params.message.includes('编译进程'))
      send({method:'notifications/cancelled',params:{requestId:'cancel-job'}})
  }else{
    assert(pending.has(msg.id),'unexpected reply '+msg.id)
    pending.get(msg.id)(msg)
    pending.delete(msg.id)
  }
})
function rpc(method,params={}){
  const key=++id
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('timeout '+method+' '+key)),30000)
    pending.set(key,msg=>{clearTimeout(timer);resolve(msg)})
    send({method,id:key,params})
  })
}
async function call(name,args={},fail=false){
  const msg=await rpc('tools/call',{name,arguments:args,_meta:{...meta,progressToken:name}})
  assert(!msg.error,JSON.stringify(msg.error))
  assert.equal(msg.result.isError,fail,name+': '+msg.result.content[0].text.slice(0,500))
  if(!fail)return msg.result.structuredContent.data
}
try{
  console.log('Workspace',workspace)
  assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25'})).result.protocolVersion,'2025-11-25')
  send({method:'notifications/initialized'})
  assert((await rpc('tools/list')).result.tools.some(t=>t.name==='compile'))
  assert.equal((await rpc('server/discover',{_meta:meta})).result.supportedVersions[0],modern)
  const list=(await rpc('tools/list',{_meta:meta})).result
  assert.equal(list.resultType,'complete')
  assert.equal(list.cacheScope,'private')
  assert.equal((await rpc('server/discover',{_meta:{...meta,'io.modelcontextprotocol/protocolVersion':'2099'}})).error.code,-32022)
  await call('create_project',{name:'控制台',type:'console',path:'../'},true)
  const read=async uri=>(await rpc('resources/read',{uri,_meta:meta})).result.contents[0].text
  const diagnostics='ycide://diagnostics/latest'
  const files='ycide://project/files'
  assert((await rpc('initialize')).result.capabilities.resources)
  assert.equal((await rpc('resources/templates/list')).result.resourceTemplates.length,1)
  send({id:'watch',method:'subscriptions/listen',params:{_meta:meta,notifications:{resourcesListChanged:true}}})
  assert.equal(JSON.parse(await read(files)).length,0)
  assert.equal(events.at(-1).method,'notifications/subscriptions/acknowledged')
  const prompts=(await rpc('prompts/list',{_meta:meta})).result.prompts
  assert.equal(prompts.length,6)
  for(const p of prompts){
    const args=Object.fromEntries(p.arguments.map(a=>[a.name,a.name==='link'?'static':'测试内容']))
    const result=(await rpc('prompts/get',{name:p.name,arguments:args,_meta:meta})).result
    assert.equal(result.messages[0].role,'user')
    assert.equal(result.ttlMs,0)
    assert(result.messages[0].content.text.includes(JSON.stringify(args)))
  }
  assert.equal((await rpc('prompts/get',{name:'create-console'})).error.code,-32602)
  assert.equal((await rpc('prompts/get',{name:'build-exe',arguments:{link:'bad'}})).error.code,-32602)
  assert.equal((await rpc('get_state')).error.code,-32601)
  assert.equal((await call('get_state')).project,'')
  console.log('All six prompts verified without creating a project')
  const consoleApp=await call('create_project',{name:'控制台',type:'console'})
  const source=consoleApp.source
  const listed=(await rpc('resources/list',{_meta:meta})).result.resources
  const traceparent='00-12345678901234567890123456789012-abcdef1234567890-01'
  await rpc('resources/list',{_meta:{...meta,traceparent}})
  const sourceUri=listed.find(r=>r.name===source).uri
  assert.match(await read(listed.find(r=>r.name.endsWith('.epp')).uri),/ProjectName=控制台/)
  assert(JSON.parse(await read('ycide://project/commands')).length>100)
  for(const uri of ['file:///C:/Windows/win.ini',files+'/../bad.eyc',files+'/%2E%2E%2Fbad.eyc',files+'/%252e%252e%255cbad.eyc',sourceUri+'?x',sourceUri+'#x',files+'/missing.eyc'])
    assert.equal((await rpc('resources/read',{uri})).error.code,-32002)
  const original=await call('read_source',{path:source})
  await call('write_source',{path:source,expected:original,content:original+'不存在的指令 ()\n'})
  assert.match(await read(sourceUri),/不存在的指令/)
  assert.deepEqual(JSON.parse(await read(diagnostics)),[])
  const bad=await call('get_errors')
  assert.equal(bad.success,false)
  assert(bad.diagnostics.length>0)
  assert.deepEqual(JSON.parse(await read(diagnostics)),bad.diagnostics)
  for(let i=0;i<50&&!events.some(e=>e.method==='notifications/resources/list_changed');i++)await delay(100)
  assert.equal(events.find(e=>e.method==='notifications/resources/list_changed').params._meta['io.modelcontextprotocol/subscriptionId'],'watch')
  send({method:'notifications/cancelled',params:{requestId:'watch'}})
  console.log('Resources, diagnostics, subscription and URI restrictions verified')
  await call('edit_source',{path:source,oldText:'不存在的指令 ()',newText:'调试输出 (6 * 7)'})
  assert.equal((await call('get_errors')).success,true)
  send({id:'cancel-job',method:'tools/call',params:{name:'compile',arguments:{staticLink:true},_meta:{progressToken:'cancel'}}})
  await call('get_state')
  const cancelled=events.find(e=>e.progressToken==='cancel' && e.message.includes('编译进程'))
  assert(cancelled)
  assert.throws(()=>process.kill(Number(cancelled.message.split(' ').at(-1)),0))
  assert(!existsSync(join(consoleApp.projectDir,'build/native/windows-x64/static-console/控制台.exe')))
  console.log('Cancellation verified, child exited')
  for(const arch of ['x64','x86']){
    const result=await call('compile',{arch,staticLink:true})
    const run=spawnSync(result.outputFile,[],{encoding:'utf8',windowsHide:true,timeout:8000})
    assert.equal(run.status,0,run.stderr)
    assert.match(run.stdout+run.stderr,/42/)
    console.log(arch,result.outputFile,(run.stdout+run.stderr).trim())
  }
  const taskCall=async(method,params)=>rpc(method,{...params,_meta:taskMeta})
  const launch=async()=> (await taskCall('tools/call',{name:'compile',arguments:{staticLink:true}})).result
  async function poll(taskId,until){
    for(let i=0;i<100;i++){
      const job=(await taskCall('tasks/get',{taskId})).result
      if(until(job))return job
      await delay(50)
    }
    throw Error('Task timeout')
  }
  const first=await launch()
  assert.equal(first.resultType,'task')
  const taskId=first.taskId
  assert.equal((await rpc('tasks/get',{taskId,_meta:meta})).error.code,-32021)
  assert.equal((await taskCall('tasks/get',{taskId:'missing'})).error.code,-32602)
  assert.equal((await taskCall('tasks/update',{taskId,inputResponses:{}})).result.resultType,'complete')
  send({method:'subscriptions/listen',id:'job-watch',params:{_meta:taskMeta,notifications:{taskIds:[taskId]}}})
  const finished=await poll(taskId,t=>t.status==='completed')
  assert.equal(finished.result.structuredContent.data.success,true)
  assert(events.some(e=>e.method==='notifications/tasks'&&e.params.taskId===taskId&&e.params.status==='completed'))
  send({method:'notifications/cancelled',params:{requestId:'job-watch'}})
  const second=await launch()
  const running=await poll(second.taskId,t=>t.statusMessage.includes('编译进程'))
  const pid=Number(running.statusMessage.split(' ').at(-1))
  assert(pid>0)
  await taskCall('tasks/cancel',{taskId:second.taskId})
  await poll(second.taskId,t=>t.status==='cancelled')
  assert.throws(()=>process.kill(pid,0))
  console.log('Background compile, polling, subscription and cancellation verified',pid)
  const units=await call('query_library',{kind:'controls',keyword:'进度条',detail:true})
  assert(units.items.some(u=>u.name==='进度条'&&u.events.some(e=>e.name==='鼠标左键被按下')))
  for(const language of [2,3]){
    await call('create_project',{name:'模块'+language,type:'module',language,format:'both'})
    for(const arch of ['x86','x64']){
      const result=await call('compile',{arch,staticLink:false})
      const packages=await call('compile',{arch,packageModule:true})
      assert.equal(packages.outputFiles.length,2)
      for(const file of packages.outputFiles)assert.equal(readFileSync(file).subarray(0,2).toString(),'PK')
      assert.match(result.outputFile,/\.yec$/)
      assert.equal(readFileSync(result.outputFile).subarray(0,3).toString(),'YEC')
      assert.match(readFileSync(result.outputFile.replace(/\.yec$/,'.ycm'),'utf8'),new RegExp('版本 '+language+'\\n'))
    }
  }
  console.log('Module projects V2/V3 x86/x64 verified')
  const win=await call('create_project',{name:'窗口测试',type:'windows-app'})
  const form='_启动窗口.efw'
  assert.match(await read((JSON.parse(await read(files))).find(r=>r.name===form).uri),/_启动窗口/)
  assert.deepEqual(JSON.parse(await read(diagnostics)),[])
  await call('add_control',{path:form,type:'进度条',name:'进度条1',left:25,top:24,width:245,height:34,text:''})
  await call('set_property',{path:form,target:'进度条1',property:'位置',value:67})
  assert.equal((await call('get_property',{path:form,target:'进度条1',property:'位置'})).value,67)
  await call('add_event',{path:win.source,target:'进度条1',event:'鼠标左键被按下',body:'进度条1.位置 ＝ 横向位置\n返回 (真)'})
  for(const staticLink of [false,true]){
    const result=await call('compile',{staticLink})
    let exe=result.outputFile
    if(staticLink){
      const dir=join(workspace,'独立运行')
      mkdirSync(dir)
      exe=join(dir,'窗口测试.exe')
      copyFileSync(result.outputFile,exe)
    }
    execFileSync('powershell.exe',['-NoProfile','-File',resolve('tests/ui/helpers/mcp-progress.ps1'),exe,staticLink?'static':'dynamic'],
      {cwd:dirname(exe),windowsHide:true,timeout:15000})
    console.log('Window 67 -> 42',exe)
  }
  assert(events.filter(e=>e.progressToken==='compile').length>=12)
  await call('open_project',{path:'控制台/控制台.epp'})
  assert((await call('get_project')).includes(source))
  await call('read_source',{path:'../窗口测试/_启动窗口.eyc'},true)
  const logs=readFileSync(join(workspace,'.ycide-mcp.jsonl'),'utf8')
  assert(logs.includes(traceparent))
  assert(!logs.includes('不存在的指令')&&!logs.includes('控制台'))
  assert(logs.includes('cancelled'))
  console.log('Local trace and redaction verified')
  const http=start('--http','0','--project','控制台/控制台.epp')
  try{
    const lines=createInterface({input:http.stderr})
    const [url]=await once(lines,'line')
    assert(url.startsWith('http://127.0.0.1:'))
    const post=(method,params,headers={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',
      Accept:'application/json, text/event-stream','Mcp-Method':method,'MCP-Protocol-Version':modern,...headers},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
    const visible=(await (await post('prompts/list',{_meta:meta})).json()).result.prompts
    assert.deepEqual(visible.map(p=>p.name),['inspect-project'])
    assert.equal((await post('prompts/get',{name:'inspect-project',_meta:meta},{'Mcp-Name':'wrong'})).status,400)
    assert.equal((await (await post('prompts/get',{name:'inspect-project',_meta:meta},{'Mcp-Name':'inspect-project'})).json()).result.messages.length,1)
    const streamResponse=await post('subscriptions/listen',{_meta:meta,notifications:{resourcesListChanged:true}})
    const reader=streamResponse.body.getReader()
    assert.match(new TextDecoder().decode((await reader.read()).value),/subscriptions\/acknowledged/)
    await reader.cancel()
    assert.equal((await post('resources/read',{_meta:meta,uri:files},{'Mcp-Name':'wrong'})).status,400)
    const resourceReply=await (await post('resources/read',{_meta:meta,uri:files},{'Mcp-Name':files})).json()
    assert.match(resourceReply.result.contents[0].text,/控制台.eyc/)
    const catalog=await (await post('tools/list',{_meta:meta})).json()
    assert(!catalog.result.tools.some(t=>['create_project','compile','edit_source'].includes(t.name)))
    assert.equal((await post('tools/list',{_meta:meta},{Origin:'https://example.com'})).status,403)
    assert.equal((await post('tools/list',{})).status,400)
    assert.equal((await post('unknown',{_meta:meta})).status,404)
    assert.equal((await post('tools/call',{_meta:meta,name:'get_state'})).status,400)
    const stream=await post('tools/call',{name:'get_project',_meta:{...meta,progressToken:'test'}},{'Mcp-Name':'get_project'})
    assert.match(stream.headers.get('content-type'),/event-stream/)
    const body=await stream.text()
    assert.match(body,/notifications\/progress/)
    assert.match(body,/控制台.eyc/)
    console.log('HTTP/SSE, permissions, discovery, versions and metadata verified')
  }finally{http.kill()}
  for(const mode of ['ask','session','allow']){
    const local=start('--http','0','--approve',mode)
    try{
      const lines=createInterface({input:local.stderr})
      const [url]=await once(lines,'line')
      const answers=['no','yes','yes']
      let count=0
      lines.on('line',line=>{if(line.startsWith('授权 '))local.stdin.write(answers[count++]+'\n')})
      for(let i=0;i<3;i++){
        const res=await fetch(url,{method:'POST',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json'},
          body:JSON.stringify({jsonrpc:'2.0',id:i,method:'tools/call',params:{name:'create_project',arguments:{type:'console',name:mode+i}}})})
        const reply=await res.json()
        const denied=i===0&&mode!=='allow'
        assert.equal(!!reply.result.isError,denied)
        assert.equal(existsSync(join(workspace,mode+i)),!denied)
      }
      assert.equal(count,{ask:3,session:2,allow:0}[mode])
      console.log(mode,'verified',count)
    }finally{local.kill()}
  }
  const builder=start('--http','0','--allow-build','--project','控制台/控制台.epp')
  try{
    const [url]=await once(createInterface({input:builder.stderr}),'line')
    const res=await fetch(url,{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json',
      Accept:'application/json, text/event-stream','Mcp-Method':'tools/call','Mcp-Name':'compile','MCP-Protocol-Version':modern},
      body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'compile',arguments:{staticLink:false},_meta:{...meta,progressToken:'stop'}}})})
    let pid,body=''
    for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
      body+=chunk
      pid=Number(body.match(/启动原生编译进程 ([0-9]+)"/)?.[1])
      if(pid)break
    }
    assert(pid)
    for(let i=0;i<100;i++){
      try{process.kill(pid,0)}catch{break}
      await delay(50)
    }
    assert.throws(()=>process.kill(pid,0))
    assert(!existsSync(join(consoleApp.projectDir,'build/native/windows-x64/控制台.exe')))
    console.log('HTTP stream disconnect stopped compiler',pid)
  }finally{builder.kill()}
}finally{
  server.stdin.end()
  await Promise.race([once(server,'exit'),delay(1500,undefined,{ref:false})])
  if(server.exitCode===null)server.kill()
  if(portable)rmSync(portable,{recursive:true,force:true,maxRetries:5})
  if(!keep)rmSync(workspace,{recursive:true,force:true,maxRetries:5})
}
