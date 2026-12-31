import { expect,it,vi } from 'vitest'
import { taskRegistry } from '../../src/main/mcpTasks'
import { mcpProtocol } from '../../src/main/mcpProtocol'

it('expires active jobs and bounds retained results',()=>{
  vi.useFakeTimers()
  const jobs=taskRegistry()
  try{
    const control=new AbortController()
    const first=jobs.start(control)!
    for(let i=1;i<32;i++)jobs.start(new AbortController())!.complete({})
    expect(jobs.start(new AbortController())).toBeUndefined()
    vi.advanceTimersByTime(first.state.ttlMs)
    expect(control.signal.aborted).toBe(true)
    expect(jobs.get(first.state.taskId)).toBeUndefined()
    expect(jobs.start(new AbortController())).toBeDefined()
  }finally{jobs.close();vi.useRealTimers()}
})

it('cancels a queued job without dispatch and preserves tool failures',async()=>{
  let release!:()=>void
  const gate=new Promise<void>(done=>{release=done})
  const invoke=vi.fn(async()=>{await gate;return {ok:false,data:{success:false}}})
  const server=mcpProtocol([{name:'compile'}],invoke,'test','test')
  const meta={
    'io.modelcontextprotocol/protocolVersion':'2026-07-28',
    'io.modelcontextprotocol/clientInfo':{name:'test',version:'1'},
    'io.modelcontextprotocol/clientCapabilities':{extensions:{'io.modelcontextprotocol/tasks':{}}}
  }
  async function request(method:string,params:object){
    let result:any
    await server.receive({jsonrpc:'2.0',id:1,method,params:{_meta:meta,...params}},
      body=>{result=(body as any).result},()=>{})
    return result
  }
  try{
    const a=await request('tools/call',{name:'compile'})
    const b=await request('tools/call',{name:'compile'})
    await request('tasks/cancel',{taskId:b.taskId})
    release()
    await vi.waitFor(async()=>expect((await request('tasks/get',{taskId:b.taskId})).status).toBe('cancelled'))
    const completed=await request('tasks/get',{taskId:a.taskId})
    expect(completed.status).toBe('completed')
    expect(completed.result.isError).toBe(true)
    expect(invoke).toHaveBeenCalledTimes(1)
  }finally{release();await server.close()}
})
