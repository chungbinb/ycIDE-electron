import { useState, useRef, useEffect, useCallback, memo } from 'react'
import './TitleBar.css'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import type { CommandState } from '../../workbench/layout/controls'
import { isMacOSPlatform, type RuntimePlatform } from '../../utils/shortcuts'
import ycideLogo from '../../assets/peach/app/small.svg'
import { toPluginHostPlatform, useEnabledManifests, usePluginModel } from '../../workbench/commands'
import { collectCompilers } from '../../../../shared/plugin/compilerContributions'
import type { MenuId, SkinDefinition } from '../../../../shared/skin'
import { evaluateWhenClause } from '../../../../shared/plugin/whenClause'
import { formatKeybindingLabel } from '../../../../shared/plugin/keybinding'
import { findPrimaryKeybinding, resolveMenubar, type ContributionModel, type ResolvedMenu, type ResolvedMenuItem } from '../../../../shared/plugin/contributions'
import { buildTargetMenus, buildRecentOpenedEntries, buildThemeEntries, RECENT_OPENED_SUBMENU, THEMES_SUBMENU, type RecentOpenedEntry } from '../../../../shared/plugin/workbenchMenus'

const BUILTIN_THEME_IDS = ['默认深色', '默认浅色']

// 菜单结构来自插件清单的 menubarMenus / menus / keybindings 贡献点（plugins/*/plugin.json）
function buildMenus(model: ContributionModel, compilerAvailable: boolean, runtimePlatform: RuntimePlatform, hasProject: boolean, hasWorkspace: boolean, hasOpenFile: boolean, themes: string[], currentTheme: string, recentOpened: RecentOpenedEntry[]): ResolvedMenu[] {
  return resolveMenubar(model, {
    platform: toPluginHostPlatform(runtimePlatform),
    showMnemonics: true,
    context: { isWindows: runtimePlatform === 'windows', projectOpen: hasProject, workspaceOpen: hasWorkspace, fileOpen: hasOpenFile, compilerAvailable },
    dynamicSubmenus: {
      ...buildTargetMenus(hasProject && compilerAvailable),
      [RECENT_OPENED_SUBMENU]: buildRecentOpenedEntries(recentOpened),
      [THEMES_SUBMENU]: buildThemeEntries(themes, currentTheme, BUILTIN_THEME_IDS),
    },
  })
}

export interface TitleBarProps {
  projectName?: string
  documentName?: string
  modified?: boolean
  onCommand?: (command: string, ...args: unknown[]) => unknown
  onWindowClose?: () => void
  runtimePlatform?: RuntimePlatform
  hasProject?: boolean
  hasWorkspace?: boolean
  hasOpenFile?: boolean
  fileCount: number
  actions: CommandState
  themes?: string[]
  currentTheme?: string
  recentOpened?: RecentOpenedEntry[]
}

export const menuNames: Record<MenuId, string> = {
  file: 'F.程序',
  edit: 'E.编辑',
  view: 'V.查看',
  insert: 'I.插入',
  database: 'B.数据库',
  debug: 'R.运行',
  build: 'C.编译',
  tools: 'T.工具',
  window: 'W.窗口',
  help: 'H.帮助',
}
type MenuCommand = Extract<ResolvedMenuItem, { kind: 'command' }>
export function arrangeMenus(
  menus: ResolvedMenu[],
  config: SkinDefinition['menus'],
  commands: Map<string, MenuCommand>
) {
  if (!config) return menus
  const rank = (id: string) => {
    const index = config.order.indexOf(id as MenuId)
    return index < 0 ? Infinity : index
  }
  return menus
    .map((menu) => {
      const id = menu.id as MenuId
      const items = [...menu.items]
      const entries = config.extra?.[id]
        ?.map((key) => commands.get(key))
        .filter(
          (cmd): cmd is MenuCommand =>
            !!cmd && !items.some((item) => item.kind === 'command' && item.command === cmd.command)
        )
      if (entries?.length) items.push({ kind: 'separator' }, ...entries)
      return {
        ...menu,
        label:
          config.prefixKeys && Object.prototype.hasOwnProperty.call(menuNames, id)
            ? (config.keys?.[id] || menuNames[id][0]) + menuNames[id].slice(1)
            : menu.label,
        items,
      }
    })
    .filter((m) => m.items.length)
    .sort((a, b) => rank(a.id) - rank(b.id))
}

// 皮肤只能重排已启用的菜单和引用宿主命令，不能从包里填写命令名以外的参数。
export function useWorkbenchMenus({
  actions,
  fileCount,
  runtimePlatform = 'windows',
  hasProject = false,
  hasWorkspace = false,
  hasOpenFile = false,
  themes = [],
  currentTheme = '',
  recentOpened = [],
}: TitleBarProps) {
  const pluginModel = usePluginModel()
  // 没有启用任何编译器插件时，编译、调试命令置灰
  const compilerAvailable = collectCompilers(useEnabledManifests()).length > 0
  const detached = useUiLayoutStore((s) => s.activeDetached)
  const dockedCount = useUiLayoutStore((s) => s.dockedCount)
  const config = useUiLayoutStore((s) => s.skin?.definition.menus)
  const commands = new Map<string, MenuCommand>()
  const menus = buildMenus(
    pluginModel,
    compilerAvailable,
    runtimePlatform,
    hasProject,
    hasWorkspace,
    hasOpenFile,
    themes,
    currentTheme,
    recentOpened
  )
  for (const menu of menus)
    for (const item of menu.items) {
      if (item.kind !== 'command') continue
      const id = item.command
      if (Object.prototype.hasOwnProperty.call(actions, id)) item.enabled = item.enabled && actions[id]
      if (['window:previous', 'window:next'].includes(id)) item.enabled &&= fileCount > 1
      if (['window:rows', 'window:columns', 'window:cascade', 'window:restoreAll'].includes(id))
        item.enabled &&= dockedCount > 0
      if (['window:maximize', 'window:minimize'].includes(id)) item.enabled &&= hasOpenFile && !detached
      if (id === 'window:detach') {
        item.enabled &&= hasOpenFile
        if (detached) item.label = '停靠当前文档'
      }
      if (id === 'window:closeOthers') item.enabled &&= hasOpenFile && fileCount > 1
      if (!item.args) commands.set(id, item)
    }
  const platform = toPluginHostPlatform(runtimePlatform)
  for (const id of ['nav:back', 'git:open']) {
    const cmd = pluginModel.commands.get(id)
    if (!cmd || commands.has(id)) continue
    const key = findPrimaryKeybinding(pluginModel, id, platform)
    const enabled = evaluateWhenClause(cmd.enablement, {
      projectOpen: hasProject,
      workspaceOpen: hasWorkspace,
      fileOpen: hasOpenFile,
      isWindows: runtimePlatform === 'windows',
      compilerAvailable,
    })
    commands.set(id, {
      kind: 'command',
      command: id,
      label: cmd.title,
      enabled: enabled && (id !== 'nav:back' || hasOpenFile),
      shortcut: key ? formatKeybindingLabel(key, platform) : undefined,
    })
  }
  return { menus: arrangeMenus(menus, config, commands), commands, baseMenus:menus }
}

function TitleBar(props:TitleBarProps):React.JSX.Element{
  const { runtimePlatform='windows',onCommand,onWindowClose,projectName,documentName,modified }=props
  const {menus}=useWorkbenchMenus(props)
  const mode = useUiLayoutStore(s => s.layout.documents)
  const mnemonics=useUiLayoutStore(s=>s.skin?.definition.menus?.prefixKeys)
  const separate=useUiLayoutStore(s=>s.skin?.definition.windows?.title==='separate')
  const activeMax=useUiLayoutStore(s=>s.maximizedDocument&&!s.activeDetached&&!s.welcome)
  const welcome=useUiLayoutStore(s=>s.welcome)
  const title=separate?['ycIDE · 易承语言集成开发环境',projectName, welcome||!documentName?'[起始页]':'['+documentName+(modified?' *':'')+']'].filter(Boolean).join(' - '):'ycIDE - 易承语言集成开发环境'
  const isMacOS = isMacOSPlatform(runtimePlatform)
  const [openMenu, setOpenMenu] = useState<number | null>(null)
  const menuBarRef = useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if (!mnemonics) return
    const access=(e:KeyboardEvent)=>{
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.defaultPrevented ||
          !/^[a-z]$/i.test(e.key) || document.querySelector('[aria-modal="true"]')) return
      const buttons=menuBarRef.current?.querySelectorAll<HTMLButtonElement>('.titlebar-menu-item > button')
      const button=Array.from(buttons??[]).find(b=>b.textContent?.toUpperCase().startsWith(e.key.toUpperCase()+'.'))
      if (button) { e.preventDefault(); button.focus(); button.click() }
    }
    window.addEventListener('keydown',access)
    return ()=>window.removeEventListener('keydown',access)
  },[mnemonics])
  const dragRegionRef = useRef<HTMLDivElement>(null)
  const titlebarIconRef = useRef<HTMLDivElement>(null)
  const titlebarControlsRef = useRef<HTMLDivElement>(null)

  const handleMinimize = () => window.api?.window.minimize()
  const handleMaximize = () => window.api?.window.maximize()
  const handleClose = () => {
    if (onWindowClose) onWindowClose()
    else window.api?.window.close()
  }

  const closeMenu = useCallback(() => setOpenMenu(null), [])

  const runItem = (item: ResolvedMenuItem): void => {
    if (item.kind !== 'command' || !item.enabled) return
    closeMenu()
    void onCommand?.(item.command, ...(item.args ?? []))
  }

  function navigateMenu(event: React.KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement
    const entries = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.titlebar-menu-item > button'))
    const index = entries.findIndex(button => button.parentElement?.contains(target))
    if (index < 0) return
    const top = entries[index]
    const sub = target.closest<HTMLElement>('.titlebar-submenu')
    const dropdown = target.closest<HTMLElement>('.titlebar-dropdown')
    const options = (menu: HTMLElement) => Array.from(menu.querySelectorAll<HTMLButtonElement>(
      ':scope > button:enabled, :scope > .titlebar-dropdown-submenu-wrapper > button:enabled'
    ))
    const key = event.key
    if (key === 'Tab') {
      closeMenu()
      return
    }
    if (sub && (key === 'ArrowLeft' || key === 'Escape')) {
      ;(sub.previousElementSibling as HTMLElement)?.focus()
    } else if (key === 'Escape') {
      closeMenu()
      top.focus()
    } else if (key === 'ArrowRight' && target.classList.contains('titlebar-has-submenu')) {
      target.nextElementSibling?.querySelector<HTMLElement>('button:enabled')?.focus()
    } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const next = (index + (key === 'ArrowRight' ? 1 : -1) + entries.length) % entries.length
      entries[next].focus()
      if (openMenu !== null) setOpenMenu(next)
    } else if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      const menu = sub ?? dropdown
      if (menu) {
        const items = options(menu)
        const current = items.indexOf(target as HTMLButtonElement)
        const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1 :
          (current + (key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
        items[next]?.focus()
      } else {
        setOpenMenu(index)
        queueMicrotask(() => {
          if (document.activeElement !== top) return
          const list = top.parentElement?.querySelector<HTMLElement>('.titlebar-dropdown')
          if (!list) return
          const items = options(list)
          items[key === 'ArrowUp' || key === 'End' ? items.length - 1 : 0]?.focus()
        })
      }
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  // 点击外部关闭菜单
  useEffect(() => {
    if (openMenu === null) return
    const handler = (e: MouseEvent): void => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        closeMenu()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [openMenu, closeMenu])

  // Electron 标题栏拖拽区域通过运行时属性设置，避免 CSS 兼容性检查误报。
  useEffect(() => {
    dragRegionRef.current?.style.setProperty('-webkit-app-region', openMenu === null ? 'drag' : 'no-drag')
    titlebarIconRef.current?.style.setProperty('-webkit-app-region', 'no-drag')
    menuBarRef.current?.style.setProperty('-webkit-app-region', 'no-drag')
    titlebarControlsRef.current?.style.setProperty('-webkit-app-region', 'no-drag')
  }, [openMenu])

  const handleTitlebarMouseDownCapture = (event: React.MouseEvent<HTMLElement>) => {
    if (openMenu === null) return
    const target = event.target as Node
    if (menuBarRef.current?.contains(target)) return
    closeMenu()
  }

  return (
    <header
      className={`titlebar${openMenu !== null ? ' menu-open' : ''}`}
      role="banner"
      onMouseDownCapture={handleTitlebarMouseDownCapture}
    >
      <div className="titlebar-drag" ref={dragRegionRef}>
        {!isMacOS && (
          <div className="titlebar-icon" aria-hidden="true" ref={titlebarIconRef}>
            <img src={ycideLogo} className="titlebar-icon-image" alt="" draggable={false} />
          </div>
        )}
        {!isMacOS && (
          <nav className="titlebar-menu" role="menubar" aria-label="主菜单" ref={menuBarRef} onKeyDown={navigateMenu}>
          {menus.map((menu, idx) => (
            <div key={menu.id} className="titlebar-menu-item">
              <button
                role="menuitem"
                aria-expanded={openMenu === idx}
                aria-haspopup="menu"
                tabIndex={idx === 0 ? 0 : -1}
                className={openMenu === idx ? 'active' : ''}
                onClick={() => setOpenMenu(openMenu === idx ? null : idx)}
                onMouseEnter={() => { if (openMenu !== null) setOpenMenu(idx) }}
              >
                {menu.label}
              </button>
              {openMenu === idx && (
                <div className="titlebar-dropdown" data-menu-id={menu.id} role="menu">
                  {menu.items.map((item, i) =>
                    item.kind === 'separator' ? (
                      <div key={i} className="titlebar-dropdown-divider" />
                    ) : item.kind === 'submenu' ? (
                      <div key={i} className="titlebar-dropdown-submenu-wrapper">
                        <button
                          role="menuitem"
                          className="titlebar-dropdown-item titlebar-has-submenu"
                        >
                          <span>{item.label}</span>
                          <span className="titlebar-submenu-arrow">▶</span>
                        </button>
                        <div className="titlebar-submenu" role="menu">
                          {item.items.map((sub, si) =>
                            sub.kind === 'separator' ? (
                              <div key={si} className="titlebar-dropdown-divider" />
                            ) : sub.kind === 'command' ? (
                              <button
                                key={si}
                                role="menuitem"
                                className={`titlebar-dropdown-item${sub.enabled ? '' : ' disabled'}`}
                                disabled={!sub.enabled}
                                onClick={() => runItem(sub)}
                              >
                                <span>{sub.checked ? '✓ ' : '    '}{sub.label}</span>
                                {sub.shortcut && <span className="titlebar-dropdown-shortcut">{sub.shortcut}</span>}
                              </button>
                            ) : null
                          )}
                        </div>
                      </div>
                    ) : (
                      <button
                        key={i}
                        role="menuitem"
                        className={`titlebar-dropdown-item${item.enabled ? '' : ' disabled'}`}
                        disabled={!item.enabled}
                        onClick={() => runItem(item)}
                      >
                        <span>{item.command==='window:'+mode?'✓ ':''}{item.label}</span>
                        {item.shortcut && <span className="titlebar-dropdown-shortcut">{item.shortcut}</span>}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          ))}
          {separate && activeMax && mode==='mdi' && (
            <div className="skin-document-buttons" role="group" aria-label="子窗口控制">
              <button type="button" title="最小化文档" aria-label="最小化文档" onClick={()=>onCommand?.('window:minimize')}>_</button>
              <button type="button" title="还原文档" aria-label="还原文档" onClick={()=>onCommand?.('window:maximize')}>❐</button>
              <button type="button" title="关闭文档" aria-label="关闭文档" onClick={()=>onCommand?.('file:closeFile')}>×</button>
            </div>
          )}
          </nav>
        )}
        <div className="titlebar-title">{title}</div>
      </div>
      {!isMacOS && (
        <div className="titlebar-controls" aria-label="窗口控制" ref={titlebarControlsRef}>
        <button
          className="titlebar-btn"
          onClick={handleMinimize}
          aria-label="最小化"
          tabIndex={-1}
        >
          <svg width="10" height="1" viewBox="0 0 10 1">
            <line x1="0" y1="0.5" x2="10" y2="0.5" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button
          className="titlebar-btn"
          onClick={handleMaximize}
          aria-label="最大化"
          tabIndex={-1}
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" strokeWidth="1" fill="none" />
          </svg>
        </button>
        <button
          className="titlebar-btn titlebar-btn-close"
          onClick={handleClose}
          aria-label="关闭"
          tabIndex={-1}
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <line x1="0" y1="0" x2="10" y2="10" stroke="currentColor" strokeWidth="1.2" />
            <line x1="10" y1="0" x2="0" y2="10" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        </div>
      )}
    </header>
  )
}

// memo: App 重渲染时若 props 未变则跳过本组件渲染
export default memo(TitleBar)
