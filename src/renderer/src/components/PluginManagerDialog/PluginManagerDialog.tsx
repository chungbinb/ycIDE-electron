// 插件管理（设计稿 §8、§11 阶段 5）：已安装插件的启用 / 停用 / 授权 / 卸载，以及从商店安装插件与主题。
// 安装、授权前都把插件申请的权限逐条列出，敏感权限标红，用户确认后才执行。

import { createPortal } from 'react-dom'
import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { describePermission, isSensitivePermission } from '../../../../shared/plugin/permissions'
import Icon from '../Icon/Icon'
import './PluginManagerDialog.css'

type PluginState = Awaited<ReturnType<typeof window.api.plugins.getState>>
type PluginInfo = PluginState['plugins'][number]
type StoreListResult = Awaited<ReturnType<typeof window.api.plugins.storeList>>
type StoreCard = Extract<StoreListResult, { ok: true }>['cards'][number]

interface PluginManagerDialogProps {
  popup?: Window
  visible: boolean
  onActivate: () => void
}

interface ConsentRequest {
  kind: 'grant' | 'install'
  id: string
  name: string
  permissions: string[]
  /** 商店安装：包是否有发布者签名 */
  signed?: boolean
}

const STATUS_LABEL: Record<PluginInfo['status'], string> = {
  enabled: '已启用',
  disabled: '已停用',
  unavailable: '不可用',
  error: '出错',
}

const PROCESS_LABEL: Record<NonNullable<PluginInfo['processKind']>, string> = {
  trusted: '内置插件进程',
  sandboxed: '受限进程（按发布者隔离）',
  executable: '原生程序',
}

function PermissionList({ permissions }: { permissions: string[] }): React.JSX.Element {
  if (permissions.length === 0) return <div className="pm-perm-none">不需要任何权限</div>
  return (
    <ul className="pm-perm-list">
      {permissions.map(p => (
        <li key={p} className={isSensitivePermission(p) ? 'pm-perm pm-perm-sensitive' : 'pm-perm'}>
          <span className="pm-perm-text">{describePermission(p)}</span>
          <code className="pm-perm-id">{p}</code>
        </li>
      ))}
    </ul>
  )
}

interface BrowserProps {
  visible: boolean
  storeIndexUrl: string
  openDetail: (name: string) => void
  children: ReactNode
}

type Selection = { kind: 'installed'; id: string; source: string } | { kind: 'store'; id: string }

function useCatalog({ visible, storeIndexUrl, openDetail }: BrowserProps) {
  const [tab, setTab] = useState<'installed' | 'store'>('installed')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Selection | null>(null)
  const [state, setState] = useState<PluginState | null>(null)
  const [store, setStore] = useState<StoreCard[] | null>(null)
  const [storeError, setStoreError] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(null)
  const request = useRef(0)
  const refresh = useCallback(async () => {
    setState(await window.api.plugins.getState())
  }, [])
  const loadStore = useCallback(async () => {
    const token = ++request.current
    setStoreError('')
    try {
      const result = await window.api.plugins.storeList(storeIndexUrl)
      if (token !== request.current) return
      if (result.ok) setStore(result.cards)
      else setStoreError(result.error)
    } catch (err) {
      if (token === request.current) setStoreError(String(err))
    }
  }, [storeIndexUrl])

  const active = visible || !!selected
  useEffect(() => {
    if (!active) return
    void refresh()
    return window.api.on('plugins:changed', () => { void refresh() })
  }, [refresh, active])

  useEffect(() => {
    // 商店地址变更后忽略旧来源仍在返回的请求。
    request.current++
    setStore(null)
    setStoreError('')
  }, [storeIndexUrl])
  useEffect(() => {
    if (((visible && tab === 'store') || selected?.kind === 'store') && !store && !storeError) void loadStore()
  }, [visible, tab, selected, store, storeError, loadStore])

  const select = (item: Selection, label: string) => {
    setSelected(item)
    setMessage(null)
    openDetail(label)
  }
  const run = useCallback(async (id: string, action: () => Promise<unknown>, done?: string) => {
    setBusy(id)
    setMessage(null)
    try {
      await action()
      if (done) setMessage({ type: 'info', text: done })
      if (store && (id === 'reload' || store.some(card => card.id === id))) await loadStore()
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy('')
      await refresh()
    }
  }, [refresh, store, loadStore])
  return { state, store, storeError, loadStore, tab, setTab, query, setQuery, selected, select, busy, message, run, storeIndexUrl }
}

const CatalogContext = createContext<ReturnType<typeof useCatalog> | null>(null)

export function PluginBrowser(props: BrowserProps) {
  const catalog = useCatalog(props)
  return <CatalogContext.Provider value={catalog}>{props.children}</CatalogContext.Provider>
}

function usePluginCatalog() {
  const value = useContext(CatalogContext)
  if (!value) throw new Error('插件页面缺少 PluginBrowser')
  return value
}

const pluginIcons = new Map(Object.entries({
  'ycide.git': 'source-control',
  'ycide.workbench': 'windows-form', 'ycide.project': 'folder-opened', 'ycide.build': 'toolbox',
  'ycide.debug': 'step-over', 'ycide.themes-colorful': 'color-picker', 'ycide.terminal': 'procedure',
  'ycide.editor-form-designer': 'windows-form', 'ycide.editor-text': 'new-document', 'ycide.render-image': 'image',
  'ycide.compiler-native': 'module', 'ycide.compiler-zig': 'module', 'ycide.editor-eyc-table': 'listbox',
}))

function PluginMark({ id, name }: { id: string; name: string }) {
  const icon = pluginIcons.get(id)
  return <span className="pm-mark" aria-hidden="true">{icon ? <Icon name={icon} size={20} colorMode="preserve-accent" /> : Array.from(name.trim())[0] || '◇'}</span>
}

export function PluginSidebar() {
  const { state, store, storeError, loadStore, tab, setTab, query, setQuery, selected, select, busy, message, run } = usePluginCatalog()
  const terms = query.trim().toLowerCase().split(/\s+/)
  const matches = (p: PluginInfo | StoreCard) => {
    const text = [p.displayName, p.id, p.publisher, 'source' in p ? p.description : p.summary].join(' ').toLowerCase()
    return terms.every(t => text.includes(t))
  }
  const plugins = state?.plugins.filter(matches) ?? []
  const cards = store?.filter(matches) ?? []
  const group = (label: string, items: PluginInfo[]) => (
    <details open>
      <summary>{label} <span>{items.length}</span></summary>
      {items.length === 0 && <div className="pm-empty">暂无{label}</div>}
      {items.map(p => (
        <button type="button" key={p.id + '@' + p.source} className="pm-row" data-plugin-id={p.id}
          aria-pressed={selected?.kind === 'installed' && selected.id === p.id && selected.source === p.source}
          onClick={() => select({ kind: 'installed', id: p.id, source: p.source }, p.displayName)}>
          <PluginMark id={p.id} name={p.displayName} />
          <span className="pm-row-text"><strong>{p.displayName}</strong><small>{p.id}</small></span>
          <span className={'pm-row-state pm-status-' + (p.needsConsent ? 'consent' : p.status)}>
            {p.needsConsent ? '待授权' : STATUS_LABEL[p.status]}
          </span>
        </button>
      ))}
    </details>
  )
  return (
    <section id="sidebar-panel-plugins" aria-label="插件管理">
      <div className="sidebar-tree-search">
        <input type="search" className="sidebar-tree-search-input" aria-label="搜索插件" placeholder="搜索插件…" value={query}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
        <button type="button" className="pm-reload" title="重新加载插件" aria-label="重新加载插件" disabled={!!busy}
          onClick={() => void run('reload', () => window.api.plugins.reload(), '已重新加载插件')}>↻</button>
      </div>
      <div className="pm-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'installed'} className="pm-tab" onClick={() => setTab('installed')}>已安装</button>
        <button type="button" role="tab" aria-selected={tab === 'store'} className="pm-tab" onClick={() => setTab('store')}>商店</button>
      </div>
      {message && <div role="status" className={'pm-message pm-message-' + message.type}>{message.text}</div>}
      <div className="pm-list" key={tab}>
        {tab === 'installed' ? !state ? <div className="pm-empty">正在加载插件…</div> : !plugins.length ? <div className="pm-empty">没有匹配的插件</div> : (
          <>
            {group('第三方插件', plugins.filter(p => !p.builtin))}
            {group('内置插件', plugins.filter(p => p.builtin))}
          </>
        ) : storeError ? (
          <div className="pm-empty">读取商店失败：{storeError}<button type="button" className="pm-btn" onClick={() => void loadStore()}>重试</button></div>
        ) : !store ? <div className="pm-empty">正在读取商店…</div> : !cards.length ? (
          <div className="pm-empty">{query ? '没有匹配的插件' : '商店里暂时没有插件和主题。'}</div>
        ) : cards.map(card => (
          <button type="button" key={card.id} className="pm-row" data-store-id={card.id}
            aria-pressed={selected?.kind === 'store' && selected.id === card.id}
            onClick={() => select({ kind: 'store', id: card.id }, card.displayName)}>
            <PluginMark id={card.id} name={card.displayName} />
            <span className="pm-row-text"><strong>{card.displayName}</strong><small>{card.publisher} · {card.version}</small></span>
            <span className="pm-row-state">{card.installedVersion ? card.version === card.installedVersion ? '已安装' : '可更新' : card.kind === 'theme' ? '主题' : '插件'}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function PluginManagerDialog(props: PluginManagerDialogProps) {
  const { selected, storeIndexUrl } = usePluginCatalog()
  if (!selected) return null
  // 切换详情或商店来源时清除待确认的授权，避免跨插件复用。
  return <PluginDetails key={JSON.stringify([selected, storeIndexUrl])} {...props} selected={selected} />
}

function useMcpStatus(enabled: boolean) {
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!enabled) { setStatus(''); return }
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = async () => {
      const value = await window.api.plugins.mcpStatus()
      if (!active) return
      setStatus(value)
      if (value !== '正在运行') timer = setTimeout(refresh, 3000)
    }
    void refresh()
    return () => { active = false; clearTimeout(timer) }
  }, [enabled])
  return enabled ? status || '正在启动…' : '服务已关闭'
}

function McpAccess({ disabled, copy }: { disabled: boolean; copy: () => void }) {
  return <section className="pm-mcp" aria-label="MCP 接入说明">
    <h3>接入说明</h3>
    <button type="button" className="pm-btn pm-btn-primary" disabled={disabled}
      onClick={copy}>复制连接地址</button>
    <ol>
      <li>启用插件，等服务显示「正在运行」后点击「复制连接地址」。</li>
      <li>打开 Codex 桌面端的<strong>设置 → 插件 → MCP</strong>，点击右上角「添加」，选择「添加 MCP 服务器」。</li>
      <li>名称填写 <code>ycide</code>，类型选择<strong>流式 HTTP</strong>，将刚复制的地址粘贴到 <strong>URL</strong>。Bearer 令牌环境变量和标头均留空。</li>
      <li>点击「保存」。回到服务器列表，确认 ycide 已启用并显示工具数量。</li>
    </ol>
    <p>其他客户端也可选择流式 HTTP（Streamable HTTP），粘贴同一地址即可。无需打开终端。</p>
    <p>重启 IDE 后沿用原地址。手动停用会撤销旧地址，再次启用后请在客户端更新 URL。</p>
    <p><strong>请勿分享地址。</strong>持有地址的程序可读取当前及后续打开的项目、未保存内容、用户插件和开发版原生编译器源码。修改和执行操作需逐次批准。</p>
  </section>
}

function PluginDetails({ popup, visible, onActivate, selected }: PluginManagerDialogProps & { selected: Selection }) {
  const { state, store, busy, message, run, storeIndexUrl, storeError } = usePluginCatalog()
  const [consent, setConsent] = useState<ConsentRequest | null>(null)
  const [allowUnsigned, setAllowUnsigned] = useState(false)
  useEffect(() => {
    if (!visible || !consent) return
    const view = popup ?? window
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setConsent(null)
    }
    view.addEventListener('keydown', onKey)
    return () => view.removeEventListener('keydown', onKey)
  }, [visible, consent, popup])

  const confirmConsent = useCallback(async () => {
    if (!consent) return
    const request = consent
    setConsent(null)
    if (request.kind === 'grant') {
      await run(request.id, () => window.api.plugins.grantPermissions(request.id), `已授权并启用 ${request.name}`)
      return
    }
    await run(request.id, async () => {
      const result = await window.api.plugins.storeInstall(storeIndexUrl, request.id, { permissions: request.permissions, allowUnsigned })
      if (!result.ok) throw new Error(result.error)
    }, `已安装 ${request.name}`)
  }, [consent, run, storeIndexUrl, allowUnsigned])

  const plugin = selected.kind === 'installed' ? state?.plugins.find(p => p.id === selected.id && p.source === selected.source) : undefined
  const isMcp = plugin?.builtin && plugin.id === 'ycide.mcp'
  const mcpStatus = useMcpStatus(!!isMcp && visible && plugin.status === 'enabled')
  if (!visible) return null
  const card = selected.kind === 'store' ? store?.find(c => c.id === selected.id) : undefined
  const commands = plugin?.status === 'enabled' ? state?.manifests.find(m => m.id === plugin.id)?.contributes?.commands : undefined

  const renderPlugin = (p: PluginInfo): React.JSX.Element => (
    <div key={`${p.id}@${p.source}`} className="pm-item" data-plugin-id={p.id}>
      <div className="pm-item-head">
        <PluginMark id={p.id} name={p.displayName} /><span className="pm-item-name">{p.displayName}</span>
        <span className="pm-item-meta">{p.id} · {p.version}{p.dev ? ' · 开发中' : ''}</span>
        <span className={`pm-status pm-status-${p.needsConsent ? 'consent' : p.status}`}>
          {p.needsConsent ? '等待授权' : STATUS_LABEL[p.status]}
        </span>
      </div>
      {p.description && <p className="pm-description">{p.description}</p>}
      {p.reason && !p.needsConsent && p.status !== 'enabled' && <div className="pm-item-reason">{p.reason}</div>}
      {p.processKind && <div className="pm-item-process">运行在：{PROCESS_LABEL[p.processKind]}{p.active ? '（已激活）' : ''}</div>}
      <div className="pm-item-actions">
        {p.needsConsent && (
          <button type="button" className="pm-btn pm-btn-primary" disabled={!!busy}
            onClick={() => setConsent({ kind: 'grant', id: p.id, name: p.displayName, permissions: p.permissions })}>
            授权并启用
          </button>
        )}
        {!p.needsConsent && p.canDisable && (p.status === 'enabled' || p.status === 'disabled') && (
          <button type="button" className="pm-btn" disabled={!!busy}
            onClick={() => void run(p.id, () => window.api.plugins.setEnabled(p.id, p.status !== 'enabled'))}>
            {p.status === 'enabled' ? '停用' : '启用'}
          </button>
        )}
        {isMcp && <span className="pm-mcp-status" role="status">{mcpStatus} · 仅本机</span>}
        {!p.builtin && !p.dev && !p.needsConsent && p.permissions.length > 0 && (
          <button type="button" className="pm-btn" disabled={!!busy}
            onClick={() => void run(p.id, () => window.api.plugins.revokePermissions(p.id), `已收回 ${p.displayName} 的权限`)}>
            收回授权
          </button>
        )}
        {p.removable && (
          <button type="button" className="pm-btn pm-btn-danger" disabled={!!busy}
            onClick={() => void run(p.id, async () => {
              const result = await window.api.plugins.uninstall(p.id)
              if (!result.ok) throw new Error(result.error)
            }, `已卸载 ${p.displayName}`)}>
            卸载
          </button>
        )}
      </div>
      {isMcp && <McpAccess disabled={!!busy || mcpStatus !== '正在运行'}
        copy={() => void run(p.id, () => window.api.plugins.copyMcpUrl(), 'MCP 连接地址已复制，请勿分享。')} />}
      <h3>插件信息</h3>
      <dl className="pm-facts">
        <dt>标识符</dt><dd>{p.id}</dd>
        <dt>发布者</dt><dd>{p.publisher || '未知'}</dd>
        <dt>来源</dt><dd>{p.builtin ? '内置插件' : p.dev ? '开发目录' : '第三方插件'}</dd>
        <dt>版本</dt><dd>{p.version || '未知'}</dd>
      </dl>
      {!!commands?.length && <>
        <h3>提供的命令 · {commands.length}</h3>
        {commands.map(cmd => <div className="pm-command" key={cmd.id}><span>{cmd.title}</span><code>{cmd.id}</code></div>)}
      </>}
      {!p.builtin && <><h3>权限</h3><PermissionList permissions={p.permissions} /></>}
    </div>
  )

  const panel = (
      <div className="pm-dialog editor-content" onPointerDownCapture={onActivate} role="region" aria-label="插件详情">
        {message && <div className={`pm-message pm-message-${message.type}`}>{message.text}</div>}
        <div className="pm-body">
          {plugin ? renderPlugin(plugin) : card ? (
            <div key={card.id} className="pm-item" data-store-id={card.id}>
              <div className="pm-item-head">
                <PluginMark id={card.id} name={card.displayName} /><span className="pm-item-name">{card.displayName}</span>
                <span className="pm-item-meta">{card.kind === 'theme' ? '主题' : '插件'} · {card.publisher} · {card.version}</span>
                <span className={card.signed ? 'pm-status pm-status-enabled' : 'pm-status pm-status-error'}>{card.signed ? '已签名' : '未签名'}</span>
              </div>
              {card.summary && <div className="pm-item-reason">{card.summary}</div>}

              <div className="pm-item-actions">
                <button type="button" className="pm-btn pm-btn-primary" disabled={!!busy || card.installedVersion === card.version}
                  onClick={() => { setAllowUnsigned(false); setConsent({ kind: 'install', id: card.id, name: card.displayName, permissions: card.permissions, signed: card.signed }) }}>
                  {card.installedVersion === card.version ? '已安装' : card.installedVersion ? `更新（当前 ${card.installedVersion}）` : '安装'}
                </button>
              </div>
              <h3>商店信息</h3>
              <dl className="pm-facts">
                <dt>标识符</dt><dd>{card.id}</dd>
                <dt>发布者</dt><dd>{card.publisher}</dd>
                <dt>支持平台</dt><dd>{card.supportedPlatforms.join('、') || '全部'}</dd>
              </dl>
              {card.kind === 'plugin' && <><h3>权限</h3><PermissionList permissions={card.permissions} /></>}
            </div>
          ) : <div className="pm-empty">{selected.kind === 'store' ? storeError || (store ? '商店中已没有此项' : '正在加载…') : '此插件已不在安装列表中'}</div>}
        </div>
        {consent && (
          <div className="pm-consent" role="alertdialog" aria-label="确认权限">
            <div className="pm-consent-title">
              {consent.kind === 'install' ? `安装「${consent.name}」` : `授权「${consent.name}」`}
            </div>
            <div className="pm-consent-text">它将获得以下权限：</div>
            <PermissionList permissions={consent.permissions} />
            {consent.kind === 'install' && consent.signed === false && (
              <label className="pm-consent-unsigned">
                <input type="checkbox" checked={allowUnsigned} onChange={e => setAllowUnsigned(e.target.checked)} />
                这个包没有发布者签名，无法确认来源。我了解风险，仍要安装。
              </label>
            )}
            <div className="pm-item-actions">
              <button type="button" className="pm-btn" onClick={() => setConsent(null)}>取消</button>
              <button type="button" className="pm-btn pm-btn-primary"
                disabled={consent.kind === 'install' && consent.signed === false && !allowUnsigned}
                onClick={() => void confirmConsent()}>
                {consent.kind === 'install' ? '同意并安装' : '同意并启用'}
              </button>
            </div>
          </div>
        )}
      </div>
  )
  return popup ? createPortal(panel, popup.document.body) : panel
}

export default PluginManagerDialog
