export const sideViews = ['project', 'library', 'property', 'git', 'libraries', 'plugins', 'themes'] as const
export type SidebarTab = (typeof sideViews)[number]
export type ActivityBarSide = 'left' | 'right'
export const dockViews = [...sideViews, 'output'] as const
export type DockView = (typeof dockViews)[number]
export type Edge = 'left' | 'right' | 'top' | 'bottom'
export type TabEdge = Edge | 'activity'
export const edges: readonly Edge[] = ['left', 'right', 'top', 'bottom']
export const edgeLabels: Record<Edge, string> = { left: '左侧', right: '右侧', top: '上方', bottom: '下方' }

interface ViewDefinition {
  label: string
  owner: string
  minWidth: number
  minHeight: number
  placements: readonly (Edge | 'document' | 'output' | 'dialog')[]
  multiple: boolean
  detachable: boolean
  restore: 'panel' | 'session' | 'manual'
  plugin?: string
}

function panel(label: string, owner: string, width = 168, height = 96): ViewDefinition {
  return {
    label,
    owner,
    minWidth: width,
    minHeight: height,
    placements: edges,
    multiple: false,
    detachable: false,
    restore: 'panel',
  }
}
function documentView(label: string, owner: string): ViewDefinition {
  return { ...panel(label, owner, 260, 156), placements: ['document'], detachable: true, restore: 'session' }
}
function outputTab(label: string): ViewDefinition {
  return { ...panel(label, 'OutputPanel', 200), placements: ['output'] }
}

// 内置视图的稳定身份与宿主能力。展示名称、分组顺序和实例位置不参与身份判定。
export const views = {
  project: panel('项目管理器', 'Sidebar'),
  library: panel('支持库', 'Sidebar'),
  property: panel('属性', 'Sidebar', 192),
  libraries: panel('支持库管理', 'LibraryBrowser', 200),
  plugins: panel('插件管理', 'PluginBrowser', 200),
  themes: panel('主题管理器', 'ThemeManager', 192),
  git: { ...panel('源代码管理', 'GitPanel', 206), plugin: 'ycide.git' },
  output: panel('输出面板', 'OutputPanel', 220, 100),
  compile: outputTab('输出'),
  terminal: outputTab('终端'),
  hint: outputTab('提示'),
  problems: outputTab('问题'),
  debug: outputTab('调试'),
  documents: { ...panel('文档区', 'Editor', 320, 160), placements: ['document'] },
  file: { ...documentView('编辑器', 'Editor'), multiple: true },
  form: { ...documentView('窗口设计器', 'FormWorkspace'), multiple: true },
  pluginEditor: { ...documentView('插件编辑器', 'PluginWebEditor'), multiple: true },
  pluginInfo: documentView('插件详情', 'PluginBrowser'),
  libraryInfo: documentView('支持库详情', 'LibraryBrowser'),
  themeEditor: documentView('主题草稿', 'ThemeManager'),
  ai: { ...panel('AI 助手', 'AIAssistantPanel', 280), placements: ['left', 'right'], detachable: true },
  libraryViewer: { ...panel('支持库查看器', 'LibraryViewer'), placements: ['dialog'], detachable: true },
  module: {
    ...panel('模块接口', 'ModulePublicInfo'),
    placements: ['dialog'],
    detachable: true,
    multiple: true,
    restore: 'manual',
  },
  settings: { ...panel('系统设置', 'SettingsDialog'), placements: ['dialog'], restore: 'manual' },
} satisfies Record<string, ViewDefinition>

export function isDockView(value: unknown): value is DockView {
  return dockViews.some((id) => id === value)
}
