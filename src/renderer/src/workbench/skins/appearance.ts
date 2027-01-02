// 同源独立窗口与主窗口共享外观和切换保护，业务内容及窗口坐标不从主窗复制。
const workbenches = new Map<Window, { users: number; stop: () => void }>()
const composing = new Set<Window>()
export function watchAppearance(owner: Window) {
  // 独立查看器可能同时由窗口管理器和内容组件注册。任一组件卸载时仍需保留另一个的保护。
  const current = workbenches.get(owner)
  const watch = current ?? attach(owner)
  if (!current) workbenches.set(owner, watch)
  watch.users++
  let released = false
  return () => {
    if (released) return
    released = true
    if (--watch.users === 0 && workbenches.get(owner) === watch) watch.stop()
  }
}

function attach(owner: Window) {
  const start = () => {
    composing.add(owner)
  }
  const end = () => {
    composing.delete(owner)
  }
  owner.addEventListener('compositionstart', start, true)
  owner.addEventListener('compositionend', end, true)
  owner.addEventListener('blur', end)
  const sync = () => {
    if (owner.closed) return
    const root = owner.document.documentElement
    root.style.cssText = document.documentElement.style.cssText
    root.className = document.documentElement.className
  }
  const observer = owner !== window ? new MutationObserver(sync) : null
  if (observer) {
    sync()
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
  }
  const stop = () => {
    observer?.disconnect()
    workbenches.delete(owner)
    composing.delete(owner)
    owner.removeEventListener('pagehide', stop)
    owner.removeEventListener('compositionstart', start, true)
    owner.removeEventListener('compositionend', end, true)
    owner.removeEventListener('blur', end)
  }
  owner.addEventListener('pagehide', stop)
  return { users: 0, stop }
}

export function canRearrange() {
  for (const owner of workbenches.keys()) {
    if (owner.closed) continue
    if (composing.has(owner)) return false
    for (const el of owner.document.querySelectorAll<HTMLElement>('dialog[open],[aria-modal="true"]')) {
      if (!el.closest('.skin-manager') && el.getClientRects().length > 0) return false
    }
  }
  return true
}
