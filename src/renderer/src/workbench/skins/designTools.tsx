import { useLayoutEffect, useSyncExternalStore } from 'react'
import Icon from '../../components/Icon/Icon'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'

export const alignTools = [
  { action: 'align-left', title: '左对齐' },
  { action: 'align-right', title: '右对齐' },
  { action: 'align-top', title: '顶端对齐' },
  { action: 'align-bottom', title: '底端对齐' },
  { action: 'center-h', title: '水平居中' },
  { action: 'center-v', title: '垂直居中' },
  { action: 'same-width', title: '相同宽度' },
  { action: 'same-height', title: '相同高度' },
  { action: 'same-size', title: '相同大小' },
  { action: 'space-x', title: '水平等距' },
  { action: 'space-y', title: '垂直等距' },
] as const
export type Alignment = (typeof alignTools)[number]['action']
type Actions = { count: number; apply: (action: Alignment) => void }
const subscriptions = new Set<() => void>()
let designer: Actions | null = null
function subscribe(fn: () => void) {
  subscriptions.add(fn)
  return () => {
    subscriptions.delete(fn)
  }
}
function announce(value: Actions | null) {
  designer = value
  for (const fn of subscriptions) fn()
}

// 命令只由当前可编辑的设计器提供。切换子窗口或关闭设计器时同步注销。
export function useDesignActions(active: boolean, count: number, apply: Actions['apply']) {
  const hosted = useUiLayoutStore(
    (s) =>
      !!s.skin?.definition.toolbars?.rows.some((row) => row.includes('design')) &&
      s.layout.toolbar !== 'hidden'
  )
  const welcome = useUiLayoutStore((s) => s.welcome)
  useLayoutEffect(() => {
    if (!active || !hosted || welcome) return
    const owner = { count, apply }
    announce(owner)
    return () => {
      if (designer === owner) announce(null)
    }
  }, [active, hosted, welcome, count, apply])
  return hosted
}

export function DesignButtons({
  count,
  apply,
  size = 16,
}: {
  count: number
  apply?: Actions['apply']
  size?: number
}) {
  return (
    <>
      {alignTools.map(({ title, action }) => (
        <button
          key={action}
          type="button"
          className="vd-align-btn"
          disabled={!apply || count < (action.startsWith('space') ? 3 : 2)}
          title={title}
          aria-label={title}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => apply?.(action)}
        >
          {action === 'space-x' || action === 'space-y' ? (
            <svg
              width={size}
              height={size}
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <g transform={action === 'space-y' ? 'rotate(90 8 8)' : undefined}>
                <path d="M1.5 2v12M14.5 2v12M3 5.5h3m4 0h3M3 10.5h3m4 0h3" />
                <rect x="6.5" y="3.5" width="3" height="9" />
              </g>
            </svg>
          ) : (
            <Icon name={action} size={size} />
          )}
        </button>
      ))}
    </>
  )
}
export function DesignTools({ size }: { size: number }) {
  const live = useSyncExternalStore(subscribe, () => designer)
  return (
    <div className="skin-design-tools" role="toolbar" aria-label="对齐">
      <DesignButtons count={live?.count ?? 0} apply={live?.apply} size={size} />
    </div>
  )
}

interface Rect {
  id: string
  left: number
  top: number
  width: number
  height: number
}
export function distribute(controls: Rect[], horizontal: boolean) {
  const coordinate = horizontal ? 'left' : 'top'
  const length = horizontal ? 'width' : 'height'
  const ordered = [...controls].sort((a, b) => a[coordinate] - b[coordinate])
  const positions = new Map<string, number>()
  if (ordered.length < 3) return positions
  const last = ordered[ordered.length - 1]
  const space =
    last[coordinate] + last[length] - ordered[0][coordinate] - ordered.reduce((sum, c) => sum + c[length], 0)
  const gap = space / (ordered.length - 1)
  let pos = ordered[0][coordinate]
  for (const c of ordered) {
    positions.set(c.id, Math.round(pos))
    pos += c[length] + gap
  }
  return positions
}
