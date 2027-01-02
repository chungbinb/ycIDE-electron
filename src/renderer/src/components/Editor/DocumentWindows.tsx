import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type KeyboardEvent,
} from 'react'
import type { EditorTab } from './Editor'
import { DocumentDensity } from './documentView'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { useCommandHandlers } from '../../workbench/commands'
import { RESET_ARRANGEMENT } from '../../workbench/layout/controls'
import { WorkbenchDialog } from '../../workbench/layout/LayoutDialog'
import {
  arrangeFrames,
  documentNames,
  dragFrame,
  frameArea,
  frameBox,
  front,
  loadFrames,
  saveFrames,
  withDocuments,
  type Frame,
  type Arrangement,
  type Grip,
  type Size,
} from '../../workbench/layout/mdi'
import type { ProfileId } from '../../workbench/layout/profiles'
import { previewCommitted } from '../../workbench/skins/useSkins'
import type { Box } from '../../workbench/layout/tree'
import './DocumentWindows.css'

interface Props {
  pages: EditorTab[]
  docked: EditorTab[]
  current?: EditorTab
  activeId: string | null
  tool: (id: string | null) => boolean
  modified: (tab: EditorTab) => boolean
  floating: ReadonlyMap<string, { popup: Window }>
  dock: (id: string) => void
  detach: (id: string) => void
  select: (id: string) => void
  deactivate: () => void
  close: (id: string) => Promise<boolean>
  renderPage: (tab: EditorTab) => ReactNode
  keepAlive: (tab: EditorTab) => boolean
  children: (minimized: Set<string>, choose: (id: string) => void, names: Map<string, string>) => ReactNode
}

function WindowList({
  pages,
  current,
  names,
  location,
  choose,
  dismiss,
  modified,
}: {
  pages: EditorTab[]
  current: string | null
  names: Map<string, string>
  location: (id: string) => string
  choose: (id: string) => void
  dismiss: () => void
  modified: Props['modified']
}) {
  const [filter, setFilter] = useState('')
  const matches = pages.filter((page) =>
    (page.label + ' ' + (page.filePath || '')).toLowerCase().includes(filter.trim().toLowerCase())
  )
  function pick(id: string) {
    dismiss()
    // 对话框释放焦点后再切到用户选中的系统窗口。
    requestAnimationFrame(() => choose(id))
  }
  return (
    <WorkbenchDialog title="窗口列表" close={dismiss}>
      <div className="window-search">
        <input
          autoFocus
          aria-label="筛选窗口"
          placeholder="输入文件名或路径"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches.length) pick(matches[0].id)
          }}
        />
      </div>
      <div className="window-items">
        {matches.map((page) => (
          <button
            type="button"
            key={page.id}
            aria-current={page.id === current}
            onClick={() => pick(page.id)}
            title={page.filePath || page.label}
          >
            <span>
              {names.get(page.id)}
              {modified(page) ? ' ●' : ''}
              {page.filePath && <small>{page.filePath}</small>}
            </span>
            <span>
              {page.id === current ? '当前 · ' : ''}
              {location(page.id)}
            </span>
          </button>
        ))}
        {!matches.length && <p>{pages.length ? '没有匹配的窗口' : '没有打开的文档'}</p>}
      </div>
    </WorkbenchDialog>
  )
}

interface Drag {
  id: string
  pointer: number
  grip: Grip
  original: Box
  origin: { x: number; y: number }
  el: HTMLElement
}
const grips: Grip[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
const emptySize = { width: 0, height: 0 }

export function DocumentWindows({
  pages,
  docked,
  current,
  activeId,
  tool,
  floating,
  dock,
  detach,
  select,
  deactivate,
  close,
  renderPage,
  keepAlive,
  modified,
  children,
}: Props) {
  const profile = useUiLayoutStore((s) => s.profileId)
  const previewing = useUiLayoutStore((s) => s.skinPreview)
  const mdi = useUiLayoutStore((s) => s.layout.documents === 'mdi')
  const change = useUiLayoutStore((s) => s.changeLayout)
  const notify = useUiLayoutStore((s) => s.notifyLayout)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, showPreview] = useState<{ id: string; box: Box; tearOff: boolean }>()
  const [listing, setListing] = useState(false)
  const [size, setSize] = useState<Size>(emptySize)
  // 预览期间单独记忆排列，取消时丢弃临时位置，不触碰实际文档。
  const [books, setBooks] = useState<Record<string, Frame[]>>({})
  const original = useMemo(() => loadFrames(profile), [profile])
  const bookKey = previewing ? 'preview' : profile
  const frames = books[bookKey] ?? original
  useLayoutEffect(() => {
    if (!previewing) {
      setBooks((prev) => {
        if (!prev.preview) return prev
        const next = { ...prev }
        delete next.preview
        return next
      })
      return
    }
    const commit = () => setBooks((prev) => (prev.preview ? { ...prev, [profile]: prev.preview } : prev))
    window.addEventListener(previewCommitted, commit)
    return () => window.removeEventListener(previewCommitted, commit)
  }, [profile, previewing])
  const update = useCallback(
    (fn: (prev: Frame[]) => Frame[]) =>
      setBooks((prev) => {
        const next = fn(prev[bookKey] ?? original)
        return next === prev[bookKey] ? prev : { ...prev, [bookKey]: next }
      }),
    [bookKey, original]
  )

  const files = useMemo(() => docked.filter((t) => !tool(t.id)), [docked, tool])
  const fileKey = JSON.stringify(files.map((t) => t.id))
  const ids = useMemo<string[]>(() => JSON.parse(fileKey), [fileKey])
  const names = useMemo(() => documentNames(pages), [pages])
  const visible = !!current && !tool(current.id)
  const ready = size.width > 0 && size.height > 0
  const activeHere = !!activeId && ids.includes(activeId)
  const activeDetached = !!activeId && floating.has(activeId)
  useLayoutEffect(() => {
    useUiLayoutStore.setState({ activeDetached, dockedCount: ids.length })
  }, [activeDetached, ids.length])
  const matching = frames.filter((f) => ids.includes(f.id))
  const minimized = new Set(mdi ? matching.filter((f) => f.minimized).map((f) => f.id) : [])
  const top = matching.filter((f) => !f.minimized).pop()
  const full = mdi && top?.maximized
  useLayoutEffect(() => {
    useUiLayoutStore.setState({ maximizedDocument: !!full && activeHere })
  }, [full, activeHere])
  const area = mdi && !full ? frameArea(matching, size) : size
  const content = useMemo(
    () =>
      new Map(
        files.filter((tab) => mdi || tab === current || keepAlive(tab)).map((t) => [t.id, renderPage(t)])
      ),
    [renderPage, mdi, current, keepAlive, files]
  )

  useLayoutEffect(() => {
    const el = viewport.current!
    const measure = () => {
      const width = el.clientWidth,
        height = el.clientHeight
      if (width && height)
        setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!mdi || !ready) return
    update((old) => {
      const added = withDocuments(old, ids, size)
      return activeHere ? front(added, activeId!) : added
    })
  }, [mdi, profile, ready, activeId, ids, update, activeHere, size, matching.length])
  useEffect(() => {
    if (!previewing && !saveFrames(profile, frames)) notify('无法保存子窗口排列，本次调整仍生效。')
  }, [profile, frames, notify, previewing])
  useEffect(() => {
    const reset = (event: Event) => {
      const id = (event as CustomEvent<ProfileId>).detail
      if (id !== profile) return
      setBooks((prev) => ({ ...prev, [bookKey]: [] }))
      if (!previewing) saveFrames(id, [])
    }
    window.addEventListener(RESET_ARRANGEMENT, reset)
    return () => window.removeEventListener(RESET_ARRANGEMENT, reset)
  }, [bookKey, previewing, profile])
  useLayoutEffect(() => {
    if (!mdi || !visible || !viewport.current) return
    const el = viewport.current
    if (full) {
      el.scrollTo(0, 0)
      return
    }
    const focused = el.querySelector<HTMLElement>('.mdi-frame.is-active')
    if (focused && !focused.hidden) focused.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId, mdi, visible, full, top?.tile, area.width, area.height])

  function choose(id: string) {
    const popup = floating.get(id)?.popup
    if (popup && !popup.closed) popup.focus()
    else {
      window.focus()
      if (mdi) update((prev) => front(prev, id))
    }
    select(id)
  }
  function next(delta: number) {
    const open = pages.filter((t) => !tool(t.id))
    if (!open.length) return
    const index = open.findIndex((t) => t.id === activeId)
    choose(
      open[index < 0 ? (delta > 0 ? 0 : open.length - 1) : (index + delta + open.length) % open.length].id
    )
  }
  function arrange(action: Arrangement) {
    if (!ids.length) return
    change({ documents: 'mdi' })
    update((prev) => arrangeFrames(withDocuments(prev, ids, size), ids, size, action))
    if (!activeHere) {
      const first = ids.find((id) => action === 'restoreAll' || !minimized.has(id))
      if (first) choose(first)
    }
  }
  function patch(id: string, fn: (f: Frame) => Frame) {
    update((prev) => withDocuments(prev, ids, size).map((f) => (f.id === id ? fn(f) : f)))
  }
  function maximize(id: string) {
    choose(id)
    change({ documents: 'mdi' })
    patch(id, (f) => ({ ...f, maximized: !mdi || !f.maximized, minimized: false }))
  }
  function minimize(id: string) {
    change({ documents: 'mdi' })
    patch(id, (f) => ({ ...f, minimized: true }))
    const candidates = withDocuments(frames, ids, size).filter(
      (f) => f.id !== id && ids.includes(f.id) && !f.minimized
    )
    const fallback = candidates.pop()
    if (fallback) choose(fallback.id)
    else deactivate()
  }
  const closing = useRef(false)
  async function closeOthers() {
    if (!activeId || tool(activeId) || closing.current) return
    closing.current = true
    try {
      for (const tab of pages) {
        if (tab.id !== activeId && !tool(tab.id) && !(await close(tab.id))) break
      }
    } catch (error) {
      notify('关闭中止，未保存的文档已保留。' + String(error))
    } finally {
      closing.current = false
    }
  }

  useCommandHandlers({
    'window:tabs': () => change({ documents: 'tabs' }),
    'window:mdi': () => change({ documents: 'mdi' }),
    'window:rows': () => arrange('rows'),
    'window:columns': () => arrange('columns'),
    'window:cascade': () => arrange('cascade'),
    'window:restoreAll': () => arrange('restoreAll'),
    'window:previous': () => next(-1),
    'window:next': () => next(1),
    'window:list': () => {
      window.focus()
      setListing(true)
    },
    'window:maximize': () => {
      if (activeId && activeHere) maximize(activeId)
    },
    'window:minimize': () => {
      if (activeId && activeHere) minimize(activeId)
    },
    'window:detach': () => {
      if (!activeId) return
      if (floating.has(activeId)) dock(activeId)
      else detach(activeId)
    },
    'window:closeOthers': closeOthers,
  })

  const cancel = useCallback(() => {
    const start = drag.current
    if (!start) return
    drag.current = null
    if (start.el.hasPointerCapture(start.pointer)) start.el.releasePointerCapture(start.pointer)
    showPreview(undefined)
  }, [])
  useEffect(() => {
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [cancel, profile, mdi, ids])
  const begin = (e: PointerEvent<HTMLElement>, f: Frame, grip: Grip) => {
    if (f.maximized || e.button !== 0 || (e.target as Element).closest('button')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: f.id,
      pointer: e.pointerId,
      grip,
      original: frameBox(f, size, area),
      origin: { x: e.clientX, y: e.clientY },
      el: e.currentTarget,
    }
  }
  const position = (e: PointerEvent) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const dx = e.clientX - d.origin.x,
      dy = e.clientY - d.origin.y
    if (Math.hypot(dx, dy) < 3) return
    const bounds = viewport.current!.getBoundingClientRect()
    const tearOff =
      d.grip === 'move' &&
      (e.clientX < bounds.left - 18 ||
        e.clientX > bounds.right + 18 ||
        e.clientY < bounds.top - 18 ||
        e.clientY > bounds.bottom + 18)
    return { id: d.id, box: dragFrame(d.original, area, d.grip, dx, dy), tearOff }
  }
  const finish = (e: PointerEvent) => {
    if (!drag.current || drag.current.pointer !== e.pointerId) return
    const result = position(e)
    cancel()
    if (!result) return
    if (result.tearOff) detach(result.id)
    else patch(result.id, (f) => ({ ...f, normal: result.box, tile: undefined }))
  }
  const keyboard = (e: KeyboardEvent, f: Frame) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter') {
      e.preventDefault()
      maximize(f.id)
      return
    }
    if (f.maximized || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    const dx = e.key === 'ArrowLeft' ? -12 : e.key === 'ArrowRight' ? 12 : 0
    const dy = e.key === 'ArrowUp' ? -12 : e.key === 'ArrowDown' ? 12 : 0
    patch(f.id, (prev) => ({
      ...prev,
      tile: undefined,
      normal: dragFrame(frameBox(prev, size, area), area, e.shiftKey ? 'se' : 'move', dx, dy),
    }))
  }
  const location = (id: string) => {
    if (floating.has(id)) return '独立窗口'
    if (tool(id)) return '工具页'
    if (!mdi) return '标签页'
    return minimized.has(id) ? '已最小化' : frames.find((f) => f.id === id)?.maximized ? '已最大化' : '子窗口'
  }
  return (
    <>
      <div
        ref={viewport}
        className={
          'document-viewport' +
          (mdi ? ' mdi-stage' : '') +
          (full ? ' maximized' : '') +
          (preview ? ' moving' : '')
        }
        hidden={!visible}
        onPointerMove={(e) => {
          if (drag.current) showPreview(position(e))
        }}
        onPointerUp={finish}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
      >
        {/* 最后一列向左移动时保持滚动范围，避免浏览器同步缩小 scrollLeft 使标题偏离指针。 */}
        {(area.width > size.width || area.height > size.height) && (
          <div className="mdi-scroll-area" aria-hidden="true" style={area} />
        )}
        {files.map((tab) => {
          const id = tab.id
          if (!content.has(id)) return null
          const f = frames.find((item) => item.id === id) ?? withDocuments([], [id], size)[0]
          const rect = preview?.id === id ? preview.box : frameBox(f, size, area)
          const style = mdi
            ? {
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
                zIndex: frames.indexOf(f) + 1,
              }
            : undefined
          const density = mdi && rect.width < 510 ? 'small' : mdi && rect.width < 690 ? 'narrow' : 'normal'
          const hidden = mdi ? minimized.has(id) || !!(full && top?.id !== id) : tab !== current
          const focused = activeId === id
          return (
            <section
              key={id}
              className={'document-container' + (mdi ? ' mdi-frame' : '') + (focused ? ' is-active' : '')}
              data-id={id}
              data-density={density}
              data-maximized={mdi && f.maximized}
              hidden={hidden}
              style={style}
              aria-label={names.get(id)}
              onPointerDownCapture={() => {
                if (!focused) select(id)
              }}
              onFocusCapture={() => {
                if (!focused) select(id)
              }}
            >
              {mdi && (
                <header
                  className="mdi-caption"
                  onPointerDown={(e) => begin(e, f, 'move')}
                  onDoubleClick={(e) => {
                    if (!(e.target as Element).closest('button')) maximize(id)
                  }}
                  onKeyDown={(e) => keyboard(e, f)}
                  tabIndex={0}
                  title="双击最大化，方向键移动，Shift + 方向键缩放"
                >
                  <span title={tab.filePath || tab.label}>
                    {names.get(id)}
                    {modified(tab) ? ' ●' : ''}
                  </span>
                  <button aria-label="分离文档" title="分离到独立窗口" onClick={() => detach(id)}>
                    ↗
                  </button>
                  <button aria-label="最小化文档" title="最小化" onClick={() => minimize(id)}>
                    −
                  </button>
                  <button
                    aria-label={f.maximized ? '还原文档' : '最大化文档'}
                    title={f.maximized ? '还原' : '最大化'}
                    onClick={() => maximize(id)}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      aria-hidden="true"
                    >
                      {f.maximized ? (
                        <path d="M1.5 3.5h7v7h-7zM3.5 3V1.5h7v7H9" />
                      ) : (
                        <rect x="1.5" y="1.5" width="9" height="9" />
                      )}
                    </svg>
                  </button>
                  <button
                    aria-label="关闭文档"
                    title="关闭文档"
                    onClick={() => void close(id).catch((e) => notify(String(e)))}
                  >
                    ×
                  </button>
                </header>
              )}
              <DocumentDensity.Provider value={density}>{content.get(id)}</DocumentDensity.Provider>
              {mdi &&
                !f.maximized &&
                grips.map((grip) => (
                  <i
                    key={grip}
                    className={'mdi-grip grip-' + grip}
                    aria-hidden="true"
                    onPointerDown={(e) => begin(e, f, grip)}
                  />
                ))}
            </section>
          )
        })}
        {mdi && ids.length > 0 && minimized.size === ids.length && (
          <button className="mdi-empty" onClick={() => setListing(true)}>
            所有文档已最小化 · 打开窗口列表
          </button>
        )}
        {preview?.tearOff && (
          <div className="mdi-detach-hint" role="status">
            松开以分离到独立窗口 · Esc 取消
          </div>
        )}
      </div>
      {children(minimized, choose, names)}
      {listing && (
        <WindowList
          pages={pages}
          names={names}
          current={activeId}
          location={location}
          choose={choose}
          modified={modified}
          dismiss={() => setListing(false)}
        />
      )}
    </>
  )
}
