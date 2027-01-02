import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import TabStrip from './TabStrip'
import Sidebar, { type SidebarProps } from '../../components/Sidebar/Sidebar'
import PanelIcon from '../skins/PanelIcon'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { arrange, moveView, resizeSplit, type Box, type Drop, type Group, type Node, type Separator } from './tree'
import { sideViews, views, type DockView, type Edge } from './views'
import './layout.css'

const css = (r: Box): CSSProperties => ({ left: r.x, top: r.y, width: r.width, height: r.height })
const hit = (r: Box, x: number, y: number) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height
const vertical = (edge: string) => edge === 'left' || edge === 'right'

function cut(r: Box, edge: Edge, px: number): Box {
  switch (edge) {
    case 'left':
      return { ...r, width: px }
    case 'right':
      return { ...r, x: r.x + r.width - px, width: px }
    case 'top':
      return { ...r, height: px }
    case 'bottom':
      return { ...r, y: r.y + r.height - px, height: px }
  }
}

function dropZone(
  x: number,
  y: number,
  root: Node,
  surface: Box,
  layout: ReturnType<typeof arrange>,
  source: DockView,
  button?: HTMLElement | null
) {
  const target = layout.groups.find((g) => hit(g.rect, x, y))
  const rect = target?.rect ?? layout.documents
  if (!hit(rect, x, y)) return
  const nearest = (r: Box) => {
    const distance = { left: x - r.x, right: r.x + r.width - x, top: y - r.y, bottom: r.y + r.height - y }
    const edge = (Object.keys(distance) as Edge[]).sort((a, b) => distance[a] - distance[b])[0]
    return { edge, px: distance[edge] }
  }
  const outer = nearest(surface)
  const full = outer.px < 12 && !button
  const { edge, px } = full ? outer : nearest(rect)
  const split = !button && (full || !target || px < Math.min(48, (vertical(edge) ? rect.width : rect.height) / 4))
  const dest = full ? surface : rect
  const drop: Drop = {
    target: full ? root.id : (target?.group.id ?? 'documents'),
    edge: split ? edge : 'join',
    before: target?.group.items.find((id) => id === button?.dataset.dockTab),
  }
  if (moveView(root, source, drop) === root) return
  return {
    drop,
    rect: split
      ? cut(dest, edge, Math.min((vertical(edge) ? dest.width : dest.height) / 2, vertical(edge) ? 260 : 200))
      : rect,
  }
}

function Divider({
  divider: d,
  tree,
  preview,
}: {
  divider: Separator
  tree: Node
  preview: (next?: Node) => void
}) {
  const set = useUiLayoutStore((s) => s.changeLayout)
  const horizontal = d.split.axis === 'x'
  const origin = useRef<number | undefined>(undefined)
  const capture = useRef<{ el: HTMLDivElement; pointer: number } | null>(null)
  useEffect(() => {
    const cancel = (e: Event) => {
      if (!capture.current || (e instanceof KeyboardEvent && e.key !== 'Escape')) return
      const { el, pointer } = capture.current
      if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
      origin.current = undefined
      capture.current = null
      preview()
    }
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('blur', cancel)
    }
  }, [preview])
  const point = (event: PointerEvent) => (horizontal ? event.clientX : event.clientY)
  const style: CSSProperties = horizontal
    ? { left: d.rect.x + d.at - 2, top: d.rect.y, height: d.rect.height }
    : { top: d.rect.y + d.at - 2, left: d.rect.x, width: d.rect.width }
  const apply = (pos: number | 'reset') => set({ tree: resizeSplit(tree, d, pos) })
  const end = d.split.unit === 'end'
  return (
    <div
      role="separator"
      aria-label={d.label}
      aria-valuenow={end ? d.length - d.at : d.at}
      aria-valuemin={end ? d.length - d.max : d.min}
      aria-valuemax={end ? d.length - d.min : d.max}
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      tabIndex={0}
      style={style}
      className={'dock-divider ' + (horizontal ? 'sidebar-resizer' : 'output-resizer')}
      onDoubleClick={() => apply('reset')}
      onKeyDown={(e) => {
        const delta = e.shiftKey ? 1 : 16
        if (e.key === 'Home') apply(d.min)
        else if (e.key === 'End') apply(d.max)
        else if (e.key === 'Enter') apply('reset')
        else if (e.key === (horizontal ? 'ArrowRight' : 'ArrowDown')) apply(d.at + delta)
        else if (e.key === (horizontal ? 'ArrowLeft' : 'ArrowUp')) apply(d.at - delta)
        else return
        e.preventDefault()
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        capture.current = { el: e.currentTarget, pointer: e.pointerId }
        origin.current = point(e) - d.at
      }}
      onPointerMove={(e) => {
        if (origin.current != null && e.currentTarget.hasPointerCapture(e.pointerId))
          preview(resizeSplit(tree, d, point(e) - origin.current))
      }}
      onPointerUp={(e) => {
        if (origin.current != null && e.currentTarget.hasPointerCapture(e.pointerId))
          apply(point(e) - origin.current)
        origin.current = undefined
        preview()
      }}
      onLostPointerCapture={() => {
        capture.current = null
        origin.current = undefined
        preview()
      }}
    />
  )
}

function groupBar(group: Group, showActivity: boolean) {
  return group.items.length > 1 && (group.edge !== 'activity' || !showActivity || group.items.includes('output'))
}

export function DockArea({
  sidebar,
  output,
  children,
  gitEnabled,
}: {
  sidebar: Omit<SidebarProps, 'activeTab' | 'primary' | 'placement'>
  output: ReactNode
  children: ReactNode
  gitEnabled: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [preview, setPreview] = useState<Node>()
  const [hint, setHint] = useState<ReturnType<typeof dropZone>>()
  const dragging = useRef<{ view: DockView; x: number; y: number; moving: boolean; pointer: number } | undefined>(
    undefined
  )
  const profile = useUiLayoutStore((s) => s.layout)
  const change = useUiLayoutStore((s) => s.changeLayout)
  const prefer = useUiLayoutStore((s) => s.preferredView ?? s.skin?.definition.windows?.prefer)
  const reveal = useUiLayoutStore((s) => s.reveal)
  const settings = useUiLayoutStore((s) => s.setLayoutDialog)
  const tree = preview ?? profile.tree
  useLayoutEffect(() => {
    const el = ref.current!
    const update = () =>
      setSize((prev) =>
        prev.width === el.clientWidth && prev.height === el.clientHeight
          ? prev
          : { width: el.clientWidth, height: el.clientHeight }
      )
    const observer = new ResizeObserver(update)
    update()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const cancel = () => {
      const drag = dragging.current
      if (drag && ref.current?.hasPointerCapture(drag.pointer)) ref.current.releasePointerCapture(drag.pointer)
      dragging.current = undefined
      setHint(undefined)
      setPreview(undefined)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      cancel()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
    }
  }, [])
  const result = useMemo(
    () => arrange(tree, size.width, size.height, new Set<DockView>(gitEnabled ? [] : ['git']), prefer),
    [tree, size, gitEnabled, prefer]
  )
  // 文档区占满相邻固定分区留出的空间。浏览器调整 AI 抽屉宽度时即可同步伸缩。
  const doc = result.documents
  const documentStyle: CSSProperties = {
    left: doc.x,
    top: doc.y,
    right: size.width - doc.x - doc.width,
    bottom: size.height - doc.y - doc.height,
  }
  const active = new Map<DockView, Box>()
  const bars = result.groups.map(({ group, rect }) => {
    active.set(group.active, rect)
    if (!groupBar(group, profile.showActivity)) return null
    const edge = group.edge === 'activity' ? 'bottom' : group.edge
    const column = vertical(edge)
    const extent = column ? 86 : 28
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
    active.set(group.active, cut(rect, opposite[edge], Math.max(0, (column ? rect.width : rect.height) - extent)))
    return (
      <TabStrip
        key={group.id}
        selection={group.active}
        role="group"
        aria-label="停靠标签"
        className={'dock-tabs dock-' + edge}
        style={css(cut(rect, edge, extent))}
      >
        {group.items.map((id) => (
          <button
            key={id}
            data-dock-tab={id}
            aria-pressed={group.active === id}
            title={views[id].label + ' · 拖动停靠，Alt + 方向键排序'}
            onClick={() => reveal(id)}
            onKeyDown={(e) => {
              if (!e.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
              e.preventDefault()
              const delta = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1
              const index = group.items.indexOf(id) + delta
              if (index < 0 || index >= group.items.length) return
              change({
                tree: moveView(tree, id, {
                  target: group.id,
                  edge: 'join',
                  before: group.items[index + (delta > 0 ? 1 : 0)],
                }),
              })
            }}
          >
            <PanelIcon id={id}/>
            {id === 'project' ? '程序' : views[id].label}
          </button>
        ))}
      </TabStrip>
    )
  })
  const shown = useRef(new Set<DockView>(['project']))
  for (const id of active.keys()) shown.current.add(id)
  const holder = (id: DockView): CSSProperties => {
    const rect = active.get(id)
    return rect ? css(rect) : { display: 'none' }
  }
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const el = e.target as HTMLElement
    const tab = el.closest<HTMLElement>('[data-dock-tab]')
    if (!tab && (!el.closest('.sidebar-header,.output-toolbar') || el.closest('button,input,select'))) return
    const view = tab?.dataset.dockTab ?? el.closest<HTMLElement>('[data-dock-view]')?.dataset.dockView
    if (!view) return
    dragging.current = { view: view as DockView, x: e.clientX, y: e.clientY, pointer: e.pointerId, moving: false }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragging.current
    if (!drag || e.pointerId !== drag.pointer || !(e.buttons & 1)) return
    if (!drag.moving && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
    drag.moving = true
    e.currentTarget.setPointerCapture(e.pointerId)
    const box = e.currentTarget.getBoundingClientRect()
    const button = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-dock-tab]')
    setHint(
      dropZone(e.clientX - box.x, e.clientY - box.y, tree, { x: 0, y: 0, ...size }, result, drag.view, button)
    )
  }
  return (
    <div
      ref={ref}
      className={'dock-area' + (hint ? ' docking' : '')}
      onPointerDownCapture={start}
      onPointerMove={move}
      onPointerUp={(e) => {
        const drag = dragging.current
        if (drag?.moving && drag.pointer === e.pointerId && hint) {
          const next = moveView(tree, drag.view, hint.drop)
          change({ tree: next })
          reveal(drag.view)
        }
        dragging.current = undefined
        setHint(undefined)
      }}
      onPointerCancel={() => {
        dragging.current = undefined
        setHint(undefined)
      }}
      onContextMenu={(e) => {
        const el = e.target as HTMLElement
        if (!el.closest('.sidebar-header,[data-dock-tab]')) return
        e.preventDefault()
        const id =
          el.closest<HTMLElement>('[data-dock-tab]')?.dataset.dockTab ??
          el.closest<HTMLElement>('[data-dock-view]')?.dataset.dockView
        if (id) reveal(id as DockView)
        settings(true)
      }}
    >
      {sideViews.map(
        (id) =>
          shown.current.has(id) &&
          (id !== 'git' || gitEnabled) && (
            <div key={id} className="dock-layer" data-dock-view={id} style={holder(id)}>
              <Sidebar
                {...sidebar}
                activeTab={id}
                primary={
                  active.has(id) &&
                  (profile.sidebar === id ||
                    (!active.has(profile.sidebar) &&
                      result.groups.find((g) => g.group.active !== 'output')?.group.active === id))
                }
                placement={(active.get(id)?.x ?? 0) > result.documents.x ? 'right' : 'left'}
              />
            </div>
          )
      )}
      <div className="dock-layer app-main" data-dock-view="documents" style={documentStyle}>
        {children}
      </div>
      <div className="dock-layer" data-dock-view="output" style={holder('output')}>
        {output}
      </div>
      {bars}
      {result.dividers.map((d) => (
        <Divider key={d.split.id} divider={d} tree={tree} preview={setPreview} />
      ))}
      {hint && <div className="dock-preview" style={css(hint.rect)} aria-hidden="true" />}
      {!!result.folded.length && (
        <button
          type="button"
          className="dock-folded"
          title="空间不足，调整布局或找回面板"
          onClick={() => settings(true)}
        >
          面板 ▾
        </button>
      )}
    </div>
  )
}
