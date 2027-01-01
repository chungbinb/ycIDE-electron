import { RenamePanel } from './RenamePanel'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorTab } from './Editor'
import type { LibWindowUnit } from './VisualDesigner'
import { prepareRename, type RenameRequest, type RenameChange } from '../../languages/eyc/projectRename'
import { projectEditSnapshot } from './projectEditSnapshot'

type Props = {
  request: RenameRequest
  dir: string
  manifest?: string
  current: () => EditorTab[]
  load: (file: string) => Promise<EditorTab | null>
  units: LibWindowUnit[]
  reserved: string[]
  platform: string
  commit: (changes: RenameChange[]) => void
  close: () => void
}

async function preview(props: Props) {
  const {dir,request,platform} = props
  const {files,validate} = await projectEditSnapshot(props)
  const commands = await window.api.library.getAllCommands(platform)
  const units = props.units.length ? props.units : await window.api.library.getWindowUnits(platform,dir)
  const reserved = new Set<string>(props.reserved)
  for (const c of commands) reserved.add(c.name)
  const prepared = prepareRename(files,request,units,reserved)
  return { ...prepared, validate }
}

export default function ProjectRenameDialog(props: Props) {
  const {request,close} = props
  const [name,setName] = useState(request.initial ?? '')
  const [ready,setReady] = useState<Awaited<ReturnType<typeof preview>>>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const alive = useRef(false)
  const initial = useRef(props)
  useEffect(()=>{
    let cancelled=false
    alive.current=true
    void preview(initial.current).then(p=>{if(!cancelled)setReady(p)},e=>{if(!cancelled)setError(String(e.message || e))})
    return ()=>{cancelled=true; alive.current=false}
  },[])
  const result = useMemo(()=>{
    if (!ready || !name) return
    try { return {changes: ready.plan(name)} }
    catch(e) {return {error:(e as Error).message}}
  },[name,ready])
  const changes = result?.changes
  async function apply() {
    if (!ready || !changes || busy || error) return
    setBusy(true)
    try {
      await ready.validate()
      if (alive.current) props.commit(changes)
    } catch(e) {
      setError(String((e as Error).message || e))
      setBusy(false)
    }
  }
  return <RenamePanel label="工程重命名" kind={ready?.kind} original={request.name}
    value={name} update={setName} busy={busy} close={close}
    apply={changes && !error ? apply : undefined} error={error || result?.error}
    status={busy ? '正在核对工程版本…' : !ready ? '正在检查工程文件…'
      : changes ? changes.length+' 个文件 · '+changes.reduce((n,c)=>n+c.rows.length,0)+' 处修改，应用后请保存' : ''}>
    {changes?.map(c=><section key={c.file}>
      <strong>{c.file}</strong>
      {c.rows.map(row=><div className="rename-row" key={row.line}>
        <small>{row.line ? '第 '+row.line+' 行' : '组件名称'}</small>
        <del>− {row.before}</del>
        <ins>＋ {row.after}</ins>
      </div>)}
    </section>)}
  </RenamePanel>
}
