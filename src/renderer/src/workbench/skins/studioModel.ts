import type { SkinBundle, SkinDefinition, ToolbarEntry } from '../../../../shared/skin'
import { checkSkinLayout } from '../../../../shared/skin'
import {
  arrange,
  contains,
  groupFor,
  moveView,
  patchGroup,
  type Node,
  type Drop,
} from '../../../../shared/workbench/tree'
import { views, dockViews, type DockView } from '../../../../shared/workbench/views'

export const basicTools: ToolbarEntry[][] = [
  [
    'file:newFile',
    'file:openProject',
    'file:save',
    '|',
    'edit:undo',
    'edit:redo',
    '|',
    'debug:run',
    'debug:stop',
    '|',
    'targets',
  ],
]
export type Draft = { bundle: SkinBundle; locks: DockView[] }
export function copyDraft(source: SkinBundle, name: string): Draft {
  const { definition: d, images } = source
  const manifest = { ...d.manifest, id: 'studio.' + crypto.randomUUID(), name, version: '1.0.0' }
  return {
    bundle: {
      builtin: false,
      definition: { ...d, manifest },
      images: Object.fromEntries(Object.entries(images).filter(([k]) => k !== 'preview.png')),
    },
    locks: [],
  }
}
export function blankDraft(source: SkinBundle) {
  const draft = copyDraft(source, '我的工作台')
  const d = draft.bundle.definition
  const layout = {
    ...d.layout,
    tree: patchGroup(patchGroup(d.layout.tree, 'project', { collapsed: true }), 'output', {
      collapsed: true,
    }),
  }
  draft.bundle.definition = {
    ...d,
    layout,
    manifest: { ...d.manifest, author: '本地用户', description: '自定义工作台布局' },
  }
  return draft
}
export function treeEdit(draft: Draft, tree: Node) {
  const { bundle, locks } = draft
  const { definition: d } = bundle
  const layout = { ...d.layout, tree }
  checkSkinLayout(layout)
  for (const v of locks) {
    const signature = (n: Node): string =>
      n.kind === 'split'
        ? (groupFor(n.first, v) ? 'a' : 'b') +
          n.id +
          ':' +
          n.size +
          signature(groupFor(n.first, v) ? n.first : n.second)
        : JSON.stringify(n)
    if (signature(d.layout.tree) !== signature(tree))
      throw Error(views[v].label + ' 已锁定，请先解锁受影响的分区。')
  }
  return { ...draft, bundle: { ...bundle, definition: { ...d, layout } } }
}
export function moveSelection(draft: Draft, selected: DockView[], drop: Drop) {
  let tree = draft.bundle.definition.layout.tree
  if (!selected.length) throw Error('唯一文档区必须保留，请选择工具视图。')
  if (drop.edge === 'join' && drop.target === 'documents') throw Error('文档区不能加入工具标签，请拖向四边。')
  const [first, ...rest] = selected
  const next = moveView(tree, first, drop)
  if (next === tree) throw Error('此视图只有一个实例。请选择其他分区或拖到边缘。')
  tree = next
  for (const v of rest) {
    const target = groupFor(tree, first)!
    if (groupFor(tree, v)?.id !== target.id) tree = moveView(tree, v, { target: target.id, edge: 'join' })
  }
  return treeEdit(draft, patchGroup(tree, first, { active: first }))
}
export function parentOf(n: Node, id: string): Extract<Node, { kind: 'split' }> | undefined {
  if (n.kind !== 'split') return
  if (n.first.id === id || n.second.id === id) return n
  return parentOf(contains(n.first, id) ? n.first : n.second, id)
}
export function previewImage(d: SkinDefinition) {
  const c = document.createElement('canvas')
  c.width = 720
  c.height = 432
  const g = c.getContext('2d')!
  const dark = !d.theme || d.theme.base.includes('深')
  const bg = d.theme?.colors?.['--bg-primary'] || (dark ? '#202534' : '#fff')
  const ink = d.theme?.colors?.['--text-primary'] || (dark ? '#eef2ff' : '#243753')
  const accent = d.theme?.colors?.['--accent'] || '#2669ce'
  g.fillStyle = accent
  g.fillRect(0, 0, c.width, c.height)
  const channels = accent
    .slice(1, 7)
    .match(/../g)
    ?.map((v) => parseInt(v, 16)) ?? [0, 0, 0]
  g.fillStyle = channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114 > 150 ? '#122736' : '#fff'
  g.font = 'bold 15px Microsoft YaHei'
  g.fillText('ycIDE    /    ' + d.manifest.name, 16, 24)
  const l = d.layout
  const ai = l.aiOpen ? Math.min(l.aiWidth, 400) : 0
  const left = l.aiSide === 'left' ? ai : 0
  const tools = l.toolbar === 'hidden' ? 0 : (d.toolbars?.rows.length || 1) * 24
  const top = l.toolbar === 'top' ? tools : 0
  const height = 650 - tools
  const { groups, documents } = arrange(l.tree, 1200 - ai, height, new Set(), d.windows?.prefer)
  if (tools) {
    g.fillStyle = bg
    g.globalAlpha = 0.88
    const y = l.toolbar === 'top' ? 39 : 39 + height * 0.6
    g.fillRect(2, y, 716, tools * 0.6 - 2)
    g.fillStyle = ink
    for (let i = 0; i < tools / 24; i++) {
      for (let j = 0; j < Math.min(32, d.toolbars?.rows[i]?.length ?? 10); j++)
        g.fillRect(10 + j * 15, y + 3 + i * 14.4, 8, 7)
    }
    g.globalAlpha = 1
  }
  for (const { rect, label } of [
    ...groups.map(({ group, rect }) => ({ rect, label: views[group.active].label })),
    { rect: documents, label: l.documents === 'mdi' ? '多文档 MDI' : views.documents.label },
    ...(ai ? [{ rect: { x: left ? -ai : 1200 - ai, y: 0, width: ai, height }, label: 'AI 助手' }] : []),
  ]) {
    const x = (rect.x + left) * 0.6 + 2,
      y = (rect.y + top) * 0.6 + 38,
      w = rect.width * 0.6 - 4,
      h = rect.height * 0.6 - 4
    g.fillStyle = bg
    g.fillRect(x, y, w, h)
    g.fillStyle = ink
    if (w > 32 && h > 28) g.fillText(label, x + 13, y + 24, w - 24)
    g.globalAlpha = 0.12
    for (let j = 42; j < h - 8; j += 17) g.fillRect(x + 14, y + j, (w - 28) * (0.55 + (j % 4) * 0.09), 5)
    g.globalAlpha = 1
  }
  return c.toDataURL()
}
export { dockViews }
