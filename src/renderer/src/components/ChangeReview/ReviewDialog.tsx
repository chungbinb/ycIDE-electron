import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { conflictRegions, reviewChanges, type ChangeReview } from '../../../../shared/changeReview'
import { BlockRows } from './ReviewRows'
import { reviewSources } from './reviewSource'
import type { ConflictChoice } from '../../../../shared/git'
import './ReviewDialog.css'

interface ReviewAction {
  label: string
  confirm?: string
  run: (selected: number[], review: ChangeReview) => Promise<void>
}

interface Props {
  path: string
  before: string
  after: string
  title: string
  left: string
  right: string
  note?: string
  owner?: Document
  actions?: ReviewAction[]
  locate?: (line: number) => Promise<void>
  conflict?: { text: string; apply: (choices: ConflictChoice[]) => Promise<void> }
  close: () => void
}

const PAGE = 30
export function ReviewDialog({ path, before, after, title, left, right, note, owner, actions, locate, conflict, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ section: HTMLElement; offset: number } | null>(null)
  const review = useMemo(() => reviewChanges(path, before, after), [path, before, after])
  const { blocks, properties } = review
  const sources = useMemo(() => reviewSources(path, review), [path, review])
  const [table, setTable] = useState(true)
  const regions = useMemo(() => conflictRegions(conflict?.text ?? ''), [conflict?.text])
  const [choices, setChoices] = useState<ConflictChoice[]>([])
  const [showConflicts, setShowConflicts] = useState(!!regions.length)
  const [split, setSplit] = useState(() => (owner ?? document).documentElement.clientWidth >= 740)
  const [selected, setSelected] = useState(() => blocks.map((_, i) => i))
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<ReviewAction>()
  const selectable = !!actions?.length && !!blocks.length && !review.collapsed
  const counts = blocks.reduce((v, block) => [v[0]+block.added.length,v[1]+block.removed.length], [0,0])
  const complete = regions.every((_, i) => choices[i])
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0 }, [page, showConflicts])

  // The same hunk can be much taller as a declaration table than as text.
  // Restore the first visible hunk, not the old file's absolute scroll offset.
  function changeDisplay(nextTable: boolean, nextSplit: boolean) {
    const viewport = body.current
    if (viewport?.scrollTop && !showConflicts && (table !== nextTable || split !== nextSplit)) {
      const top = viewport.getBoundingClientRect().top
      const edge = top + (viewport.querySelector('.review-labels')?.clientHeight ?? 0)
      const section = Array.from(viewport.querySelectorAll<HTMLElement>('.review-block'))
        .find(item => item.getBoundingClientRect().bottom > edge)
      if (section) anchor.current = { section, offset: section.getBoundingClientRect().top - top }
    }
    setTable(nextTable)
    setSplit(nextSplit)
    setShowConflicts(false)
  }
  useLayoutEffect(() => {
    const viewport = body.current, saved = anchor.current
    anchor.current = null
    if (!viewport || !saved || !viewport.contains(saved.section)) return
    const rect = saved.section.getBoundingClientRect()
    const offset = Math.max(saved.offset, 40 - rect.height)
    viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - offset
  }, [table, split])

  async function submit(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPending(undefined)
    } finally { setBusy(false) }
  }

  return createPortal(<dialog ref={dialog} className="review-dialog" aria-label={title}
    onCancel={event => {
      event.preventDefault()
      if (busy) return
      if (pending) setPending(undefined)
      else close()
    }}
    onKeyDown={event => event.stopPropagation()}>
    <header>
      <strong>{title}</strong><span title={path} className="review-path">{path}</span>
      <div className="review-switches">
        {sources && !showConflicts && <div className="review-modes" role="group" aria-label="源码显示方式">
          <button aria-pressed={table} onClick={() => changeDisplay(true, split)}>表格</button>
          <button aria-pressed={!table} onClick={() => changeDisplay(false, split)}>源码</button>
        </div>}
        <div className="review-modes" role="group" aria-label="比较布局">
          {!!regions.length && <button aria-pressed={showConflicts} onClick={() => setShowConflicts(true)}>处理冲突</button>}
          <button aria-pressed={!showConflicts && split} onClick={() => changeDisplay(table, true)}>并排</button>
          <button aria-pressed={!showConflicts && !split} onClick={() => changeDisplay(table, false)}>行内</button>
        </div>
      </div>
      <button className="review-close" aria-label="关闭比较" disabled={busy} onClick={close}>×</button>
    </header>
    <div className="review-toolbar">
      {showConflicts ? <span>按区域选择内容，未冲突的行保持原样。</span> : <>
        {selectable && <label><input type="checkbox" checked={selected.length === blocks.length}
          ref={el => { if (el) el.indeterminate = selected.length > 0 && selected.length < blocks.length }}
          disabled={busy || !!pending} onChange={e => setSelected(e.target.checked ? blocks.map((_,i) => i) : [])}/>全选</label>}
        <span>{blocks.length} 处更改</span>
        <b className="review-plus">+{counts[0]}</b><b className="review-minus">−{counts[1]}</b>
        {blocks.length > PAGE && <div className="review-pages">
          <button disabled={!page} onClick={() => setPage(p => p-1)}>上一页</button>
          {page+1} / {Math.ceil(blocks.length/PAGE)}
          <button disabled={(page+1)*PAGE >= blocks.length} onClick={() => setPage(p => p+1)}>下一页</button>
        </div>}
      </>}
    </div>
    <div ref={body} className={'review-body' + (split || showConflicts ? ' split' : '') +
      (table && sources && !showConflicts ? ' review-tables' : '')}>
      {showConflicts ? regions.map((region,i) => <section key={region.start} className="review-conflict">
        <div className="review-block-title">
          <strong>冲突 {i+1}</strong>
          {(['ours','theirs','both'] as const).map((key,j) =>
            <button key={key} disabled={busy} aria-pressed={choices[i] === key}
              onClick={() => setChoices(prev => { const next = [...prev]; next[i] = key; return next })}>
              {['保留当前','采用传入','保留两者'][j]}</button>)}
        </div>
        {region.base !== undefined && <details><summary>共同版本</summary><pre>{region.base}</pre></details>}
        <div className="review-pair">
          <pre><b>{left}</b>{region.ours || '（空）'}</pre>
          <pre><b>{right}</b>{region.theirs || '（空）'}</pre>
        </div>
        {choices[i] && <pre className="review-result"><b>写入结果</b>
          {(choices[i] === 'both' ? region.ours + region.theirs : region[choices[i] as 'ours'|'theirs']) || '（删除此段）'}
        </pre>}
      </section>) : <>
        {!!properties.length && <details open className="review-props">
          <summary>窗口与组件 · {properties.length} 项</summary>
          {properties.slice(0,300).map((p,i) => <div key={i}>
            <span>{p.component} · {p.property}</span><del>{p.before ?? '—'}</del><ins>{p.after ?? '—'}</ins>
          </div>)}
          {properties.length > 300 && <p>前 300 项已列出，完整差异见下方源码。</p>}
        </details>}
        {note && <p>{note}</p>}
        {review.note && <p>{review.note}</p>}
        {conflict && !regions.length && <p>工作区未检测到完整的冲突区块，请检查实际内容并手动标记解决。</p>}
        {!blocks.length && !review.note && <p>两侧文本内容相同。</p>}
        {!!blocks.length && <div className="review-labels"><span>{left}</span><span>{right}</span></div>}
        {blocks.slice(page*PAGE, (page+1)*PAGE).map((block, i) => {
          const id = page*PAGE + i
          return <section key={id} className="review-block">
            <div className="review-block-heading">
              <label className="review-block-title">
                {selectable && <input type="checkbox" aria-label={'选择差异 ' + (id+1)} disabled={busy || !!pending}
                  checked={selected.includes(id)} onChange={e => setSelected(e.target.checked ? [...selected,id] : selected.filter(n => n !== id))} />}
                <span>#{id+1}</span>
                <strong>{block.title || '第 ' + (block.newAt+1) + ' 行'}</strong>
                <code>−{block.oldAt+1},{block.removed.length}　+{block.newAt+1},{block.added.length}</code>
              </label>
              {locate && <button type="button" disabled={busy || !!pending} className="review-locate"
                aria-label={'定位差异 ' + (id+1)} title="在编辑器中定位当前工作区文件"
                onClick={() => void submit(() => locate(Math.max(1, Math.min(review.after.length, block.newAt + 1))))}>
                定位
              </button>}
            </div>
            <BlockRows index={id} block={block} review={review} split={split} sources={table ? sources : undefined} />
          </section>
        })}
      </>}
    </div>
    {error && <div className="review-alert" role="alert">{error}</div>}
    <footer>
      {showConflicts && conflict ? <>
        <span>已选择 {choices.filter(Boolean).length} / {regions.length} · 保存后仍需标记解决</span>
        <button className="primary" disabled={!complete || busy} onClick={() => void submit(() => conflict.apply(choices))}>写入工作区</button>
      </> : selectable ? pending ? <>
        <span>{pending.confirm}</span>
        <button disabled={busy} onClick={() => setPending(undefined)}>取消</button>
        <button className="danger" disabled={busy} onClick={() => void submit(() => pending.run(selected,review))}>确认{pending.label}</button>
      </> : <>
        <span>已选择 {selected.length} / {blocks.length} 处</span>
        {actions!.map((action, i) => <button key={action.label} className={!i ? 'primary' : ''}
          disabled={!selected.length || busy}
          onClick={() => action.confirm ? setPending(action) : void submit(() => action.run(selected,review))}>{action.label}</button>)}
      </> : <button onClick={close}>关闭</button>}
    </footer>
  </dialog>, (owner ?? document).body)
}
