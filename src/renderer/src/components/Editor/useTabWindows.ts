import { createContext, useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'

export const EditorWindow = createContext<Window>(window)
const DRAG_START = 4
const DRAG_DISTANCE = 32

type TabDrag = {
  id: string
  pointer: number
  x: number
  y: number
  left: number
  top: number
  button: HTMLButtonElement
  preview?: HTMLElement
}

function clearDrag(drag: TabDrag | null) {
  if (!drag) return
  drag.preview?.remove()
  drag.button.classList.remove('editor-tab-dragging')
}

function movePreview(drag: TabDrag, x: number, y: number) {
  const dx = x - drag.x
  const dy = y - drag.y
  const distance = Math.hypot(dx, dy)
  if (!drag.preview) {
    if (distance < DRAG_START) return
    // 复制当前标签的图标、名称和修改标记。仅移动预览，避免每帧重绘编辑器。
    const preview = document.createElement('div')
    preview.className = 'editor-tab-preview'
    preview.setAttribute('aria-hidden', 'true')
    preview.inert = true
    for (const child of drag.button.children) {
      if (!child.classList.contains('editor-tab-close')) preview.appendChild(child.cloneNode(true))
    }
    document.body.appendChild(preview)
    drag.button.classList.add('editor-tab-dragging')
    drag.preview = preview
  }
  const preview = drag.preview
  preview.classList.toggle('ready', distance >= DRAG_DISTANCE)
  const left = Math.max(4, Math.min(drag.left + dx, window.innerWidth - preview.offsetWidth - 4))
  const top = Math.max(4, Math.min(drag.top + dy, window.innerHeight - preview.offsetHeight - 4))
  preview.style.transform = 'translate3d(' + left + 'px,' + top + 'px,0)'
}

type Tab = { id: string; label: string }
type FloatingTab = { popup: Window; dispose: () => void }

// 弹窗只承载视图。文档、保存和撤销历史仍由主编辑器管理。
export function useTabWindows<T extends Tab>(tabs: T[], activeId: string | null, activate: (id: string | null) => void) {
  const windows = useRef(new Map<string, FloatingTab>())
  const [, redraw] = useState(0)
  const lastDocked = useRef<string | null>(null)
  const drag = useRef<TabDrag | null>(null)
  const suppressClick = useRef(false)
  const cancelDrag = useCallback(() => {
    if (drag.current?.preview) suppressClick.current = true
    clearDrag(drag.current)
    drag.current = null
  }, [])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) cancelDrag()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancelDrag)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancelDrag)
      cancelDrag()
    }
  }, [cancelDrag])

  useEffect(() => {
    if (drag.current && !drag.current.button.isConnected) cancelDrag()
  }, [tabs, cancelDrag])
  const floating = windows.current
  const docked = tabs.filter(t => !floating.has(t.id))
  const current = docked.find(t => t.id === activeId) ?? docked.find(t => t.id === lastDocked.current) ?? docked[0]

  useEffect(() => {
    lastDocked.current = current?.id ?? null
  }, [current?.id])

  useEffect(() => {
    for (const [id, entry] of floating) {
      const tab = tabs.find(t => t.id === id)
      if (!tab) {
        floating.delete(id)
        entry.dispose()
      } else if (!entry.popup.closed) {
        entry.popup.document.title = tab.label + ' - ycIDE'
      }
    }
  }, [tabs, floating])

  useEffect(() => () => {
    for (const entry of floating.values()) entry.dispose()
    floating.clear()
  }, [floating])

  const dock = useCallback((id: string) => {
    const entry = floating.get(id)
    if (!entry) return
    floating.delete(id)
    entry.dispose()
    redraw(n => n + 1)
    activate(id)
    window.focus()
  }, [activate, floating])

  const detach = (id: string) => {
    cancelDrag()
    if (floating.has(id)) return
    const popup = window.open('about:blank', 'ycIDE-editor-' + crypto.randomUUID(), 'popup=yes,width=1000,height=740')
    if (!popup) return
    const doc = popup.document
    doc.title = tabs.find(t => t.id === id)?.label + ' - ycIDE'
    document.head.querySelectorAll('style,link[rel="stylesheet"]').forEach(node => doc.head.appendChild(node.cloneNode(true)))
    const syncTheme = () => {
      doc.documentElement.style.cssText = document.documentElement.style.cssText
      doc.documentElement.className = document.documentElement.className
    }
    syncTheme()
    const observer = new MutationObserver(syncTheme)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
    doc.body.className = 'editor-floating'
    const focus = () => activate(id)
    const onClose = () => {
      if (!floating.delete(id)) return
      observer.disconnect()
      redraw(n => n + 1)
      activate(id)
    }
    popup.addEventListener('focus', focus)
    popup.addEventListener('pointerdown', focus, true)
    popup.addEventListener('beforeunload', onClose)
    floating.set(id, { popup, dispose: () => {
      observer.disconnect()
      popup.removeEventListener('focus', focus)
      popup.removeEventListener('pointerdown', focus, true)
      popup.removeEventListener('beforeunload', onClose)
      if (!popup.closed) popup.close()
    } })
    redraw(n => n + 1)
    focus()
    popup.focus()
  }

  const gestures = (id: string) => ({
    onDoubleClick: (e: React.MouseEvent) => {
      if (!(e.target as Element).closest('.editor-tab-close')) detach(id)
    },
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return
      cancelDrag()
      suppressClick.current = false
      if ((e.target as Element).closest('.editor-tab-close')) return
      const button = e.currentTarget
      const { left, top } = button.getBoundingClientRect()
      drag.current = { id, pointer: e.pointerId, button, left, top, x: e.clientX, y: e.clientY }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const start = drag.current
      if (start?.id !== id || start.pointer !== e.pointerId || !(e.buttons & 1)) return
      movePreview(start, e.clientX, e.clientY)
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const start = drag.current
      if (start?.id !== id || start.pointer !== e.pointerId) return
      const separate = Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_DISTANCE
      cancelDrag()
      if (separate) detach(id)
    },
    onPointerCancel: cancelDrag,
    onLostPointerCapture: cancelDrag,
    onClickCapture: (e: React.MouseEvent) => {
      if (suppressClick.current && e.detail > 0) e.stopPropagation()
      suppressClick.current = false
    },
  })
  return { floating, current, docked, dock, detach, gestures }
}
