import { useEffect, useRef, useState } from 'react'
import { inspectControlRemoval } from '../../languages/eyc/controlRemoval'
import type { RenameFile } from '../../languages/eyc/projectRename'
import { sourcePathKey } from '../../languages/eyc/projectCallables'
import type { EditorTab } from './Editor'
import type { LibWindowUnit } from './VisualDesigner'
import { projectEditSnapshot, type ProjectEditContext } from './projectEditSnapshot'

export interface RemovalRequest {
  tab: EditorTab
  ids: string[]
  approved?: () => void
}

interface Props extends ProjectEditContext {
  request: RemovalRequest
  units: LibWindowUnit[]
  commit: () => void
  close: () => void
}

async function review(props: Props) {
  const {request:{tab,ids},units,dir,current,load} = props
  const form = tab.formData!
  let files: RenameFile[] = []
  let validate = async () => {}
  let complete = false
  if (dir && typeof window.api?.project?.renameFiles==='function') {
    const snapshot = await projectEditSnapshot(props)
    const owner = snapshot.files.find(f=>f.tab.id===tab.id)
    if (owner) {
      if (!owner.writable) throw Error('窗口文件为只读，无法删除组件')
      files = snapshot.files
      validate = snapshot.validate
      complete = true
    }
  }
  if (!complete) {
    // 独立窗口文件只读取同目录自带的程序集，不能把 JSON 中任意路径当成工程文件。
    const name = form.sourceFile || form.name+'.eyc'
    if (tab.filePath && /^[^\\/:]+\.eyc$/i.test(name)) {
      const path = tab.filePath.replace(/[^\\/]+$/,()=>name)
      const opened = () => current().find(t=>t.filePath && sourcePathKey(t.filePath)===sourcePathKey(path))
      const live = opened()
      const disk = await load(path).catch(()=>null)
      const source = live || disk
      if (source) files.push({tab:source,name,writable:false})
      validate = async () => {
        const latest = await load(path).catch(()=>null)
        if (latest?.savedValue!==disk?.savedValue || live!==opened()) throw Error('关联程序集已变化，请重新检查')
      }
    }
  }
  const result = inspectControlRemoval(form,ids,files,units)
  if (!complete) result.warnings.push('独立文件仅检查同目录的关联程序集。')
  return {...result,async validate() {
    await validate()
    if (!current().includes(tab)) throw Error('窗口内容已变化，请重新检查')
  }}
}

export default function ControlRemovalDialog(props: Props) {
  const {close,request,commit} = props
  const modal = useRef<HTMLDialogElement>(null)
  const initial = useRef(props)
  const active = useRef(false)
  const [status,setStatus] = useState<Awaited<ReturnType<typeof review>>>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  useEffect(()=>{
    const dialog = modal.current!
    dialog.showModal()
    dialog.querySelector('button')?.focus()
    active.current = true
    let cancelled = false
    void review(initial.current).then(result=>{if (!cancelled) setStatus(result)},e=>{
      if (!cancelled) setError(String(e.message || e))
    })
    return ()=>{cancelled=true; active.current=false; dialog.close()}
  },[])
  async function apply() {
    if (!status || busy || error) return
    setBusy(true)
    try {
      await status.validate()
      if (active.current) commit()
    } catch (e) {
      if (active.current) {
        setError((e as Error).message)
        setBusy(false)
      }
    }
  }
  const controls = request.tab.formData!.controls.filter(c=>request.ids.includes(c.id))
  const names = controls.map(c=>c.name).join('、')
  const hits = status && [...status.events,...status.references]
  return <dialog ref={modal} className="form-removal" aria-label="删除组件"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault(); if (!busy) close()}}>
    <header><strong>删除{controls.length>1 ? ' '+controls.length+' 个' : ''}组件</strong><span title={names}>{names}</span></header>
    {error ? <p role="alert">{error}</p> : !status ? <p role="status">正在检查关联事件和引用…</p> : <>
      <p>找到 <b>{status.events.length}</b> 个关联事件和 <b>{status.references.length}</b> 处组件引用。删除后保留全部代码。</p>
      {hits && hits.length>0 && <ul>{hits.map((hit,i)=><li key={i}>
        <span>{hit.kind}</span><strong title={hit.text}>{hit.text}</strong>
        <small title={hit.file}>{hit.file} · {hit.line}</small>
      </li>)}</ul>}
      {request.tab.formDraft?.kind==='delete' && <p className="form-warning">确认后会一并应用这份窗口源码中的其他修改。</p>}
      {status.warnings.map(note=><p key={note} className="form-warning">{note}</p>)}
    </>}
    <footer><small>Ctrl+Z 撤销</small>
      <button type="button" onClick={close} disabled={busy}>取消</button>
      <button type="button" onClick={apply} disabled={busy || !status || !!error}>仅删除组件</button>
    </footer>
  </dialog>
}
