import type { Box } from './tree'
import { readSetting, remember, type ProfileId } from './profiles'

export interface Frame {
  id: string
  normal: Box
  maximized: boolean
  minimized: boolean
  tile?: { axis: 'rows' | 'columns'; index: number; count: number }
}
export type Arrangement = 'rows' | 'columns' | 'cascade' | 'restoreAll'
export interface Size {
  width: number
  height: number
}
export type Grip = 'move' | 'n' | 's' | 'w' | 'e' | 'nw' | 'ne' | 'sw' | 'se'
export const minFrame: Size = { width: 288, height: 166 }

const key = (profile: ProfileId) => 'ycide.workbench.mdi.v1.' + profile
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, Math.round(n)))
function validFrame(f: Frame): boolean {
  const tile = f?.tile
  return (
    !!f &&
    typeof f.id === 'string' &&
    typeof f.minimized === 'boolean' &&
    typeof f.maximized === 'boolean' &&
    !!f.normal &&
    [f.normal.x, f.normal.y, f.normal.width, f.normal.height].every(
      (n) => Number.isFinite(n) && n >= 0 && n < 1000000
    ) &&
    f.normal.width >= minFrame.width &&
    f.normal.height >= minFrame.height &&
    (!tile ||
      ((tile.axis === 'rows' || tile.axis === 'columns') &&
        Number.isInteger(tile.index) &&
        Number.isInteger(tile.count) &&
        tile.index >= 0 &&
        tile.index < tile.count &&
        tile.count <= 1000))
  )
}

export function loadFrames(profile: ProfileId): Frame[] {
  const raw = readSetting(key(profile))
  if (!raw || raw.length > 512000) return []
  try {
    const data: unknown = JSON.parse(raw)
    if (
      Array.isArray(data) &&
      data.length <= 96 &&
      data.every(validFrame) &&
      new Set(data.map((f) => f.id)).size === data.length
    )
      return data
  } catch {
    /* 过期的排列记录不能影响文档恢复 */
  }
  return []
}

export function saveFrames(profile: ProfileId, frames: Frame[]) {
  return remember(key(profile), JSON.stringify(frames.slice(-96)))
}

export function cascade(index: number, size: Size): Box {
  const offset = 24,
    gap = 6
  const steps = Math.max(
    0,
    Math.min(
      7,
      Math.floor((size.width - minFrame.width - gap * 2) / offset),
      Math.floor((size.height - minFrame.height - gap * 2) / offset)
    )
  )
  const shift = (index % (steps + 1)) * offset
  const x = Math.min(gap + shift, Math.max(0, size.width - minFrame.width))
  const y = Math.min(gap + shift, Math.max(0, size.height - minFrame.height))
  return {
    x,
    y,
    width: Math.max(minFrame.width, size.width - gap * 2 - steps * offset),
    height: Math.max(minFrame.height, size.height - gap * 2 - steps * offset),
  }
}

export function fitFrame(rect: Box, size: Size): Box {
  const width = clamp(rect.width, minFrame.width, size.width)
  const height = clamp(rect.height, minFrame.height, size.height)
  return { width, height, x: clamp(rect.x, 0, size.width - width), y: clamp(rect.y, 0, size.height - height) }
}

// 平铺列或行多于视口能容纳的数量时，拖动和缩放仍在可滚动的文档区内计算。
export function frameArea(frames: Frame[], size: Size): Size {
  let { width, height } = size
  for (const { minimized, tile } of frames) {
    if (minimized || !tile) continue
    if (tile.axis === 'columns') width = Math.max(width, minFrame.width * tile.count)
    else height = Math.max(height, minFrame.height * tile.count)
  }
  return { width, height }
}

export function frameBox(frame: Frame, size: Size, area = size): Box {
  if (frame.maximized) return { x: 0, y: 0, ...size }
  const tile = frame.tile
  if (!tile) return fitFrame(frame.normal, area)
  const horizontal = tile.axis === 'columns'
  const total = Math.max(
    horizontal ? size.width : size.height,
    tile.count * (horizontal ? minFrame.width : minFrame.height)
  )
  const begin = Math.round((tile.index * total) / tile.count)
  const extent = Math.round(((tile.index + 1) * total) / tile.count) - begin
  return horizontal
    ? { x: begin, y: 0, width: extent, height: Math.max(minFrame.height, size.height) }
    : { x: 0, y: begin, width: Math.max(minFrame.width, size.width), height: extent }
}

// 位置调整不会更改文档标识。缩放一侧时对侧固定，无法越过边界或将标题拖出文档区。
export function dragFrame(rect: Box, size: Size, grip: Grip, dx: number, dy: number): Box {
  if (grip === 'move') return fitFrame({ ...rect, x: rect.x + dx, y: rect.y + dy }, size)
  const right = rect.x + rect.width,
    bottom = rect.y + rect.height
  const x = grip.includes('w') ? clamp(rect.x + dx, 0, right - minFrame.width) : rect.x
  const y = grip.includes('n') ? clamp(rect.y + dy, 0, bottom - minFrame.height) : rect.y
  const width = grip.includes('e') ? clamp(rect.width + dx, minFrame.width, size.width - x) : right - x
  const height = grip.includes('s') ? clamp(rect.height + dy, minFrame.height, size.height - y) : bottom - y
  return { x, y, width, height }
}

export function arrangeFrames(frames: Frame[], ids: string[], size: Size, action: Arrangement): Frame[] {
  const visible = ids.filter((id) => !frames.find((f) => f.id === id)?.minimized)
  return frames.map((frame) => {
    if (!ids.includes(frame.id)) return frame
    if (action === 'restoreAll') return { ...frame, minimized: false, maximized: false, tile: undefined }
    const index = visible.indexOf(frame.id)
    if (index === -1) return frame
    if (action === 'cascade') return { ...frame, maximized: false, tile: undefined, normal: cascade(index, size) }
    return { ...frame, maximized: false, tile: { axis: action, index, count: visible.length } }
  })
}

// 数组尾部是最近激活的窗口，顺序同时决定堆叠层级和最小化后的焦点。
export function front(frames: Frame[], id: string): Frame[] {
  const match = frames.find((f) => f.id === id)
  if (!match || (match === frames[frames.length - 1] && !match.minimized)) return frames
  return [...frames.filter((f) => f !== match), { ...match, minimized: false }]
}

export function withDocuments(frames: Frame[], ids: string[], size: Size): Frame[] {
  const existing = new Set(frames.map((f) => f.id))
  const added = ids.flatMap((id, i) =>
    existing.has(id) ? [] : [{ id, minimized: false, maximized: false, normal: cascade(i, size) }]
  )
  return added.length ? [...frames, ...added] : frames
}

export function documentNames(files: readonly { id: string; label: string; filePath?: string }[]) {
  const names = new Map<string, string>()
  const segments = files.map((file) => (file.filePath || file.id).replace(/\\/g, '/').split('/'))
  for (const [i, file] of files.entries()) {
    const name = segments[i][segments[i].length - 1]
    const peers = files
      .map((f, j) =>
        j !== i &&
        (f.label === file.label ||
          (f.filePath && file.filePath && segments[j][segments[j].length - 1].toLowerCase() === name.toLowerCase()))
          ? segments[j]
          : null
      )
      .filter((s): s is string[] => !!s)
    let folder = ''
    if (peers.length) {
      let n = 1
      do {
        folder = segments[i].slice(-1 - n, -1).join('/')
        n++
      } while (n < segments[i].length && peers.some((s) => s.slice(-n, -1).join('/') === folder))
    }
    const duplicate = peers.length && file.filePath && !file.label.includes(name) ? ' · ' + name : ''
    names.set(file.id, file.label + duplicate + (peers.length ? ' · ' + (folder || String(i + 1)) : ''))
  }
  return names
}
