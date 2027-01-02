import { StudioWelcome } from './StudioWelcome'
import { StudioIcons } from './StudioIcons'
import { toolbarOptions } from '../layout/profiles'
import { corners } from './corners'
import { StudioBackgrounds } from './StudioBackgrounds'
import { arrangeMenus, useWorkbenchMenus } from '../../components/TitleBar/TitleBar'
import { useEffect, useState, useRef, type KeyboardEvent } from 'react'
import {
  validateSkin,
  skinFinishes,
  toolbarIconStyles,
  checkSkinLayout,
  defaultSkinId,
  type SkinBundle,
  type BackgroundArea,
  type SkinDefinition,
  type SkinCommand,
} from '../../../../shared/skin'
import { groupFor, patchGroup, update, type Node, type Drop } from '../../../../shared/workbench/tree'
import { views, edges, edgeLabels, type DockView, type Edge } from '../../../../shared/workbench/views'
import { WorkbenchDialog } from '../layout/LayoutDialog'
import Icon from '../../components/Icon/Icon'
import { unwrap, errorText, loadBundle } from './useSkins'
import {
  copyDraft,
  blankDraft,
  treeEdit,
  moveSelection,
  parentOf,
  previewImage,
  dockViews,
  type Draft,
} from './studioModel'
import StudioCanvas from './StudioCanvas'
import { StudioCommands, readPNG } from './StudioCommands'
import './studio.css'

const key = 'ycide.skinStudio.v1'
const recovery = key + '.recovery'
const names: Record<string, string> = {
  project: 'module',
  library: 'library',
  property: 'property',
  git: 'source-control',
  output: 'listbox',
  plugins: 'extension',
  libraries: 'library-manager',
  themes: 'toolbox',
}
function restore(id: string) {
  try {
    const obj = JSON.parse(localStorage.getItem(id) || 'null') as Draft
    checkSkinLayout(obj.bundle.definition.layout)
    if (
      !Array.isArray(obj.locks) ||
      !obj.bundle.images ||
      !obj.bundle.definition.manifest?.name ||
      (obj.bundle.definition.toolbars &&
        !obj.bundle.definition.toolbars.rows?.every((row) => Array.isArray(row)))
    )
      return
    return obj
  } catch {
    return
  }
}
type Scene = '分离窗' | '编辑' | '调试' | '编译' | '报错' | '起始页'
export default function SkinStudio({
  source,
  exit,
  hidden,
  tryDraft,
  applySaved,
}: {
  hidden: boolean
  applySaved: (id: string) => Promise<void>
  tryDraft: (bundle: SkinBundle) => Promise<void>
  source: SkinBundle
  exit: (id?: string) => void
}) {
  const [draft, set] = useState(() =>
    !source.builtin
      ? { bundle: source, locks: [] }
      : copyDraft(source, source.definition.manifest.name.slice(0, 32) + ' · 副本')
  )
  const [past, back] = useState<Draft[]>([]),
    [future, forward] = useState<Draft[]>([])
  const [saved, mark] = useState(draft)
  const [warning, warn] = useState(''),
    [notice, tell] = useState('')
  const [targetTool, locateTool] = useState<{ row: number; id: string }>()
  const [area, selectArea] = useState<BackgroundArea>('workbench')
  const [selected, pick] = useState<DockView[]>(() => [
    groupFor(source.definition.layout.tree, 'project')?.active ?? 'project',
  ])
  const dragged = useRef<DockView[]>([])
  const [zoom, scale] = useState(100),
    [width, size] = useState(1220)
  const [mode, scene] = useState<Scene>('编辑')
  const [simulation, simulate] = useState('跟随配色'),
    [preview, look] = useState(false),
    [panel, inspect] = useState('布局')
  const [themes, list] = useState<string[]>([]),
    [version, host] = useState(source.definition.manifest.minHost)
  const [busy, wait] = useState(false)
  const [recover, recoverable] = useState(() => restore(recovery))
  const [pending, ask] = useState<{ message: string; action: () => void }>()
  const api = window.api.skins
  const { definition: d, images } = draft.bundle,
    l = d.layout,
    tree = l.tree,
    v = selected[0],
    g = v && groupFor(tree, v),
    parent = parentOf(tree, g?.id || 'documents')
  const dirty = draft !== saved
  const { commands, baseMenus } = useWorkbenchMenus({
    fileCount: 1,
    actions: {},
    hasOpenFile: true,
    hasWorkspace: true,
    hasProject: true,
  })
  const previewMenus = arrangeMenus(baseMenus, d.menus, commands)
  const missing = [
    ...new Set(
      [...(d.toolbars?.rows.flat() || []), ...Object.values(d.menus?.extra || {}).flat()].filter(
        (v) => v.includes(':') && !commands.has(v)
      )
    ),
  ]
  const unreachable = !!d.toolbars && l.toolbar === 'hidden'
  const differences = [
    ...Object.keys(d.menus?.extra ?? {})
      .filter((id) => !previewMenus.some((m) => m.id === id))
      .map((id) => '菜单组 ' + id + ' 没有启用，附加命令不会显示。'),
    ...missing.map((id) => '插件或命令不可用　' + id),
    ...(unreachable ? ['工具栏已隐藏，自定义按钮无法从工具栏访问。'] : []),
    ...(d.theme && themes.length && !themes.includes(d.theme.base)
      ? ['本机缺少主题 ' + d.theme.base + '，将沿用当前配色。']
      : []),
    '系统边框由操作系统绘制，独立窗预览只显示内部标题。',
    '未安装的字体会使用本机后备字体，控件文字宽度可能不同。',
    '示例命令不执行，实际可用项取决于插件和项目状态。',
  ]
  useEffect(() => {
    void window.api.theme.getList().then(list)
    void window.api.about.getInfo().then((x) => host(x.appVersion))
  }, [])
  useEffect(() => {
    if (recover) return
    function persist() {
      try {
        if (dirty) localStorage.setItem(recovery, JSON.stringify(draft))
        else localStorage.removeItem(recovery)
      } catch {
        warn('自动恢复空间不足，请先导出皮肤包。')
      }
    }
    // 拖动背景参数时合并包含大图的连续写入。
    if (dirty && d.style?.backgrounds) {
      const timer = window.setTimeout(persist, 250)
      window.addEventListener('beforeunload', persist)
      return () => {
        window.clearTimeout(timer)
        window.removeEventListener('beforeunload', persist)
      }
    }
    persist()
  }, [draft, dirty, recover])
  function reset(next: Draft, modified = false) {
    back([])
    forward([])
    set(next)
    if (!modified) mark(next)
    scene('编辑')
    scale(100)
    simulate('跟随配色')
    size(1220)
    pick([groupFor(next.bundle.definition.layout.tree, 'project')?.active ?? 'project'])
    warn('')
    tell('')
    inspect('布局')
    locateTool(undefined)
    recoverable(undefined)
  }
  function change(next: Draft) {
    if (next === draft || busy || preview || pending || recover) return
    back([...past.slice(-59), draft])
    forward([])
    set(next)
    warn('')
    tell('')
  }
  function patch(fields: Partial<SkinDefinition>, resources = images) {
    change({ ...draft, bundle: { ...draft.bundle, definition: { ...d, ...fields }, images: resources } })
  }
  const layout = (p: Partial<typeof l>) => patch({ layout: { ...l, ...p } })
  function undo(redo = false) {
    const stack = redo ? future : past
    const next = stack[stack.length - 1]
    if (!next || busy || preview) return
    if (redo) {
      forward(stack.slice(0, -1))
      back([...past, draft])
    } else {
      back(stack.slice(0, -1))
      forward([...future, draft])
    }
    set(next)
    warn('')
    tell('')
  }
  function guard(action: () => void) {
    if (!dirty) action()
    else ask({ message: '当前修改尚未保存，是否放弃这些修改？', action })
  }
  function close() {
    if (busy) return
    if (recover) {
      exit()
      return
    }
    if (pending) {
      ask(undefined)
      return
    }
    if (preview) {
      look(false)
      return
    }
    guard(() => exit())
  }
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(draft))
      localStorage.removeItem(recovery)
      mark(draft)
      tell('草稿已保存到本机，当前工作台未改变。')
      warn('')
      return true
    } catch {
      warn('本机草稿空间不足，请缩小图片或直接导出。')
      return false
    }
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    wait(true)
    warn('')
    tell('')
    try {
      await fn()
    } catch (err) {
      warn(errorText(err))
    } finally {
      wait(false)
    }
  }
  const problem = (() => {
    try {
      validateSkin(d, version, new Set(Object.keys(images)))
      return ''
    } catch (e) {
      return errorText(e)
    }
  })()
  const editable = !source.builtin && source.definition.manifest.id === d.manifest.id
  function publish(install: boolean | 'apply') {
    void run(async () => {
      if (problem) throw Error(problem)
      const bundle = { ...draft.bundle, images: { ...images, 'preview.png': previewImage(d) } }
      if (install) {
        const direct = install === 'apply'
        if (!direct && editable && d.manifest.name === source.definition.manifest.name)
          bundle.definition = {
            ...d,
            manifest: { ...d.manifest, name: d.manifest.name.slice(0, 32) + ' · 副本' },
          }
        const id = unwrap(await api.saveDesign(bundle, direct ? source.definition.manifest.id : undefined))
        if (direct) await applySaved(id)
        localStorage.removeItem(recovery)
        if (!direct) exit(id)
      } else if (unwrap(await api.exportDesign(bundle))) tell('已导出皮肤包。')
    })
  }
  const iconKey = targetTool?.row === -1 ? targetTool.id : 'activity:resource-view'
  function replaceIcon(file?: File) {
    void run(async () => {
      const workbenchIcons = { ...d.style?.workbenchIcons }
      const next = { ...images }
      if (file) {
        const name = 'icons/' + iconKey.replace(':', '-') + '.png'
        next[name] = await readPNG(file, 128)
        workbenchIcons[iconKey] = name
      } else delete workbenchIcons[iconKey]
      patch({ style: { ...d.style, workbenchIcons } }, next)
    })
  }
  function upload(file: File, id: SkinCommand) {
    void run(async () => {
      const png = await readPNG(file, 128)
      const name = 'icons/' + id.replace(':', '-') + '.png'
      patch({ style: { ...d.style, icons: { ...d.style?.icons, [id]: name } } }, { ...images, [name]: png })
    })
  }
  function move(spot: Drop, items = selected) {
    try {
      change(moveSelection(draft, items, spot))
      pick(items)
    } catch (e) {
      warn(errorText(e))
    }
  }
  function resize(n: Node) {
    try {
      change(treeEdit(draft, n))
    } catch (e) {
      warn(errorText(e))
    }
  }
  function select(item?: DockView, multi = false) {
    if (preview) return
    inspect('布局')
    warn('')
    if (!item) {
      pick([])
      return
    }
    if (multi) {
      pick(selected.includes(item) ? selected.filter((x) => x !== item) : [...selected, item])
      return
    }
    pick([item])
    const group = groupFor(tree, item)
    if (group && (group.collapsed || group.active !== item))
      resize(patchGroup(tree, item, { collapsed: false, active: item }))
  }
  function start(item: DockView) {
    dragged.current = selected.includes(item) ? selected : [item]
    pick(dragged.current)
  }
  function keyboard(e: KeyboardEvent) {
    e.stopPropagation()
    if (busy || pending || recover) return
    if (preview) return
    if (e.ctrlKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      save()
      return
    }
    if ((e.target as HTMLElement).matches('input,select,textarea')) return
    if (e.ctrlKey && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault()
      undo(e.key === 'y' || e.shiftKey)
      return
    }
    if (e.key === 'Delete') {
      if (v) resize(patchGroup(tree, v, { collapsed: true }))
      else warn('唯一文档区不能删除。')
    }
    if (e.altKey && e.key.startsWith('Arrow')) {
      e.preventDefault()
      move({ target: 'documents', edge: e.key.slice(5).toLowerCase() as Edge })
    }
  }
  function branch(n: Node, depth = 0): React.ReactNode {
    if (n.kind === 'split')
      return (
        <div key={n.id}>
          <div className="st-branch" style={{ paddingLeft: depth * 10 + 8 }}>
            ⌄　{n.axis === 'x' ? '左右分割' : '上下分割'}
            <small>{n.unit === 'ratio' ? Math.round(n.size * 100) + '%' : n.size + ' px'}</small>
          </div>
          {branch(n.first, depth + 1)}
          {branch(n.second, depth + 1)}
        </div>
      )
    if (n.kind === 'documents')
      return (
        <button
          className="st-leaf"
          aria-pressed={!v}
          style={{ paddingLeft: depth * 10 + 10 }}
          onClick={() => select()}
        >
          <Icon name="new-document" size={16} />
          文档区<small>唯一</small>
        </button>
      )
    return (
      <div>
        {n.items.map((item) => (
          <button
            key={item}
            data-view={item}
            aria-pressed={selected.includes(item)}
            className="st-leaf"
            style={{ paddingLeft: depth * 10 + 10 }}
            draggable={!draft.locks.includes(item)}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', item)
              start(item)
            }}
            onClick={(e) => select(item, e.ctrlKey || e.metaKey)}
            onDragOver={(e) => {
              e.preventDefault()
              e.currentTarget.dataset.insert = 'true'
            }}
            onDragLeave={(e) => delete e.currentTarget.dataset.insert}
            onDrop={(e) => {
              e.preventDefault()
              delete e.currentTarget.dataset.insert
              move({ target: n.id, edge: 'join', before: item }, dragged.current)
            }}
          >
            <Icon name={names[item]} size={16} />
            {views[item].label}
            <small>
              {draft.locks.includes(item) ? '锁定' : n.collapsed ? '隐藏' : item === n.active ? '●' : ''}
            </small>
          </button>
        ))}
      </div>
    )
  }
  function options<T extends string>(
    label: string,
    value: T,
    labels: Partial<Record<T, string>>,
    apply: (value: T) => void
  ) {
    return (
      <label>
        {label}
        <select aria-label={label} value={value} onChange={(e) => apply(e.target.value as T)}>
          {Object.entries<string | undefined>(labels).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  function toggle(label: string, value: boolean, apply: (b: boolean) => void) {
    return (
      <label>
        {label}
        <input type="checkbox" checked={value} onChange={(e) => apply(e.target.checked)} />
      </label>
    )
  }
  const locks = draft.locks
  const locked = !!v && selected.every((i) => locks.includes(i))
  const w = d.windows
  const win = (fields: SkinDefinition['windows']) => patch({ windows: { ...w, ...fields } })
  if (hidden) return null
  return (
    <WorkbenchDialog title="可视化皮肤设计器" className="skin-studio" close={close}>
      <div className="studio" onKeyDown={keyboard} onKeyUp={(e) => e.stopPropagation()}>
        <div className="st-top" inert={!!(pending || recover || busy)}>
          {!preview && (
            <>
              <button
                onClick={() =>
                  guard(() => void run(async () => reset(blankDraft(await loadBundle(defaultSkinId)))))
                }
              >
                <Icon name="new-document" size={15} />
                新建
              </button>
              <button
                onClick={() => {
                  const obj = restore(key)
                  if (obj) guard(() => reset(obj))
                  else warn('没有可打开的本机草稿。')
                }}
              >
                打开草稿
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    const bundle = unwrap(await api.openDesign())
                    if (bundle)
                      guard(() => {
                        reset({ bundle, locks: [] })
                        tell('已导入设计。加入皮肤库时如有同名项，请更改名称。')
                      })
                  })
                }
              >
                <Icon name="open-folder" size={16} />
                导入
              </button>
              <button onClick={save}>
                <Icon name="save" size={16} />
                保存草稿
              </button>
              <i />
              <button aria-label="撤销" title="撤销 Ctrl+Z" disabled={!past.length} onClick={() => undo()}>
                <Icon name="undo" size={16} />
              </button>
              <button
                aria-label="重做"
                title="重做 Ctrl+Y"
                disabled={!future.length}
                onClick={() => undo(true)}
              >
                <Icon name="redo" size={16} />
              </button>
            </>
          )}
          <strong>
            {d.manifest.name}
            {dirty ? ' *' : ''}
          </strong>
          <button aria-pressed={preview} onClick={() => look(!preview)}>
            {preview ? '退出样例' : '放大样例'}
          </button>
          {!preview && (
            <>
              <button
                title="在当前工程预览，Esc 返回设计器"
                disabled={busy || !!problem}
                onClick={() => void run(() => tryDraft(draft.bundle))}
              >
                预览
              </button>
              <button disabled={busy || !!problem} onClick={() => publish(false)}>
                导出皮肤包
              </button>
              {editable && (
                <button className="st-main" disabled={busy || !!problem} onClick={() => publish('apply')}>
                  保存并应用
                </button>
              )}
              <button
                className={editable ? '' : 'st-main'}
                disabled={busy || !!problem}
                onClick={() => publish(true)}
              >
                另存到皮肤库
              </button>
            </>
          )}
        </div>
        <div className="st-body" inert={!!(pending || recover || busy)}>
          {!preview && (
            <div className="st-side st-left">
              <h3>视图与布局</h3>
              <div className="st-tree">{branch(tree)}</div>
              <div className="st-tip">
                拖动视图到画布边缘可分割，中间合并为标签。Ctrl 多选，Alt + 方向键移动。
              </div>
            </div>
          )}
          <div className="st-center">
            <div className="st-controls">
              <details>
                <summary>预览差异{missing.length ? ' (' + missing.length + ')' : ''}</summary>
                <div>
                  {differences.map((text) => (
                    <p key={text}>{text}</p>
                  ))}
                </div>
              </details>
              <select aria-label="样例状态" value={mode} onChange={(e) => scene(e.target.value as Scene)}>
                {['编辑', '起始页', '编译', '调试', '报错', '分离窗'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select aria-label="画布宽度" value={width} onChange={(e) => size(+e.target.value)}>
                {[640, 1024, 1220, 1440, 1920].map((x) => (
                  <option value={x} key={x}>
                    {x} px
                  </option>
                ))}
              </select>
              <select aria-label="配色模拟" value={simulation} onChange={(e) => simulate(e.target.value)}>
                {['跟随配色', '浅色模拟', '深色模拟'].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <span />
              <button aria-label="缩小" onClick={() => scale(Math.max(40, zoom - 10))}>
                −
              </button>
              <button title="适应画布" onClick={() => scale(100)}>
                {zoom}%
              </button>
              <button aria-label="放大" onClick={() => scale(Math.min(200, zoom + 10))}>
                ＋
              </button>
            </div>
            <StudioCanvas
              editTool={(row, id) => {
                look(false)
                locateTool({ row, id })
                inspect(row < 0 ? '图标' : '命令')
              }}
              menus={previewMenus}
              bundle={draft.bundle}
              {...{ selected, preview, mode, simulation, zoom, width, select, start, resize }}
              drop={(spot) => move(spot, dragged.current)}
            />
          </div>
          {!preview && (
            <div className="st-side st-right">
              <div className="st-pair">
                {['布局', '外观', '背景', '命令', '图标', '欢迎页'].map((k) => (
                  <button
                    key={k}
                    aria-pressed={panel === k}
                    onClick={() => {
                      inspect(k)
                      if (k === '欢迎页') scene('起始页')
                      else if (panel === '欢迎页') scene('编辑')
                    }}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <label>
                皮肤名称
                <input
                  aria-label="皮肤名称"
                  value={d.manifest.name}
                  maxLength={40}
                  onChange={(e) => patch({ manifest: { ...d.manifest, name: e.target.value } })}
                />
              </label>
              {panel === '欢迎页' && (
                <StudioWelcome
                  bundle={draft.bundle}
                  run={run}
                  save={(welcome, images) => {
                    patch({ welcome }, images)
                    scene('起始页')
                  }}
                />
              )}
              {panel === '布局' && (
                <>
                  <h4>
                    {selected.length > 1
                      ? '已选 ' + selected.length + ' 个视图'
                      : views[v || 'documents'].label}
                  </h4>
                  {v && g && (
                    <>
                      <div className="st-pair">
                        <button
                          onClick={() =>
                            change({
                              ...draft,
                              locks: locked
                                ? locks.filter((i) => !selected.includes(i))
                                : [...new Set([...locks, ...selected])],
                            })
                          }
                        >
                          {locked ? '解锁' : '锁定'}
                        </button>
                        <button onClick={() => resize(patchGroup(tree, v, { collapsed: !g.collapsed }))}>
                          {g.collapsed ? '显示分组' : '隐藏分组'}
                        </button>
                      </div>
                      {options('标签对齐', g.edge, { ...edgeLabels, activity: '活动栏' }, (edge) =>
                        resize(patchGroup(tree, v, { edge }))
                      )}
                      <div className="st-pair">
                        {edges.map((edge) => (
                          <button
                            key={edge}
                            title={'移至文档区' + edgeLabels[edge]}
                            onClick={() => move({ target: 'documents', edge })}
                          >
                            {edgeLabels[edge]}
                          </button>
                        ))}
                      </div>
                      <label>
                        合并至
                        <select value="" onChange={(e) => move({ target: e.target.value, edge: 'join' })}>
                          <option value="" disabled>
                            选择标签组
                          </option>
                          {dockViews
                            .map((item) => groupFor(tree, item)!)
                            .filter((group) => group.id !== g.id)
                            .filter((a, i, all) => all.indexOf(a) === i)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {views[x.active].label}
                              </option>
                            ))}
                        </select>
                      </label>
                    </>
                  )}
                  {parent && (
                    <>
                      <label>
                        分割尺寸
                        <input
                          type="number"
                          min={1}
                          max={parent.unit === 'ratio' ? 99 : 10000}
                          value={parent.unit === 'ratio' ? Math.round(parent.size * 100) : parent.size}
                          onChange={(e) =>
                            resize(
                              update(tree, parent.id, () => ({
                                ...parent,
                                size: +e.target.value / (parent.unit === 'ratio' ? 100 : 1),
                              }))
                            )
                          }
                        />
                        {parent.unit === 'ratio' ? '%' : 'px'}
                      </label>
                      <button
                        onClick={() =>
                          resize(update(tree, parent.id, () => ({ ...parent, unit: 'ratio', size: 0.5 })))
                        }
                      >
                        均分相邻区域
                      </button>
                    </>
                  )}
                  <h4>工作台</h4>
                  {options('文档模式', l.documents, { tabs: '标签页', mdi: '多文档 MDI' }, (documents) =>
                    layout({ documents })
                  )}
                  {options(
                    '工具栏',
                    l.toolbar,
                    toolbarOptions(d.style?.finish === 'liquid' || l.toolbar === 'dock'),
                    (toolbar) => layout({ toolbar })
                  )}
                  {options(
                    '工具栏对齐',
                    d.style?.toolbarAlign ??
                      (['liquid', 'macos'].includes(d.style?.finish ?? '') ? 'center' : 'left'),
                    { left: '左对齐', center: '居中' },
                    (toolbarAlign) => patch({ style: { ...d.style, toolbarAlign } })
                  )}
                  {options(
                    '窄屏优先',
                    w?.prefer || '',
                    {
                      '': '文档区',
                      ...Object.fromEntries(dockViews.map((i) => [i, views[i].label])),
                    } as Record<DockView | '', string>,
                    (i) => {
                      const { prefer: _prefer, ...rest } = w || {}
                      patch({ windows: i ? { ...rest, prefer: i } : rest })
                    }
                  )}
                  {toggle('活动栏', l.showActivity, (showActivity) => layout({ showActivity }))}
                  {toggle('状态栏', l.status, (status) => layout({ status }))}
                  {toggle('AI 修改预览', !!d.editor?.inlineReview, (inlineReview) =>
                    patch({ editor: { ...d.editor, inlineReview } })
                  )}
                  {toggle('AI 助手', l.aiOpen, (aiOpen) => layout({ aiOpen }))}
                  {l.aiOpen &&
                    options('助手位置', l.aiSide, { left: '左侧', right: '右侧' }, (aiSide) =>
                      layout({ aiSide })
                    )}
                </>
              )}
              {panel === '背景' && (
                <StudioBackgrounds
                  area={area}
                  select={selectArea}
                  bundle={draft.bundle}
                  patch={patch}
                  run={run}
                />
              )}
              {panel === '命令' && (
                <StudioCommands
                  target={targetTool?.row === -1 ? undefined : targetTool}
                  commands={commands}
                  {...{ d, patch, images, upload }}
                />
              )}
              {panel === '图标' && (
                <StudioIcons
                  bundle={draft.bundle}
                  id={iconKey}
                  choose={(id) => locateTool({ row: -1, id })}
                  change={replaceIcon}
                />
              )}
              {panel === '外观' && (
                <>
                  <h4>窗口与配色</h4>
                  <label>
                    主题配色
                    <select
                      value={d.theme?.base || ''}
                      onChange={(e) => {
                        if (e.target.value) patch({ theme: { base: e.target.value } })
                        else {
                          const { theme: _theme, ...rest } = d
                          change({ ...draft, bundle: { ...draft.bundle, definition: rest } })
                        }
                      }}
                    >
                      <option value="">跟随当前主题</option>
                      {themes.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    强调色
                    <input
                      type="color"
                      value={d.theme?.colors?.['--accent']?.slice(0, 7) || '#3977da'}
                      onChange={(e) =>
                        patch({
                          theme: {
                            base: '默认浅色',
                            ...d.theme,
                            colors: { ...d.theme?.colors, '--accent': e.target.value },
                          },
                        })
                      }
                    />
                  </label>
                  {options('界面风格', d.style?.finish || 'flat', skinFinishes, (finish) =>
                    patch({
                      style: { ...d.style, finish },
                      ...(finish !== 'liquid' && l.toolbar === 'dock'
                        ? { layout: { ...l, toolbar: 'bottom' } }
                        : {}),
                    })
                  )}
                  <label className="st-wall-value">
                    图标大小
                    <input
                      type="range"
                      aria-label="图标大小"
                      min={14}
                      max={24}
                      value={d.style?.iconSize ?? 16}
                      onChange={(e) => patch({ style: { ...d.style, iconSize: Number(e.target.value) } })}
                    />
                    <span>{d.style?.iconSize ?? 16}px</span>
                  </label>
                  {options('图标样式', d.style?.iconStyle ?? 'skin', toolbarIconStyles, (iconStyle) =>
                    patch({ style: { ...d.style, iconStyle } })
                  )}
                  <button onClick={() => inspect('命令')}>替换单个工具栏图标…</button>
                  <button onClick={() => inspect('图标')}>活动栏、项目树与文档标签图标…</button>
                  {corners.map(([key, label, fallback, max]) => {
                    if (key === 'tileRadius' && (d.style?.iconStyle ?? 'skin') !== 'skin') return null
                    if (key !== 'radius' && d.style?.finish !== 'liquid') return null
                    if ((key === 'dockRadius' || key === 'tileRadius') && l.toolbar !== 'dock') return null
                    const value =
                      d.style?.[key] ?? (key === 'dockRadius' ? d.style?.panelRadius : undefined) ?? fallback
                    return (
                      <label className="st-wall-value" key={key}>
                        {label}
                        <input
                          aria-label={label}
                          type="range"
                          min={0}
                          max={max}
                          value={value}
                          onChange={(e) => {
                            const style = { ...d.style, [key]: Number(e.target.value) }
                            if (key === 'panelRadius') delete style.dockRadius
                            patch({ style })
                          }}
                        />
                        <span>{value}px</span>
                      </label>
                    )
                  })}
                  {options('窗口标题', w?.title || 'merged', { merged: '合并', separate: '独立' }, (title) =>
                    win({ title })
                  )}
                  {options('窗口按钮', w?.buttons || 'right', { left: '左侧', right: '右侧' }, (buttons) =>
                    win({ buttons })
                  )}
                  {options('子窗口', w?.mdi || 'flat', { flat: '平面', framed: '边框' }, (mdi) =>
                    win({ mdi })
                  )}
                  {options(
                    '分离窗标题',
                    w?.detached || 'plain',
                    { plain: '跟随工作台', accent: '强调色边框' },
                    (detached) => {
                      win({ detached })
                      scene('分离窗')
                    }
                  )}
                  {toggle('MDI 标签', w?.showTabs !== false, (showTabs) => win({ showTabs }))}
                  {options(
                    '窗口字体',
                    d.style?.font || 'system',
                    { song: '宋体', system: '系统', yahei: '微软雅黑' },
                    (font) => patch({ style: { ...d.style, font } })
                  )}
                  <button
                    onClick={() => {
                      inspect('欢迎页')
                      scene('起始页')
                    }}
                  >
                    设置欢迎页…
                  </button>
                  <label>
                    分享 ID
                    <input
                      value={d.manifest.id}
                      maxLength={64}
                      title="如 studio.pack.night，同系列升级时保持不变"
                      onChange={(e) => patch({ manifest: { ...d.manifest, id: e.target.value } })}
                    />
                  </label>
                  <label>
                    分享版本
                    <input
                      value={d.manifest.version}
                      maxLength={20}
                      placeholder="1.0.0"
                      onChange={(e) => patch({ manifest: { ...d.manifest, version: e.target.value } })}
                    />
                  </label>
                  <label>
                    作者
                    <input
                      value={d.manifest.author}
                      maxLength={64}
                      onChange={(e) => patch({ manifest: { ...d.manifest, author: e.target.value } })}
                    />
                  </label>
                  <label>
                    资源许可
                    <input
                      value={d.manifest.license}
                      maxLength={160}
                      onChange={(e) => patch({ manifest: { ...d.manifest, license: e.target.value } })}
                    />
                  </label>
                  <label>
                    说明
                    <input
                      value={d.manifest.description || ''}
                      maxLength={200}
                      onChange={(e) => {
                        const manifest = { ...d.manifest, description: e.target.value }
                        if (!manifest.description) Reflect.deleteProperty(manifest, 'description')
                        patch({ manifest })
                      }}
                    />
                  </label>
                </>
              )}
            </div>
          )}
        </div>
        <div role="status" className={'st-foot ' + (warning || problem ? 'st-warning' : '')}>
          {preview
            ? '样例预览 · 不执行操作。系统边框、字体与可用插件取决于运行环境。Esc 退出。'
            : warning ||
              problem ||
              notice ||
              (missing.length || unreachable ? differences[0] : '') ||
              '布局样例　 /　 点「预览」查看当前工程的实际效果'}
          <span>
            {dirty ? '草稿有修改' : '未应用'}　·　{l.documents === 'mdi' ? 'MDI' : '标签页'}
          </span>
        </div>
        {(pending || recover) && (
          <div className="st-mask">
            <div role="alertdialog">
              {warning && <div className="st-warning">{warning}</div>}
              <h3>{recover ? '恢复上次未保存的设计？' : pending?.message}</h3>
              {recover ? (
                <>
                  <button onClick={() => recoverable(undefined)}>放弃恢复</button>
                  <button onClick={() => reset(recover, true)}>恢复草稿</button>
                </>
              ) : (
                pending && (
                  <>
                    <button onClick={() => ask(undefined)}>取消</button>
                    <button
                      onClick={() => {
                        localStorage.removeItem(recovery)
                        ask(undefined)
                        pending.action()
                      }}
                    >
                      放弃修改
                    </button>
                    <button
                      onClick={() => {
                        if (save()) {
                          ask(undefined)
                          pending.action()
                        }
                      }}
                    >
                      保存并继续
                    </button>
                  </>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </WorkbenchDialog>
  )
}
