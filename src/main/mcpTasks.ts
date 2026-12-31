import { randomUUID } from 'node:crypto'

type State={
  taskId:string
  status:'working'|'completed'|'cancelled'
  statusMessage:string
  createdAt:string
  lastUpdatedAt:string
  ttlMs:number
  pollIntervalMs:number
  result?:object
}

export function taskRegistry(){
  const jobs=new Map<string,{state:State;controller:AbortController;timer:NodeJS.Timeout}>()
  const observers=new Set<(state:State)=>void>()
  const now=()=>new Date().toISOString()
  function start(controller:AbortController){
    if(jobs.size>=32)return
    const taskId=randomUUID()
    const createdAt=now()
    const state:State={taskId,createdAt,lastUpdatedAt:createdAt,status:'working',statusMessage:'等待执行',ttlMs:900000,pollIntervalMs:250}
    function update(changes:Partial<State>){
      if(state.status!=='working')return
      Object.assign(state,changes,{lastUpdatedAt:now()})
      for(const notify of observers)notify(state)
    }
    const timer=setTimeout(()=>{
      jobs.delete(taskId)
      if(state.status==='working')controller.abort()
    },state.ttlMs)
    timer.unref()
    jobs.set(taskId,{state,controller,timer})
    return {
      state,
      progress:(statusMessage:string)=>update({statusMessage}),
      complete:(result:object)=>update({status:'completed',result}),
      cancelled:()=>update({status:'cancelled',statusMessage:'已取消'})
    }
  }
  return {start,observers,get:(id:string)=>jobs.get(id),close(){
    for(const job of jobs.values())clearTimeout(job.timer)
    jobs.clear()
    observers.clear()
  }}
}
