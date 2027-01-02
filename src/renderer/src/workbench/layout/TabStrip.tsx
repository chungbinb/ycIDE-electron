import { type HTMLAttributes, useLayoutEffect, useRef } from 'react'

// 只滚动当前标签条。焦点留在编辑器，外层分屏和 MDI 画布的位置不变。
export default function TabStrip({ selection, ...props }: HTMLAttributes<HTMLDivElement> & { selection?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = ref.current!
    const reveal = () => {
      if (bar.scrollWidth <= bar.clientWidth && bar.scrollHeight <= bar.clientHeight) return
      const active = bar.querySelector<HTMLElement>(
        ':scope > [aria-selected="true"], :scope > [aria-pressed="true"]'
      )
      if (!active || !bar.clientWidth || !bar.clientHeight) return
      const item = active.getBoundingClientRect()
      const bounds = bar.getBoundingClientRect()
      const left = bounds.left + bar.clientLeft
      const top = bounds.top + bar.clientTop
      if (item.left < left) bar.scrollLeft += item.left - left
      else if (item.right > left + bar.clientWidth) bar.scrollLeft += item.right - left - bar.clientWidth
      if (item.top < top) bar.scrollTop += item.top - top
      else if (item.bottom > top + bar.clientHeight) bar.scrollTop += item.bottom - top - bar.clientHeight
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [selection])

  return (
    <div
      {...props}
      ref={ref}
      onWheel={(event) => {
        const bar = event.currentTarget
        if (
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey ||
          event.deltaX ||
          bar.scrollWidth <= bar.clientWidth ||
          bar.scrollHeight > bar.clientHeight + 1
        )
          return
        bar.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bar.clientWidth : 1)
      }}
    />
  )
}
