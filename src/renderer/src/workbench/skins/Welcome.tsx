import mascot from '../../assets/peach/app/mascot.svg'
import Icon from '../../components/Icon/Icon'
import { findPrimaryKeybinding } from '../../../../shared/plugin/contributions'
import { formatKeybindingLabel } from '../../../../shared/plugin/keybinding'
import { toPluginHostPlatform } from '../commands'
import { defaultCards, welcomeActions, type WelcomeAction } from '../../../../shared/skin'
import { useEffect, useState } from 'react'
import crest from '../../assets/peach/app/avatar.svg'
import mark from '../../assets/peach/app/small.svg'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { executeCommand, usePluginModel } from '../commands'
import type { SkinBundle } from '../../../../shared/skin'
import './welcome.css'

type Recent = { label: string; path: string }
type ProjectList = { items: Recent[]; forget: (path?: string) => void }
type Release = { version: string; changes: string[] }
function readNotes(text: string): Release[] {
  return text
    .replace(/\r/g, '')
    .split(/^## /m)
    .slice(1, 5)
    .map((section) => {
      const [title, ...content] = section.split('\n')
      const version = title
        .replace(/^ycIDE\s*-\s*/, '')
        .replace(/\(/, '（')
        .replace(/\)/, '）')
      const changes = content
        .filter((row) => row.startsWith('- '))
        .map((row) => row.slice(2).replace(/\*\*|`/g, ''))
      return { version, changes }
    })
}
function History({ items, forget, compact, sample }: ProjectList & { compact?: boolean; sample?: boolean }) {
  const [missing, setMissing] = useState<string[]>([])
  const [confirm, ask] = useState(false)
  const [detail, choose] = useState('')
  const paths = JSON.stringify(items.map((item) => item.path))
  useEffect(() => {
    let cancelled = false
    const check = window.api?.file?.recentProjectState
    if (!check || sample) return
    const list: string[] = JSON.parse(paths)
    void Promise.all(
      list.map(async (path) => ((await check(path).catch(() => 'unknown')) === 'missing' ? path : null))
    ).then((result) => {
      if (!cancelled) setMissing(result.filter((x): x is string => !!x))
    })
    return () => {
      cancelled = true
    }
  }, [paths, sample])
  const [notice, setNotice] = useState('')
  const open = async (item: Recent) => {
    setNotice('')
    if ((await window.api?.file?.recentProjectState?.(item.path).catch(() => 'unknown')) === 'missing') {
      setMissing((prev) => [...prev, item.path])
      setNotice('工程已移动或删除，可移除此记录。')
      return
    }
    const opened = await executeCommand('file:openRecent', { type: 'project', path: item.path })
    if (opened === false) {
      setNotice('未打开工程，可用“打开…”重新选择文件。')
      return
    }
    useUiLayoutStore.setState({ welcome: false })
  }
  return (
    <div className="welcome-pane recent-pane">
      <h2>最近的项目</h2>
      {(!compact || items.length > 0) && (
        <div className="recent-actions">
          {!compact && (
            <>
              <button onClick={() => void executeCommand('file:newProject')}>新建…</button>
              <button onClick={() => void executeCommand('file:openProject')}>打开…</button>
            </>
          )}
          <button disabled={!items.length} onClick={() => ask(true)}>
            清空
          </button>
        </div>
      )}
      {confirm && (
        <div className="welcome-clear">
          <p>清空最近的项目记录？工程文件会保留。</p>
          <button
            onClick={() => {
              forget()
              choose('')
              setNotice('')
              ask(false)
            }}
          >
            确认清空
          </button>
          <button onClick={() => ask(false)}>取消</button>
        </div>
      )}
      <ul aria-label="最近的项目">
        {items.map((item) => {
          const gone = missing.includes(item.path)
          return (
            <li
              key={item.path}
              className={gone ? 'missing' : ''}
              onMouseEnter={() => choose(item.path)}
              onFocus={() => choose(item.path)}
            >
              <button className="recent-open" onClick={() => void open(item)} title={item.path}>
                <img src={mark} alt="" draggable={false} />
                <span>{item.label || item.path}</span>
                {gone && <small>失效</small>}
              </button>
              <button
                className="recent-remove"
                title="从列表移除"
                aria-label={'移除 ' + item.label}
                onClick={() => {
                  forget(item.path)
                  choose('')
                  setNotice('')
                }}
              >
                ×
              </button>
            </li>
          )
        })}
      </ul>
      {!items.length && <p className="recent-empty">还没有打开过项目。</p>}
      <div role="status" className="recent-path">
        {notice || (!compact && detail)}
      </div>
    </div>
  )
}

function News({ help, compact }: { help: boolean; compact?: boolean }) {
  const [editions, update] = useState<Release[]>([])
  useEffect(() => {
    let active = true
    void import('../../../../../版本更新说明.md?raw')
      .then((m) => {
        if (active) update(readNotes(m.default))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  const latest = editions[0]
  return (
    <div className="welcome-news">
      {!compact && (
        <details open>
          <summary>最新信息</summary>
          <div>
            {latest && (
              <button className="latest-note" onClick={() => void executeCommand('help:about')}>
                {latest.version}
              </button>
            )}
            <p>欢迎使用易承语言集成开发环境。{help ? '展开下方帮助可查看常用操作。' : ''}</p>
          </div>
        </details>
      )}
      <details>
        <summary>最近版本更新内容</summary>
        <div>
          {editions.length ? (
            editions.map(({ version, changes }) => (
              <div className="local-release" key={version}>
                <strong>{version}</strong>
                <ul>
                  {changes.map((change, i) => (
                    <li key={i}>{change}</li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <p>暂无本地更新记录。</p>
          )}
        </div>
      </details>
    </div>
  )
}

function Tips() {
  return (
    <div className="welcome-news">
      <details>
        <summary>新手入门</summary>
        <div>
          <p>
            选择“新建…”创建窗口程序或控制台程序。双击工程树中的窗口进入设计器，在组件工具箱选择控件后拖放到窗体上。
          </p>
          <p>双击组件编辑事件，按 F5 编译运行。可在工具栏切换目标平台和架构。</p>
        </div>
      </details>
      <details>
        <summary>常见问题与快捷键</summary>
        <div>
          <p>
            按 F1 查看光标所在命令的说明，F12 跳到定义，Shift + F12 查找引用。按 F2 可以预览重命名的影响范围。
          </p>
          <p>从“窗口”菜单平铺文档或召回独立窗口。选择“查看 → 皮肤与布局”可更换外观或恢复默认界面。</p>
        </div>
      </details>
    </div>
  )
}

const tips = [
  '按 F12 跳到定义，按 Alt + F12 在原处预览。',
  '按 Ctrl + Shift + L 调整工作台布局。',
  '按 F2 可预览重命名将修改的位置。',
  '在项目树中双击窗口文件，打开可视化设计器。',
]
const cardDetails: Record<WelcomeAction, [string, string]> = {
  'file:newProject': ['new-document', '创建易承语言项目'],
  'file:openProject': ['open-folder', '打开已有的 .epp 工程'],
  importE: ['', '导入易语言工程或模块'],
  'file:openFile': ['open-folder', '浏览本地文件'],
  'file:openWorkspaceFolder': ['open-folder', '使用文件夹作为工作区'],
  'file:newFile': ['new-document', '创建空白文档'],
  'view:skins': ['color-picker', '切换工作台外观'],
  'tools:settings': ['property', '管理 IDE 偏好设置'],
}
export function SkinWelcome({
  skin,
  items,
  forget,
  explicit,
  sample = false,
}: ProjectList & { skin: SkinBundle | null; explicit: boolean; sample?: boolean }) {
  const config = skin?.definition.welcome
  const kind = config?.kind ?? 'cards'
  const sections = config?.sections ?? (kind === 'portal' ? ['recent', 'notes', 'help'] : ['recent', 'help'])
  const show = (id: 'recent' | 'notes' | 'help') => sections.includes(id)
  const model = usePluginModel()
  const commands = model.commands
  const hide = () => useUiLayoutStore.setState({ welcome: false })
  const banner = config?.banner && skin?.images[config.banner]
  function link(id: string, label: string) {
    return commands.has(id) ? <button onClick={() => void executeCommand(id)}>{label}</button> : null
  }
  const asset = (file?: string) => (file ? skin?.images[file] : undefined)
  const background = asset(config?.background)
  const style = {
    backgroundImage: background ? 'url(' + background + ')' : undefined,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    '--start-radius': (config?.radius ?? (kind === 'illustration' ? 20 : 16)) + 'px',
    '--start-opacity': (config?.opacity ?? (kind === 'glass' ? 55 : kind === 'illustration' ? 74 : 94)) + '%',
  } as React.CSSProperties
  const recent = config?.recentLimit ?? (kind === 'portal' ? 20 : 5)
  const history = show('recent') && recent > 0 && (
    <History sample={sample} compact={kind !== 'portal'} items={items.slice(0, recent)} forget={forget} />
  )
  const back = explicit && (
    <button className="start-back" onClick={hide} title="关闭起始页">
      返回工作台　×
    </button>
  )
  if (kind !== 'portal') {
    const platform = toPluginHostPlatform(window.api?.system?.getRuntimePlatform?.() ?? 'windows')
    const tip = tips[Math.floor(Date.now() / 86400000) % tips.length]
    return (
      <section style={style} className={'skin-welcome start-page ' + kind} aria-label="起始页">
        {back}
        <div className="start-body">
          <div className="start-heading">
            {config?.logo && <img className="start-logo" alt="" src={asset(config.logo)} />}
            {(config?.mascot || (!config?.logo && kind !== 'simple')) && (
              <img className="start-mascot" src={asset(config?.mascot) ?? mascot} alt="" draggable={false} />
            )}
            <h1>{config?.heading || 'ycIDE'}</h1>
            <p>{config?.subtitle || '易承语言集成开发环境'}</p>
          </div>
          <div className={'start-actions ' + (config?.arrangement ?? (kind === 'simple' ? 'column' : 'row'))}>
            {(config?.cards ?? defaultCards).map((id) => {
              const [icon, description] = cardDetails[id]
              const image = asset(config?.icons?.[id])
              const binding = id === 'importE' ? undefined : findPrimaryKeybinding(model, id, platform)
              return (
                <button
                  type="button"
                  key={id}
                  aria-label={welcomeActions[id]}
                  onClick={() =>
                    void (id === 'importE'
                      ? executeCommand('file:openProject', 'importE')
                      : executeCommand(id))
                  }
                >
                  <span className="start-glyph">
                    {image ? (
                      <img src={image} alt="" />
                    ) : id === 'importE' ? (
                      <svg
                        width="23"
                        height="23"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5" />
                      </svg>
                    ) : (
                      <Icon name={icon} size={22} />
                    )}
                  </span>
                  <strong>{welcomeActions[id]}</strong>
                  <small>{description}</small>
                  {binding && <kbd>{formatKeybindingLabel(binding, platform)}</kbd>}
                </button>
              )
            })}
          </div>
          {history}
          {show('notes') && <News compact help={false} />}
          {show('help') && <p className="start-tip">{tip}</p>}
          {config?.version !== false && (
            <div className="start-footer">
              ycIDE v{__APP_VERSION__} {link('help:update', '检查更新')}
            </div>
          )}
        </div>
      </section>
    )
  }
  return (
    <section style={style} className="skin-welcome portal" aria-label="起始页">
      <div className="welcome-top">
        <img className="welcome-mark" src={asset(config?.logo) ?? crest} alt="" draggable={false} />
        <div>
          <h1>ycIDE {config?.version ? 'v' + __APP_VERSION__ : ''}</h1>
          <strong>{config?.heading || '易承语言集成开发环境'}</strong>
          {config?.subtitle && <p>{config.subtitle}</p>}
        </div>
        {explicit && (
          <button onClick={hide} title="关闭起始页">
            返回工作台　×
          </button>
        )}
      </div>
      <div className="welcome-columns">
        {history}
        {(show('notes') || show('help')) && (
          <div className="welcome-pane welcome-info">
            <h2>ycIDE 最新资讯</h2>
            <div className="welcome-contents">
              <div className="welcome-guide">
                {banner ? (
                  <img src={banner} className="welcome-image" alt="" />
                ) : (
                  config?.kind === 'portal' && (
                    <div className="welcome-poster" aria-label="易承语言">
                      <svg viewBox="0 0 116 84" aria-hidden="true">
                        <path fill="#62c9ff" d="M5 68 38 12h17L22 68Z" />
                        <path fill="#fff" d="M30 68 63 12h17l-33 56Z" />
                        <path fill="#ffb85d" d="M63 12h17l32 56H95Z" />
                        <path fill="#ff7c45" d="M59 68 71 48l12 20Z" />
                      </svg>
                      <div>
                        <strong>易承语言</strong>
                        <span>全中文可视化编程</span>
                      </div>
                    </div>
                  )
                )}
                {show('notes') && <News help={show('help')} />}
                {show('help') && <Tips />}
              </div>
              {show('help') && (
                <div className="welcome-links">
                  <h3>开发资源</h3>
                  {link('view:library', '支持库管理')}
                  {link('plugins:openManager', '插件管理')}
                  {link('view:ai', 'AI 助手')}
                  <h3>常用设置</h3>
                  {link('tools:settings', '系统设置')}
                  {link('view:skins', '皮肤与布局')}
                  {link('tools:themeManager', '主题管理器')}
                  <h3>关于</h3>
                  {link('help:update', '检查更新')}
                  {link('help:about', '关于 ycIDE')}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
