import { createContext, useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { RECALL_WINDOWS } from '../../workbench/layout/controls'
import { watchAppearance } from '../../workbench/skins/appearance'
import { recordWindow, rememberedWindows, tryPopup } from '../../workbench/layout/popupMemory'
import type { ProfileId } from '../../workbench/layout/profiles'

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
type FloatingTab = { popup: Window; profile: ProfileId; dispose: () => void }

// 弹窗只承载视图。文档、保存和撤销历史仍由主编辑器管理。
export function useTabWindows<T extends Tab>(
  tabs: T[],
  activeId: string | null,
  activate: (id: string | null) => void
) {
  const windows = useRef(new Map<string, FloatingTab>())
  const profile = useUiLayoutStore((s) => s.profileId)
  const activateRef = useRef(activate)
  activateRef.current = activate
  const skinReady = useUiLayoutStore((s) => s.skinReady)
  const [restore] = useState(() => skinReady ? rememberedWindows(profile) : new Set<string>())
  const [boot] = useState(() => ({ waiting: !skinReady }))
  useEffect(() => {
    if (!skinReady || !boot.waiting) return
    boot.waiting = false
    for (const id of rememberedWindows(profile)) restore.add(id)
  }, [boot, skinReady, restore, profile])
  const leaving = useRef(false)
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
  const docked = tabs.filter((t) => !floating.has(t.id))
  const current =
    docked.find((t) => t.id === activeId) ?? docked.find((t) => t.id === lastDocked.current) ?? docked[0]

  useEffect(() => {
    lastDocked.current = current?.id ?? null
  }, [current?.id])

  useEffect(() => {
    for (const [id, entry] of floating) {
      const tab = tabs.find((t) => t.id === id)
      if (!tab) {
        floating.delete(id)
        if (!leaving.current) recordWindow(entry.profile, id, false)
        entry.dispose()
      } else if (!entry.popup.closed) {
        entry.popup.document.title = tab.label + ' - ycIDE'
      }
    }
  }, [tabs, floating])

  useEffect(
    () => () => {
      for (const entry of floating.values()) entry.dispose()
      floating.clear()
    },
    [floating]
  )

  const dock = useCallback(
    (id: string) => {
      const entry = floating.get(id)
      if (!entry) return
      floating.delete(id)
      recordWindow(entry.profile, id, false)
      entry.dispose()
      redraw((n) => n + 1)
      activate(id)
      window.focus()
    },
    [activate, floating]
  )

  const detach = useCallback(
    (id: string, restoring = false) => {
      cancelDrag()
      if (floating.has(id) || !tabs.some((t) => t.id === id)) return
      const popup = tryPopup(recordWindow(profile, id, true))
      if (!popup) {
        recordWindow(profile, id, false)
        return
      }
      const doc = popup.document
      doc.title = tabs.find((t) => t.id === id)?.label + ' - ycIDE'
      document.head
        .querySelectorAll('style,link[rel="stylesheet"]')
        .forEach((node) => doc.head.appendChild(node.cloneNode(true)))
      const stopAppearance = watchAppearance(popup)
      doc.body.className = 'editor-floating'
      const focus = () => activateRef.current(id)
      const onClose = () => {
        if (!floating.delete(id)) return
        stopAppearance()
        if (leaving.current) return
        recordWindow(profile, id, false)
        redraw((n) => n + 1)
        activateRef.current(id)
      }
      popup.addEventListener('focus', focus)
      popup.addEventListener('pointerdown', focus, true)
      popup.addEventListener('beforeunload', onClose)
      floating.set(id, {
        popup,
        profile,
        dispose: () => {
          stopAppearance()
          popup.removeEventListener('focus', focus)
          popup.removeEventListener('pointerdown', focus, true)
          popup.removeEventListener('beforeunload', onClose)
          if (!popup.closed) popup.close()
        },
      })
      redraw((n) => n + 1)
      if (!restoring || activeId === id) {
        focus()
        popup.focus()
      } else window.focus()
    },
    [cancelDrag, floating, tabs, profile, activeId]
  )

  useEffect(() => {
    const unload = () => {
      leaving.current = true
    }
    const recall = () => {
      cancelDrag()
      restore.clear()
      for (const [id, entry] of floating) {
        floating.delete(id)
        recordWindow(entry.profile, id, false)
        entry.dispose()
      }
      redraw((n) => n + 1)
    }
    window.addEventListener('beforeunload', unload)
    window.addEventListener(RECALL_WINDOWS, recall)
    return () => {
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener(RECALL_WINDOWS, recall)
    }
  }, [floating, cancelDrag, restore])
  useEffect(() => {
    if (!skinReady || !restore.size) return
    for (const t of tabs) if (restore.delete(t.id)) detach(t.id, true)
  }, [tabs, restore, detach, skinReady])

  const gestures = (id: string, reorder?: (source: string, target: string) => void) => ({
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
      if (reorder && document.elementFromPoint(e.clientX, e.clientY)?.closest('.editor-tabs')) {
        start.preview?.classList.remove('ready')
      }
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const start = drag.current
      if (start?.id !== id || start.pointer !== e.pointerId) return
      const separate = Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_DISTANCE
      const over = start.preview && reorder ? document.elementFromPoint(e.clientX, e.clientY) : null
      cancelDrag()
      if (over?.closest('.editor-tabs')) {
        const target = over.closest<HTMLElement>('[data-tab-index]')?.dataset.tabIndex
        const tab = target !== undefined && docked[Number(target)]
        if (tab && tab.id !== id) reorder?.(id, tab.id)
      } else if (separate) detach(id)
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
