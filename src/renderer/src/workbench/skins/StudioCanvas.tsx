import { SkinWelcome } from './Welcome'
import { IconStyleContext } from '../../components/Icon/Icon'
import { cornerVars } from './corners'
import { Strip } from './SkinToolbar'
import { wallpaper } from './wallpaper'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import type { SkinBundle } from '../../../../shared/skin'
import { arrange, resizeSplit, type Drop, type Node, type Box } from '../../../../shared/workbench/tree'
import { views, type DockView } from '../../../../shared/workbench/views'
import type { ResolvedMenu } from '../../../../shared/plugin/contributions'
import { basicTools } from './studioModel'
import { ToolIcon } from './ToolIcon'
import { RegionIcon, regionLabel, activities } from './StudioIcons'

const examples = {
  project: [
    '▾  订单管理',
    '    ▾  窗口',
    '         启动窗口',
    '    ▾  程序集',
    '         订单处理',
    '         库存管理',
    '    全局变量',
    '    常量表',
    '    自定义数据类型',
  ],
  library: ['核心支持库', '系统核心', '数据操作', '流程控制', '文本操作'],
  property: ['名称      提交按钮', '标题      确认订单', '宽度      120', '高度      32'],
  git: ['更改    2', '订单处理.eyc', '启动窗口.efw'],
  libraries: ['核心支持库', '扩展界面支持库'],
  plugins: ['工作台', '调试器', '源代码管理'],
  themes: ['默认浅色', '默认深色', '易语言经典'],
}
const lines = [
  '.程序集  订单处理',
  '',
  '.子程序  计算金额, 整数型',
  '    .参数  数量, 整数型',
  '    .参数  单价, 整数型',
  '    .局部变量  小计, 整数型',
  '',
  '    小计 ＝ 数量 × 单价',
  '    .如果真 (小计 ≥ 300)',
  '        小计 ＝ 小计 － 20',
  '    .如果真结束',
  '    返回 (小计)',
]
const output = {
  编辑: '就绪　工程加载完成',
  编译: '正在编译　订单管理　Windows x64…',
  分离窗: '独立源码窗口　订单处理.eyc',
  调试: '已暂停　计算金额　第 8 行　　小计 ＝ 420',
  报错: '错误　订单处理.eyc (8)　未定义变量“单价”',
  起始页: '欢迎使用 ycIDE',
}
type Props = {
  thumbnail?: boolean
  menus: ResolvedMenu[]
  bundle: SkinBundle
  selected: DockView[]
  preview: boolean
  mode: keyof typeof output
  simulation: string
  zoom: number
  width: number
  editTool: (row: number, id: string) => void
  select: (v?: DockView, multi?: boolean) => void
  start: (v: DockView) => void
  drop: (p: Drop) => void
  resize: (n: Node) => void
}
const box = (b: Box) => ({ left: b.x, top: b.y, width: b.width, height: b.height })
export default function StudioCanvas({
  thumbnail = false,
  menus,
  bundle,
  selected,
  preview,
  mode,
  simulation,
  zoom,
  width,
  select,
  editTool,
  start,
  drop,
  resize,
}: Props) {
  const d = bundle.definition,
    l = d.layout
  const host = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const [hint, setHint] = useState<Drop>()
  const [temp, setTemp] = useState<Node>()
  const [palette, setPalette] = useState<Record<string, string>>({})
  const [openMenu, menu] = useState('')
  const height = Math.round(width * 0.63) + 40
  const rows = l.toolbar === 'hidden' ? [] : (d.toolbars?.rows ?? basicTools)
  const liquid = d.style?.finish === 'liquid'
  const mac = liquid || d.style?.finish === 'macos'
  const rowHeight = liquid ? (l.toolbar === 'dock' ? 60 : 44) : 36,
    bar = rows.length * rowHeight + (liquid && rows.length ? 12 : 0),
    top = d.windows?.title === 'separate' ? 68 : 36
  const activity = l.showActivity ? (liquid ? 40 : 44) : 0
  const status = l.status ? (liquid ? 30 : 28) : 0
  const ai = l.aiOpen ? Math.min(l.aiWidth, width * 0.32) : 0
  const tree = temp ?? l.tree
  const { documents, groups, dividers, folded } = arrange(
    tree,
    width - activity - ai - (liquid ? 20 + (activity ? 8 : 0) + (ai ? 8 : 0) : 0),
    height - top - bar - status - (liquid ? 10 : 0),
    new Set(),
    d.windows?.prefer
  )
  function icon(id: string) {
    return (
      <button
        type="button"
        className="st-region-icon"
        key={id}
        data-icon-key={id}
        title={'修改' + regionLabel(id)}
        onClick={(e) => {
          e.stopPropagation()
          editTool(-1, id)
        }}
      >
        <RegionIcon id={id} bundle={bundle} />
      </button>
    )
  }
  const scale = (fit * zoom) / 100
  useEffect(() => {
    const el = host.current!
    const margin = thumbnail ? 0 : 60
    const obs = new ResizeObserver(() =>
      setFit(Math.max(0.15, Math.min((el.clientWidth - margin) / width, (el.clientHeight - margin) / height)))
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [width, height, thumbnail])
  useEffect(() => {
    let active = true
    if (d.theme)
      void window.api.theme.load(d.theme.base).then((t) => {
        if (active) setPalette(t?.colors ?? {})
      })
    else setPalette({})
    return () => {
      active = false
    }
  }, [d.theme])
  const colors = { ...palette, ...d.theme?.colors }
  const accent = colors['--accent'] || 'var(--accent,#3977da)'
  const dark = simulation === '深色模拟',
    light = simulation === '浅色模拟'
  const wall = wallpaper(bundle)
  const vars = {
    ...wall.vars,
    ...cornerVars(d.style),
    '--skin-icon': (d.style?.iconSize ?? 16) + 'px',
    '--skin-size': (d.style?.fontSize ?? 13) + 'px',
    '--skin-font': 'inherit',
    ...(liquid
      ? {
          '--text-primary': colors['--text-primary'] || '#14274c',
          '--bg-primary': colors['--bg-primary'] || '#fff',
        }
      : {}),
    '--paper': dark ? '#1b2130' : light ? '#fff' : colors['--bg-primary'] || 'var(--bg-primary,#fff)',
    '--sheet': dark
      ? '#262e40'
      : light
        ? '#eff3f9'
        : colors['--bg-secondary'] || 'var(--bg-secondary,#eff3f9)',
    '--ink': dark ? '#d7e4fa' : light ? '#283854' : colors['--text-primary'] || 'var(--text-primary,#283854)',
    '--blue': dark ? '#82b6ff' : accent,
    width,
    height,
    transform: 'scale(' + scale + ')',
    fontFamily:
      d.style?.font === 'system' ? 'system-ui' : d.style?.font === 'song' ? 'SimSun' : 'Microsoft YaHei',
    fontSize: d.style?.fontSize || 16,
  } as CSSProperties
  function target(e: DragEvent<HTMLDivElement>, id: string) {
    const r = e.currentTarget.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    const nearest = Math.min(x, y, 1 - x, 1 - y)
    return {
      target: id,
      edge:
        nearest > 0.27
          ? 'join'
          : nearest === x
            ? 'left'
            : nearest === y
              ? 'top'
              : nearest === 1 - x
                ? 'right'
                : 'bottom',
    } as Drop
  }
  function zone(id: string) {
    return preview
      ? {}
      : {
          onDragOver: (e: DragEvent<HTMLDivElement>) => {
            e.preventDefault()
            setHint(target(e, id))
          },
          onDragLeave: (e: DragEvent<HTMLDivElement>) => {
            if (
              !(e.relatedTarget instanceof Node) ||
              !e.currentTarget.contains(e.relatedTarget as HTMLElement)
            )
              setHint(undefined)
          },
          onDrop: (e: DragEvent<HTMLDivElement>) => {
            e.preventDefault()
            setHint(undefined)
            drop(target(e, id))
          },
        }
  }
  function mark(id: string) {
    return (
      hint?.target === id && (
        <div className={'st-drop ' + hint.edge}>
          {hint.edge === 'join' ? (id === 'documents' ? '请拖向边缘' : '合并为标签') : '分割区域'}
        </div>
      )
    )
  }
  useEffect(() => {
    const end = () => setHint(undefined)
    window.addEventListener('dragend', end)
    return () => window.removeEventListener('dragend', end)
  }, [])
  const tools =
    liquid && rows.length ? (
      <div className="toolbar skin-toolbar" data-icon-style={d.style?.iconStyle}>
        {rows.map((row, i) => (
          <Strip
            key={i}
            scale={scale}
            sticker={i === 0 && d.style?.toolbarSticker ? bundle.images[d.style.toolbarSticker] : undefined}
          >
            {row.map((v, j) => {
              if (v === '|') return <span key={j} className="skin-divider" />
              if (v === 'targets')
                return (
                  <div key={j} className="skin-targets">
                    平台<span>Windows　　 ⌄</span>架构<span>x64　 ⌄</span>
                  </div>
                )
              if (v === 'navigation' || v === 'design')
                return (
                  <span key={j}>
                    {v === 'navigation'
                      ? '订单处理　⌄　　 计算金额　⌄'
                      : '左对齐　　 水平居中　　 等宽　　 等高'}
                  </span>
                )
              return (
                <button
                  key={j}
                  type="button"
                  title={'定位命令 ' + v}
                  onClick={() => editTool(i, v)}
                  className="toolbar-btn"
                  data-command={v}
                  data-inactive={(v === 'debug:stop' && mode !== '调试') || undefined}
                >
                  <ToolIcon
                    id={v}
                    size={d.style?.iconSize ?? 16}
                    image={v === 'pause' ? undefined : bundle.images[d.style?.icons?.[v] || '']}
                  />
                </button>
              )
            })}
          </Strip>
        ))}
      </div>
    ) : (
      <div className="st-bars" data-icon-style={d.style?.iconStyle}>
        {rows.map((row, i) => (
          <div key={i} style={{ height: rowHeight }}>
            {row.map((v, j) =>
              v === '|' ? (
                <i key={j} />
              ) : v === 'navigation' ? (
                <span key={v}>订单处理　　⌄　　 计算金额　　　　⌄</span>
              ) : v === 'design' ? (
                <span key={v}>左对齐　　 水平居中　　 等宽　　 等高</span>
              ) : v === 'targets' ? (
                <span key={v}>Windows ⌄　 x64 ⌄</span>
              ) : (
                <button
                  key={v}
                  type="button"
                  title={'定位命令 ' + v}
                  className="toolbar-btn"
                  data-command={v}
                  onClick={() => editTool(i, v)}
                >
                  <ToolIcon
                    id={v}
                    size={d.style?.iconSize ?? 16}
                    image={v === 'pause' ? undefined : bundle.images[d.style?.icons?.[v] || '']}
                  />
                </button>
              )
            )}
          </div>
        ))}
      </div>
    )
  return (
    <IconStyleContext.Provider value={d.style?.iconStyle}>
      <div className="st-stage" ref={host}>
        <div style={{ width: width * scale, height: height * scale, position: 'relative', margin: 'auto' }}>
          <div
            className={'st-sheet ' + (d.style?.finish || 'flat') + ' ' + wall.active.join(' ')}
            data-window-buttons={d.windows?.buttons}
            data-skin-finish={mac ? d.style?.finish : undefined}
            data-icon-style={d.style?.iconStyle}
            data-toolbar-align={d.style?.toolbarAlign}
            data-toolbar={l.toolbar === 'dock' ? 'bottom' : l.toolbar}
            data-dock={l.toolbar === 'dock' || undefined}
            style={vars}
            onClick={() => menu('')}
          >
            <div className="st-bar" style={{ height: top, flexWrap: 'wrap' }}>
              <strong style={{ width: top > 36 ? '100%' : 'auto' }}>ycIDE　</strong>
              {menus.map(({ id, label, items }) => (
                <span
                  key={id}
                  onClick={(e) => {
                    e.stopPropagation()
                    menu(openMenu === id ? '' : id)
                  }}
                >
                  {label}
                  {openMenu === id && (
                    <aside>
                      {items.map((item, i) =>
                        item.kind === 'separator' ? <hr key={i} /> : <div key={i}>{item.label}</div>
                      )}
                    </aside>
                  )}
                </span>
              ))}
              {mac ? (
                <div className="titlebar-controls" style={{ order: d.windows?.buttons === 'left' ? -1 : 1 }}>
                  <i className="titlebar-btn" />
                  <i className="titlebar-btn" />
                  <i className="titlebar-btn titlebar-btn-close" />
                </div>
              ) : (
                <b style={{ order: d.windows?.buttons === 'left' ? -1 : 1 }}>—　□　×</b>
              )}
            </div>
            {l.toolbar === 'top' && tools}
            <div className="st-workarea" style={{ display: 'flex', height: height - top - bar - status }}>
              {!!activity && (
                <div
                  className="st-activity"
                  style={{ width: activity, order: l.activity === 'right' ? 2 : 0 }}
                >
                  {activities.map((n) => icon('activity:' + n))}
                </div>
              )}
              {!!ai && (
                <div className="st-ai" style={{ width: ai, order: l.aiSide === 'right' ? 2 : 0 }}>
                  AI 助手
                </div>
              )}
              <div style={{ position: 'relative', flex: 1, order: 1 }}>
                <div
                  className={'st-panel st-docs ' + (!preview && !selected.length ? 'chosen' : '')}
                  data-zone="documents"
                  style={box(documents)}
                  {...zone('documents')}
                  onClick={() => select()}
                >
                  {mode === '分离窗' && (
                    <div
                      className="st-detached"
                      style={{
                        borderTop: d.windows?.detached === 'accent' ? '4px solid var(--blue)' : undefined,
                      }}
                    >
                      订单处理.eyc<span>停靠到主窗口</span>
                    </div>
                  )}
                  {mode !== '起始页' && mode !== '分离窗' && l.documents === 'mdi' && (
                    <div
                      className="st-mdi"
                      style={{ border: d.windows?.mdi === 'framed' ? '3px outset silver' : '' }}
                    >
                      订单管理　·　订单处理　　　　　　　　　　　─ □ ×
                    </div>
                  )}
                  {mode !== '起始页' &&
                    mode !== '分离窗' &&
                    (l.documents === 'tabs' || d.windows?.showTabs !== false) && (
                      <div className="st-tabs">
                        <b>{icon('tab:eyc')} 订单处理.eyc　×</b>
                        <span>{icon('tab:efw')} 启动窗口.efw</span>
                      </div>
                    )}
                  {mode === '起始页' ? (
                    <div inert style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
                      <SkinWelcome
                        sample
                        explicit={false}
                        skin={bundle}
                        items={[
                          { label: '订单管理', path: '订单管理.epp' },
                          { label: '标准计算器', path: '标准计算器.epp' },
                        ]}
                        forget={() => {}}
                      />
                    </div>
                  ) : (
                    lines.map((line, i) => (
                      <div
                        key={i}
                        className={
                          'st-code ' +
                          (i === 7 && mode === '调试' ? 'paused' : i === 7 && mode === '报错' ? 'fault' : '')
                        }
                      >
                        <em>{i + 1}</em>
                        {i < 6 && line.trim().startsWith('.') ? (
                          <span className="st-fields">
                            {line
                              .trim()
                              .slice(1)
                              .split(/[,， ]+/)
                              .map((field, n) => (
                                <b key={n}>{field}</b>
                              ))}
                          </span>
                        ) : (
                          line
                        )}
                      </div>
                    ))
                  )}
                  {mark('documents')}
                </div>
                {groups.map(({ group: g, rect }) => {
                  const v = g.active
                  const tabs = (
                    <div className="st-tabs">
                      {(g.edge === 'activity' && l.showActivity && !g.items.includes('output')
                        ? [v]
                        : g.items
                      ).map((item) => (
                        <span
                          key={item}
                          draggable={!preview}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', item)
                            start(item)
                          }}
                          onClick={(e) => {
                            e.stopPropagation()
                            select(item, e.ctrlKey)
                          }}
                          className={v === item ? 'current' : ''}
                        >
                          {views[item].label}
                        </span>
                      ))}
                    </div>
                  )
                  return (
                    <div
                      key={g.id}
                      data-zone={v}
                      data-edge={g.edge}
                      className={
                        'st-panel ' + (!preview && g.items.some((x) => selected.includes(x)) ? 'chosen' : '')
                      }
                      style={box(rect)}
                      {...zone(g.id)}
                      onClick={(e) => select(v, e.ctrlKey)}
                    >
                      {g.edge !== 'bottom' && tabs}
                      {v === 'output' ? (
                        <div className="st-log">
                          <strong>输出 提示 问题 终端 调试</strong>
                          <p>10:24:06　　 {output[mode]}</p>
                        </div>
                      ) : (
                        examples[v].map((x, i) => (
                          <div key={i} className="st-entry">
                            {v === 'project' &&
                              icon(
                                'tree:' +
                                  [
                                    'project',
                                    'windows',
                                    'window',
                                    'sources',
                                    'assembly',
                                    'assembly',
                                    'globals',
                                    'constants',
                                    'datatypes',
                                  ][i]
                              )}{' '}
                            {x}
                          </div>
                        ))
                      )}
                      {g.edge === 'bottom' && (
                        <div style={{ position: 'absolute', bottom: 0, width: '100%' }}>{tabs}</div>
                      )}
                      {mark(g.id)}
                    </div>
                  )
                })}
                {!preview &&
                  dividers.map((div) => {
                    const x = div.split.axis === 'x'
                    return (
                      <div
                        key={div.split.id}
                        className="st-divider"
                        title={div.label}
                        style={{
                          ...box(div.rect),
                          ...(x
                            ? { left: div.rect.x + div.at - 4, width: 8, cursor: 'ew-resize' }
                            : { top: div.rect.y + div.at - 4, height: 8, cursor: 'ns-resize' }),
                        }}
                        onPointerDown={(e) => {
                          const el = e.currentTarget
                          el.setPointerCapture(e.pointerId)
                          const origin = x ? e.clientX : e.clientY
                          const next = (p: PointerEvent) =>
                            resizeSplit(l.tree, div, div.at + ((x ? p.clientX : p.clientY) - origin) / scale)
                          el.onpointermove = (p) => setTemp(next(p))
                          el.onpointerup = (p) => {
                            setTemp(undefined)
                            resize(next(p))
                            el.onpointermove = null
                          }
                          el.onlostpointercapture = () => {
                            setTemp(undefined)
                            el.onpointermove = null
                            el.onpointerup = null
                          }
                        }}
                      />
                    )
                  })}
              </div>
            </div>
            {(l.toolbar === 'bottom' || l.toolbar === 'dock') && tools}
            {!!status && (
              <div className="st-status">
                {mode}　　订单管理　　
                {folded.length ? '已折叠 ' + folded.map((v) => views[v].label).join('、') : ''}
                <span>Windows　 x64　　UTF-8</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </IconStyleContext.Provider>
  )
}
