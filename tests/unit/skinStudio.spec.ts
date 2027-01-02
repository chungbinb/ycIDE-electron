import { it, expect } from 'vitest'
import { builtinSkins } from '../../src/shared/builtinSkins'
import { validateSkin } from '../../src/shared/skin'
import { arrange, groupFor, patchGroup, resizeSplit } from '../../src/shared/workbench/tree'
import {
  copyDraft,
  moveSelection,
  blankDraft,
  treeEdit,
  parentOf,
} from '../../src/renderer/src/workbench/skins/studioModel'

const original = builtinSkins('0.1.10')[0]
const originalJSON = JSON.stringify(original)
it('空白模板保留全部单例，组合、调整、重排和撤销不修改原始皮肤', () => {
  const blank = blankDraft(original)
  expect(arrange(blank.bundle.definition.layout.tree, 1100, 640).groups).toHaveLength(0)
  const initial = copyDraft(original, '测试')
  const moved = moveSelection(initial, ['project', 'property'], { target: 'documents', edge: 'right' })
  const tree = moved.bundle.definition.layout.tree
  const dock = groupFor(tree, 'project')!
  expect(dock.items).toEqual(['project', 'property'])
  const reorder = moveSelection(moved, ['property'], { target: dock.id, edge: 'join', before: 'project' })
  expect(groupFor(reorder.bundle.definition.layout.tree, 'project')!.items).toEqual(['property', 'project'])
  expect(dock.items).toEqual(['project', 'property'])
  const ui = arrange(tree, 1400, 800)
  const divider = ui.dividers.find((v) => v.split.id === parentOf(tree, dock.id)?.id)!
  const next = treeEdit(moved, resizeSplit(tree, divider, divider.at - 44))
  const result = arrange(next.bundle.definition.layout.tree, 1400, 800)
  expect(result.groups.find((v) => v.group.id === dock.id)!.rect.width).toBe(304)
  expect(groupFor(initial.bundle.definition.layout.tree, 'project')!.items).toContain('library')
  expect(JSON.stringify(original)).toBe(originalJSON)
})
it('禁止移动文档区、锁定分区和重复视图，校验菜单、分离窗和窄屏选项', () => {
  const draft = copyDraft(original, '草稿')
  const d = draft.bundle.definition
  const tree = d.layout.tree
  expect(() => moveSelection(draft, [], { target: 'documents', edge: 'right' })).toThrow(/文档区/)
  expect(() => moveSelection(draft, ['project'], { target: 'documents', edge: 'join' })).toThrow(/文档区/)
  expect(() => moveSelection(draft, ['output'], { target: 'bottom', edge: 'join' })).toThrow(/实例/)
  expect(() =>
    treeEdit({ ...draft, locks: ['project'] }, patchGroup(tree, 'project', { collapsed: true }))
  ).toThrow(/锁定/)
  expect(() => treeEdit(draft, { kind: 'documents', id: 'documents' })).toThrow()
  const w = { prefer: 'project', detached: 'accent' }
  expect(() => validateSkin({ ...d, windows: w }, '0.1.10')).not.toThrow()
  expect(() => validateSkin({ ...d, windows: { ...w, detached: 'html' } }, '0.1.10')).toThrow()
  expect(() => validateSkin({ ...d, menus: { order: ['file'], keys: { file: 'E' } } }, '0.1.10')).toThrow()
  expect(arrange(tree, 420, 360).folded).toContain('project')
  expect(arrange(tree, 420, 360, new Set(), 'project').folded).not.toContain('project')
})
