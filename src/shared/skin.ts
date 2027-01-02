import { dockViews, type DockView } from './workbench/views'
import { THEME_TOKEN_GROUPS, type ThemeGradientsConfig, type FlowLineModeConfig } from './theme-tokens'
import { validProfile, type LayoutProfile } from './workbench/profile'
import type { Node } from './workbench/tree'

export const skinFiles = [
  'manifest',
  'layout',
  'theme',
  'style',
  'toolbars',
  'menus',
  'editor',
  'windows',
  'welcome',
] as const
export const menuIds = [
  'file',
  'edit',
  'view',
  'insert',
  'database',
  'debug',
  'build',
  'tools',
  'window',
  'help',
] as const
export type MenuId = (typeof menuIds)[number]
// 仅包含不接受外部参数、可以由用户直接点击的宿主操作。命令的参数和快捷键仍由 IDE 决定。
export const skinCommands = [
  'file:newFile',
  'file:newProject',
  'file:openFile',
  'file:openProject',
  'file:save',
  'file:saveAll',
  'file:saveAs',
  'edit:cut',
  'edit:copy',
  'edit:paste',
  'edit:undo',
  'edit:redo',
  'edit:find',
  'edit:replace',
  'nav:back',
  'window:rows',
  'window:columns',
  'window:cascade',
  'window:restoreAll',
  'window:list',
  'window:layout',
  'window:detach',
  'window:recall',
  'view:project',
  'view:library',
  'view:property',
  'view:output',
  'view:search',
  'view:ai',
  'view:skins',
  'build:compile',
  'build:static',
  'debug:run',
  'debug:stop',
  'debug:stepOver',
  'debug:stepInto',
  'debug:stepOut',
  'debug:runToCursor',
  'debug:toggleBreakpoint',
  'tools:settings',
  'tools:library',
  'tools:themeManager',
  'plugins:openManager',
  'git:open',
  'help:topics',
  'help:about',
] as const
export type SkinCommand = (typeof skinCommands)[number]
export const skinControls = ['targets', 'design', 'navigation', 'pause'] as const
export type ToolbarEntry = SkinCommand | (typeof skinControls)[number] | '|'
export type SkinColors = Record<string, string>
export interface SkinPalette {
  base: string
  colors?: SkinColors
  gradients?: ThemeGradientsConfig
  flowLine?: FlowLineModeConfig
}
export interface SkinManifest {
  format: 1
  id: string
  name: string
  author: string
  version: string
  minHost: string
  maxHost?: string
  license: string
  entry: 'layout.json'
  description?: string
  requires?: string[]
  optional?: string[]
}
export const skinFinishes = {
  flat: '简洁',
  bevel: '经典立体',
  studio: '蓝色工作台',
  industrial: '工业控制台',
  islands: '浮岛',
  paper: '纸笺',
  luna: '晴空立体',
  terminal: '字符终端',
  desktop: '经典桌面',
  mobile: '移动开发',
  macos: '海岸',
  liquid: '液态玻璃',
  win2000: '经典 2000',
  silver: '银翼 XP',
  aero: '玻璃 7',
  metro: '磁贴 8',
  win10: '方窗 10',
  win11: '云母 11',
} as const

export const backgroundAreas = {
  workbench: '工作台',
  editor: '编辑器',
  sidebar: '侧栏',
  ai: 'AI 助手',
} as const
export const toolbarIconStyles = { skin: '跟随皮肤', original: '原色', gray: '灰度' } as const
export const backgroundFits = {
  cover: '填充',
  contain: '适应',
  stretch: '拉伸',
  tile: '平铺',
  center: '居中',
} as const
export type BackgroundArea = keyof typeof backgroundAreas
export type SkinBackground = {
  image: string
  animation?: string
  fit: keyof typeof backgroundFits
  opacity: number
  blur: number
  saturation: number
}

export const welcomeKinds = {
  cards: '卡片',
  portal: '经典门户',
  simple: '简洁',
  glass: '玻璃卡片',
  illustration: '个性插画',
} as const
export const welcomeActions = {
  'file:newProject': '新建项目',
  'file:openProject': '打开项目',
  importE: '导入 .e / .ec',
  'file:openFile': '打开文件',
  'file:openWorkspaceFolder': '打开文件夹',
  'file:newFile': '新建文件',
  'view:skins': '皮肤与布局',
  'tools:settings': '系统设置',
} as const
export type WelcomeAction = keyof typeof welcomeActions
export type WelcomeOptions = NonNullable<SkinDefinition['welcome']>
export const defaultCards: WelcomeAction[] = ['file:newProject', 'file:openProject', 'importE']
export interface SkinDefinition {
  manifest: SkinManifest
  layout: LayoutProfile
  theme?: SkinPalette
  style?: {
    finish?: keyof typeof skinFinishes
    font?: 'system' | 'song' | 'yahei'
    density?: 'compact' | 'normal'
    fontSize?: number
    toolbarSticker?: string
    toolbarAlign?: 'left' | 'center'
    iconSize?: number
    workbenchIcons?: Record<string, string>
    iconStyle?: keyof typeof toolbarIconStyles
    radius?: number
    panelRadius?: number
    dockRadius?: number
    tileRadius?: number
    backgrounds?: Partial<Record<BackgroundArea, SkinBackground>>
    icons?: Partial<Record<SkinCommand, string>>
  }
  menus?: {
    order: MenuId[]
    prefixKeys?: boolean
    keys?: Partial<Record<MenuId, string>>
    extra?: Partial<Record<MenuId, SkinCommand[]>>
  }
  toolbars?: { rows: ToolbarEntry[][] }
  windows?: {
    title?: 'merged' | 'separate'
    buttons?: 'left' | 'right'
    mdi?: 'flat' | 'framed'
    showTabs?: boolean
    prefer?: DockView
    detached?: 'plain' | 'accent'
  }
  editor?: { grid?: 'fine' | 'classic'; minimap?: boolean; summary?: boolean; inlineReview?: boolean }
  welcome?: {
    kind: keyof typeof welcomeKinds
    subtitle?: string
    logo?: string
    mascot?: string
    background?: string
    cards?: WelcomeAction[]
    icons?: Partial<Record<WelcomeAction, string>>
    recentLimit?: number
    version?: boolean
    radius?: number
    opacity?: number
    arrangement?: 'row' | 'column'
    banner?: string
    heading?: string
    sections?: ('recent' | 'notes' | 'help')[]
  }
}
export interface SkinBundle {
  definition: SkinDefinition
  // 主进程校验后只向渲染端交付 PNG 与背景 GIF 数据，不暴露存储路径。
  images: Record<string, string>
  pluginId?: string
  builtin: boolean
}
export interface SkinItem {
  id: string
  manifest?: SkinManifest
  pluginId?: string
  builtin: boolean
  repairable?: boolean
  error?: string
}
export interface SkinOffer {
  token: string
  manifest: SkinManifest
  conflict?: 'id' | 'builtin' | 'name' | 'author' | 'plugin'
  upgrade: boolean
}
export type SkinReply<T> = { ok: true; data: T } | { ok: false; error: string }
export type SkinAPI = {
  list(): Promise<SkinReply<SkinItem[]>>
  read(id: string, version?: string): Promise<SkinReply<SkinBundle>>
  openDesign(): Promise<SkinReply<SkinBundle | null>>
  saveDesign(bundle: SkinBundle, replaceId?: string): Promise<SkinReply<string>>
  exportDesign(bundle: SkinBundle): Promise<SkinReply<boolean>>
  pick(): Promise<SkinReply<SkinOffer | null>>
  install(
    token: string,
    action: 'install' | 'update' | 'copy',
    name?: string,
    keepVersion?: string
  ): Promise<SkinReply<string>>
  saveCopy(id: string, name: string, layout?: LayoutProfile): Promise<SkinReply<string>>
  export(id: string, layout?: LayoutProfile): Promise<SkinReply<boolean>>
  remove(id: string): Promise<SkinReply<boolean>>
  repair(id: string): Promise<SkinReply<boolean>>
  safeMode(): Promise<boolean>
}
export const defaultSkinId = 'ycide.default'
export const classicSkinId = 'ycide.classic'
export const DEFAULT_SKIN_PREVIEW_SECONDS = 20
export const skinCapabilities = [
  'layout',
  'mdi',
  'toolbar',
  'navigation',
  'designer',
  'welcome',
  'theme',
  'windows',
]
export const resourcePath =
  /^(?:preview\.png|images\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\.gif|(?:icons|images)\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\.png)$/
export const validSkinId = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+$/.test(s) &&
  s.length <= 64 &&
  !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(s)
export const versionPattern = /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/
export function compareVersion(a: string, b: string) {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
const plainText = (x: unknown, n: number): x is string =>
  typeof x === 'string' &&
  x.trim() === x &&
  x.length > 0 &&
  x.length <= n &&
  !/[\u0000-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]|(?:https?|file|javascript|data):|url\s*\(|@import|[a-z]:[\\/]|\\\\/i.test(
    x
  )
export const validSkinName = (s: unknown): s is string => plainText(s, 40) && !/[/\\:*?"|]/.test(s)
function fail(path: string, reason: string): never {
  const dot = path.search(/[.[]/)
  throw new Error(
    (dot < 0 ? path + '.json' : path.slice(0, dot) + '.json ' + path.slice(dot)) + '　' + reason
  )
}
function check(test: unknown, path: string, reason: string): asserts test {
  if (!test) fail(path, reason)
}
type Fields = Record<string, unknown>
function record(raw: unknown, path: string, keys?: readonly string[]): asserts raw is Fields {
  check(
    !!raw &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      Object.getPrototypeOf(raw) === Object.prototype,
    path,
    '请使用对象'
  )
  if (keys) for (const k of Object.keys(raw)) check(keys.includes(k), path + '.' + k, '请移除未支持的字段')
}
export function checkSkinData(value: unknown, path: string, depth = 0, limit = { left: 4096 }): void {
  check(depth <= 28 && --limit.left >= 0, path, '请减少嵌套层级或字段数量')
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkSkinData(v, path + '[' + i + ']', depth + 1, limit))
    return
  }
  if (value !== null && typeof value === 'object') {
    record(value, path)
    for (const [key, child] of Object.entries(value)) {
      check(
        key.length <= 90 && !['__proto__', 'prototype', 'constructor'].includes(key),
        path,
        '请移除非法属性'
      )
      checkSkinData(child, path + '.' + key, depth + 1, limit)
    }
  } else if (typeof value === 'string') check(value.length <= 512, path, '文本超过 512 字符')
  else
    check(
      value === null || typeof value === 'boolean' || Number.isFinite(value),
      path,
      '请使用有限数值或布尔值'
    )
}
function items<T extends string>(
  raw: unknown,
  path: string,
  allowed: readonly T[],
  max: number,
  unique = true
): asserts raw is T[] {
  check(Array.isArray(raw) && raw.length >= 1 && raw.length <= max, path, '请提供 1 至 ' + max + ' 项')
  raw.forEach((v, i) => check(allowed.includes(v), path + '[' + i + ']', '请使用宿主允许的 ID 或控件'))
  check(!unique || new Set(raw).size === raw.length, path, '请删除重复项')
}
function range(raw: unknown, path: string, min: number, max: number) {
  check(
    typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max,
    path,
    '请填写 ' + min + ' 至 ' + max + ' 之间的整数'
  )
}
function choice(raw: unknown, path: string, allowed: readonly unknown[]) {
  check(raw === undefined || allowed.includes(raw), path, '可选值为 ' + allowed.join('、'))
}
function bool(raw: unknown, path: string) {
  choice(raw, path, [true, false])
}
const colorTokens = new Set([
  ...THEME_TOKEN_GROUPS.flatMap((g) => g.items.map((t) => t.tokenKey)),
  '--bg-hover',
  '--bg-active',
  '--bg-selection',
  '--bg-input',
  '--border-color',
  '--border-focus',
  '--text-disabled',
  '--text-accent',
  '--text-link',
  '--accent',
  '--accent-hover',
  '--accent-active',
  '--error',
  '--warning',
  '--success',
  '--info',
  '--statusbar-item-hover',
  '--panel-bg',
  '--dialog-bg',
  '--dialog-border',
  '--dialog-shadow',
  '--menu-shadow',
  '--danger',
  '--menu-text-on-accent',
  '--button-secondary-bg',
  '--button-secondary-border',
  '--button-secondary-hover',
])
const color = (c: unknown, path: string) =>
  check(
    typeof c === 'string' && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(c),
    path,
    '请使用 #RRGGBB 或 #RRGGBBAA 颜色'
  )
function colors(c: unknown, path: string, allowed = colorTokens) {
  record(c, path)
  for (const [k, v] of Object.entries(c)) {
    check(allowed.has(k), path + '.' + k, '颜色令牌不受支持')
    color(v, path + '.' + k)
  }
}
function palette(p: unknown) {
  record(p, 'theme', ['base', 'colors', 'gradients', 'flowLine'])
  check(validSkinName(p.base), 'theme.base', '请填写本地主题名称')
  if (p.colors !== undefined) colors(p.colors, 'theme.colors')
  if (p.gradients !== undefined) {
    record(
      p.gradients,
      'theme.gradients',
      THEME_TOKEN_GROUPS.map((g) => g.id)
    )
    for (const [k, v] of Object.entries(p.gradients)) {
      const path = 'theme.gradients.' + k
      record(v, path, ['type', 'enabled', 'secondColors'])
      check(typeof v.enabled === 'boolean', path + '.enabled', '请填写 true 或 false')
      check(
        ['linear-right', 'linear-down', 'linear-diagonal', 'radial'].includes(String(v.type)) &&
          typeof v.type === 'string',
        path + '.type',
        '请选择支持的渐变方向'
      )
      colors(
        v.secondColors,
        path + '.secondColors',
        new Set(THEME_TOKEN_GROUPS.find((g) => g.id === k)!.items.map((t) => t.tokenKey))
      )
    }
  }
  if (p.flowLine !== undefined) {
    const f = p.flowLine
    record(f, 'theme.flowLine', ['mode', 'single', 'multi'])
    check(f.mode === 'single' || f.mode === 'multi', 'theme.flowLine.mode', '请选择 single 或 multi')
    record(f.single, 'theme.flowLine.single', ['mainColor'])
    record(f.multi, 'theme.flowLine.multi', [
      'mainColor',
      'depthHueStep',
      'depthSaturationStep',
      'depthLightnessStep',
    ])
    color(f.single.mainColor, 'theme.flowLine.single.mainColor')
    color(f.multi.mainColor, 'theme.flowLine.multi.mainColor')
    range(f.multi.depthHueStep, 'theme.flowLine.multi.depthHueStep', -360, 360)
    for (const key of ['depthSaturationStep', 'depthLightnessStep'])
      range(f.multi[key], 'theme.flowLine.multi.' + key, -100, 100)
  }
}
const profileFields = [
  'tree',
  'documents',
  'sidebar',
  'activity',
  'showActivity',
  'toolbar',
  'status',
  'editorEdge',
  'editorMinimap',
  'editorSummary',
  'outputEdge',
  'outputOrder',
  'outputTab',
  'aiOpen',
  'aiWidth',
  'sessionsWidth',
  'aiSide',
]
function checkTree(n: Node, path: string) {
  if (n.kind === 'split') {
    record(n, path, ['kind', 'id', 'axis', 'unit', 'size', 'first', 'second'])
    checkTree(n.first, path + '.first')
    checkTree(n.second, path + '.second')
  } else
    record(
      n,
      path,
      n.kind === 'group' ? ['kind', 'id', 'items', 'active', 'edge', 'collapsed'] : ['kind', 'id']
    )
}
export function checkSkinLayout(input: unknown): asserts input is LayoutProfile {
  record(input, 'layout', profileFields)
  for (const f of profileFields.filter((f) => f !== 'editorMinimap' && f !== 'editorSummary'))
    check(Object.prototype.hasOwnProperty.call(input, f), 'layout.' + f, '缺少布局字段，请对照导出的布局文件')
  check(validProfile(input), 'layout.tree', '请检查唯一文档区、全部面板、标签顺序、尺寸与位置')
  checkTree(input.tree, 'layout.tree')
}

export function validateSkin(
  value: unknown,
  hostVersion: string,
  assets: ReadonlySet<string> = new Set()
): SkinDefinition {
  checkSkinData(value, 'skin')
  record(value, 'skin', skinFiles)
  const m = value.manifest
  record(m, 'manifest', [
    'format',
    'id',
    'name',
    'version',
    'author',
    'minHost',
    'maxHost',
    'license',
    'entry',
    'description',
    'requires',
    'optional',
  ])
  check(m.format === 1, 'manifest.format', '仅支持格式 1，请升级 IDE 或重新导出')
  check(validSkinId(m.id), 'manifest.id', '请使用如 studio.daylight 的小写分段标识')
  check(validSkinName(m.name), 'manifest.name', '请填写 1 至 40 字的显示名称')
  check(plainText(m.author, 64), 'manifest.author', '请填写作者')
  check(plainText(m.license, 160), 'manifest.license', '请填写资源许可或来源')
  check(
    m.description === undefined || plainText(m.description, 200),
    'manifest.description',
    '请使用不含链接的纯文本'
  )
  check(m.entry === 'layout.json', 'manifest.entry', '首版入口必须为 layout.json')
  for (const k of ['version', 'minHost', 'maxHost']) {
    if (k === 'maxHost' && m[k] === undefined) continue
    const v = m[k]
    check(typeof v === 'string' && versionPattern.test(v), 'manifest.' + k, '请填写三段式版本号')
  }
  const current = hostVersion.split('-')[0]
  check(
    versionPattern.test(current) && compareVersion(current, m.minHost as string) >= 0,
    'manifest.minHost',
    '此皮肤需要 ycIDE ' + m.minHost + ' 或更高版本'
  )
  check(
    !m.maxHost || compareVersion(current, m.maxHost as string) <= 0,
    'manifest.maxHost',
    '此皮肤仅支持至 ycIDE ' + m.maxHost + '，请更新皮肤'
  )
  for (const k of ['requires', 'optional']) {
    const list = m[k]
    if (list === undefined) continue
    check(Array.isArray(list) && list.length <= 32, 'manifest.' + k, '请提供最多 32 项能力名')
    for (const item of list) {
      check(
        typeof item === 'string' && /^[a-z][a-z0-9.-]{0,63}$/.test(item),
        'manifest.' + k,
        '能力名格式无效'
      )
      check(
        k === 'optional' || skinCapabilities.includes(item),
        'manifest.requires',
        '缺少必要能力 ' + item + '，请使用兼容版本'
      )
    }
  }
  checkSkinLayout(value.layout)
  if (value.theme !== undefined) palette(value.theme)
  const asset = (file: unknown, path: string, folder: string, extension = '.png') =>
    check(
      typeof file === 'string' &&
        file.endsWith(extension) &&
        file.startsWith(folder + '/') &&
        resourcePath.test(file) &&
        assets.has(file),
      path,
      '请在 ' + folder + ' 目录中提供对应的 ' + extension
    )
  const s = value.style
  if (s !== undefined) {
    record(s, 'style', [
      'finish',
      'font',
      'density',
      'fontSize',
      'toolbarSticker',
      'toolbarAlign',
      'iconSize',
      'workbenchIcons',
      'iconStyle',
      'radius',
      'panelRadius',
      'dockRadius',
      'tileRadius',
      'icons',
      'backgrounds',
    ])
    choice(s.finish, 'style.finish', Object.keys(skinFinishes))
    choice(s.font, 'style.font', ['system', 'song', 'yahei'])
    choice(s.density, 'style.density', ['normal', 'compact'])
    if (s.fontSize !== undefined) range(s.fontSize, 'style.fontSize', 12, 18)
    if (s.toolbarSticker !== undefined) asset(s.toolbarSticker, 'style.toolbarSticker', 'images')
    choice(s.toolbarAlign, 'style.toolbarAlign', ['left', 'center'])
    choice(s.iconStyle, 'style.iconStyle', Object.keys(toolbarIconStyles))
    if (s.iconSize !== undefined) range(s.iconSize, 'style.iconSize', 14, 24)
    if (s.radius !== undefined) range(s.radius, 'style.radius', 0, 12)
    if (s.panelRadius !== undefined) range(s.panelRadius, 'style.panelRadius', 0, 32)
    if (s.dockRadius !== undefined) range(s.dockRadius, 'style.dockRadius', 0, 32)
    if (s.tileRadius !== undefined) range(s.tileRadius, 'style.tileRadius', 0, 20)
    if (s.backgrounds !== undefined) {
      record(s.backgrounds, 'style.backgrounds', Object.keys(backgroundAreas))
      for (const [area, bg] of Object.entries(s.backgrounds)) {
        const path = 'style.backgrounds.' + area
        record(bg, path, ['image', 'animation', 'fit', 'opacity', 'blur', 'saturation'])
        asset(bg.image, path + '.image', 'images')
        if (bg.animation !== undefined) asset(bg.animation, path + '.animation', 'images', '.gif')
        choice(bg.fit ?? null, path + '.fit', Object.keys(backgroundFits))
        range(bg.opacity, path + '.opacity', 0, 100)
        range(bg.blur, path + '.blur', 0, 40)
        range(bg.saturation, path + '.saturation', 0, 200)
      }
    }
    if (s.workbenchIcons !== undefined) {
      record(s.workbenchIcons, 'style.workbenchIcons')
      for (const [k, v] of Object.entries(s.workbenchIcons)) {
        if (!/^(activity|tree|tab):[a-zA-Z0-9_-]{1,40}$/.test(k)) throw Error('无效的工作台图标标识')
        asset(v, 'style.workbenchIcons.' + k, 'icons')
      }
    }
    if (s.icons !== undefined) {
      record(s.icons, 'style.icons', skinCommands)
      for (const [k, v] of Object.entries(s.icons)) asset(v, 'style.icons.' + k, 'icons')
    }
  }
  const w = value.windows
  if (w !== undefined) {
    record(w, 'windows', ['title', 'buttons', 'mdi', 'showTabs', 'prefer', 'detached'])
    choice(w.detached, 'windows.detached', ['plain', 'accent'])
    choice(w.prefer, 'windows.prefer', dockViews)
    choice(w.title, 'windows.title', ['merged', 'separate'])
    choice(w.buttons, 'windows.buttons', ['left', 'right'])
    choice(w.mdi, 'windows.mdi', ['flat', 'framed'])
    bool(w.showTabs, 'windows.showTabs')
  }
  const e = value.editor
  if (e !== undefined) {
    record(e, 'editor', ['grid', 'minimap', 'summary', 'inlineReview'])
    choice(e.grid, 'editor.grid', ['fine', 'classic'])
    bool(e.inlineReview, 'editor.inlineReview')
    bool(e.summary, 'editor.summary')
    bool(e.minimap, 'editor.minimap')
  }
  const menus = value.menus
  if (menus !== undefined) {
    record(menus, 'menus', ['order', 'prefixKeys', 'extra', 'keys'])
    if (menus.keys !== undefined) {
      record(menus.keys, 'menus.keys', menuIds)
      const keys = menuIds.map((id, i) => (menus.keys as Record<string, string>)[id] ?? 'FEVIBRCTWH'[i])
      check(
        keys.every((k) => typeof k === 'string' && /^[A-Z]$/.test(k)) && new Set(keys).size === keys.length,
        'menus.keys',
        '助记符必须是无重复的 A–Z 字母'
      )
    }
    items(menus.order, 'menus.order', menuIds, menuIds.length)
    bool(menus.prefixKeys, 'menus.prefixKeys')
    if (menus.extra !== undefined) {
      record(menus.extra, 'menus.extra', menuIds)
      for (const [k, list] of Object.entries(menus.extra)) items(list, 'menus.extra.' + k, skinCommands, 18)
    }
  }
  const bars = value.toolbars
  if (bars !== undefined) {
    record(bars, 'toolbars', ['rows'])
    check(
      Array.isArray(bars.rows) && bars.rows.length > 0 && bars.rows.length <= 4,
      'toolbars.rows',
      '请使用 1 至 4 行工具'
    )
    const controls = new Set<string>()
    bars.rows.forEach((line, i) => {
      const path = 'toolbars.rows[' + i + ']'
      items(line, path, [...skinCommands, ...skinControls, '|'] as const, 36, false)
      check(
        line[0] !== '|' &&
          line[line.length - 1] !== '|' &&
          !line.some((v, j) => v === '|' && line[j - 1] === '|'),
        path,
        '分隔线只能位于两组命令之间'
      )
      for (const part of line) {
        if (part === '|') continue
        check(!controls.has(part), path, '请移除重复的 ' + part)
        controls.add(part)
        check(
          (part !== 'design' && part !== 'navigation') || line.length === 1,
          path,
          '设计操作或导航控件需单独占一行'
        )
      }
    })
  }
  const h = value.welcome
  if (h !== undefined) {
    record(h, 'welcome', [
      'kind',
      'banner',
      'heading',
      'sections',
      'subtitle',
      'logo',
      'mascot',
      'background',
      'cards',
      'icons',
      'recentLimit',
      'version',
      'radius',
      'opacity',
      'arrangement',
    ])
    choice(h.kind ?? null, 'welcome.kind', Object.keys(welcomeKinds))
    choice(h.arrangement, 'welcome.arrangement', ['row', 'column'])
    if (h.subtitle !== undefined)
      check(plainText(h.subtitle, 80), 'welcome.subtitle', '请输入 80 字以内的副标题')
    for (const key of ['logo', 'mascot', 'background'])
      if (h[key] !== undefined) asset(h[key], 'welcome.' + key, 'images')
    if (h.cards !== undefined) items(h.cards, 'welcome.cards', Object.keys(welcomeActions), 8)
    if (h.icons !== undefined) {
      record(h.icons, 'welcome.icons', Object.keys(welcomeActions))
      for (const [id, v] of Object.entries(h.icons)) asset(v, 'welcome.icons.' + id, 'icons')
    }
    if (h.recentLimit !== undefined) range(h.recentLimit, 'welcome.recentLimit', 0, 20)
    if (h.version !== undefined)
      check(typeof h.version === 'boolean', 'welcome.version', '请选择是否显示版本')
    if (h.radius !== undefined) range(h.radius, 'welcome.radius', 0, 32)
    if (h.opacity !== undefined) range(h.opacity, 'welcome.opacity', 0, 100)
    if (h.banner !== undefined) asset(h.banner, 'welcome.banner', 'images')
    check(h.heading === undefined || plainText(h.heading, 50), 'welcome.heading', '请提供 50 字以内的纯文本')
    if (h.sections !== undefined && !(Array.isArray(h.sections) && !h.sections.length))
      items(h.sections, 'welcome.sections', ['recent', 'notes', 'help'], 3)
  }
  return value as unknown as SkinDefinition
}
