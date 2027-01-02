import { app, screen, type BrowserWindow } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fitWindow, isWindowRect, windowMinimum, type WindowRect } from '../shared/workbenchGeometry'

const persistent = /^ycIDE-editor-(default|compact|skin-[a-z0-9.-]{1,64})-[0-9a-f-]{36}$/
const limit = 96

export function fittedBounds(bounds: WindowRect, role: 'main' | 'child') {
  return fitWindow(bounds, screen.getDisplayMatching(bounds).workArea, windowMinimum[role])
}

export function installWorkbenchWindows(parent: BrowserWindow) {
  const path = join(app.getPath('userData'), 'workbench-windows.json')
  const saved = new Map<string, WindowRect>()
  const children = new Set<BrowserWindow>()
  try {
    const pairs: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (Array.isArray(pairs))
      for (const pair of pairs.slice(-limit)) {
        if (
          Array.isArray(pair) &&
          typeof pair[0] === 'string' &&
          persistent.test(pair[0]) &&
          isWindowRect(pair[1])
        ) {
          saved.set(pair[0], pair[1])
        }
      }
  } catch {
    /* 尚无记录或旧记录已损坏，使用默认位置。 */
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  function persist() {
    if (!timer) return
    clearTimeout(timer)
    timer = undefined
    try {
      writeFileSync(path, JSON.stringify(Array.from(saved)))
    } catch (error) {
      console.warn('保存独立窗口位置失败', error)
    }
  }
  parent.webContents.on('did-create-window', (popup, details) => {
    children.add(popup)
    watchRestore(popup)
    popup.once('closed', () => children.delete(popup))
    const key = details.frameName
    if (!persistent.test(key)) return
    const capture = () => {
      if (popup.isDestroyed() || popup.isMinimized()) return
      const bounds = popup.getNormalBounds()
      if (!isWindowRect(bounds)) return
      saved.delete(key)
      saved.set(key, bounds)
      if (saved.size > limit) saved.delete(saved.keys().next().value!)
      if (timer) clearTimeout(timer)
      timer = setTimeout(persist, 250)
    }
    popup.on('move', capture)
    popup.on('resize', capture)
    popup.once('close', () => {
      capture()
      persist()
    })
  })

  const pending = new WeakSet<BrowserWindow>()
  const recover = (win: BrowserWindow) => {
    if (win.isDestroyed()) return
    if (win.isMaximized() || win.isFullScreen() || win.isMinimized()) {
      pending.add(win)
      return
    }
    pending.delete(win)
    const role = win === parent ? 'main' : 'child'
    const before = win.getBounds()
    const bounds = fittedBounds(before, role)
    const [w, h] = windowMinimum[role]
    win.setMinimumSize(Math.min(w, bounds.width), Math.min(h, bounds.height))
    if (
      bounds.x !== before.x ||
      bounds.y !== before.y ||
      bounds.width !== before.width ||
      bounds.height !== before.height
    ) {
      win.setBounds(bounds)
    }
  }
  const recoverAll = () => {
    recover(parent)
    for (const popup of children) recover(popup)
  }
  function watchRestore(win: BrowserWindow) {
    // restore 只覆盖最小化。拔屏时保持最大化或全屏，退出后等系统还原正常矩形再检查。
    // 未发生显示器变化时，保留用户主动跨屏放置的窗口。
    const retryPending = () => {
      if (pending.has(win)) setImmediate(() => recover(win))
    }
    win.on('restore', () => recover(win))
    win.on('unmaximize', retryPending)
    win.on('leave-full-screen', retryPending)
  }
  watchRestore(parent)
  screen.on('display-removed', recoverAll)
  screen.on('display-metrics-changed', recoverAll)
  parent.once('closed', () => {
    screen.off('display-removed', recoverAll)
    screen.off('display-metrics-changed', recoverAll)
    persist()
  })
  return (key: string) => {
    const bounds = saved.get(key)
    const owner = parent.getBounds()
    const area = screen.getDisplayMatching(owner).workArea
    const defaults = { width: Math.min(1080, area.width), height: Math.min(820, area.height) }
    const rect = bounds
      ? fittedBounds(bounds, 'child')
      : fitWindow(
          {
            ...defaults,
            x: owner.x + (owner.width - defaults.width) / 2,
            y: owner.y + (owner.height - defaults.height) / 2,
          },
          area,
          windowMinimum.child
        )
    return { ...rect, minWidth: Math.min(720, rect.width), minHeight: Math.min(520, rect.height) }
  }
}
