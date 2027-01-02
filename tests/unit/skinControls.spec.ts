// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import type { ResolvedMenu } from '../../src/shared/plugin/contributions'
import type { EditorTab } from '../../src/renderer/src/components/Editor/Editor'
import { arrangeMenus } from '../../src/renderer/src/components/TitleBar/TitleBar'
import { openAssemblies } from '../../src/renderer/src/workbench/skins/SourceNavigation'
import { canRearrange, watchAppearance } from '../../src/renderer/src/workbench/skins/appearance'
import { distribute } from '../../src/renderer/src/workbench/skins/designTools'

describe('皮肤引用宿主能力', () => {
  it('排序不删除宿主入口，扩展不能启用停用命令、移除禁用条件或改动快捷键', () => {
    const save = {
      kind: 'command' as const,
      command: 'file:save',
      label: '保存',
      enabled: false,
      shortcut: 'Ctrl+S',
    }
    const recovery = { kind: 'command' as const, command: 'view:skins', label: '皮肤与布局…', enabled: true }
    const source: ResolvedMenu[] = [
      { id: 'file', label: '文件', items: [save] },
      { id: 'view', label: '查看', items: [recovery] },
      { id: 'database', label: '数据库', items: [] },
      { id: 'extension', label: '用户插件', items: [recovery] },
    ]
    const menus = arrangeMenus(
      source,
      { order: ['view', 'file'], prefixKeys: true, extra: { view: ['view:skins', 'file:save', 'git:open'] } },
      new Map([
        [save.command, save],
        [recovery.command, recovery],
      ])
    )
    expect(menus.map((g) => g.label)).toEqual(['V.查看', 'F.程序', '用户插件'])
    expect(menus[0].items).toEqual([recovery, { kind: 'separator' }, save])
    expect(source[1].items).toEqual([recovery])
  })
  it('导航只解析打开源码，以未保存声明为准并保留源码行号', () => {
    const tab: EditorTab = {
      id: 'a',
      label: '程序.eyc',
      language: 'eyc',
      savedValue: '',
      value: '.版本 2\n.程序集 主程序集\n.子程序 计算, 整数型\n返回 (1)\n.子程序 调用',
    }
    const form = { ...tab, language: 'efw', id: 'view' }
    const first = openAssemblies([tab, form])
    expect(first).toMatchObject([
      {
        name: '主程序集',
        line: 2,
        methods: [
          { name: '计算', line: 3 },
          { name: '调用', line: 5 },
        ],
      },
    ])
    expect(openAssemblies([tab])[0]).toBe(first[0])
    const other = { ...tab, id: 'b', value: '.子程序 未归组' }
    tab.value = tab.value.replace('计算', '修改后')
    const updated = openAssemblies([tab, other])
    expect(updated[0].methods[0].name).toBe('修改后')
    expect(updated[1]).toMatchObject({ name: other.label, methods: [{ name: '未归组', line: 1 }] })
    expect(openAssemblies([other])).toHaveLength(1)
  })
  it('不同尺寸组件按边缘水平或垂直等距，首尾位置、原始选区和次序不变', () => {
    const controls = [
      { id: 'b', left: 16, top: 37, width: 13, height: 19 },
      { id: 'c', left: 65, top: 80, width: 17, height: 21 },
      { id: 'a', left: 2, top: 3, width: 10, height: 12 },
    ]
    const before = JSON.stringify(controls)
    expect(Object.fromEntries(distribute(controls, true))).toEqual({ a: 2, b: 32, c: 65 })
    expect(Object.fromEntries(distribute(controls, false))).toEqual({ a: 3, b: 38, c: 80 })
    expect(distribute(controls.slice(1), true).size).toBe(0)
    expect(JSON.stringify(controls)).toBe(before)
  })
  it('同窗重复挂载、关闭取消或输入法组字时不提前结束保护', () => {
    const release = watchAppearance(window),
      second = watchAppearance(window)
    try {
      release()
      release()
      window.dispatchEvent(new Event('beforeunload'))
      document.dispatchEvent(new Event('compositionstart'))
      expect(canRearrange()).toBe(false)
      document.dispatchEvent(new Event('compositionend'))
      expect(canRearrange()).toBe(true)
    } finally {
      second()
    }
  })
})
