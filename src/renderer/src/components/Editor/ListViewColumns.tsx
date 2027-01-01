import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { listViewColumns, type ListViewColumn, type ListViewProperties } from '../../../../shared/listView'
import './MenuEditorDialog.css'
import './ListViewColumns.css'

interface ColumnEditorProps {
  controlName: string
  properties: ListViewProperties
  onSave: (columns: ListViewColumn[]) => void
}

export default function ListViewColumns({controlName, properties, onSave}: ColumnEditorProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const columns = listViewColumns(properties)
  const summary = columns.length ? columns.length + ' 列 · ' + columns.map(c => c.title).join(' / ') : '未设置'
  return <span className="prop-font-cell">
    <button className="prop-font-btn" type="button" aria-label="编辑报表列" title={summary} onClick={() => setOpen(true)}>
      {summary} · 编辑…
    </button>
    {open && createPortal(<ColumnDialog controlName={controlName} columns={columns}
      close={() => setOpen(false)} save={value => { onSave(value); setOpen(false) }} />, document.body)}
  </span>
}

type Draft = Omit<ListViewColumn, 'width' | 'image'> & { id: number; width: string; image: string }
function ColumnDialog({controlName, columns, close, save}: {
  controlName: string; columns: ListViewColumn[]; close: () => void; save: ColumnEditorProps['onSave']
}): React.JSX.Element {
  const [rows, setRows] = useState<Draft[]>(() => columns.map((c, id) => ({...c, id, width: String(c.width), image: String(c.image)})))
  const dialog = useRef<HTMLDialogElement>(null)
  const nextId = useRef(rows.length)
  const focusNew = useRef(false)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => {
    if (!focusNew.current) return
    focusNew.current = false
    const input = dialog.current?.querySelector<HTMLInputElement>('tbody tr:last-child input')
    input?.focus()
    input?.select()
  }, [rows])
  const update = (i: number, patch: Partial<Draft>): void => setRows(rows.map((row, index) => index === i ? {...row, ...patch} : row))
  function move(i: number, delta: number): void {
    const next = rows.slice()
    next.splice(i + delta, 0, ...next.splice(i, 1))
    setRows(next)
  }
  function add(): void {
    focusNew.current = true
    setRows([...rows, {id: nextId.current++, title: '列' + (rows.length + 1), width: '100', align: 0, image: '-1', right: false}])
  }
  return <dialog ref={dialog} aria-label="报表列" className="menued-dialog lv-columns"
    onCancel={close} onKeyDown={e => e.stopPropagation()}>
    <div className="menued-header">
      <span className="menued-title">报表列 · {controlName}</span>
      <button type="button" className="menued-x" aria-label="关闭" onClick={close}>×</button>
    </div>
    <form onSubmit={event => {
      event.preventDefault()
      const next = rows.map(({title, width, align, image, right}) => ({title, width: Number(width), align, image: Number(image), right}))
      if (JSON.stringify(next) === JSON.stringify(columns)) close()
      else save(next)
    }}>
      <div className="lv-columns-body">
        <table aria-label="报表列设置">
          <thead><tr><th>标题</th><th>宽度 (px)</th><th>对齐</th><th>图片索引</th><th>图居右</th><th>操作</th></tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={6} className="lv-columns-empty">还没有列，点击“添加列”开始编辑。</td></tr>}
            {rows.map((row, i) => {
              const name = '第' + (i+1) + '列'
              return <tr key={row.id}>
                <td><input aria-label={name+'标题'} value={row.title} onChange={e => update(i,{title:e.target.value})} /></td>
                <td><input type="number" required min={0} max={32767} aria-label={name+'宽度'} value={row.width} onChange={e => update(i,{width:e.target.value})} /></td>
                <td><select aria-label={name+'对齐'} value={row.align} onChange={e => update(i,{align:Number(e.target.value) as ListViewColumn['align']})}>
                  <option value="0">居左</option><option value="1">居中</option><option value="2">居右</option>
                </select></td>
                <td><input type="number" required min={-1} max={2147483647} aria-label={name+'图片索引'} value={row.image} onChange={e => update(i,{image:e.target.value})} /></td>
                <td><input type="checkbox" aria-label={name+'图片居右'} checked={row.right} onChange={e => update(i,{right:e.target.checked})} /></td>
                <td>
                  <button type="button" aria-label={'上移'+name} title="上移" disabled={!i} onClick={() => move(i,-1)}>↑</button>
                  <button type="button" aria-label={'下移'+name} title="下移" disabled={i === rows.length-1} onClick={() => move(i,1)}>↓</button>
                  <button type="button" aria-label={'删除'+name} title="删除" onClick={() => setRows(rows.filter(r => r !== row))}>×</button>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      <div className="menued-footer">
        <button type="button" onClick={add}>＋ 添加列</button>
        <span>图片索引 −1 表示无图片</span>
        <button type="button" onClick={close}>取消</button>
        <button className="menued-ok" type="submit">确定</button>
      </div>
    </form>
  </dialog>
}
