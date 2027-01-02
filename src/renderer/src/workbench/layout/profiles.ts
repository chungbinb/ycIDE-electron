import type { SidebarTab } from './views'
import { groupFor } from './tree'
import { presetLayout, validProfile, type LayoutProfile } from '../../../../shared/workbench/profile'
export * from '../../../../shared/workbench/profile'

export const profileNames = { default: '默认布局', compact: '分区布局' } as const
export type ProfileId = keyof typeof profileNames | `skin-${string}`
export const isHostLayout = (id: ProfileId): id is keyof typeof profileNames =>
  id === 'default' || id === 'compact'
export const currentKey = 'ycide.workbench.profile.v1'
export const legacyBackupKey = 'ycide.workbench.legacy.v1'
const legacyKeys = [
  'ycide.activityBar.side.v1',
  'ycide.editor.tabbar.position',
  'ycide.output.tabs.placement',
  'ycide.aiPanel.open.v1',
  'ycide.aiPanel.width.v1',
  'ycide.aiSessions.width.v1',
]
export const layoutKey = (id: ProfileId) => 'ycide.workbench.layout.v1.' + id

export function readSetting(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}
export function defaults(id: ProfileId, migrate = false): LayoutProfile {
  const previous = (key: string) => (migrate && id === 'default' ? readSetting(key) : null)
  const width = Number(previous('ycide.aiPanel.width.v1'))
  const sessions = Number(previous('ycide.aiSessions.width.v1'))
  const right = previous('ycide.activityBar.side.v1') === 'right'
  return {
    ...presetLayout(id === 'compact', right),
    editorEdge: previous('ycide.editor.tabbar.position') === 'top' ? 'top' : 'bottom',
    outputEdge: previous('ycide.output.tabs.placement') === 'bottom' ? 'bottom' : 'top',
    aiOpen: previous('ycide.aiPanel.open.v1') === 'true',
    aiWidth: width >= 280 && width <= 800 ? width : 420,
    sessionsWidth: sessions >= 180 && sessions <= 480 ? sessions : 240,
  }
}

export function loadLayout(id: ProfileId) {
  const raw = readSetting(layoutKey(id))
  if (raw === null && id === 'default') {
    const layout = defaults(id, true)
    // 只备份旧布局的六项标量，不读写工程、会话或其他偏好。首次载入即保存，
    // 即使用户没有拖过面板，重启时也不会再次导入旧设置。
    const previous: Record<string, string> = {}
    for (const key of legacyKeys) {
      const value = readSetting(key)
      if (value !== null && value.length <= 64) previous[key] = value
    }
    if (
      Object.keys(previous).length &&
      ((readSetting(legacyBackupKey) === null && !remember(legacyBackupKey, JSON.stringify(previous))) ||
        !remember(layoutKey(id), JSON.stringify(layout)))
    ) {
      return { layout, layoutWarning: '无法保存迁移后的布局，本次调整仅在当前窗口生效。' }
    }
    return { layout, layoutWarning: '' }
  }
  if (raw !== null && raw.length <= 65536) {
    try {
      const data: unknown = JSON.parse(raw)
      if (validProfile(data)) return { layout: data, layoutWarning: '' }
    } catch {
      /* 损坏的配置不能阻止启动 */
    }
  }
  return {
    layout: defaults(id),
    layoutWarning: raw === null ? '' : '布局配置损坏，已恢复本布局的默认设置。',
  }
}

export function visible(profile: LayoutProfile, view: SidebarTab | 'output') {
  const group = groupFor(profile.tree, view)
  return group?.active === view && !group.collapsed
}
