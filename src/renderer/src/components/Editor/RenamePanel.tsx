import type { ReactNode } from 'react'
import './RenamePanel.css'

interface Props {
  label:string
  kind?:string
  original:string
  value:string
  update:(name:string)=>void
  error?:string
  status?:string
  busy?:boolean
  close:()=>void
  apply?:()=>void
  children?:ReactNode
}

export function RenamePanel({label,kind,original,value,update,error,status,busy,close,apply,children}:Props) {
  return <div className="lib-view-bg" onKeyDown={e=>{
    e.stopPropagation()
    if (busy || e.nativeEvent.isComposing) return
    if (e.key==='Escape') close()
    if (e.key==='Enter' && (e.target as HTMLElement).tagName==='INPUT') {
      e.preventDefault()
      apply?.()
    }
  }}>
    <section className="symbol-search rename-panel" role="dialog" aria-modal="true" aria-label={label}>
      <header>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/>
        </svg>
        <strong>重命名{kind}</strong>
        <span title={original}>{original}</span>
      </header>
      <input autoFocus aria-label="新名称" placeholder="输入新名称" autoComplete="off" spellCheck={false}
        onFocus={e=>e.target.select()} value={value} disabled={busy} onChange={e=>update(e.target.value)}/>
      <div role="status" className={error?'rename-error':''}>{error || status}</div>
      {children && <div className="rename-preview">{children}</div>}
      <footer>
        {children && <small>Ctrl+Z 整体撤销</small>}
        <button onClick={close} disabled={busy}>取消</button>
        <button className="rename-apply" disabled={!apply || busy} onClick={apply}>应用修改</button>
      </footer>
    </section>
  </div>
}
