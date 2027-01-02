import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { RECALL_WINDOWS } from '../../workbench/layout/controls'
import { tryPopup } from '../../workbench/layout/popupMemory'
import ModulePublicInfo from './ModulePublicInfo'
import type { TreeNode } from './Sidebar'
import { moduleCategoryLabel, useModules } from '../../modules'
import './ModuleReferences.css'

export function withModuleReferences(root: TreeNode, table?: TreeNode): TreeNode {
  if (!table) return root
  const children = [...(root.children || [])]
  const resources = children.findIndex(child => child.id === '_cat_resources')
  children.splice(resources < 0 ? children.length : resources + 1, 0, table)
  return { ...root, children }
}

export default function ModuleReferences({ dir, register }: {
  dir: string
  register: (dir: string, node?: TreeNode) => void
}) {
  const { enabled, modules, busy, error, update } = useModules(dir)
  const [open, setOpen] = useState(false)
  const [viewer, setViewer] = useState<{ path: string; popup: Window }>()
  const info = modules.find(m => m.path === viewer?.path)
  const popup = viewer?.popup
  useEffect(() => {
    if (!popup) return
    const close = () => setViewer(undefined)
    window.addEventListener(RECALL_WINDOWS, close)
    popup.addEventListener('beforeunload', close)
    return () => {
      window.removeEventListener(RECALL_WINDOWS, close)
      popup.removeEventListener('beforeunload', close)
      if (!popup.closed) popup.close()
    }
  }, [popup])
  useEffect(() => { if (viewer && !info) setViewer(undefined) }, [viewer, info])
  const [selected, select] = useState('')
  const [query, search] = useState('')
  const [category, filter] = useState('')
  const [limit, show] = useState(100)
  const current = modules.find(m => m.path === selected) ?? modules[0]
  const items = useMemo(() => current?.symbols.filter(s => (!category || category === s.category) &&
    (s.ownerTypeName + '.' + s.name + ' ' + s.description).toLowerCase().includes(query.trim().toLowerCase())) ?? [],
    [current, category, query])
  useEffect(() => {
    if (!enabled) { setOpen(false); setViewer(undefined) }
    else if (error) setOpen(true)
  }, [enabled, error])
  useEffect(() => {
    if (!enabled) return
    const id = dir + '::references'
    const add = () => { if (!busy) void update('add') }
    const actions = (path = '') => {
      const view = () => { select(path); search(''); filter(''); show(100); setOpen(true) }
      const inspect = () => {
        const target = popup && !popup.closed ? popup : tryPopup('ycIDE-editor-module-' + crypto.randomUUID())
        if (!target) { view(); return }
        setViewer({ path, popup: target })
        target.focus()
      }
      return [
        { label: '查看模块信息', run: inspect, disabled: !path },
        { label: '添加模块引用', run: add, disabled: busy },
        { label: '删除模块引用', run: () => void update('remove', path), disabled: !path || busy },
        { label: '刷新所有模块引用信息', run: () => void update(), disabled: busy },
        { label: '管理模块引用', run: view },
      ]
    }
    register(dir, {
      id, type: 'folder', symbol: 'references', expanded: true,
      label: '模块引用表' + (error || modules.some(m => m.error) ? ' ⚠' : ''),
      onActivate: add, referenceMenu: actions(),
      children: modules.map(m => {
        const file = m.path.split('/').pop()!.replace(/-[a-f0-9]{12}(?=\.[^.]+$)/, '')
        const name = m.name.replace(/ v[\d.]+$/, '')
        const referenceMenu = actions(m.path)
        return {
          id: id + '::' + m.path, type: 'folder', symbol: 'reference',
          label: (name === file ? file : name + ' - ' + file) + (m.error ? ' ⚠' : ''),
          referenceMenu, onActivate: referenceMenu[0].run,
        }
      }),
    })
    return () => register(dir)
  }, [dir, enabled, modules, error, register, busy, update, popup])
  if (!enabled) return null
  return <>
    {info && popup && <ModulePublicInfo key={info.path} dir={dir} info={info} popup={popup} />}
    {open && createPortal(<dialog className="module-dialog" ref={el => { if (el && !el.open) el.showModal() }}
      onCancel={() => setOpen(false)} aria-label="模块引用表">
      <header><strong>模块引用表</strong><button onClick={() => setOpen(false)}>关闭</button></header>
      <section>
        <button disabled={busy} onClick={() => void update('add')}>添加模块</button>
        <button disabled={!current || busy} onClick={() => void update('replace', current.path)}>替换模块</button>
        <button disabled={!current || busy} onClick={() => void update('remove', current.path)}>移除引用</button>
        <button disabled={busy} onClick={() => void update()}>重新加载</button>
        {busy ? '正在读取…' : '添加时复制到工程，移除只删除引用。'}
      </section>
      {error && <div role="alert">{error}</div>}
      <main><nav>{modules.map(m => <button key={m.path} aria-pressed={m === current} title={m.path}
        onClick={() => { select(m.path); search(''); filter(''); show(100) }}>
        {m.name}<small>{m.error ? '加载失败' : m.symbols.length + ' 个公开接口'}</small>
      </button>)}</nav>
      <article>{!current ? '请选择 .yec、.ycm、.ec 或 .e 文件。' : <>
        <div>{current.path}</div>
        {current.metadata && <p>{current.metadata.name}　{current.metadata.version}　{current.metadata.author}
          {current.language && '　语言版本 ' + current.language}<br />{current.metadata.description}</p>}
        {current.architectures && <p>YEC {current.formatVersion}　Windows　{current.architectures.join(' / ')}</p>}
        {current.error ? <div role="alert">{current.error}</div> : <>
          <p>依赖　{current.dependencies.join('、') || '无额外支持库'}　·　原生实现 {current.symbols.filter(s => s.callable).length} 项　按需编译 {current.symbols.filter(s => s.sourceAvailable && !s.callable).length} 项</p>
          <section><input type="search" placeholder="搜索名称、类或说明" value={query} onChange={e => { search(e.target.value); show(100) }} />
            <select value={category} onChange={e => { filter(e.target.value); show(100) }}>
              <option value="">全部分类</option>
              {[...new Set(current.symbols.map(s => s.category))].map(c => <option key={c} value={c}>{moduleCategoryLabel(c)}</option>)}
            </select>{items.length} 项</section>
          {items.slice(0, limit).map((s, i) => <div key={i} className="module-symbol">
            <small>{moduleCategoryLabel(s.category)}　{s.callable ? '原生编译' : s.sourceAvailable ? '按需编译' : '仅可浏览'}</small>
            <strong>{s.ownerTypeName && s.ownerTypeName + '.'}{s.name}</strong>
            {s.params.length > 0 && '（' + s.params.map(p => p.name + ' ' + p.type + (p.isArray ? '数组' : '') + (p.isVariable ? ' 参考' : '') + (p.optional ? ' 可空' : '')).join('，') + '）'}
            {s.returnType && ' → ' + s.returnType}
            <div>{s.description}</div>
            {s.members?.map((m, index) => <div key={index}>{m.name}　{m.type}　{m.description}</div>)}
          </div>)}
          {limit < items.length && <button onClick={() => show(limit + 100)}>显示更多</button>}
        </>}
      </>}</article></main>
    </dialog>, document.body)}
  </>
}
