import { create } from 'zustand'

import {
  currentKey,
  isHostLayout,
  defaults,
  layoutKey,
  loadLayout,
  readSetting,
  remember,
  validProfile,
  visible,
  type LayoutProfile,
  type ProfileId,
} from '../workbench/layout/profiles'
import { flipColumns, groupFor, patchGroup, update, type Node } from '../workbench/layout/tree'
import type { DockView } from '../workbench/layout/views'
import type { SkinBundle } from '../../../shared/skin'

export type ActivityBarSide = 'left' | 'right'
export type SidebarTab = 'project' | 'library' | 'property' | 'libraries' | 'plugins' | 'themes' | 'git'

const ACTIVITY_BAR_SIDE_KEY = 'ycide.activityBar.side.v1'
const AI_PANEL_OPEN_KEY = 'ycide.aiPanel.open.v1'

type Updater<T> = T | ((prev: T) => T)

function applyUpdater<T>(prev: T, updater: Updater<T>): T {
  return typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater
}

const profileId: ProfileId = readSetting(currentKey) === 'compact' ? 'compact' : 'default'
const initial = loadLayout(profileId)

function dimension(node: Node, id: string): number | undefined {
  if (node.kind !== 'split') return
  return node.id === id ? node.size : (dimension(node.first, id) ?? dimension(node.second, id))
}

// 旧命令仍通过这些属性读写活动区。只把布局树和外观选项持久化，弹窗和业务状态留在内存。
function derive(layout: LayoutProfile) {
  return {
    layout,
    sidebarWidth: dimension(layout.tree, 'sidebar') ?? 260,
    outputHeight: dimension(layout.tree, 'footer') ?? 200,
    sidebarTab: layout.sidebar,
    sidebarCollapsed: !!groupFor(layout.tree, layout.sidebar)?.collapsed,
    activityBarSide: layout.activity,
    showOutput: visible(layout, 'output'),
    showAIPanel: layout.aiOpen,
  }
}

function setDimension(layout: LayoutProfile, id: string, value: number) {
  return derive({
    ...layout,
    tree: update(layout.tree, id, (n) => (n.kind === 'split' ? { ...n, size: value } : n)),
  })
}

export interface UiLayoutState {
  layout: LayoutProfile
  profileId: ProfileId
  skinReady: boolean
  skin: SkinBundle | null
  skinPreview: boolean
  skinDialog: boolean
  welcome: boolean
  maximizedDocument: boolean
  setSkinView: (
    skin: SkinBundle | null,
    profileId: ProfileId,
    layout: LayoutProfile,
    preview: boolean
  ) => void
  layoutDialog: boolean
  layoutWarning: string
  preferredView?: DockView
  // 菜单依据实际文档宿主启用，不写入持久化布局。
  activeDetached: boolean
  dockedCount: number
  setLayoutDialog: (value: boolean) => void
  notifyLayout: (message: string) => void
  changeLayout: (change: Partial<LayoutProfile> | ((layout: LayoutProfile) => Partial<LayoutProfile>)) => void
  switchLayout: (id: ProfileId, reset?: boolean) => void
  reveal: (view: DockView) => void
  sidebarWidth: number
  outputHeight: number
  showOutput: boolean
  sidebarCollapsed: boolean
  sidebarTab: SidebarTab
  activityBarSide: ActivityBarSide
  activityBarContextMenu: { x: number; y: number } | null
  showNewProject: boolean
  showThemeManager: boolean
  showSettings: boolean
  showAIPanel: boolean

  setSidebarWidth: (next: Updater<number>) => void
  setOutputHeight: (next: Updater<number>) => void
  setShowOutput: (next: Updater<boolean>) => void
  setSidebarCollapsed: (next: Updater<boolean>) => void
  setSidebarTab: (next: Updater<SidebarTab>) => void
  setActivityBarSide: (next: Updater<ActivityBarSide>) => void
  setActivityBarContextMenu: (next: Updater<{ x: number; y: number } | null>) => void
  setShowNewProject: (next: Updater<boolean>) => void
  setShowThemeManager: (next: Updater<boolean>) => void
  setShowSettings: (next: Updater<boolean>) => void
  setShowAIPanel: (next: Updater<boolean>) => void
  /** 切换 AI 面板并持久化开关状态 */
  toggleAIPanel: () => void
}

export const useUiLayoutStore = create<UiLayoutState>((set, get) => ({
  profileId,
  ...initial,
  ...derive(initial.layout),
  layoutDialog: false,
  skinReady: !readSetting('ycide.workbench.skin.v1') && !readSetting('ycide.workbench.skin.starting.v1'),
  skin: null,
  skinPreview: false,
  skinDialog: false,
  welcome: false,
  maximizedDocument: false,
  setSkinView: (skin, profileId, layout, skinPreview) => {
    if (!validProfile(layout)) throw new Error('无法使用此布局。')
    set({
      skin,
      profileId,
      ...derive(layout),
      skinPreview,
      preferredView: undefined,
      layoutDialog: false,
      skinDialog: false,
      welcome: false,
      layoutWarning: '',
    })
  },
  activeDetached: false,
  dockedCount: 0,
  preferredView: undefined,
  activityBarContextMenu: null,
  showNewProject: false,
  showThemeManager: false,
  showSettings: false,
  setLayoutDialog: (layoutDialog) => set({ layoutDialog }),
  notifyLayout: (layoutWarning) => set({ layoutWarning }),
  changeLayout: (change) =>
    set((s) => {
      const layout = { ...s.layout, ...(typeof change === 'function' ? change(s.layout) : change) }
      if (!validProfile(layout)) return { layoutWarning: '布局不完整，已保留原有布局。' }
      return derive(layout)
    }),
  switchLayout: (id, reset = false) => {
    const current = get()
    if (current.skin) {
      const layout = isHostLayout(id) ? defaults(id) : current.skin.definition.layout
      set({ ...derive(layout), preferredView: undefined, layoutWarning: '' })
      return
    }
    if (!isHostLayout(id)) return
    if (id === get().profileId && !reset) return
    const next = reset ? { layout: defaults(id), layoutWarning: '' } : loadLayout(id)
    set({
      profileId: id,
      ...derive(next.layout),
      preferredView: undefined,
      layoutWarning: next.layoutWarning,
    })
  },
  reveal: (view) =>
    set((s) => ({
      ...derive({
        ...s.layout,
        sidebar: view === 'output' ? s.sidebarTab : view,
        tree: patchGroup(s.layout.tree, view, { active: view, collapsed: false }),
      }),
      preferredView: view,
    })),
  setSidebarWidth: (next) =>
    set((s) => setDimension(s.layout, 'sidebar', applyUpdater(s.sidebarWidth, next))),
  setOutputHeight: (next) => set((s) => setDimension(s.layout, 'footer', applyUpdater(s.outputHeight, next))),
  setShowOutput: (next) =>
    set((s) => {
      const open = applyUpdater(s.showOutput, next)
      if (!open && !s.showOutput) return s
      if (open && s.showOutput && s.preferredView === 'output') return s
      return {
        ...derive({
          ...s.layout,
          tree: patchGroup(s.layout.tree, 'output', { active: 'output', collapsed: !open }),
        }),
        preferredView: open ? 'output' : undefined,
      }
    }),
  setSidebarCollapsed: (next) =>
    set((s) =>
      derive({
        ...s.layout,
        tree: patchGroup(s.layout.tree, s.sidebarTab, { collapsed: applyUpdater(s.sidebarCollapsed, next) }),
      })
    ),
  setSidebarTab: (next) =>
    set((s) => {
      const sidebar = applyUpdater(s.sidebarTab, next)
      return derive({ ...s.layout, sidebar, tree: patchGroup(s.layout.tree, sidebar, { active: sidebar }) })
    }),
  setActivityBarSide: (next) =>
    set((s) => {
      const activity = applyUpdater(s.activityBarSide, next)
      if (!s.skinPreview && s.profileId === 'default') remember(ACTIVITY_BAR_SIDE_KEY, activity)
      return derive({
        ...s.layout,
        activity,
        tree: s.activityBarSide === activity ? s.layout.tree : flipColumns(s.layout.tree),
        aiSide: activity === 'left' ? 'right' : 'left',
      })
    }),
  setActivityBarContextMenu: (next) =>
    set((s) => ({ activityBarContextMenu: applyUpdater(s.activityBarContextMenu, next) })),
  setShowNewProject: (next) => set((s) => ({ showNewProject: applyUpdater(s.showNewProject, next) })),
  setShowThemeManager: (next) => set((s) => ({ showThemeManager: applyUpdater(s.showThemeManager, next) })),
  setShowSettings: (next) => set((s) => ({ showSettings: applyUpdater(s.showSettings, next) })),
  setShowAIPanel: (next) => set((s) => derive({ ...s.layout, aiOpen: applyUpdater(s.showAIPanel, next) })),
  toggleAIPanel: () =>
    set((s) => {
      if (!s.skinPreview && s.profileId === 'default') remember(AI_PANEL_OPEN_KEY, String(!s.showAIPanel))
      return derive({ ...s.layout, aiOpen: !s.showAIPanel })
    }),
}))

useUiLayoutStore.subscribe((state, previous) => {
  if (
    state.skinPreview ||
    (state.layout === previous.layout && state.profileId === previous.profileId && !previous.skinPreview)
  )
    return
  if (
    !remember(layoutKey(state.profileId), JSON.stringify(state.layout)) ||
    (isHostLayout(state.profileId) && !remember(currentKey, state.profileId))
  ) {
    state.notifyLayout('无法保存布局，本次调整仅在当前窗口生效。')
  }
})
