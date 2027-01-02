import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { readSetting, remember, type ProfileId } from './profiles'

type Entry = { id: string; uuid: string; detached: boolean }
const key = (profile: ProfileId) => 'ycide.workbench.windows.v1.' + profile
const limit = 96

function entries(profile: ProfileId): Entry[] {
  const raw = readSetting(key(profile))
  if (raw && raw.length <= 512000) {
    try {
      const list: unknown = JSON.parse(raw)
      if (Array.isArray(list))
        return list
          .slice(-limit)
          .filter(
            (e) =>
              e &&
              typeof e.id === 'string' &&
              typeof e.uuid === 'string' &&
              /^[0-9a-f-]{36}$/.test(e.uuid) &&
              typeof e.detached === 'boolean'
          )
    } catch {
      /* 位置信息损坏时文档仍停靠在主窗口。 */
    }
  }
  return []
}

export function rememberedWindows(profile: ProfileId) {
  return new Set(
    entries(profile)
      .filter((entry) => entry.detached)
      .map((entry) => entry.id)
  )
}

// 路径只作为个人设置中的本地键。窗口名和主进程位置记录使用与标题无关的随机标识。
export function recordWindow(profile: ProfileId, id: string, detached: boolean) {
  if (useUiLayoutStore.getState().skinPreview) return 'ycIDE-editor-preview-' + crypto.randomUUID()
  const list = entries(profile)
  const uuid = list.find((entry) => entry.id === id)?.uuid ?? crypto.randomUUID()
  if (
    !remember(
      key(profile),
      JSON.stringify([...list.filter((entry) => entry.id !== id), { id, uuid, detached }].slice(-limit))
    )
  ) {
    useUiLayoutStore.getState().notifyLayout('独立窗口位置无法保存，本次操作仍生效。')
  }
  return 'ycIDE-editor-' + profile + '-' + uuid
}

export function tryPopup(name: string) {
  try {
    const popup = window.open('about:blank', name, 'popup=yes,width=1080,height=820')
    if (popup && !popup.closed) return popup
  } catch {
    /* 宿主禁止新窗口时退回原视图。 */
  }
  useUiLayoutStore.getState().notifyLayout('无法打开独立窗口，已保留原位置。请检查弹窗权限。')
  return null
}
