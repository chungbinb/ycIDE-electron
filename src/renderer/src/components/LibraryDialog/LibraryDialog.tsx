import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import Icon from '../Icon/Icon'
import '../PluginManagerDialog/PluginManagerDialog.css'
import './LibraryDialog.css'
import { openLibraryViewer } from './LibraryViewer'
import type { Platform, StoreLibraryCard as Card } from '../../../../shared/library-store'

interface Detail {
  guid: string
  description: string
  author: string
  qq: string
  email: string
  homePage: string
  otherInfo: string
  commands: { name: string }[]
  dataTypes: { name: string }[]
  constants: { name: string }[]
}

const labels: Record<Platform, string> = {
  windows: 'Windows', macos: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS', harmony: 'HarmonyOS',
}
const nameOf = (lib: Card) => lib.displayName || lib.id
const compatible = (lib: Card, platform: Platform) =>
  lib.isCore || !lib.supportedPlatforms.length || lib.supportedPlatforms.includes(platform)

interface Props {
  visible: boolean
  targetPlatform: Platform
  openDetail: (name: string) => void
  children: ReactNode
}

function useLibraries({ visible, targetPlatform, openDetail }: Props) {
  const [libs, setLibs] = useState<Card[]>([])
  const [activeId, setActiveId] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  // 仅记录未应用的勾选差异，切换详情和刷新索引时保留用户选择。
  const [draft, setDraft] = useState<Map<string, boolean>>(new Map())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true)
    setMessage('')
    try { await task() }
    catch (error) { setMessage('操作失败：' + (error instanceof Error ? error.message : String(error))) }
    finally { setBusy(false) }
  }, [])
  const refresh = useCallback(async () => {
    const list = await window.api.library.getStoreCards()
    if (!Array.isArray(list)) throw Error(list?.error || '无法读取支持库列表')
    setLibs(list)
  }, [])
  useEffect(() => {
    if (visible) void run(refresh)
  }, [visible, refresh, run])

  useEffect(()=>{
    const locate=(event:Event)=>{
      const id=(event as CustomEvent<string>).detail
      void run(async()=>{
        const list:Card[]=await window.api.library.getStoreCards()
        const item=list.find(c=>c.id===id)
        if(!item) throw Error('未找到该库')
        setLibs(list)
        setQuery('')
        setFilter('all')
        setActiveId(id)
        openDetail(nameOf(item))
      })
    }
    window.addEventListener('ycide:manage-library',locate)
    return ()=>window.removeEventListener('ycide:manage-library',locate)
  },[openDetail,run])
  const enabled = (lib: Card) => compatible(lib, targetPlatform)
  const checked = (lib: Card) => lib.isCore || (!!lib.isInstalled && enabled(lib) && (draft.get(lib.id) ?? lib.isLoaded))
  const toggle = (id: string, value: boolean) => setDraft(prev => new Map(prev).set(id, value))
  const select = (all: boolean) => setDraft(new Map(libs.filter(lib => !lib.isCore && lib.isInstalled && enabled(lib)).map(lib => [lib.id, all])))
  const apply = () => run(async () => {
    const result = await window.api.library.applySelection(libs.filter(checked).map(lib => lib.id))
    await refresh()
    setDraft(new Map())
    const errors = result.failed.map((f: {name: string; error: string}) => f.name + '：' + f.error)
    setMessage(['已加载 ' + result.loadedCount + ' 个，卸载 ' + result.unloadedCount + ' 个', ...errors].join('；'))
  })
  const install = (remoteId?: string) => run(async () => {
    const result = remoteId ? await window.api.library.installFromRemote(remoteId) : await window.api.library.installLocal()
    if (!result) return
    if (!result.ok) throw Error(result.error)
    const id = remoteId ?? result.library.id
    await refresh()
    toggle(id, true)
    setMessage(id + ' 已安装，请应用选择以加载')
  })
  const remove = (id: string) => run(async () => {
    const result = await window.api.library.removeInstalled(id)
    if (!result.ok) throw Error(result.error)
    toggle(id, false)
    await refresh()
    setMessage(id + ' 已移除')
  })
  function open(lib: Card) {
    setActiveId(lib.id)
    openDetail(nameOf(lib))
  }
  return { libs, activeId, query, setQuery, filter, setFilter, busy, message, targetPlatform, enabled, checked,
    toggle, select, apply, install, remove, open, reload: () => run(refresh) }
}

const LibraryContext = createContext<ReturnType<typeof useLibraries> | null>(null)
export function LibraryBrowser(props: Props) {
  const value = useLibraries(props)
  return <LibraryContext.Provider value={value}>{props.children}</LibraryContext.Provider>
}

function useBrowser() {
  const browser = useContext(LibraryContext)
  if (!browser) throw Error('缺少 LibraryBrowser')
  return browser
}

export function LibrarySidebar() {
  const b = useBrowser()
  const search = b.query.trim().toLowerCase()
  const cards = b.libs.filter(lib => (b.filter === 'all' || (b.filter === 'installed' ? lib.isInstalled : lib.isLoaded)) &&
    (nameOf(lib) + ' ' + lib.id).toLowerCase().includes(search))
  return <section id="sidebar-panel-libraries" aria-label="支持库管理">
    <div className="sidebar-tree-search">
      <input type="search" className="sidebar-tree-search-input" aria-label="搜索支持库" placeholder="搜索支持库…"
        value={b.query} onChange={e => b.setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') b.setQuery('') }} />
      <button className="pm-reload" title="刷新在线列表" aria-label="刷新在线列表" disabled={b.busy} onClick={b.reload}>↻</button>
    </div>
    <div className="pm-tabs" role="tablist" aria-label="支持库筛选">
      {[['all','全部'],['installed','已安装'],['loaded','已加载']].map(([key,label]) =>
        <button key={key} role="tab" className="pm-tab" aria-selected={b.filter === key} onClick={() => b.setFilter(key)}>{label}</button>)}
    </div>
      {(b.message || b.busy) && <div className="pm-message" role="status">{b.message || '正在处理支持库…'}</div>}
    <div className="pm-list">
      {!cards.length && <div className="pm-empty">{b.busy ? '正在读取支持库…' : '没有匹配的支持库'}</div>}
      {cards.map(lib => <div key={lib.id} className="lib-card" data-library-id={lib.id}>
        <input type="checkbox" aria-label={nameOf(lib) + ' 加载状态'} checked={b.checked(lib)}
          disabled={b.busy || lib.isCore || !lib.isInstalled || !b.enabled(lib)} onChange={e => b.toggle(lib.id,e.target.checked)} />
        <button className="pm-row" aria-pressed={b.activeId === lib.id} onClick={() => b.open(lib)} title={nameOf(lib)}>
          <span className="pm-row-text">
            <strong>{nameOf(lib)}</strong>
            <small className="lib-card-subtitle">{lib.id} · {lib.version || lib.remoteVersion || '—'}</small>
            <small>{lib.supportedPlatforms.map(p => <span className="lib-platform-tag" key={p}>{labels[p]}</span>)}</small>
          </span>
          <span className="pm-row-state">
            {lib.isCore && <span>核心</span>}
            {!lib.isCore && !lib.isDownloaded && <span>未下载</span>}
            {lib.updateAvailable && <span className="lib-accent">可更新</span>}
            <span className={lib.isLoaded && b.enabled(lib) ? 'lib-accent' : ''}>{!b.enabled(lib) ? '不兼容' : lib.isLoaded ? '已加载' : '未加载'}</span>
          </span>
        </button>
      </div>)}
    </div>
    <div className="lib-toolbar">
      <button className="pm-btn" disabled={b.busy} onClick={() => b.select(true)}>全选</button>
      <button className="pm-btn" disabled={b.busy} title="保留核心支持库" onClick={() => b.select(false)}>全不选</button>
      <button className="pm-btn" disabled={b.busy} title="安装本地 .yclib" onClick={() => b.install()}>本地安装</button>
      <button className="pm-btn pm-btn-primary" disabled={b.busy || !b.libs.length} onClick={b.apply}>应用选择</button>
    </div>
  </section>
}

export function LibraryDetail({ onActivate }: { onActivate: () => void }) {
  const b = useBrowser()
  const lib = b.libs.find(item => item.id === b.activeId)
  return <div className="pm-dialog editor-content" role="region" aria-label="支持库详情" onPointerDownCapture={onActivate}>
    <div className="pm-body">
      {lib ? <LibraryInfo key={lib.id} lib={lib} /> : <div className="pm-empty">该支持库已不在列表中</div>}
    </div>
  </div>
}

function LibraryInfo({ lib }: {lib: Card}) {
  const b = useBrowser()
  const [info, setInfo] = useState<Detail | null>()
  useEffect(() => {
    let alive = true
    void window.api.library.getInfo(lib.id).then((data: Detail | null) => { if (alive) setInfo(data) })
      .catch(() => { if (alive) setInfo(null) })
    return () => { alive = false }
  }, [lib])
  return <article className="pm-item lib-detail">
    <div className="pm-item-head">
      <span className="pm-mark"><Icon name="library-manager" size={22} /></span>
      <span className="pm-item-name">{nameOf(lib)}</span>
      {lib.isInstalled && <button onClick={() => openLibraryViewer({ library: lib.id })}>查看接口</button>}
      <span className="pm-item-meta">{lib.id} · {lib.version || lib.remoteVersion || '—'}</span>
      <span className="pm-status">{lib.isCore ? '核心支持库' : lib.isInstalled ? '已安装' : '未安装'}</span>
      <span className="pm-status">{lib.isLoaded ? '已加载' : '未加载'}</span>
    </div>
    {info?.description && <p className="pm-description">{info.description}</p>}
    {!b.enabled(lib) && <p>不支持当前目标平台 {labels[b.targetPlatform]}</p>}
    {lib.lastError && <p role="alert">{lib.lastError}</p>}
    <div className="pm-item-actions">
      {lib.packageUrl && <button className="pm-btn pm-btn-primary" disabled={b.busy} onClick={() => b.install(lib.id)}>
        {lib.updateAvailable ? '更新' : lib.isInstalled ? '重新下载' : '下载并安装'}</button>}
      {lib.isInstalled && lib.source === 'installed' && !lib.isCore &&
        <button className="pm-btn pm-btn-danger" disabled={b.busy} onClick={() => b.remove(lib.id)}>移除本地</button>}
    </div>
    <h3>支持库信息</h3>
    <dl className="pm-facts">
      <dt>支持平台</dt><dd>{lib.supportedPlatforms.map(p => labels[p]).join(' · ') || '未限制'}</dd>
      <dt>在线版本</dt><dd>{lib.remoteVersion || '—'}</dd>
      <dt>包文件</dt><dd>{lib.packageFileName || '—'}</dd>
      {info && <><dt>GUID</dt><dd>{info.guid || '—'}</dd><dt>作者</dt><dd>{info.author || '—'}</dd>
        <dt>QQ</dt><dd>{info.qq || '—'}</dd><dt>电子邮箱</dt><dd>{info.email || '—'}</dd>
        <dt>主页</dt><dd>{info.homePage || '—'}</dd><dt>其他信息</dt><dd>{info.otherInfo || '—'}</dd></>}
    </dl>
    {!info ? <p>{info === undefined ? '正在读取详情…' : '暂无本地命令及类型信息'}</p> :
      ([['命令',info.commands],['数据类型',info.dataTypes],['常量',info.constants]] as const).map(([label,items]) =>
        <details key={label}><summary>{label}（{items.length}）</summary>
          <div className="lib-members">{items.map((item,i) => <span key={i}>{item.name}</span>)}</div>
        </details>)}
  </article>
}
