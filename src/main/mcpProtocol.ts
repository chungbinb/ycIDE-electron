import { promptLibrary } from './mcpPrompts'
import { taskRegistry } from './mcpTasks'
import { projectResources,resourceTemplates } from './mcpResources'
import { appendFile } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { OpenCodeToolResult } from '../shared/openCode'

const modern = '2026-07-28'
const legacy = ['2025-11-25','2025-06-18','2025-03-26']
const supported = [modern,...legacy]
const ns = 'io.modelcontextprotocol/'
const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v)
type Id = string | number
type Send = (body: object, status?: number) => void
export type McpTask = { signal:AbortSignal; progress:(message:string)=>void }
type Call = (name:string,args:Record<string,unknown>,task:McpTask)=>Promise<OpenCodeToolResult>
const validId = (id:unknown):id is Id => typeof id==='string'||Number.isSafeInteger(id)
const message = (e:unknown)=> e instanceof Error?e.message:String(e)

export function mcpProtocol(tools: {name:string}[], call:Call, version:string, instructions:string) {
  const serverInfo={name:'ycide',version}
  const library=promptLibrary(tools)
  const jobs=taskRegistry()
  const extension=ns+'tasks'
  const extensions={[extension]:{}}
  const capabilities={tools:{},prompts:{},resources:{listChanged:true}}
  const resources=projectResources(call,tools.some(t=>t.name==='list_commands'))
  const subscriptions=new Map<Id,()=>void>()
  const catalog=[...tools].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
  const active=new Map<Id|symbol,AbortController>()
  let queue=Promise.resolve()
  let closed=false

  async function receive(data:unknown,send:Send,notify:Send,req?:IncomingMessage,res?:ServerResponse) {
    const id=object(data)?data.id:undefined
    const error=(code:number,text:string,status=400,extra?:object)=>send({
      jsonrpc:'2.0',id:validId(id)?id:null,error:{code,message:text,data:extra}
    },status)
    if(!object(data)||data.jsonrpc!=='2.0'||typeof data.method!=='string'||(id!==undefined&&!validId(id)))
      return error(-32600,'Invalid Request')
    const method=data.method
    const params=data.params??{}
    if(!object(params))return error(-32602,'Invalid params')
    const meta=object(params._meta)?params._meta:{}
    const declared=meta[ns+'protocolVersion']
    const header=req?.headers['mcp-protocol-version']
    const current=declared!==undefined || method==='server/discover' || (header!==undefined&&!legacy.includes(String(header)))
    if(current){
      const requested=declared??header
      if(requested!==undefined && !supported.includes(String(requested)))
        return error(-32022,'Unsupported protocol version',400,{supported,requested})
      const client=meta[ns+'clientInfo']
      if(declared!==modern||!object(client)||typeof client.name!=='string'||typeof client.version!=='string'||!object(meta[ns+'clientCapabilities']))
        return error(-32602,'Missing or invalid MCP request metadata')
      if(req && (header!==modern||req.headers['mcp-method']!==method ||
          (['tasks/get','tasks/update','tasks/cancel'].includes(method)&&req.headers['mcp-name']!==params.taskId) ||
          ((method==='tools/call'||method==='prompts/get') && req.headers['mcp-name']!==params.name) ||
          (method==='resources/read' && req.headers['mcp-name']!==params.uri)))
        return error(-32600,'MCP request headers do not match the request')
    }
    if(!validId(id)){
      if(method==='notifications/cancelled' && validId(params.requestId) && (!current||!req))
        active.get(params.requestId)?.abort()
      if(res)res.writeHead(202).end()
      return
    }
    const cache=current?{ttlMs:0,cacheScope:'private'}:{}
    const started=Date.now()
    const trace=typeof meta.traceparent==='string'&&/^00-[a-f0-9]{32}-[a-f0-9]{16}-[a-f0-9]{2}$/.test(meta.traceparent)?meta.traceparent:undefined
    const log=(status:string)=>{
      if(process.env.YCIDE_MCP_LOG!=='1')return
      const tool=method==='tools/call'?catalog.find(t=>t.name===params.name)?.name:undefined
      const entry={time:new Date().toISOString(),method,tool,status,ms:Date.now()-started,traceparent:trace}
      appendFile(join(homedir(),'.ycide-mcp.jsonl'),JSON.stringify(entry)+'\n',{mode:0o600},()=>{})
    }
    const reply=(result:object)=>send({jsonrpc:'2.0',id,result:current?
      {...result,resultType:'complete',_meta:{[ns+'serverInfo']:serverInfo}}:result})
    if(!current && method==='initialize')return reply({
      protocolVersion:legacy.includes(String(params.protocolVersion))?params.protocolVersion:legacy[0],
      capabilities,serverInfo,instructions
    })
    if(method==='server/discover')return reply({supportedVersions:supported,capabilities:{...capabilities,extensions},instructions,...cache})
    if(method==='ping')return reply({})
    if(method==='tools/list')return reply({tools:catalog,...cache})
    if(method==='prompts/list')return reply({prompts:library.prompts,...cache})
    if(method==='prompts/get'){
      const input=params.arguments===undefined?{}:params.arguments
      const prompt=object(input)?library.get(params.name,input):undefined
      if(!prompt)return error(-32602,'无效模板或参数。',200)
      return reply({...prompt,...cache})
    }
    const caps=meta[ns+'clientCapabilities']
    const negotiated=current&&object(caps)&&object(caps.extensions)&&object(caps.extensions[extension])
    const missing=()=>error(-32021,'Missing required client capability',200,{requiredCapabilities:{extensions}})
    if(current&&['tasks/get','tasks/cancel','tasks/update'].includes(method)){
      if(!negotiated)return missing()
      const job=typeof params.taskId==='string'?jobs.get(params.taskId):undefined
      if(!job)return error(-32602,'任务不存在或已过期。',200)
      if(method==='tasks/get')return reply({...job.state})
      if(method==='tasks/update'&&!object(params.inputResponses))return error(-32602,'Invalid inputResponses',200)
      // Local approval never accepts a remote response.
      if(method==='tasks/cancel'&&job.state.status==='working')job.controller.abort()
      return reply({})
    }
    if(method==='resources/templates/list')return reply({resourceTemplates,...cache})
    const listen=current&&method==='subscriptions/listen'
    const resource=method==='resources/list'||method==='resources/read'||listen
    if(!resource&&method!=='tools/call')return error(-32601,'Method not found',current?404:200)
    if(method==='resources/read'&&typeof params.uri!=='string')return error(-32602,'Invalid URI',200)
    const filters=listen&&object(params.notifications)?params.notifications:{}
    const watchFiles=filters.resourcesListChanged===true
    const ids=filters.taskIds??[]
    if(!Array.isArray(ids)||ids.length>32||ids.some(i=>typeof i!=='string'))return error(-32602,'Invalid taskIds')
    if(ids.length&&!negotiated)return missing()
    if(listen&&((!watchFiles&&!ids.length)||
       (req&&!req.headers.accept?.includes('text/event-stream'))))return error(-32602,'Expected notification filters and streaming transport')
    const name=resource?method:params.name,args=resource?{}:params.arguments??{}
    if(typeof name!=='string'||!object(args)||(!resource&&!catalog.some(t=>t.name===name)))
      return error(-32602,'Invalid tool or arguments',200)
    if((listen&&subscriptions.size>=8)||closed || active.has(id)||active.size>=32)return error(-32000,'重复请求 ID 或请求队列已满。',200)
    const controller=new AbortController()
    const signal=controller.signal
    const background=negotiated&&!resource&&['compile','get_errors','verify_compiler'].includes(name)
    const job=background?jobs.start(controller):undefined
    // Fall back to a synchronous response while all retained task slots are occupied.
    const key=job?Symbol():id
    active.set(key,controller)
    if(job)send({jsonrpc:'2.0',id,result:{resultType:'task',...job.state,_meta:{[ns+'serverInfo']:serverInfo}}})
    function finish(result:object){
      if(job)job.complete({...result,resultType:'complete'})
      else reply(result)
    }
    const disconnect=()=>{if(!res?.writableEnded)controller.abort()}
    if(!job)res?.once('close',disconnect)
    const token=meta.progressToken
    let step=0
    const progress=(text:string)=>{
      if(job)return job.progress(text)
      if(validId(token)&&!signal.aborted)notify({jsonrpc:'2.0',method:'notifications/progress',
        params:{progressToken:token,progress:++step,message:text}})
    }
    let listening=false
    const task={signal,progress}
    const subscribe=async()=>{
      if(subscriptions.size>=8)throw Error('订阅已满')
      const _meta={[ns+'subscriptionId']:id}
      const snapshot=async()=>JSON.stringify(await resources.list(task))
      let last=watchFiles?await snapshot():''
      if(signal.aborted)return
      let pending=false
      const timer=watchFiles?setInterval(()=>{
        if(pending||signal.aborted)return
        pending=true
        const check=async()=>{
          try{
            if(signal.aborted)return
            const next=await snapshot()
            if(last!==next&&!signal.aborted)notify({jsonrpc:'2.0',method:'notifications/resources/list_changed',params:{_meta}})
            last=next
          }catch{ /* retry after project reload */ }
          finally{pending=false}
        }
        queue=queue.then(check,check)
      },1500):undefined
      const taskIds=ids.filter(i=>jobs.get(i))
      const observe=(state:{taskId:string})=>{
        if(taskIds.includes(state.taskId))notify({jsonrpc:'2.0',method:'notifications/tasks',params:{...state,_meta}})
      }
      jobs.observers.add(observe)
      listening=true
      subscriptions.set(id,()=>send({jsonrpc:'2.0',id,result:{resultType:'complete',_meta}}))
      signal.addEventListener('abort',()=>{
        jobs.observers.delete(observe)
        clearInterval(timer)
        subscriptions.delete(id)
        active.delete(key)
        res?.off('close',disconnect)
        if(res&&!res.destroyed&&!res.writableEnded)res.end()
      },{once:true})
      notify({jsonrpc:'2.0',method:'notifications/subscriptions/acknowledged',params:{_meta,notifications:{...(watchFiles?{resourcesListChanged:true}:{}),...(taskIds.length?{taskIds}:{})}}})
    }
    const run=async()=>{
      try{
        if(signal.aborted)return
        if(resource){
          if(listen)return await subscribe()
          const result=method==='resources/list'?{resources:await resources.list(task),...cache}:await resources.read(String(params.uri),task)
          if(!signal.aborted){log('ok');reply(result)}
          return
        }
        progress('开始执行 '+name)
        const result=await call(name,args,{signal,progress})
        if(signal.aborted)return
        const value=result.data??null
        const text=JSON.stringify(value)
        if(text.length>2000000)throw Error('结果过大，请缩小查询范围。')
        progress(result.ok?'执行完成':'执行失败')
        log(result.ok?'ok':'error')
        finish({isError:!result.ok,structuredContent:{data:value},content:[{type:'text',text}]})
      }catch(e){
        if(!signal.aborted)log('error')
        if(resource&&!signal.aborted)return error(-32002,'资源不存在或无法读取。',200)
        if(!signal.aborted)finish({isError:true,content:[{type:'text',text:message(e)}]})
      }finally{
        if(listening)return
        if(signal.aborted){job?.cancelled();log('cancelled')}
        active.delete(key)
        res?.off('close',disconnect)
        if(!job && signal.aborted && res && !res.destroyed && !res.writableEnded){
          if(!res.headersSent)res.writeHead(204)
          res.end()
        }
      }
    }
    if(!resource&&active.size>subscriptions.size+1)progress('排队等待执行')
    if(listen&&!watchFiles)return run()
    queue=queue.then(run,run)
    if(job)return
    await queue
  }

  // The caller verifies the secret URL, Host and Origin before passing a request here.
  async function http(req:IncomingMessage,res:ServerResponse){
    if(req.method!=='POST'){res.writeHead(405,{Allow:'POST'}).end();return}
    if(req.headers['content-type']?.split(';')[0].trim()!=='application/json'){res.writeHead(415).end();return}
    const stream=req.headers.accept?.includes('text/event-stream')
    function event(body:object) {
      if(!stream||res.destroyed||res.writableEnded)return
      if(!res.headersSent)res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
      res.write('data: '+JSON.stringify(body)+'\n\n')
    }
    function send(body:object,status=200){
      if(res.destroyed||res.writableEnded)return
      if(res.headersSent){event(body);res.end();return}
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(body))
    }
    try{
      const chunks:Buffer[]=[]
      let size=0
      for await(const chunk of req){
        size+=chunk.length
        if(size>1024*1024){res.writeHead(413).end();return}
        chunks.push(chunk)
      }
      await receive(JSON.parse(Buffer.concat(chunks).toString()),send,event,req,res)
    }catch{
      send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)
    }
  }
  return {receive,http,close(){
    closed=true
    jobs.close()
    for(const finish of subscriptions.values())finish()
    for(const task of active.values())task.abort()
    return queue
  }}
}
