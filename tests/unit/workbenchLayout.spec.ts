// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createEditorLibraries,
  useEditorLibraries,
  type EditorLibraries,
} from '@/components/Editor/editorLibraries'
import { DocumentRevisions } from '@/components/Editor/documentView'
import { useEycProjectSymbols } from '@/languages/eyc/projectSymbols'
import { useUiLayoutStore } from '@/stores/uiLayoutStore'
import {
  groupFor,
  validTree,
  initialTree,
  moveView,
  arrange,
  flipColumns,
  resizeSplit,
  patchGroup,
  type Node,
} from '@/workbench/layout/tree'
import { defaults, layoutKey, legacyBackupKey, loadLayout, validProfile } from '@/workbench/layout/profiles'
import { dockViews, edges, views } from '@/workbench/layout/views'
import { commandState } from '@/workbench/layout/controls'
import {
  withDocuments,
  front,
  arrangeFrames,
  dragFrame,
  fitFrame,
  documentNames,
  frameArea,
  frameBox,
  minFrame,
  saveFrames,
  loadFrames,
} from '@/workbench/layout/mdi'
import { fitWindow, isWindowRect, windowMinimum } from '../../src/shared/workbenchGeometry'
import { CommandRegistry } from '../../src/shared/plugin/commandRegistry'

describe('视图和文档命令', () => {
  it('保存和重排时版本稳定，正文变化后撤回、草稿变化与重开均拒绝旧版本', () => {
    const tracker = new DocumentRevisions()
    const a = { id: 'a', value: '甲', savedValue: '' },
      b = { id: 'b', value: '乙' }
    tracker.sync([a, b])
    const v = tracker.version('a')
    tracker.sync([b, { ...a }])
    expect(tracker.version('a')).toBe(v)
    tracker.sync([{ ...a, value: '甲二' }])
    expect(tracker.version('b')).toBeUndefined()
    tracker.sync([a])
    expect(tracker.version('a')).toBeGreaterThan(v!)
    const reverted = tracker.version('a')!
    tracker.sync([{ ...a, formDraft: { text: '草稿' } }])
    expect(tracker.version('a')).toBeGreaterThan(reverted)
    const draft = tracker.version('a')!
    tracker.sync([])
    tracker.sync([a])
    expect(tracker.version('a')).toBeGreaterThan(draft)
  })
  it('全部内置视图有所有者、最小尺寸和可用宿主', () => {
    for (const view of Object.values(views)) {
      expect(view.minWidth).toBeGreaterThan(0)
      expect(view.minHeight).toBeGreaterThan(0)
      expect(view.placements.length).toBeGreaterThan(0)
      expect(view.owner).toBeTruthy()
    }
    expect(views.form.multiple).toBe(true)
    expect(views.ai.detachable).toBe(true)
    expect(views.terminal.placements).toEqual(['output'])
    expect(views.documents.multiple).toBe(false)
  })
  it('保存、编译、逐过程的启用条件分别匹配文档、编译环境和暂停状态', () => {
    const registered = new Map(['file:save', 'build:compile', 'debug:stepOver'].map((k) => [k, true] as const))
    const idle = { hasFile: false, hasProject: false, paused: false, compiler: false, canBuild: true }
    const states = (options: typeof idle) => Object.values(commandState(registered, options))
    expect(states(idle)).toEqual([false, false, false])
    const project = { ...idle, hasProject: true, compiler: true, hasFile: true }
    expect(states(project)).toEqual([true, true, false])
    expect(states({ ...project, compiler: false })).toEqual([true, false, false])
    expect(states({ ...project, paused: true, canBuild: false })).toEqual([true, false, true])
    registered.delete('build:compile')
    expect(states(project)).toEqual([true, false, false])
  })
  it('重复注册拒绝覆盖，卸载和重载后一次命令仅调用一次', async () => {
    const registry = new CommandRegistry()
    const run = vi.fn()
    const old = registry.register('window:list', run)
    expect(() => registry.register('window:list', run)).toThrow()
    old.dispose()
    await expect(registry.executeLocal('window:list')).rejects.toThrow()
    registry.register('window:list', run)
    old.dispose()
    await registry.execute('window:list')
    expect(run).toHaveBeenCalledTimes(1)
  })
  it('依据文件名和最短的可区分目录消除重名，即使程序集名不同', () => {
    const names = documentNames([
      { id: 'a', label: '程序集1', filePath: 'D:\\甲\\示例\\计算.eyc' },
      { id: 'b', label: '程序集2', filePath: 'D:\\乙\\示例\\计算.eyc' },
      { id: 'c', label: '主窗', filePath: 'D:\\主窗.efw' },
    ])
    expect([...names.values()]).toEqual(['程序集1 · 计算.eyc · 甲/示例', '程序集2 · 计算.eyc · 乙/示例', '主窗'])
  })
})

describe('嵌套分区、停靠和恢复', () => {
  beforeEach(() => {
    localStorage.clear()
    useUiLayoutStore.getState().switchLayout('default', true)
    localStorage.clear()
  })
  it('拒绝重复文档区、未知视图、单例重复、空组、非法尺寸、过深和循环引用', () => {
    const root = initialTree(false)
    expect(validTree(root)).toBe(true)
    if (root.kind !== 'split' || root.second.kind !== 'group') throw Error('默认树损坏')
    const nested = { ...root, id: 'tooDeep' }
    nested.first = nested
    for (const tree of [
      { ...root, second: { id: 'documents', kind: 'documents' } },
      { ...root, first: { id: 'content', kind: 'documents' } },
      { ...root, second: { ...root.second, items: ['project', 'output'] } },
      { ...root, second: { ...root.second, items: ['word', 'output'] } },
      { ...root, second: { ...root.second, items: [] } },
      { ...root, size: NaN },
      { ...root, size: 1, unit: 'ratio' },
      nested,
    ])
      expect(validTree(tree)).toBe(false)
    expect(
      validProfile({ ...defaults('compact'), outputOrder: ['compile', 'compile', 'hint', 'problems', 'debug'] })
    ).toBe(false)
  })
  it('原有的独立底栏可改停到整个工作台的上沿，再移回下沿', () => {
    const root = initialTree(false)
    const top = moveView(root, 'output', { target: root.id, edge: 'top' })
    expect(top).toMatchObject({ kind: 'split', axis: 'y', first: { items: ['output'] } })
    const bottom = moveView(top, 'output', { target: top.id, edge: 'bottom' })
    expect(bottom).toMatchObject({ kind: 'split', axis: 'y', second: { items: ['output'] } })
    expect(validTree(bottom)).toBe(true)
  })
  it('文档与面板均能作为参照，最后一个面板离开时删除空分区，合并不会复制视图', () => {
    let tree = initialTree(false)
    const before = JSON.stringify(tree)
    const right = moveView(tree, 'property', { target: 'documents', edge: 'right' })
    expect(JSON.stringify(tree)).toBe(before)
    const prop = groupFor(right, 'property')!
    tree = moveView(right, 'library', { target: prop.id, edge: 'bottom' })
    expect(validTree(tree)).toBe(true)
    const split = arrange(tree, 1400, 800)
    expect(split.documents.width).toBe(880)
    expect(split.groups.find((g) => g.group.active === 'library')?.rect.y).toBe(300)
    const divider = split.dividers.find((d) => d.split.unit === 'ratio')!
    tree = resizeSplit(tree, divider, 200)
    const tall = arrange(tree, 1400, 1100)
    expect(tall.groups.find((g) => g.group.active === 'library')?.rect.y).toBe(300)
    tree = moveView(tree, 'property', { target: 'primary', edge: 'join', before: 'project' })
    expect(groupFor(tree, 'project')?.items[0]).toBe('property')
    expect(validTree(tree)).toBe(true)
    expect(moveView(tree, 'property', { target: 'gone', edge: 'left' })).toBe(tree)
    expect(flipColumns(flipColumns(tree))).toEqual(tree)
  })
  it('缩窄临时折叠，扩大后仍使用原尺寸，手动收起不被自动展开', () => {
    const tree = initialTree(false)
    expect(arrange(tree, 400, 200).folded).toContain('project')
    expect(arrange(tree, 400, 200).documents.width).toBe(400)
    expect(arrange(tree, 1280, 720).documents.width).toBe(1020)
    const collapsed = patchGroup(tree, 'project', { collapsed: true })
    expect(arrange(collapsed, 1280, 720).documents.width).toBe(1280)
    const hidden = patchGroup(tree, 'git', { active: 'git' })
    expect(arrange(hidden, 1024, 768, new Set(['git'])).groups[0].group.active).toBe('project')
    expect(arrange(hidden, 1024, 768).groups[0].group.active).toBe('git')
  })
  it('连续重排后每个视图只出现一次，正常与极窄尺寸的矩形均在边界以内', () => {
    let tree: Node = initialTree(true)
    for (let i = 0; i < 160; i++) {
      const view = dockViews[i % dockViews.length]
      const target = i % 3 === 0 ? groupFor(tree, dockViews[(i + 1) % dockViews.length])!.id : 'documents'
      tree = moveView(tree, view, { target, edge: i % 3 === 0 ? 'join' : edges[Math.floor(i / 5) % 4] })
      expect(validTree(tree)).toBe(true)
      const width = (i * 237) % 2000,
        height = (i * 157) % 1200
      const result = arrange(tree, width, height)
      for (const r of [result.documents, ...result.groups.map((g) => g.rect)]) {
        expect(Math.min(r.x, r.y, r.width, r.height)).toBeGreaterThanOrEqual(0)
        expect(r.x + r.width).toBeLessThanOrEqual(width)
        expect(r.y + r.height).toBeLessThanOrEqual(height)
      }
    }
  })
  it('初次导入的备份仅含旧布局键，再次启动和复位都不重写备份', () => {
    const side = 'ycide.activityBar.side.v1'
    localStorage.setItem(side, 'right')
    localStorage.setItem('unrelated', '不应保存的内容')
    loadLayout('compact')
    expect(localStorage.getItem(legacyBackupKey)).toBeNull()
    expect(loadLayout('default').layout.activity).toBe('right')
    localStorage.setItem(side, 'left')
    expect(loadLayout('default').layout.activity).toBe('right')
    useUiLayoutStore.getState().switchLayout('default', true)
    expect(loadLayout('default').layout.activity).toBe('left')
    expect(JSON.parse(localStorage.getItem(legacyBackupKey)!)).toEqual({ [side]: 'right' })
  })
  it('只给默认布局迁移旧配置，两个布局的 AI、标签与分隔条独立记忆', () => {
    localStorage.setItem('ycide.activityBar.side.v1', 'right')
    localStorage.setItem('ycide.output.tabs.placement', 'bottom')
    localStorage.setItem('ycide.aiPanel.open.v1', 'true')
    localStorage.setItem('ycide.aiPanel.width.v1', '502')
    expect(loadLayout('default').layout).toMatchObject({
      activity: 'right',
      outputEdge: 'bottom',
      aiWidth: 502,
      aiOpen: true,
    })
    expect(loadLayout('compact').layout).toMatchObject({
      activity: 'left',
      outputEdge: 'top',
      aiWidth: 420,
      aiOpen: false,
    })
    const s = useUiLayoutStore.getState()
    s.changeLayout({ editorEdge: 'left', aiOpen: true })
    s.setSidebarWidth(295)
    s.switchLayout('compact')
    s.changeLayout({ editorEdge: 'right', aiWidth: 412 })
    s.switchLayout('default', true)
    expect(useUiLayoutStore.getState().sidebarWidth).toBe(260)
    s.switchLayout('compact')
    expect(useUiLayoutStore.getState().layout).toMatchObject({ editorEdge: 'right', aiWidth: 412 })
    expect(localStorage.getItem('ycide.activityBar.side.v1')).toBe('right')
    localStorage.setItem(layoutKey('default'), '{}')
    expect(loadLayout('default').layoutWarning).toContain('损坏')
  })
  it('本地存储拒绝写入时保留本次操作并提示', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw Error('quota')
    })
    try {
      useUiLayoutStore.getState().changeLayout({ toolbar: 'bottom' })
      expect(useUiLayoutStore.getState().layout.toolbar).toBe('bottom')
      expect(useUiLayoutStore.getState().layoutWarning).toContain('无法保存')
    } finally {
      spy.mockRestore()
    }
  })
})

describe('子窗口和系统窗口', () => {
  const size = { width: 936, height: 600 }
  const ids = ['a', 'b', 'c']
  it('最小化后跳过排列，唤起时置顶且恢复先前位置，全还原不遗漏', () => {
    const frames = withDocuments([], ids, size)
    frames[1].minimized = true
    const tiled = arrangeFrames(frames, ids, size, 'columns')
    expect(frameBox(tiled[2], size)).toEqual({ x: 468, y: 0, width: 468, height: 600 })
    expect(tiled[1]).toBe(frames[1])
    const back = front(tiled, 'b')
    expect(back[2].id).toBe('b')
    expect(back[2].minimized).toBe(false)
    expect(back[2].normal).toEqual(frames[1].normal)
    expect(
      arrangeFrames(tiled, ids, size, 'restoreAll').every((f) => !f.minimized && !f.maximized && !f.tile)
    ).toBe(true)
    expect(saveFrames('compact', back)).toBe(true)
    expect(loadFrames('compact')).toEqual(back)
  })
  it('平铺空间不足时按可编辑尺寸滚动，缩放不能越过对侧边界', () => {
    const tiny = { width: 480, height: 240 }
    const frames = arrangeFrames(withDocuments([], ids, size), ids, tiny, 'rows')
    expect(frameBox(frames[2], tiny).y).toBe(minFrame.height * 2)
    const area = frameArea(frames, tiny)
    expect(area).toEqual({ width: tiny.width, height: minFrame.height * 3 })
    const last = frames[2]
    const moved = dragFrame(frameBox(last, tiny), area, 'move', 0, -12)
    expect(moved.y).toBe(minFrame.height * 2 - 12)
    const manual = { ...last, normal: moved, tile: undefined }
    expect(frameBox(manual, tiny, area)).toEqual(moved)
    expect(frameBox({ ...manual, maximized: true }, tiny, area)).toEqual({ x: 0, y: 0, ...tiny })
    const columns = arrangeFrames(frames, ids, tiny, 'columns')
    const wide = frameArea(columns, tiny)
    expect(wide).toEqual({ width: minFrame.width * 3, height: tiny.height })
    expect(dragFrame(frameBox(columns[2], tiny), wide, 'move', -20, 0).x).toBe(minFrame.width * 2 - 20)
    expect(frameArea(arrangeFrames(frames, ids, tiny, 'restoreAll'), tiny)).toEqual(tiny)
    const rect = { x: 36, y: 52, width: 500, height: 280 }
    const nw = dragFrame(rect, size, 'nw', 9999, 9999)
    expect(nw.width).toBe(minFrame.width)
    expect(nw.x + nw.width).toBe(rect.x + rect.width)
    expect(nw.y + nw.height).toBe(rect.y + rect.height)
    expect(dragFrame(rect, size, 'move', -600, -100).x).toBe(0)
    expect(fitFrame(rect, tiny)).toEqual({ x: 0, y: 0, ...tiny })
  })
  for (const scale of [1, 1.25, 1.5, 2])
    it('副屏负坐标、热拔和缩放 ' + scale * 100 + '%', () => {
      const width = Math.round(1920 / scale),
        height = Math.round(1040 / scale)
      const other = { x: -width, y: -60, width, height }
      const primary = { x: 0, y: 0, width, height }
      const popup = fitWindow({ x: -3000, y: -2200, width: 1100, height: 920 }, other, windowMinimum.child)
      expect(popup.x).toBe(-width)
      expect(popup.y).toBe(-60)
      const next = fitWindow(popup, primary, windowMinimum.child)
      expect(next.x).toBe(0)
      expect(next.y).toBe(0)
      expect(next.width).toBeLessThanOrEqual(width)
      expect(next.height).toBeLessThanOrEqual(height)
      expect(fitWindow(next, primary, windowMinimum.child)).toEqual(next)
      expect(isWindowRect({ ...popup, x: Infinity })).toBe(false)
    })
})

describe('工作台共享支持库', () => {
  it('二十个文档共用已加载的命令、类型和常量，不扫描未加载的支持库', async () => {
    const api = {
      getList: vi.fn(async () => [{ name: 'core' }, { name: 'off', loaded: false }]),
      getInfo: vi.fn(async () => ({
        name: '核心',
        dataTypes: [{ name: '点' }, { name: '方向', isEnum: true, members: [{ name: '北', value: '0' }] }],
        constants: [{ name: '版本', value: '1' }],
      })),
      getAllCommands: vi.fn(async () => [{ name: '求和' }]),
    }
    const catalog = createEditorLibraries(api)
    const results = await Promise.all(
      Array.from({ length: 20 }, async () => [await catalog.commands(), await catalog.metadata()])
    )
    expect(api.getList).toHaveBeenCalledExactlyOnceWith(true)
    expect(api.getAllCommands).toHaveBeenCalledExactlyOnceWith('windows')
    expect(api.getInfo).toHaveBeenCalledExactlyOnceWith('core')
    expect(results.at(-1)?.[0]).toBe(results[0][0])
    expect(results.at(-1)?.[1]).toBe(results[0][1])
    expect((await catalog.commands()).symbols[0].name).toBe('求和')
    expect((await catalog.metadata()).types.map((type) => type.name)).toEqual(['点'])
    expect((await catalog.metadata()).constants.map((item) => item.name)).toEqual(['方向.北', '版本'])
  })

  it('跨工程、跨平台和支持库变更都会更新，旧结果不回填，卸载释放监听', async () => {
    let reload!: () => void
    let resolveOld!: (items: { name: string }[]) => void
    const stale = new Promise<{ name: string }[]>((resolve) => {
      resolveOld = resolve
    })
    const dispose = vi.fn()
    const getAllCommands = vi
      .fn(async (platform: string) => [{ name: '新-' + platform }])
      .mockReturnValueOnce(stale)
    const on = vi.fn((_event: string, cb: () => void) => {
      reload = cb
      return dispose
    })
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('api', { on, library: { getAllCommands } })
    const root = createRoot(document.createElement('div'))
    let current!: EditorLibraries
    function Probe({ project, platform }: { project: string; platform: string }) {
      current = useEditorLibraries(project, platform)
      return null
    }
    const show = (project: string, platform: string) =>
      act(() => root.render(createElement(Probe, { project, platform })))
    try {
      await show('甲', 'windows')
      const first = current
      const pending = first.commands()
      await show('甲', 'windows')
      expect(current).toBe(first)
      await act(() => reload())
      expect(current).not.toBe(first)
      expect((await current.commands()).items[0].name).toBe('新-windows')
      resolveOld([{ name: '旧' }])
      await pending
      expect((await current.commands()).items[0].name).toBe('新-windows')
      await show('乙', 'windows')
      await current.commands()
      await show('乙', 'linux')
      expect((await current.commands()).items[0].name).toBe('新-linux')
      expect(getAllCommands).toHaveBeenCalledTimes(4)
      expect(on).toHaveBeenCalledExactlyOnceWith('library:loaded', expect.any(Function))
    } finally {
      await act(() => root.unmount())
      vi.unstubAllGlobals()
    }
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('失败的支持库请求不缓存，重试后读取新结果', async () => {
    const getList = vi.fn(async () => []).mockRejectedValueOnce(Error('库不可用'))
    const getAllCommands = vi.fn(async () => []).mockRejectedValueOnce(Error('命令不可用'))
    const libraries = createEditorLibraries({ getList, getInfo: vi.fn(), getAllCommands })
    await expect(libraries.metadata()).rejects.toThrow('库不可用')
    await expect(libraries.commands()).rejects.toThrow('命令不可用')
    expect((await libraries.metadata()).types).toEqual([])
    expect((await libraries.commands()).symbols).toEqual([])
    expect(getList).toHaveBeenCalledTimes(2)
    expect(getAllCommands).toHaveBeenCalledTimes(2)
  })
})

it('首次索引等待窗口与源码，切换工程后旧目录迟到不覆盖新结果，空目录也能结束等待', async () => {
  let finishOld!: (names: string[]) => void
  let finishForm!: (content: string) => void
  const oldDir = new Promise<string[]>((resolve) => { finishOld = resolve })
  const form = new Promise<string>((resolve) => { finishForm = resolve })
  const tabs: never[] = []
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('api', {
    on: () => () => {},
    library: { getWindowUnits: async () => [] },
    file: {
      readDir: async (dir: string) =>
        dir === '甲' ? oldDir : dir === '乙' ? ['乙.epp', '乙.eyc', '乙窗.efw'] : null,
    },
    project: {
      parseEpp: async () => ({ files: [{ fileName: '乙.eyc' }] }),
      readFile: async (file: string) =>
        file.endsWith('乙窗.efw') ? form : file.endsWith('.efw') ? '{"name":"甲窗"}' : '.程序集 乙',
    },
  })
  const root = createRoot(document.createElement('div'))
  let data!: ReturnType<typeof useEycProjectSymbols>['shared']
  function Probe({ dir }: { dir: string }) {
    data = useEycProjectSymbols({ tabs, debouncedTabs: tabs, projectDir: dir, targetPlatform: 'windows' }).shared
    return null
  }
  const show = (dir: string) => act(() => root.render(createElement(Probe, { dir })))
  try {
    await show('甲')
    expect(data.initialIndexPending).toBe(true)
    await show('乙')
    expect(data.projectSources).toHaveLength(1)
    expect(data.initialIndexPending).toBe(true)
    await act(async () => finishForm('{"name":"乙窗"}'))
    expect(data.initialIndexPending).toBe(false)
    expect(data.projectWindows.map((w) => w.name)).toEqual(['乙窗'])
    await act(async () => finishOld(['甲窗.efw']))
    expect(data.projectWindows.map((w) => w.name)).toEqual(['乙窗'])
    await show('空')
    expect(data.initialIndexPending).toBe(false)
    expect(data.projectWindows).toEqual([])
    expect(data.projectSources).toEqual([])
  } finally {
    await act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
