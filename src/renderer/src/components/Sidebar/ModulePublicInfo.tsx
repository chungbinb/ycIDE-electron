import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ModuleInfo, ModuleSymbol } from '../../../../shared/modules'
import { moduleCategoryLabel } from '../../modules'
import { mediaSymbol, TreeSymbol, type SymbolName } from './ProjectTreeIcon'
import './ModulePublicInfo.css'

const order = ['子程序', '命令', '全局变量', '数据类型', '类', 'DLL命令', '常量', '资源']
const categories: Record<string, SymbolName> = {
  命令: 'sources',
  子程序: 'sources', 类: 'datatypes', 数据类型: 'datatype', 全局变量: 'globals', 常量: 'constants', DLL命令: 'dllcmds', 资源: 'resources',
}
const entries: Record<string, SymbolName> = {
  命令: 'sub',
  子程序: 'sub', 类方法: 'method', 数据类型: 'datatype', 全局变量: 'field', 常量: 'constant', DLL命令: 'dll', 资源: 'resource',
}

function entryIcon(s: ModuleSymbol): SymbolName {
  if (s.category === '资源') return mediaSymbol(s.name, s.resourceType) ?? 'resource'
  return entries[s.category] ?? 'file'
}

const collator = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' })

// 同一前缀后先排英文再排汉字。解析器生成的匿名类占位名放在末尾。
export function compareModuleNames(a: string, b: string): number {
  if (a === b) return 0
  const placeholder = /^_Cls_0x[0-9a-f]+$/i
  const rank = Number(placeholder.test(a)) - Number(placeholder.test(b))
  if (rank) return rank
  const runs = /\d+|[^\d]/gu
  const left = a.match(runs) ?? []
  const right = b.match(runs) ?? []
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const script = Number(left[i].charCodeAt(0) > 127) - Number(right[i].charCodeAt(0) > 127)
    const order = script || collator.compare(left[i], right[i])
    if (order) return order
  }
  return left.length - right.length
}
const qualified = (s: ModuleSymbol) => (s.ownerTypeName ? s.ownerTypeName + '.' : '') + s.name
function indexSymbols(symbols: ModuleSymbol[]) {
  const groups = new Map<string, ModuleSymbol[]>()
  for (const s of symbols) {
    const key = s.ownerTypeName ? '类' : s.category
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(s)
  }
  return [...groups].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .flatMap(([category, items]) => items.sort((a,b) =>
      compareModuleNames(a.ownerTypeName || a.name, b.ownerTypeName || b.name) ||
      Number(!!a.ownerTypeName) - Number(!!b.ownerTypeName) || compareModuleNames(a.name,b.name)).map(s => ({
      category, s, text: [moduleCategoryLabel(category), s.resourceType, qualified(s), s.description, s.returnType,
        ...[...s.params, ...(s.members ?? [])].flatMap(p => [p.name, p.type, p.description])].join(' ').toLowerCase(),
    })))
}

function Declaration({ s, library = false }: { s: ModuleSymbol; library?: boolean }) {
  const method = ['子程序', '命令', '类方法', 'DLL命令'].includes(s.category)
  const label = s.category === '类方法' ? (library ? '方法' : '子程序')
    : library && s.category === '类' ? '组件' : moduleCategoryLabel(s.category)
  return <table aria-label={qualified(s)}>
    <colgroup><col/><col/><col/><col/></colgroup>
    <thead><tr><th>{label}名</th>
      <th>{s.resourceSize != null ? '资源大小' : method ? '返回值类型' : '类型'}</th><th>公开</th><th>备注</th></tr></thead>
    <tbody><tr><td className="mp-name">{qualified(s)}</td><td>{s.resourceSize != null ? s.resourceSize + ' 字节' : s.returnType}</td><td>✓</td><td>{s.description}</td></tr>
      {!!s.params.length && <tr><th>参数名</th><th>类型</th><th>属性</th><th>备注</th></tr>}
      {s.params.map((p,i) => <tr key={i}><td>{p.name}</td><td>{p.type}</td>
        <td>{[p.isVariable && '参考', p.optional && '可空', p.isArray && '数组'].filter(Boolean).join(' ')}</td>
        <td>{p.description}</td></tr>)}
      {!!s.members?.length && <tr><th>成员名</th><th>类型</th><th colSpan={2}>备注</th></tr>}
      {s.members?.map((m,i) => <tr key={'m'+i}><td>{m.name}</td><td>{m.type}</td><td colSpan={2}>{m.description}</td></tr>)}
    </tbody>
  </table>
}

export default function ModulePublicInfo({ dir, info, popup }: { dir: string; info: ModuleInfo; popup: Window }) {
  const path = dir + (dir.includes('\\') ? '\\' + info.path.split('/').join('\\') : '/' + info.path)
  return <PublicInfoView info={info} popup={popup} path={path} />
}

interface LibraryTools {
  picker: ReactNode
  actions: (selected?: ModuleSymbol) => ReactNode
  initialQuery: string
  resume?: { index:number; single:boolean; name?:string; category?:string }
  onState: (query:string,index:number,single:boolean,selected?:ModuleSymbol)=>void
  details: (selected?:ModuleSymbol)=>ReactNode
  score: (symbol: ModuleSymbol, query: string) => number
  remember: (symbol: ModuleSymbol) => void
  close: () => void
}

export function PublicInfoView({ info, popup, path, library, definition }: {
  info: ModuleInfo; popup: Window; path: string; library?: LibraryTools; definition?: ModuleSymbol
}) {
  const [query, search] = useState(library?.initialQuery ?? definition?.name ?? '')
  const [limit, setLimit] = useState(definition || library?.resume?.single ? 1 : 30)
  const singleEntry = limit === 1
  const windowTitle = (library ? '支持库查看器 - ' : '模块公开信息 - ') + path
  const input = useRef<HTMLInputElement>(null)
  const pane = useRef<HTMLElement>(null)
  const tree = useRef<HTMLElement>(null)
  const meta = info.metadata
  const name = meta?.name || info.name
  const all = useMemo(() => indexSymbols(info.symbols), [info])
  const terms = query.trim().toLowerCase()
  const score = library?.score
  const matches = useMemo(() => {
    const words = terms.split(/\s+/)
    if (terms && score) return all.map(entry => ({entry, rank: score(entry.s, terms)}))
      .filter(({entry,rank}) => rank > 0 || words.every(word => entry.text.includes(word)))
      .sort((a,b) => b.rank - a.rank).map(({entry}) => entry)
    return terms ? all.filter(entry => words.every(word => entry.text.includes(word))) : all
  }, [all, terms, score])
  const [index, select] = useState(() => {
    if (definition) return matches.findIndex(entry => entry.s === definition)
    if (library?.resume) {
      const saved=library.resume
      return matches.findIndex(e=>qualified(e.s)===saved.name && e.s.category===saved.category)
    }
    return library?.initialQuery ? 0 : -1
  })
  const classes = useMemo(() => {
    const result = new Map<string, { id?: number; methods: number[] }>()
    matches.forEach(({category, s}, i) => {
      if (category !== '类') return
      const owner = s.ownerTypeName || s.name
      if (!result.has(owner)) result.set(owner, { methods: [] })
      const group = result.get(owner)!
      if (s.ownerTypeName) group.methods.push(i)
      else group.id = i
    })
    return result
  }, [matches])
  const groups = useMemo(() => {
    const result = new Map<string, number[]>()
    matches.forEach(({category}, i) => {
      if (!result.has(category)) result.set(category, [])
      result.get(category)!.push(i)
    })
    return [...result]
  }, [matches])
  useLayoutEffect(() => {
    const doc = popup.document
    const styles = popup === window ? [] : Array.from(document.head.querySelectorAll('style,link[rel="stylesheet"]'), node => {
      const clone = node.cloneNode(true)
      doc.head.appendChild(clone)
      return clone
    })
    const sync = () => {
      doc.documentElement.style.cssText = document.documentElement.style.cssText
      doc.documentElement.className = document.documentElement.className
    }
    const observer = new MutationObserver(sync)
    if (popup !== window) {
      sync()
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style','class'] })
      doc.body.style.margin = '0'
      doc.title = windowTitle
    }
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    popup.addEventListener('keydown', shortcut)
    return () => {
      observer.disconnect()
      styles.forEach(node => node.parentNode?.removeChild(node))
      popup.removeEventListener('keydown', shortcut)
    }
  }, [popup, windowTitle])
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0
    const button = tree.current?.querySelector<HTMLButtonElement>('details button[aria-pressed=true]')
    let parent = button?.closest('details')
    while (parent) {
      parent.open = true
      parent = parent.parentElement?.closest('details')
    }
    button?.scrollIntoView?.({ block: 'nearest' })
  }, [index, query, singleEntry, popup])
  function jump(to: number, single = false) {
    setLimit(single ? 1 : 30)
    select(to)
    if (single && matches[to]) library?.remember(matches[to].s)
  }
  function change(text: string) { search(text); jump(text.trim() ? 0 : -1) }
  function step(delta: number) {
    if (matches.length) jump(index < 0 ? 0 : (index + delta + matches.length) % matches.length)
  }
  const selected = matches[index]?.s
  const saveView = library?.onState
  useEffect(()=>{ saveView?.(query,index,singleEntry,selected) },[saveView,query,index,singleEntry,selected])
  const owner = selected?.category === '类' ? selected.name : ''
  const start = owner ? 0 : Math.max(0, index)
  const rows = owner ? matches.filter(({s}) => s.ownerTypeName === owner) : matches
  const leaf = (i: number) => <button key={i} aria-label={matches[i].s.name} aria-pressed={index === i}
    onClick={() => jump(i, true)}><TreeSymbol name={entryIcon(matches[i].s)} />{matches[i].s.name}</button>
  return createPortal(<main className={library ? 'module-public library-public' + (popup === window ? ' docked' : '') : 'module-public'}
    aria-label={library ? '支持库查看器' : '模块公开信息'}
    onKeyDown={e => {
      if (library && e.key === 'Escape' && !e.defaultPrevented) library.close()
    }}>
    <header>
      {library?.picker ?? <strong title={path}>{name}</strong>}
      <input ref={input} type="search" value={query} aria-label={library ? '搜索支持库接口' : '搜索模块接口'} placeholder="搜索命令、类型、参数或备注  (Ctrl+F)"
        onChange={e => change(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1) }
          if (e.key === 'Escape' && query) { e.preventDefault(); change('') }
        }}/>
      <span aria-live="polite">{index >= 0 && matches.length ? (index + 1) + ' / ' : ''}{matches.length} 项</span>
      <button disabled={!matches.length} title="上一项 (Shift+Enter)" onClick={() => step(-1)}>↑</button>
      <button disabled={!matches.length} title="下一项 (Enter)" onClick={() => step(1)}>↓</button>
      {library?.actions(selected)}
    </header>
    <div className="mp-body">
      <nav ref={tree} aria-label="公开接口">
        <button aria-pressed={index < 0} onClick={() => change('')}><TreeSymbol name="reference" />{name}</button>
        {groups.map(([category, ids]) => <details key={category} open={!!terms || category === '子程序' || category === '命令'}>
          <summary><TreeSymbol name={categories[category] ?? 'folder'} />{library && category === '类' ? '组件与类' : moduleCategoryLabel(category)}（{category === '类' ? classes.size : ids.length}）</summary>
          {category === '类' ? Array.from(classes, ([className, group]) =>
            <details key={className} open={!!terms}>
              <summary aria-current={owner === className ? 'true' : undefined}
                onClick={() => jump(group.id ?? group.methods[0], group.id === undefined)}>
                <TreeSymbol name="class" />{className}（{group.methods.length}）
              </summary>
              {group.methods.map(leaf)}
            </details>) : ids.map(leaf)}
        </details>)}
      </nav>
      <article ref={pane} tabIndex={0} aria-label={library ? '支持库声明' : '模块声明'}>
        {selected && singleEntry && !library && (/\.ycm$/i.test(info.path) && selected.publicSource
          ? <section><h2>模块源码（只读）</h2><pre>{selected.publicSource}</pre></section>
          : <p>无可浏览源码，显示公开接口</p>)}
        {index < 0 && <section>
          <h2>{name}</h2>
          <p>作者　{meta?.author || '未填写'}　　版本　{meta?.version || '未填写'}</p>
          {info.architectures && <p>YEC {info.formatVersion}　Windows　{info.architectures.join(' / ')}　语言版本 {info.language ?? '—'}</p>}
          {meta?.description && <pre>{meta.description.trim()}</pre>}
          {info.error && <p role="alert">{info.error}</p>}
        </section>}
        {!matches.length && !info.error && <p>未找到匹配的接口</p>}
        {owner && <h2>{library ? '组件与类' : '类'}　{owner}（{rows.length} 个公开方法）</h2>}
        {library && owner && selected && <Declaration s={selected} library/>}
        {rows.slice(start, start + limit).map(({s}, i) => <Declaration key={start+i} s={s} library={!!library}/>)}
        {library?.details(selected)}
        {limit > 1 && start + limit < rows.length && <button onClick={() => setLimit(limit + 30)}>显示更多声明</button>}
      </article>
    </div>
  </main>, popup.document.body)
}
