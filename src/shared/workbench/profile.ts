import { edges, sideViews, type Edge, type SidebarTab, type ActivityBarSide } from './views'
import { initialTree, validTree, type Node } from './tree'

export type DocumentMode = 'tabs' | 'mdi'
export const outputIds = ['compile', 'terminal', 'hint', 'problems', 'debug'] as const
export type OutputId = (typeof outputIds)[number]

export interface LayoutProfile {
  tree: Node
  documents: DocumentMode
  sidebar: SidebarTab
  activity: ActivityBarSide
  showActivity: boolean
  toolbar: 'top' | 'bottom' | 'dock' | 'hidden'
  status: boolean
  editorMinimap?: boolean
  editorSummary?: boolean
  editorEdge: Edge
  outputEdge: Edge
  outputOrder: OutputId[]
  outputTab: OutputId
  aiOpen: boolean
  aiWidth: number
  sessionsWidth: number
  aiSide: ActivityBarSide
}

export function toolbarOptions(liquid: boolean): Partial<Record<LayoutProfile['toolbar'], string>> {
  return { top: '上方', bottom: '下方', ...(liquid ? { dock: '下方（程序坞）' } : {}), hidden: '隐藏' }
}

export function presetLayout(compact = false, right = false): LayoutProfile {
  return {
    tree: initialTree(compact, right),
    documents: compact ? 'mdi' : 'tabs',
    sidebar: 'project',
    activity: right ? 'right' : 'left',
    showActivity: !compact,
    toolbar: 'top',
    status: true,
    aiSide: right ? 'left' : 'right',
    editorEdge: 'bottom',
    outputEdge: 'top',
    outputOrder: [...outputIds],
    outputTab: 'compile',
    aiOpen: false,
    aiWidth: 420,
    sessionsWidth: 240,
  }
}

export function validProfile(value: unknown): value is LayoutProfile {
  if (!value || typeof value !== 'object') return false
  const p = value as LayoutProfile
  return (
    validTree(p.tree) &&
    (p.documents === 'tabs' || p.documents === 'mdi') &&
    sideViews.includes(p.sidebar) &&
    (p.activity === 'left' || p.activity === 'right') &&
    (p.aiSide === 'left' || p.aiSide === 'right') &&
    ['top', 'bottom', 'dock', 'hidden'].includes(p.toolbar) &&
    typeof p.status === 'boolean' &&
    typeof p.showActivity === 'boolean' &&
    (p.editorMinimap === undefined || typeof p.editorMinimap === 'boolean') &&
    (p.editorSummary === undefined || typeof p.editorSummary === 'boolean') &&
    edges.includes(p.editorEdge) &&
    edges.includes(p.outputEdge) &&
    Array.isArray(p.outputOrder) &&
    p.outputOrder.length === outputIds.length &&
    outputIds.every((id) => p.outputOrder.includes(id)) &&
    outputIds.includes(p.outputTab) &&
    typeof p.aiOpen === 'boolean' &&
    Number.isFinite(p.aiWidth) &&
    p.aiWidth >= 280 &&
    p.aiWidth <= 800 &&
    Number.isFinite(p.sessionsWidth) &&
    p.sessionsWidth >= 180 &&
    p.sessionsWidth <= 480
  )
}
