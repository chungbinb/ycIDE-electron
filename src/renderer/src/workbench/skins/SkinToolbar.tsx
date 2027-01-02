import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { ToolbarEntry } from '../../../../shared/skin'
import { executeCommand } from '../commands'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { useWorkbenchMenus } from '../../components/TitleBar/TitleBar'
import { TargetControls, type ToolbarProps } from '../../components/Toolbar/Toolbar'
import { DesignTools } from './designTools'
import SourceNavigation, { type Navigation } from './SourceNavigation'
import { ToolIcon } from './ToolIcon'
import './toolbar.css'

// 同一组控件在不足一行时按需展开。避免复制选择框、重复 ID 和不可见的 Tab 焦点。
export function Strip({
  children,
  scale = 1,
  sticker,
}: {
  children: ReactNode
  scale?: number
  sticker?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const [showSticker, setShowSticker] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useLayoutEffect(() => {
    const row = host.current!
    const strip = row.querySelector<HTMLElement>('.skin-strip')!
    const observer = new ResizeObserver(measure)
    function measure() {
      const slots = Array.from(strip.children) as HTMLElement[]
      // 玻璃工具条两端有内边距，展开时还需留出折叠按钮的位置。
      const css = getComputedStyle(strip)
      const spare = strip.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
      const widths = slots.map((slot) => slot.getBoundingClientRect().width / scale)
      const more = widths.reduce((sum, width) => sum + width, 0) > spare + 0.5
      setOverflow(more)
      setShowSticker(!!sticker && !more && row.clientWidth - strip.offsetWidth >= 165)
      if (!more) setExpanded(false)
      let used = 0
      for (const [i, el] of slots.entries()) {
        used += widths[i]
        el.classList.toggle('skin-clipped', !expanded && more && used > spare - 26)
      }
    }
    measure()
    observer.observe(row)
    observer.observe(strip)
    for (const el of strip.children) observer.observe(el)
    return () => observer.disconnect()
  }, [expanded, children, scale, sticker])
  useEffect(() => {
    if (!expanded) return
    const hide = (e: Event) => {
      if (!host.current?.contains(e.target as Node)) setExpanded(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setExpanded(false)
      }
    }
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', hide)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', hide)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded])
  return (
    <div ref={host} className={'skin-bar-line' + (expanded ? ' expanded' : '')}>
      <div
        className="skin-strip"
        onClick={(event) => {
          if ((event.target as Element).closest('button:not(:disabled)')) setExpanded(false)
        }}
      >
        {children}
      </div>
      {sticker && showSticker && (
        <img className="skin-toolbar-sticker" alt="" draggable={false} src={sticker} />
      )}
      {overflow && (
        <button
          className="skin-overflow"
          aria-label="更多工具"
          title="更多工具"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '×' : '»'}
        </button>
      )}
    </div>
  )
}

export interface SkinToolbarProps extends ToolbarProps {
  navigation?: Navigation
  hasWorkspace?: boolean
  hasOpenFile?: boolean
}
function PanelToggle({ size }: { size: number }) {
  const folded = useUiLayoutStore((s) => s.sidebarCollapsed && !s.showOutput)
  const label = folded ? '展开面板' : '收起面板'
  return (
    <button
      type="button"
      className="toolbar-btn"
      data-command="panels"
      title={label}
      onClick={() => {
        const layout = useUiLayoutStore.getState()
        layout.setSidebarCollapsed(!folded)
        layout.setShowOutput(folded)
      }}
    >
      <ToolIcon id="window:columns" size={size} />
      <span>{label}</span>
    </button>
  )
}

export function SkinToolbar(props: SkinToolbarProps) {
  const skin = useUiLayoutStore((s) => s.skin)
  const { commands } = useWorkbenchMenus({
    ...props,
    fileCount: props.navigation?.openCount ?? props.navigation?.tabs.length ?? 0,
  })
  if (!skin) return null
  const { style, toolbars } = skin.definition
  const size = style?.iconSize ?? 16
  const busy = props.isCompiling || props.isRunning
  const warmup = props.compilerWarmup
  const blocked = warmup && ['checking', 'warming', 'failed', 'no-compiler'].includes(warmup.phase)
  const paused = !!props.isDebugPaused
  function render(entry: ToolbarEntry, index: number) {
    if (entry === '|') return <span key={index} className="skin-divider" aria-hidden="true" />
    if (entry === 'targets')
      return (
        <div key={index} className="skin-targets">
          <TargetControls {...props} />
        </div>
      )
    if (entry === 'design' || entry === 'navigation') return null
    const command = commands.get(entry === 'pause' ? 'debug:stop' : entry)
    if (!command) return null
    let enabled = command.enabled
    let label = command.label.replace(/\([A-Za-z]\)$/, '')
    switch (entry) {
      case 'debug:run':
        enabled &&=
          !!(props.canCompileRun ?? props.hasProject) &&
          !props.isCompiling &&
          !blocked &&
          (!props.isRunning || paused)
        label = paused ? '继续运行' : '编译运行'
        break
      case 'debug:stop':
        enabled &&= !!props.isRunning
        break
      case 'pause':
        enabled &&= !!props.isRunning && !paused
        label = '暂停'
        break
      case 'debug:stepOver':
      case 'debug:stepInto':
      case 'debug:stepOut':
        enabled &&= paused
        break
      case 'debug:runToCursor':
        enabled &&= !busy && !blocked && !!props.hasOpenFile
        break
      case 'debug:toggleBreakpoint':
        enabled &&= !!props.hasOpenFile
        break
      case 'build:compile':
      case 'build:static':
        enabled &&= !busy && !blocked
        break
    }
    const shortcut = entry !== 'pause' && command.shortcut ? ' (' + command.shortcut + ')' : ''
    const reason =
      blocked && (entry.startsWith('build:') || entry === 'debug:run') ? ' · ' + warmup.message : ''
    const path = entry === 'pause' ? undefined : style?.icons?.[entry]
    return (
      <button
        key={index}
        type="button"
        className="toolbar-btn"
        title={label + shortcut + reason}
        aria-label={label}
        data-command={entry}
        disabled={!enabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!enabled) return
          if (entry === 'pause') props.onDebugPause?.()
          else void executeCommand(entry)
        }}
      >
        <ToolIcon id={entry} size={size} image={path ? skin?.images[path] : undefined} />
        {style?.finish === 'mobile' && <span aria-hidden="true">{label.replace(/…$/, '')}</span>}
      </button>
    )
  }
  return (
    <div
      className="toolbar skin-toolbar"
      data-icon-style={style?.iconStyle}
      role="toolbar"
      aria-label="工具栏"
    >
      {toolbars?.rows.map((row, i) =>
        row[0] === 'design' ? (
          <DesignTools key={i} size={size} />
        ) : row[0] === 'navigation' ? (
          props.navigation && <SourceNavigation key={i} {...props.navigation} />
        ) : (
          <Strip
            key={i}
            sticker={i === 0 && style?.toolbarSticker ? skin.images[style.toolbarSticker] : undefined}
          >
            {row.map(render)}
            {i === 0 && style?.finish === 'mobile' && <PanelToggle size={size} />}
          </Strip>
        )
      )}
    </div>
  )
}
