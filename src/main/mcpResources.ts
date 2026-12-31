import type { McpTask } from './mcpProtocol'
import type { OpenCodeToolResult } from '../shared/openCode'

type Call=(name:string,args:Record<string,unknown>,task:McpTask)=>Promise<OpenCodeToolResult>
const files='ycide://project/files'
const commands='ycide://project/commands'
const diagnostics='ycide://diagnostics/latest'
const fixed=[files,commands,diagnostics].map((uri,i)=>({
  uri,name:['工程文件','命令清单','最近诊断'][i],mimeType:'application/json'
}))
export const resourceTemplates=[{uriTemplate:files+'/{+path}',name:'工程文本文件',mimeType:'text/plain'}]

export function projectResources(call:Call,desktop:boolean){
  async function get(name:string,args:Record<string,unknown>,task:McpTask){
    task.signal.throwIfAborted()
    const result=await call(name,args,task)
    if(!result.ok)throw Error('无法读取工程上下文。')
    return result.data
  }
  async function list(task:McpTask){
    const paths=await get('get_project',{},task) as string[]
    const entries=paths.map(p=>p.replace(/\\/g,'/')).filter(p=>
      /\.(epp|efw|eyc|ecc|egv|ecs|edt|ell|erc)$/i.test(p)&&
      p.split('/').every(part=>part&&!/[:%\x00-\x1f]|[. ]$/.test(part))
    ).sort().map(name=>({name,uri:files+'/'+name.split('/').map(encodeURIComponent).join('/'),mimeType:'text/plain'}))
    return [...fixed,...entries]
  }
  async function read(uri:string,task:McpTask){
    let text:string
    if(uri===diagnostics){
      const state=await get('get_state',{},task) as {projectDir?:string}
      text=JSON.stringify(desktop?(state.projectDir?await get('get_errors',{},task):[]):await get('latest_diagnostics',{},task))
    }else if(uri===commands){
      if(desktop)text=JSON.stringify(await get('list_commands',{},task))
      else{
        const items:unknown[]=[]
        let offset:number|null=0
        while(offset!==null){
          const page=await get('query_library',{kind:'commands',offset,limit:100},task) as {items:unknown[];nextOffset:number|null}
          items.push(...page.items)
          offset=page.nextOffset
        }
        text=JSON.stringify(items)
      }
    }else{
      // Exact match against the current manifest before any URL normalization or file access.
      const resources=await list(task)
      if(uri===files)text=JSON.stringify(resources.slice(fixed.length))
      else{
        const file=resources.find(r=>r.uri===uri&&r.mimeType==='text/plain')
        if(!file)throw Error('资源不存在或不允许访问。')
        const content=await get('read_source',{path:file.name},task)
        if(typeof content!=='string')throw Error('工程文件不可读。')
        return {contents:[{uri,mimeType:file.mimeType,text:content}]}
      }
    }
    return {contents:[{uri,mimeType:'application/json',text}]}
  }
  return {list,read}
}
