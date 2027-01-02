/// <reference types="vite/client" />
import type { SkinDefinition, ToolbarEntry } from './skin'
import { presetLayout, type LayoutProfile } from './workbench/profile'
import { moveView, patchGroup } from './workbench/tree'
import factory from './skins/ycide.factory/preview.png?inline'
import orbit from './skins/ycide.orbit/preview.png?inline'
import jade from './skins/ycide.jade/preview.png?inline'
import nebula from './skins/ycide.nebula/preview.png?inline'
import win98 from './skins/ycide.win98/preview.png?inline'
import meadow from './skins/ycide.meadow/preview.png?inline'
import turbo from './skins/ycide.turbo/preview.png?inline'
import amber from './skins/ycide.amber/preview.png?inline'

import mobilePreview from './skins/ycide.mobile/preview.png?inline'
import liquid from './skins/ycide.liquid/preview.png?inline'
import macos from './skins/ycide.macos/preview.png?inline'
import win2000 from './skins/ycide.win2000/preview.png?inline'
import silverPreview from './skins/ycide.silver/preview.png?inline'
import aeroPreview from './skins/ycide.aero/preview.png?inline'
import metroPreview from './skins/ycide.metro/preview.png?inline'
import win10 from './skins/ycide.win10/preview.png?inline'
import win11 from './skins/ycide.win11/preview.png?inline'
import angels from './skins/ycide.angels/preview.png?inline'
const previews = {
  angels,
  mobile: mobilePreview,
  macos,
  liquid,
  win2000,
  silver: silverPreview,
  aero: aeroPreview,
  metro: metroPreview,
  win10,
  win11,
  factory,
  orbit,
  jade,
  nebula,
  win98,
  meadow,
  turbo,
  amber,
}
type Finish = NonNullable<SkinDefinition['style']>['finish']
type Colors = {
  dark?: boolean
  canvas: string
  panel: string
  bar: string
  line: string
  ink: string
  muted: string
  accent: string
  selection: string
  status: string
  statusInk?: string
  keyword: string
  string: string
  comment: string
}

function palette(c: Colors) {
  return {
    base: c.dark ? '默认深色' : '默认浅色',
    colors: {
      '--bg-primary': c.canvas,
      '--bg-secondary': c.panel,
      '--bg-tertiary': c.bar,
      '--bg-input': c.canvas,
      '--panel-bg': c.panel,
      '--dialog-bg': c.panel,
      '--border-color': c.line,
      '--border-focus': c.accent,
      '--text-primary': c.ink,
      '--text-secondary': c.muted,
      '--text-link': c.accent,
      '--accent': c.accent,
      '--bg-active': c.selection,
      '--bg-selection': c.selection,
      '--bg-hover': c.selection,
      '--titlebar-bg': c.bar,
      '--toolbar-icon-color': c.ink,
      '--toolbar-icon-disabled-color': c.muted,
      '--statusbar-bg': c.status,
      '--statusbar-text': c.statusInk || '#ffffff',
      '--table-bg': c.canvas,
      '--table-cell-text': c.ink,
      '--table-text': c.ink,
      '--table-border': c.line,
      '--table-header-bg': c.bar,
      '--table-header-text': c.ink,
      '--table-selection-bg': c.selection,
      '--table-row-hover-bg': c.panel,
      '--syntax-keyword': c.keyword,
      '--syntax-string': c.string,
      '--syntax-comment': c.comment,
      '--syntax-type': c.accent,
      '--syntax-variable': c.ink,
      '--syntax-function': c.keyword,
      '--syntax-number': c.string,
      '--syntax-operator': c.muted,
      '--flow-line-main': c.accent,
    },
  }
}

function workbench(compact = false, right = false, hideOutput = false) {
  const l = presetLayout(compact, right)
  l.editorEdge = 'top'
  l.documents = 'tabs'
  if (hideOutput) l.tree = patchGroup(l.tree, 'output', { collapsed: true })
  return l
}
const basic: ToolbarEntry[] = [
  'file:newProject',
  'file:openProject',
  'file:save',
  'file:saveAll',
  '|',
  'edit:undo',
  'edit:redo',
  '|',
  'edit:find',
]
const debug: ToolbarEntry[] = [
  'debug:run',
  'debug:stop',
  'pause',
  'debug:stepOver',
  'debug:stepInto',
  'debug:stepOut',
  'debug:toggleBreakpoint',
]
const run: ToolbarEntry[] = ['debug:run', 'debug:stop', 'build:compile']
function entry(
  id: keyof typeof previews,
  name: string,
  description: string,
  finish: Finish,
  colors: Colors,
  layout: LayoutProfile,
  rows: ToolbarEntry[][],
  extra: Partial<SkinDefinition> = {}
) {
  const modern = ['islands', 'paper', 'macos', 'liquid', 'aero', 'metro', 'win10', 'win11'].includes(
    finish ?? ''
  )
  const definition: SkinDefinition = {
    manifest: {
      format: 1,
      id: 'ycide.' + id,
      name,
      description,
      author: 'ycIDE',
      license: 'ycIDE 项目许可',
      version: '1.0.0',
      minHost: '0.1.10',
      entry: 'layout.json',
    },
    layout,
    theme: palette(colors),
    ...(finish === 'terminal' ? { welcome: { kind: 'simple' as const } } : {}),
    style: {
      ...(finish === 'liquid'
        ? {
            backgrounds: {
              workbench: { image: 'images/coast.png', fit: 'cover', opacity: 100, blur: 0, saturation: 108 },
              editor: { image: 'images/coast.png', fit: 'cover', opacity: 15, blur: 3, saturation: 95 },
            },
          }
        : {}),
      finish,
      font: modern ? 'yahei' : finish === 'industrial' ? 'system' : 'song',
      fontSize: modern ? 13 : 12,
      iconSize: modern ? 17 : 16,
      radius: modern ? 6 : 0,
      density: modern ? 'normal' : 'compact',
    },
    editor: { minimap: false, summary: false, grid: modern ? 'fine' : 'classic' },
    windows: { detached: 'accent', prefer: 'project' },
    toolbars: { rows },
    ...extra,
  }
  return { definition, preview: previews[id] }
}
export function collection() {
  const control = workbench(true)
  control.tree = moveView(control.tree, 'property', { target: 'documents', edge: 'right' })
  control.outputEdge = 'bottom'
  const night = workbench(false, false, true)
  night.tree = patchGroup(night.tree, 'project', { collapsed: true })
  night.aiSide = 'left'
  night.aiOpen = true
  night.aiWidth = 350
  const leaf = workbench(true, false, true)
  leaf.outputEdge = 'bottom'
  const violet = workbench(false, true)
  violet.outputEdge = 'bottom'
  const classic = workbench(true)
  classic.documents = 'mdi'
  classic.outputEdge = 'bottom'
  const xp = workbench(true)
  xp.editorEdge = 'bottom'
  const dos = workbench(true, false, true)
  dos.toolbar = 'bottom'
  dos.tree = patchGroup(dos.tree, 'project', { collapsed: true })
  const crt = workbench(false, true, true)
  crt.editorEdge = 'bottom'
  return [
    entry(
      'factory',
      '工控 · 银灰',
      '左侧工程、右侧属性，中间编辑和设计。第二排可直接对齐窗体控件。',
      'industrial',
      {
        canvas: '#f4f5f5',
        panel: '#e4e6e8',
        bar: '#cdd2d6',
        line: '#a5acb4',
        ink: '#202932',
        muted: '#465564',
        accent: '#006975',
        selection: '#b6d5db',
        status: '#283441',
        keyword: '#254f86',
        string: '#993e27',
        comment: '#35705a',
      },
      control,
      [
        [...basic, '|', 'targets', ...debug, '|', 'view:property', 'view:output', 'tools:settings'],
        ['design'],
      ],
      { windows: { title: 'separate', detached: 'accent', prefer: 'project' } }
    ),
    entry(
      'orbit',
      '轨道 · 深空',
      '深色浮岛与蓝色活动标签。左侧对话、右侧变量摘要。工程和输出可从活动栏打开。',
      'islands',
      {
        dark: true,
        canvas: '#1e1f22',
        panel: '#25262a',
        bar: '#2b2d32',
        line: '#3c4048',
        ink: '#d8dbe2',
        muted: '#a0a8b8',
        accent: '#78abff',
        selection: '#25446d',
        status: '#292c33',
        statusInk: '#d6dce8',
        keyword: '#ff995e',
        string: '#98c379',
        comment: '#8693a2',
      },
      night,
      [
        [
          'nav:back',
          'file:openProject',
          'file:saveAll',
          '|',
          'git:open',
          '|',
          'targets',
          ...run,
          '|',
          'view:ai',
          'view:search',
          'tools:settings',
        ],
      ],
      { editor: { minimap: false, summary: true, inlineReview: true } }
    ),
    entry(
      'jade',
      '青瓷 · 晨光',
      '浅色纸面与青绿墨色。项目、属性和支持库收在左下角，保留更多编辑空间。',
      'paper',
      {
        canvas: '#fffefa',
        panel: '#f0f6f1',
        bar: '#e1efe8',
        line: '#c4d9d0',
        ink: '#183930',
        muted: '#526c63',
        accent: '#007460',
        selection: '#c8e9db',
        status: '#146452',
        keyword: '#135f91',
        string: '#ab491e',
        comment: '#528060',
      },
      leaf,
      [
        [
          'file:openProject',
          'file:save',
          '|',
          'edit:undo',
          'edit:redo',
          'edit:find',
          '|',
          'targets',
          ...run,
          '|',
          'view:ai',
          'view:output',
        ],
      ]
    ),
    entry(
      'nebula',
      '星云 · 暮紫',
      '工程和活动栏靠右，输出标签置底。适合查看长代码和定位编译结果。',
      'islands',
      {
        dark: true,
        canvas: '#201d31',
        panel: '#28243e',
        bar: '#342d50',
        line: '#494263',
        ink: '#efeafb',
        muted: '#b4aecb',
        accent: '#c0a0ff',
        selection: '#4d416c',
        status: '#35284f',
        keyword: '#e7a2ff',
        string: '#ffc78f',
        comment: '#87bdb0',
      },
      violet,
      [
        [
          'window:detach',
          'window:recall',
          '|',
          'file:openProject',
          'file:saveAll',
          'edit:find',
          '|',
          'targets',
          ...run,
          '|',
          'view:ai',
          'git:open',
        ],
      ],
      { editor: { minimap: true, summary: false } }
    ),
    entry(
      'win98',
      '旧时光 · 98',
      '银灰立体按钮、海军蓝标题、独立菜单和多文档子窗口。',
      'desktop',
      {
        canvas: '#ffffff',
        panel: '#dfdfdf',
        bar: '#c0c0c0',
        line: '#888888',
        ink: '#101010',
        muted: '#404040',
        accent: '#000080',
        selection: '#bbd4fa',
        status: '#c0c0c0',
        statusInk: '#000000',
        keyword: '#0000af',
        string: '#a20000',
        comment: '#007000',
      },
      classic,
      [
        [
          ...basic,
          '|',
          'edit:cut',
          'edit:copy',
          'edit:paste',
          '|',
          ...debug,
          '|',
          'window:columns',
          'window:rows',
          'window:cascade',
          '|',
          'targets',
        ],
        ['navigation'],
      ],
      { windows: { title: 'separate', mdi: 'framed', showTabs: true, detached: 'accent' } }
    ),
    entry(
      'meadow',
      '晴空 · XP',
      '蓝色标题栏、奶油色工具条和底部文档标签。保留顶部工程导航。',
      'luna',
      {
        canvas: '#ffffff',
        panel: '#f6f5ea',
        bar: '#ece9d8',
        line: '#b9b7a6',
        ink: '#122038',
        muted: '#545755',
        accent: '#124fa7',
        selection: '#c6dcfa',
        status: '#1a59ba',
        keyword: '#002ca5',
        string: '#9d2e21',
        comment: '#307434',
      },
      xp,
      [
        [...basic, '|', 'targets', ...debug, '|', 'view:project', 'view:output', 'tools:settings'],
        ['navigation'],
      ],
      { windows: { title: 'separate', detached: 'accent' } }
    ),
    entry(
      'turbo',
      '涡轮 · 蓝屏',
      '海蓝编辑区、亮黄关键字和底部工具行。通过窗口菜单找回工程与输出。',
      'terminal',
      {
        dark: true,
        canvas: '#000083',
        panel: '#050582',
        bar: '#101197',
        line: '#535ac0',
        ink: '#f8f8fe',
        muted: '#a6dafa',
        accent: '#67ffff',
        selection: '#264ca0',
        status: '#00aaaa',
        statusInk: '#000022',
        keyword: '#fff86b',
        string: '#69ffff',
        comment: '#9ff691',
      },
      dos,
      [
        [
          'view:project',
          'file:openProject',
          'file:save',
          'edit:find',
          '|',
          ...run,
          'debug:stepOver',
          'debug:toggleBreakpoint',
          '|',
          'view:output',
          'window:list',
          'targets',
        ],
      ]
    ),
    entry(
      'amber',
      '余晖 · 琥珀终端',
      '深褐底、琥珀字和细线边框，右侧停靠工程。打开输出可查看构建日志。',
      'terminal',
      {
        dark: true,
        canvas: '#19130d',
        panel: '#211a10',
        bar: '#352612',
        line: '#775224',
        ink: '#ffd595',
        muted: '#cfab76',
        accent: '#ffb446',
        selection: '#58411c',
        status: '#e7a344',
        statusInk: '#241807',
        keyword: '#fff1c5',
        string: '#ffab40',
        comment: '#c99b61',
      },
      crt,
      [
        [
          'file:openProject',
          'file:save',
          'edit:find',
          '|',
          'targets',
          ...run,
          '|',
          'window:detach',
          'view:output',
          'view:ai',
        ],
      ]
    ),
    ...platformCollection(),
  ]
}
function platformCollection() {
  const mobile = workbench(true)
  mobile.tree = patchGroup(mobile.tree, 'property', { active: 'property' })
  mobile.sidebar = 'property'
  mobile.editorEdge = 'bottom'
  const mac = workbench(false, false, true)
  const w2k = workbench(true)
  w2k.editorEdge = 'bottom'
  const silver = workbench(true, false, true)
  silver.documents = 'mdi'
  const aero = workbench(false, true)
  aero.outputEdge = 'bottom'
  const metro = workbench(false, false, true)
  metro.editorEdge = 'left'
  const ten = workbench(false)
  ten.outputEdge = 'bottom'
  const eleven = workbench(false, false, true)
  const legacy: ToolbarEntry[] = [...basic, '|', 'targets', ...debug, '|', 'tools:settings']
  const snow = {
    canvas: '#ffffff',
    panel: '#f5f6f8',
    bar: '#e9ebef',
    line: '#c3cad4',
    ink: '#1e2735',
    muted: '#536078',
    accent: '#185ba4',
    selection: '#cde5ff',
    status: '#1459ab',
    keyword: '#123bbf',
    string: '#a33029',
    comment: '#287851',
  }
  const separate: Partial<SkinDefinition> = {
    windows: { title: 'separate', detached: 'accent', prefer: 'project' },
  }
  return [
    entry(
      'mobile',
      '移动工坊 · E4A 风格',
      '图文工具栏、灰色设计画布和深蓝源码区。左侧切换工程与属性，右侧使用设计器组件箱。',
      'mobile',
      snow,
      mobile,
      [
        [
          'file:newProject',
          'file:openProject',
          'file:save',
          '|',
          'edit:find',
          'view:search',
          'view:property',
          'tools:library',
          '|',
          'build:compile',
          'debug:run',
          'debug:stop',
          'targets',
          '|',
          'tools:settings',
          'view:ai',
          'view:output',
        ],
      ],
      {
        theme: {
          base: '默认浅色',
          colors: {
            ...palette(snow).colors,
            '--titlebar-bg': '#ffffff',
            '--statusbar-bg': '#ededed',
            '--statusbar-text': '#191919',
            '--bg-secondary': '#ffffff',
            '--table-bg': '#101a2e',
            '--table-text': '#e0e9fa',
            '--table-cell-text': '#e0e9fa',
            '--table-header-bg': '#1e304f',
            '--table-header-text': '#f1f7ff',
            '--table-row-hover-bg': '#1a2c47',
            '--table-border': '#455772',
            '--table-selection-bg': '#26518a',
            '--syntax-keyword': '#47bfff',
            '--syntax-operator': '#a4bedf',
            '--syntax-type': '#54caff',
            '--syntax-variable': '#ceddf2',
            '--syntax-function': '#65ceff',
            '--syntax-comment': '#70cd55',
            '--syntax-number': '#ffd982',
            '--syntax-string': '#48e0ba',
            '--flow-line-main': '#6398c5',
          },
        },
        editor: { grid: 'fine', minimap: false, summary: false },
      }
    ),
    entry(
      'macos',
      '海岸 · macOS',
      '左上角红黄绿窗口按钮，浅灰侧栏和圆角标签。输出面板默认收起。',
      'macos',
      {
        ...snow,
        canvas: '#fffefe',
        panel: '#f0eff4',
        bar: '#f7f7fa',
        line: '#d8d7df',
        accent: '#086acb',
        selection: '#d3e5ff',
        status: '#efeff3',
        statusInk: '#414453',
        keyword: '#ae236d',
        string: '#bf3531',
        comment: '#52766e',
      },
      mac,
      [
        [
          'nav:back',
          'file:openProject',
          'file:saveAll',
          '|',
          'debug:run',
          'debug:stop',
          'targets',
          '|',
          'edit:find',
          'git:open',
          'view:output',
          'view:ai',
          'tools:settings',
        ],
      ],
      {
        windows: { buttons: 'left', title: 'merged', detached: 'accent' },
        editor: { minimap: true, summary: false },
      }
    ),
    entry(
      'liquid',
      'macOS · 液态玻璃',
      '海岸日落壁纸、底部程序坞与半透明侧栏。按 Ctrl+Shift+L 可将工具栏改回上方。',
      'liquid',
      {
        ...snow,
        canvas: '#fcfdff',
        panel: '#edf4ff',
        bar: '#e1ecff',
        line: '#c1d0e4',
        ink: '#162643',
        muted: '#405276',
        accent: '#005dd2',
        selection: '#c4deff',
        status: '#dfebfc',
        statusInk: '#182d50',
        keyword: '#a72078',
        string: '#b3352b',
        comment: '#336c62',
      },
      { ...workbench(false, false, true), toolbar: 'dock' },
      [
        [
          'nav:back',
          'file:openProject',
          'file:saveAll',
          '|',
          'edit:undo',
          'edit:redo',
          '|',
          'targets',
          ...run,
          '|',
          'view:search',
          'view:output',
          'view:ai',
          'tools:settings',
        ],
      ],
      {
        windows: { buttons: 'left', title: 'merged', detached: 'accent' },
        editor: { minimap: false, summary: false },
        welcome: { kind: 'glass' },
      }
    ),
    entry(
      'angels',
      '绝区零，妄想天使',
      '薄荷汽水和樱花粉渐变，三只像素小天使陪你写代码。项目树里藏着一颗带翅膀的爱心。',
      'liquid',
      {
        canvas: '#fffbfe',
        panel: '#fff1f8',
        bar: '#daf9f8',
        line: '#dfbed6',
        ink: '#502b53',
        muted: '#805474',
        accent: '#c12072',
        selection: '#ffcce7',
        status: '#ffdfef',
        statusInk: '#842452',
        keyword: '#ac1966',
        string: '#9a4422',
        comment: '#166f69',
      },
      workbench(false, false, true),
      [[...basic, '|', 'targets', ...run, '|', 'view:output', 'view:ai', 'tools:settings']],
      {
        welcome: {
          kind: 'illustration',
          mascot: 'images/trio.png',
          subtitle: '绝区零，妄想天使',
          radius: 20,
        },
        style: {
          finish: 'liquid',
          font: 'yahei',
          fontSize: 13,
          iconSize: 18,
          panelRadius: 15,
          radius: 8,
          toolbarAlign: 'left',
          toolbarSticker: 'images/trio.png',
          workbenchIcons: { 'tree:project': 'icons/heart.png', 'activity:resource-view': 'icons/heart.png' },
          backgrounds: {
            workbench: { image: 'images/soda.png', fit: 'stretch', opacity: 100, blur: 0, saturation: 100 },
            editor: { image: 'images/soda.png', fit: 'stretch', opacity: 28, blur: 0, saturation: 100 },
          },
        },
      }
    ),
    entry(
      'win2000',
      '经典 · Windows 2000',
      '渐变标题、方形控件、传统菜单。底部标签与多排工具栏方便在源码间跳转。',
      'win2000',
      {
        ...snow,
        panel: '#d4d0c8',
        bar: '#d4d0c8',
        line: '#88857d',
        ink: '#111111',
        muted: '#404040',
        status: '#d4d0c8',
        statusInk: '#111111',
        accent: '#0a246a',
      },
      w2k,
      [legacy, ['navigation']],
      separate
    ),
    entry(
      'silver',
      '银翼 · Windows XP',
      '银灰金属标题、蓝紫面板与层叠子窗口。保留原有晴空蓝版。',
      'silver',
      {
        ...snow,
        panel: '#eeeef4',
        bar: '#d8d9e5',
        line: '#a9acbd',
        accent: '#384884',
        selection: '#c8cfef',
        status: '#c6c8d8',
        statusInk: '#182245',
      },
      silver,
      [[...legacy, '|', 'window:columns', 'window:rows', 'window:cascade']],
      { windows: { title: 'separate', mdi: 'framed', showTabs: true, detached: 'accent' } }
    ),
    entry(
      'aero',
      '玻璃 · Windows 7',
      '浅蓝玻璃质感标题和高光工具栏，工程树靠右，输出标签置底。',
      'aero',
      {
        ...snow,
        panel: '#eff6fe',
        bar: '#d6e9fa',
        line: '#a8c4df',
        accent: '#075893',
        selection: '#bfdef7',
        status: '#dfeffc',
        statusInk: '#183659',
      },
      aero,
      [legacy, ['design']],
      separate
    ),
    entry(
      'metro',
      '磁贴 · Windows 8',
      '青蓝活动栏、方形标签和左侧文档列表，适合宽屏。',
      'metro',
      {
        ...snow,
        panel: '#eef5f5',
        bar: '#dcedef',
        accent: '#006676',
        selection: '#b6e4e8',
        line: '#a2c5c9',
        status: '#006571',
        keyword: '#6537b8',
      },
      metro,
      [
        [
          'file:newProject',
          'file:openProject',
          'file:saveAll',
          '|',
          'view:search',
          'view:library',
          'view:output',
          '|',
          'targets',
          ...run,
          '|',
          'view:ai',
        ],
      ]
    ),
    entry(
      'win10',
      '方窗 · Windows 10',
      '炭灰工具窗口，蓝色活动线和底部状态栏，常用调试命令集中在顶部。',
      'win10',
      {
        dark: true,
        canvas: '#1e1e1e',
        panel: '#252526',
        bar: '#333333',
        line: '#454545',
        ink: '#eeeeee',
        muted: '#b6b6b6',
        accent: '#58b7f6',
        selection: '#154469',
        status: '#0067b8',
        keyword: '#65bef6',
        string: '#edac89',
        comment: '#88b675',
      },
      ten,
      [legacy],
      { editor: { minimap: true, summary: false } }
    ),
    entry(
      'win11',
      '云母 · Windows 11',
      '柔和浅蓝紫色、圆角文档与停靠面板，默认留出大块编辑空间。',
      'win11',
      {
        ...snow,
        canvas: '#fefeff',
        panel: '#f3f6fc',
        bar: '#e6edfa',
        line: '#ced9eb',
        accent: '#144eb0',
        selection: '#dce9ff',
        status: '#e5ebf6',
        statusInk: '#293852',
        keyword: '#6749ae',
      },
      eleven,
      [[...basic, '|', 'targets', ...run, '|', 'window:detach', 'view:output', 'view:ai', 'tools:settings']]
    ),
  ]
}
