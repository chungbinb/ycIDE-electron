export interface WindowRect {
  x: number
  y: number
  width: number
  height: number
}

export function isWindowRect(raw: unknown): raw is WindowRect {
  if (!raw || typeof raw !== 'object') return false
  const r = raw as WindowRect
  return (
    [r.x, r.y, r.width, r.height].every((n) => Number.isFinite(n) && Math.abs(n) < 1000000) &&
    r.width > 0 &&
    r.height > 0
  )
}

// Electron 已将坐标换算为 DIP。保留副屏的负坐标，避免重复乘缩放因子。
export function fitWindow(bounds: WindowRect, area: WindowRect, minimum: readonly [number, number]): WindowRect {
  const width = Math.min(area.width, Math.max(minimum[0], Math.round(bounds.width)))
  const height = Math.min(area.height, Math.max(minimum[1], Math.round(bounds.height)))
  const x = Math.max(area.x, Math.min(area.x + area.width - width, Math.round(bounds.x)))
  const y = Math.max(area.y, Math.min(area.y + area.height - height, Math.round(bounds.y)))
  return { x, y, width, height }
}

export const windowMinimum = { main: [800, 600], child: [720, 520] } as const
