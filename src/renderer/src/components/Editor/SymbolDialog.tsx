import { RenamePanel } from './RenamePanel'
import type { SourceLocation } from './EycTableEditor'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { indexDocument, ProjectHit } from '../../languages/eyc/symbolIndex'

export interface Lookup {
  text: string
  name: string
  line: number
  action: 'rename' | 'references' | 'preview'
  origin: SourceLocation
  index: ReturnType<typeof indexDocument>
  qualified: boolean
  external: ProjectHit[]
  open?: (file: string, line: number) => void
}

export function SymbolDialog({lookup, host, close, go, apply, file, stale, checkName}: {
  file: string; stale: boolean; checkName: (name: string) => string
  lookup: Lookup; host: Document; close: () => void
  go: (line: number) => void; apply: (text: string) => void
}) {
  const {name, line, action, index, text} = lookup
  const [next, setNext] = useState(name)
  const lines = useMemo(() => text.split('\n'),[text])
  const declarations = useMemo(() => lookup.qualified ? [] : index.resolve(name,line),[lookup.qualified,index,name,line])
  const target = declarations.length === 1 ? declarations[0] : undefined
  const rows = useMemo(() => target && action !== 'preview'
    ? [target, ...index.references(target)] : declarations, [target,index,action,declarations])
  const unique = Array.from(new Set(rows.map(r => r.line)))
  const rename = action === 'rename'
  let error = ''
  let changed: string[] | undefined
  if (rename) {
    if (stale) error = '文档已变化，请关闭后重新查询'
    else if (!target) error = '未找到唯一声明'
    else if (next && next!==name) try {
      error = checkName(next)
      if (!error) changed = index.renameVariable(target,next)
    }
    catch (e) { error = (e as Error).message }
    const preview = changed
    return createPortal(<RenamePanel label="符号导航" kind={target?.kind} original={name}
      value={next} update={setNext} close={close} error={error}
      apply={preview ? ()=>apply(preview.join('\n')) : undefined}
      status={changed ? rows.length+' 处修改，含声明' : ''}>
      {preview && <section>
        <strong>{file}</strong>
        {unique.map(i=><div key={i} className="rename-row">
          <button onClick={()=>go(i)}>第 {i+1} 行</button>
          <del>− {lines[i]}</del>
          <ins>＋ {preview[i]}</ins>
        </div>)}
      </section>}
    </RenamePanel>,host.body)
  }
  return createPortal(<div className="lib-view-bg" onKeyDown={e => {
    e.stopPropagation()
    if (e.key === 'Escape') close()
  }}>
    <section className="lib-view symbol-search" role="dialog" aria-label="符号导航">
      <header><strong>{action === 'preview' ? '定义预览' : '查找引用'} · {name}</strong>
        <button onClick={close}>关闭</button></header>
      <article>
        {rows.length === 0 ? (lookup.external.length ? null : '未找到可解析的声明') : <small>{file} · {rows.length} 处，含声明</small>}
        {unique.map(i => <div key={i} style={{marginBlock:12}}><button onClick={() => go(i)}>第 {i+1} 行</button>　{lines[i]}
          </div>)}
        {lookup.external.map(hit => <p key={hit.filePath + ':' + hit.line}>
          <button title={hit.filePath} onClick={() => {close(); lookup.open?.(hit.filePath,hit.line)}}>
            {hit.filePath.split(/[\\/]/).pop()} · {hit.line}
          </button>　{hit.text}
        </p>)}
      </article>
    </section>
  </div>,host.body)
}
