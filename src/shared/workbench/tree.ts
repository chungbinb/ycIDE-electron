import {
  dockViews,
  edges,
  isDockView,
  sideViews,
  views,
  type DockView,
  type Edge,
  type TabEdge,
} from './views'

export type Group = {
  kind: 'group'
  id: string
  items: DockView[]
  active: DockView
  edge: TabEdge
  collapsed: boolean
}
export type Split = {
  kind: 'split'
  id: string
  axis: 'x' | 'y'
  size: number
  unit: 'start' | 'end' | 'ratio'
  first: Node
  second: Node
}
export type Node = Split | Group | { kind: 'documents'; id: 'documents' }
export type Drop = { target: string; edge: Edge | 'join'; before?: DockView }
export const contains = (node: Node, id: string): boolean =>
  node.id === id || (node.kind === 'split' && (contains(node.first, id) || contains(node.second, id)))

export function groupFor(node: Node, view: DockView): Group | undefined {
  if (node.kind === 'group') return node.items.includes(view) ? node : undefined
  if (node.kind === 'split') return groupFor(node.first, view) ?? groupFor(node.second, view)
  return undefined
}

export function update(node: Node, id: string, change: (n: Node) => Node): Node {
  if (node.id === id) return change(node)
  if (node.kind !== 'split') return node
  const first = update(node.first, id, change)
  const second = update(node.second, id, change)
  return first === node.first && second === node.second ? node : { ...node, first, second }
}

export function patchGroup(
  node: Node,
  view: DockView,
  changes: Partial<Pick<Group, 'active' | 'edge' | 'collapsed'>>
): Node {
  const group = groupFor(node, view)
  if (!group || (changes.active && !group.items.includes(changes.active))) return node
  return update(node, group.id, () => ({ ...group, ...changes }))
}

function group(id: string, active: DockView, items: DockView[], edge: TabEdge): Group {
  return { kind: 'group', id, active, items, edge, collapsed: false }
}

export function initialTree(alternate: boolean, right = false): Node {
  const left = group(
    'primary',
    'project',
    alternate ? ['library', 'project', 'property'] : [...sideViews],
    alternate ? 'bottom' : 'activity'
  )
  const documents: Node = { kind: 'documents', id: 'documents' }
  const area: Split = {
    kind: 'split',
    id: 'sidebar',
    axis: 'x',
    unit: right ? 'end' : 'start',
    size: 260,
    first: right ? documents : left,
    second: right ? left : documents,
  }
  // 第二套工作台保留三个常用标签，管理类工具可由菜单唤起。
  const workspace: Node = alternate
    ? {
        kind: 'split',
        id: 'secondary',
        axis: 'x',
        unit: 'end',
        size: 255,
        first: area,
        second: {
          ...group('tools', 'plugins', ['libraries', 'plugins', 'git', 'themes'], 'top'),
          collapsed: true,
        },
      }
    : area
  return {
    kind: 'split',
    id: 'footer',
    axis: 'y',
    unit: 'end',
    size: 200,
    first: workspace,
    second: group('bottom', 'output', ['output'], 'top'),
  }
}

// 来自持久化数据的树也经过完整验证。所有视图恰好有一个归属，隐藏时只改变可见性。
export function validTree(root: unknown): root is Node {
  const ids = new Set<string>()
  const found = new Set<DockView>()
  function check(value: unknown, depth: number): boolean {
    if (!value || typeof value !== 'object' || depth > 12 || ids.size >= 32) return false
    const node = value as Node
    if (typeof node.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(node.id) || ids.has(node.id))
      return false
    ids.add(node.id)
    if (node.kind === 'documents') return node.id === 'documents'
    if (node.id === 'documents') return false
    if (node.kind === 'split') {
      return (
        (node.axis === 'x' || node.axis === 'y') &&
        Number.isFinite(node.size) &&
        (node.unit === 'ratio'
          ? node.size > 0 && node.size < 1
          : (node.unit === 'start' || node.unit === 'end') && node.size >= 1 && node.size <= 10000) &&
        check(node.first, depth + 1) &&
        check(node.second, depth + 1)
      )
    }
    if (
      node.kind !== 'group' ||
      typeof node.collapsed !== 'boolean' ||
      !Array.isArray(node.items) ||
      !node.items.includes(node.active) ||
      (node.edge !== 'activity' && !edges.includes(node.edge))
    )
      return false
    for (const view of node.items) {
      if (!isDockView(view) || found.has(view)) return false
      found.add(view)
    }
    return true
  }
  return check(root, 0) && ids.has('documents') && found.size === dockViews.length
}

function without(node: Node, view: DockView): Node | null {
  if (node.kind === 'documents') return node
  if (node.kind === 'group') {
    if (!node.items.includes(view)) return node
    const items = node.items.filter((v) => v !== view)
    if (!items.length) return null
    return { ...node, items, active: node.active === view ? items[0] : node.active }
  }
  const first = without(node.first, view)
  const second = without(node.second, view)
  if (!first || !second) return first ?? second
  return { ...node, first, second }
}

function uniqueId(root: Node, base: string) {
  let n = 1
  while (contains(root, base + n)) n++
  return base + n
}

export function moveView(root: Node, view: DockView, { target, edge, before }: Drop): Node {
  const source = groupFor(root, view)
  if (
    !source ||
    !contains(root, target) ||
    (source.id === target && (source.items.length === 1 || before === view))
  )
    return root
  const tree = without(root, view)
  if (!tree) return root
  // 把最后一个标签拖向整个工作台边缘时，移除旧组会连带消去根分隔条。
  if (target === root.id) target = tree.id
  if (!contains(tree, target)) return root
  let changed = false
  const moved = update(tree, target, (node) => {
    if (edge === 'join') {
      if (node.kind !== 'group') return node
      const items = [...node.items]
      const index = before ? items.indexOf(before) : -1
      items.splice(index < 0 ? items.length : index, 0, view)
      changed = true
      return {
        ...node,
        items,
        active: view,
        collapsed: false,
        edge: node.edge === 'activity' && node.id !== source.id ? 'top' : node.edge,
      }
    }
    const start = edge === 'left' || edge === 'top'
    const axis = edge === 'left' || edge === 'right' ? 'x' : 'y'
    const groupNode = group(uniqueId(tree, 'dock'), view, [view], 'top')
    const fractional = !contains(node, 'documents')
    changed = true
    return {
      kind: 'split',
      id: uniqueId(tree, 'split'),
      axis,
      unit: fractional ? 'ratio' : start ? 'start' : 'end',
      size: fractional ? 0.5 : axis === 'x' ? 260 : 200,
      first: start ? groupNode : node,
      second: start ? node : groupNode,
    }
  })
  return changed && validTree(moved) ? moved : root
}

export function flipColumns(node: Node): Node {
  if (node.kind !== 'split') return node
  const first = flipColumns(node.first)
  const second = flipColumns(node.second)
  if (node.axis === 'y') return { ...node, first, second }
  return {
    ...node,
    first: second,
    second: first,
    unit: node.unit === 'ratio' ? 'ratio' : node.unit === 'start' ? 'end' : 'start',
    size: node.unit === 'ratio' ? 1 - node.size : node.size,
  }
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}
export interface Separator {
  split: Split
  rect: Box
  at: number
  length: number
  min: number
  max: number
  label: string
}
export function resizeSplit(tree: Node, divider: Separator, position: number | 'reset'): Node {
  const { split: s, min, max, length } = divider
  const at = position === 'reset' ? 0 : Math.max(min, Math.min(max, position))
  const size =
    position === 'reset'
      ? s.unit === 'ratio'
        ? 0.5
        : s.axis === 'x'
          ? 260
          : 200
      : s.unit === 'ratio'
        ? Math.max(0.01, Math.min(0.99, at / Math.max(1, length)))
        : Math.max(1, Math.min(10000, s.unit === 'end' ? length - at : at))
  return update(tree, s.id, (n) => (n.kind === 'split' ? { ...n, size } : n))
}

type Dimensions = { w: number; h: number }
export function arrange(
  root: Node,
  width: number,
  height: number,
  unavailable: ReadonlySet<DockView> = new Set(),
  prefer?: DockView
) {
  const groups: Array<{ group: Group; rect: Box }> = []
  const dividers: Separator[] = []
  const folded: DockView[] = []
  const sizes = new Map<Node, Dimensions>()
  let documents: Box = { x: 0, y: 0, width, height }
  function measure(node: Node): Dimensions | undefined {
    let size: Dimensions
    if (node.kind === 'documents') size = { w: views.documents.minWidth, h: views.documents.minHeight }
    else if (node.kind === 'group') {
      if (node.collapsed || node.items.every((v) => unavailable.has(v))) return
      const active =
        views[
          node.items.find((v) => v === node.active && !unavailable.has(v)) ??
            node.items.find((v) => !unavailable.has(v))!
        ]
      size = { w: active.minWidth, h: active.minHeight }
    } else {
      const a = measure(node.first),
        b = measure(node.second)
      if (!a && !b) return
      if (!a || !b) size = (a ?? b)!
      else
        size =
          node.axis === 'x'
            ? { w: a.w + b.w, h: Math.max(a.h, b.h) }
            : { w: Math.max(a.w, b.w), h: a.h + b.h }
    }
    sizes.set(node, size)
    return size
  }
  function place(node: Node, rect: Box): void {
    if (node.kind === 'documents') {
      documents = rect
      return
    }
    if (node.kind === 'group') {
      const items = node.items.filter((v) => !unavailable.has(v))
      groups.push({
        group: { ...node, items, active: items.includes(node.active) ? node.active : items[0] },
        rect,
      })
      return
    }
    const a = sizes.get(node.first),
      b = sizes.get(node.second)
    if (!a || !b) return place(a ? node.first : node.second, rect)
    const horizontal = node.axis === 'x'
    const length = horizontal ? rect.width : rect.height
    const min = horizontal ? a.w : a.h
    const max = length - (horizontal ? b.w : b.h)
    const hasDocs = contains(node, 'documents')
    const primaryFirst =
      contains(node.first, 'documents') || (!hasDocs && !!prefer && !!groupFor(node.first, prefer))
    const adjusting = primaryFirst ? node.second : node.first
    const selected = prefer && groupFor(adjusting, prefer)
    // 窄窗只临时折叠次要分区。用户明确唤起的面板可以借用部分文档空间。
    if (min > max && (!selected || length < (horizontal ? 320 : 150))) {
      for (const id of dockViews) if (groupFor(adjusting, id)) folded.push(id)
      return place(primaryFirst ? node.first : node.second, rect)
    }
    const desired =
      node.unit === 'ratio' ? length * node.size : node.unit === 'end' ? length - node.size : node.size
    const at = Math.round(min > max ? length / 2 : Math.max(min, Math.min(max, desired)))
    const label =
      node.id === 'sidebar'
        ? '调整侧栏宽度'
        : node.id === 'footer'
          ? '调整输出面板高度'
          : '调整' +
            (adjusting.kind === 'group' ? views[adjusting.active].label : '分区') +
            (horizontal ? '宽度' : '高度')
    if (min <= max) dividers.push({ split: node, rect, at, length, min, max, label })
    place(node.first, horizontal ? { ...rect, width: at } : { ...rect, height: at })
    place(
      node.second,
      horizontal
        ? { ...rect, x: rect.x + at, width: length - at }
        : { ...rect, y: rect.y + at, height: length - at }
    )
  }
  measure(root)
  place(root, documents)
  return { documents, groups, dividers, folded }
}
