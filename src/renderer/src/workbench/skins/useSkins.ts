import { cornerVars } from './corners'
import { areas, wallpaper } from './wallpaper'
import { watchAppearance, canRearrange } from './appearance'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  defaultSkinId,
  DEFAULT_SKIN_PREVIEW_SECONDS,
  validSkinId,
  versionPattern,
  type SkinBundle,
  type SkinPalette,
  type SkinReply,
} from '../../../../shared/skin'
import type { ThemeTokenPayload } from '../../../../shared/theme'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import {
  currentKey,
  defaults,
  isHostLayout,
  layoutKey,
  loadLayout,
  readSetting,
  remember,
  validProfile,
  type LayoutProfile,
  type ProfileId,
} from '../layout/profiles'
import { recallWindows, RESET_ARRANGEMENT } from '../layout/controls'

export const choiceKey = 'ycide.workbench.skin.v1'
export const bootKey = 'ycide.workbench.skin.starting.v1'
export const previewCommitted = 'ycide:skin-preview-committed'
type Choice = { id: string; palette: string; version?: string; paletteVersion?: string }
const homeChoice: Choice = { id: defaultSkinId, palette: 'user' }
export type ColorChoice = 'skin' | 'keep' | 'light' | 'dark'
interface ThemeBridge {
  currentTheme: string
  payload: () => ThemeTokenPayload
  apply: (
    name: string,
    persist?: boolean,
    incoming?: ThemeTokenPayload | null,
    layer?: SkinPalette
  ) => Promise<ThemeTokenPayload | null>
  closeDraft: () => Promise<boolean>
}
const store = useUiLayoutStore
export function unwrap<T>(reply: SkinReply<T>): T {
  if (!reply.ok) throw new Error(reply.error)
  return reply.data
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : '皮肤切换失败。')
function readChoice(): Choice {
  try {
    const item = JSON.parse(readSetting(choiceKey) ?? 'null')
    if (
      validSkinId(item?.id) &&
      (validSkinId(item.palette) || ['light', 'dark', 'user'].includes(item.palette))
    ) {
      for (const value of [item.version, item.paletteVersion]) {
        if (value !== undefined && (typeof value !== 'string' || !versionPattern.test(value)))
          return homeChoice
      }
      return {
        id: item.id,
        palette: item.palette,
        version: item.version,
        paletteVersion: item.paletteVersion,
      }
    }
  } catch {
    /* 旧配置不可用时使用宿主默认界面。 */
  }
  return homeChoice
}
export function keptVersion(id: string) {
  const current = readChoice()
  if (current.id === id) return current.version
  if (current.palette === id) return current.paletteVersion
  return undefined
}
export function usesSkinColors() {
  return readChoice().palette !== 'user'
}
export function followCurrentTheme() {
  const item = readChoice()
  if (item.palette !== 'user')
    remember(choiceKey, JSON.stringify({ ...item, palette: 'user', paletteVersion: undefined }))
}
export function profileForSkin(id: string): ProfileId {
  return id === defaultSkinId
    ? readSetting(currentKey) === 'compact'
      ? 'compact'
      : 'default'
    : (('skin-' + id) as ProfileId)
}
function getLayout(bundle: SkinBundle, profile: ProfileId) {
  if (isHostLayout(profile)) return loadLayout(profile)
  const raw = readSetting(layoutKey(profile))
  if (raw) {
    try {
      const saved: unknown = raw.length <= 65536 ? JSON.parse(raw) : null
      if (validProfile(saved)) return { layout: saved, layoutWarning: '' }
    } catch {
      /* 回退到本包的已校验原始布局。 */
    }
  }
  return {
    layout: bundle.definition.layout,
    layoutWarning: raw ? '个人布局已损坏，已恢复皮肤初始布局。' : '',
  }
}
export async function loadBundle(id: string, version?: string) {
  const bundle = unwrap(await window.api.skins.read(id, version))
  await Promise.all(
    Object.values(bundle.images).map(async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
    })
  )
  return bundle
}
function skinStyle(skin: SkinBundle | null) {
  const el = document.documentElement
  const d = skin?.definition,
    style = d?.style
  if (style?.finish) el.dataset.skinFinish = style.finish
  else delete el.dataset.skinFinish
  const { active, vars } = wallpaper(skin)
  for (const area of areas) {
    el.classList.toggle('wall-' + area, active.includes('wall-' + area))
    for (const suffix of ['', '-opacity', '-filter', '-motion']) {
      const key = '--wall-' + area + suffix
      if (vars[key]) el.style.setProperty(key, vars[key])
      else el.style.removeProperty(key)
    }
  }
  const classes: Record<string, boolean> = {
    'skin-active': !!skin,
    'skin-bevel': style?.finish === 'bevel' || style?.finish === 'desktop' || style?.finish === 'win2000',
    'skin-desktop': style?.finish === 'desktop',
    'skin-industrial': style?.finish === 'industrial',
    'skin-islands': style?.finish === 'islands',
    'skin-paper': style?.finish === 'paper',
    'skin-luna': style?.finish === 'luna',
    'skin-terminal': style?.finish === 'terminal',
    'skin-blue-workbench': style?.finish === 'studio',
    'skin-compact': style?.density === 'compact',
    'skin-accent-detached': d?.windows?.detached === 'accent',
    'skin-separated': d?.windows?.title === 'separate',
    'skin-framed': d?.windows?.mdi === 'framed',
    'skin-buttons-left': d?.windows?.buttons === 'left',
    'skin-grid-classic': d?.editor?.grid === 'classic',
    'skin-tabs-auto': d?.windows?.showTabs === false,
  }
  const props: Record<string, string> = {
    '--skin-font':
      style?.font === 'song'
        ? '"SimSun", "宋体", "Microsoft YaHei", sans-serif'
        : style?.font === 'yahei'
          ? '"Microsoft YaHei",sans-serif'
          : 'system-ui, sans-serif',
    '--skin-size': (style?.fontSize ?? 13) + 'px',
    '--skin-icon': (style?.iconSize ?? 16) + 'px',
    ...cornerVars(style),
  }
  for (const [name, enable] of Object.entries(classes)) el.classList.toggle(name, enable)
  for (const [key, value] of Object.entries(props)) {
    if (d) el.style.setProperty(key, value)
    else el.style.removeProperty(key)
  }
}

type Trial = {
  before: {
    skin: SkinBundle | null
    profileId: ProfileId
    layout: LayoutProfile
    theme: string
    payload: ThemeTokenPayload
    overlay?: SkinPalette
    welcome: boolean
  }
  choice: Choice
  deadline: number
}
export function useSkins(bridge: ThemeBridge) {
  const skin = store((s) => s.skin)
  const dialog = store((s) => s.skinDialog)
  const preview = store((s) => s.skinPreview)
  const activeId = skin?.definition.manifest.id ?? defaultSkinId
  const [draftPreview, setDraftPreview] = useState(false)
  const [remaining, setRemaining] = useState(DEFAULT_SKIN_PREVIEW_SECONDS)
  const [pending, setPending] = useState(false)
  const busy = useRef(false),
    started = useRef(false)
  const trial = useRef<Trial | null>(null)
  const latest = useRef(bridge)
  const overlay = useRef<SkinPalette | undefined>(undefined)
  useLayoutEffect(() => {
    latest.current = bridge
  })
  useLayoutEffect(() => {
    skinStyle(skin)
  }, [skin])
  useEffect(() => watchAppearance(window), [])
  function notify(s: string) {
    store.getState().notifyLayout(s)
  }
  async function ready(restoring = false) {
    // 模态框与输入法拥有焦点时不要重排。取消或结束组字后再读当前工作台。
    for (let n = 0; restoring || n < 600; n++) {
      if (canRearrange()) return
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
    }
    throw new Error('请结束组字或关闭当前对话框后重试。')
  }
  async function paint(bundle: SkinBundle, choice: Choice) {
    const saved = await window.api.theme.getCurrent()
    let palette: SkinPalette | undefined
    let warning = ''
    if (choice.palette === 'dark' || choice.palette === 'light')
      palette = { base: choice.palette === 'dark' ? '默认深色' : '默认浅色' }
    else if (choice.palette !== 'user') {
      try {
        const same =
          choice.palette === choice.id && (!choice.paletteVersion || choice.paletteVersion === choice.version)
        palette = (same ? bundle : await loadBundle(choice.palette, choice.paletteVersion)).definition.theme
      } catch {
        warning = '原配色来源不可用，已沿用当前主题。'
      }
    }
    if (palette && !(await window.api.theme.getList()).includes(palette.base)) {
      warning = '找不到关联主题“' + palette.base + '”，已使用当前主题。'
      palette = undefined
    }
    const ok = palette
      ? await latest.current.apply(palette.base, false, null, palette)
      : await latest.current.apply(saved.effectiveThemeId, false, saved.themePayload)
    if (!ok) throw new Error('无法读取主题，已取消切换。')
    overlay.current = palette
    return warning
  }
  async function home(reason = '', reset = true) {
    const current = store.getState()
    const base = reset ? defaults('default') : loadLayout('default').layout
    trial.current = null
    overlay.current = undefined
    if (reset) recallWindows()
    current.setSkinView(null, 'default', base, false)
    if (reset) window.dispatchEvent(new CustomEvent(RESET_ARRANGEMENT, { detail: 'default' }))
    const saved = remember(choiceKey, JSON.stringify(homeChoice)) && remember(bootKey, '')
    try {
      const theme = await window.api.theme.getCurrent()
      await latest.current.apply(theme.effectiveThemeId, false, theme.themePayload)
    } catch {
      reason += ' 当前主题无法读取，请在查看菜单中选择内置主题。'
    }
    notify(reason + (!saved ? ' 无法写入配置，本次恢复仅在当前窗口生效。' : ''))
  }
  async function startup() {
    if (started.current) return
    if (!window.api?.skins) {
      store.setState({ skinReady: true })
      return
    }
    started.current = true
    const choice = readChoice()
    busy.current = true
    try {
      if ((await window.api.skins.safeMode()) || readSetting(bootKey)) {
        await home('已跳过上次皮肤。可以在“查看 → 皮肤与布局”中重新选择或修复。', false)
        return
      }
      if (choice.id === defaultSkinId && choice.palette === 'user') return
      if (!remember(bootKey, choice.id)) throw new Error('无法记录启动状态。')
      const bundle = await loadBundle(choice.id, choice.version)
      const profile = profileForSkin(choice.id)
      const { layout, layoutWarning } = getLayout(bundle, profile)
      const warning = await paint(bundle, choice)
      store.getState().setSkinView(choice.id === defaultSkinId ? null : bundle, profile, layout, false)
      notify(layoutWarning || warning)
      // 至少完成一次真实绘制后清除启动标记。上次加载时崩溃则下次启动先走安全布局。
      requestAnimationFrame(() => requestAnimationFrame(() => remember(bootKey, '')))
    } catch (e) {
      await home(errorText(e) + ' 已恢复默认界面。', false)
    } finally {
      busy.current = false
      store.setState({ skinReady: true })
    }
  }
  async function restore(original: Trial['before']) {
    store.getState().setSkinView(original.skin, original.profileId, original.layout, false)
    store.setState({ welcome: original.welcome })
    overlay.current = original.overlay
    if (!(await latest.current.apply(original.theme, false, original.payload, original.overlay)))
      throw new Error('切换前的主题已不可用。')
  }
  async function start(
    id: string,
    colors: ColorChoice = 'skin',
    keepMode = false,
    draft?: SkinBundle,
    direct = false
  ) {
    if (busy.current || trial.current) return
    busy.current = true
    setPending(true)
    let before: Trial['before'] | undefined
    let applied = false
    try {
      if (draft || direct) {
        setDraftPreview(true)
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      }
      const bundle = draft ?? (await loadBundle(id))
      await ready()
      if (!(await latest.current.closeDraft())) {
        if (direct) throw Error('皮肤已保存，本次应用已取消。')
        return
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const s = store.getState()
      const old = readChoice()
      const ui = latest.current
      before = {
        skin: s.skin,
        profileId: s.profileId,
        layout: s.layout,
        theme: ui.currentTheme,
        payload: ui.payload(),
        overlay: old.palette === 'user' ? undefined : overlay.current,
        welcome: s.welcome,
      }
      const profile = profileForSkin(id)
      const choice: Choice = {
        id,
        palette:
          colors === 'keep'
            ? old.palette
            : colors === 'skin'
              ? bundle.definition.theme
                ? id
                : 'user'
              : colors,
      }
      if (!bundle.builtin) choice.version = bundle.definition.manifest.version
      if (colors === 'keep')
        choice.paletteVersion = old.paletteVersion ?? (old.palette === old.id ? old.version : undefined)
      const info =
        draft || direct ? { layout: bundle.definition.layout, layoutWarning: '' } : getLayout(bundle, profile)
      const layout = keepMode ? { ...info.layout, documents: s.layout.documents } : info.layout
      const warning = colors === 'keep' ? '' : await paint(bundle, choice)
      if (direct) {
        if (!remember(choiceKey, JSON.stringify(choice))) throw Error('无法保存当前皮肤选择。')
        s.setSkinView(bundle, profile, layout, false)
        window.dispatchEvent(new Event(previewCommitted))
        applied = true
        setDraftPreview(false)
        notify(warning || '皮肤已保存并应用。')
        return
      }
      setRemaining(DEFAULT_SKIN_PREVIEW_SECONDS)
      trial.current = { choice, before, deadline: Date.now() + DEFAULT_SKIN_PREVIEW_SECONDS * 1000 }
      s.setSkinView(id === defaultSkinId ? null : bundle, profile, layout, true)
      notify(info.layoutWarning || warning)
    } catch (e) {
      trial.current = null
      if (before) await restore(before).catch(() => home(errorText(e), false))
      throw e
    } finally {
      if ((draft || (direct && !applied)) && !trial.current) {
        store.setState({ skinDialog: true })
        setDraftPreview(false)
      }
      busy.current = false
      setPending(false)
    }
  }
  async function finish(keep: boolean, reason = '') {
    const t = trial.current
    if (!t || busy.current) return
    busy.current = true
    setPending(true)
    try {
      await ready(true)
      if (!draftPreview && keep && Date.now() < t.deadline) {
        const s = store.getState()
        const confirmed = await loadBundle(t.choice.id)
        if (s.skin && JSON.stringify(confirmed) !== JSON.stringify(s.skin))
          throw new Error('预览时皮肤已更新，请重新预览。')
        if (!remember(choiceKey, JSON.stringify(t.choice))) throw new Error('配置写入失败，已取消本次预览。')
        window.dispatchEvent(new Event(previewCommitted))
        store.setState({ skinPreview: false })
      } else await restore(t.before)
      if (reason) notify(reason)
    } catch (e) {
      await restore(t.before).catch(() => home('还原失败，已回到默认界面。', false))
      notify(errorText(e))
    } finally {
      if (draftPreview) {
        store.setState({ skinDialog: true })
        setDraftPreview(false)
      }
      busy.current = false
      trial.current = null
      setPending(false)
    }
  }
  const homeRef = useRef(home)
  useLayoutEffect(() => {
    homeRef.current = home
  })
  // 插件皮肤只读。插件撤下或替换后，保留布局记录，等待用户重新确认新版本。
  useEffect(() => {
    if (!skin?.pluginId || pending) return
    let alive = true
    const check = async () => {
      try {
        const next = await loadBundle(activeId)
        if (JSON.stringify(skin) === JSON.stringify(next)) return
      } catch {
        /* 已禁用或已卸载 */
      }
      if (!alive || busy.current || store.getState().skin !== skin) return
      const message = '插件皮肤已更改或不可用，请在皮肤与布局中重新选择。'
      if (trial.current) await finishRef.current(false, message)
      else await homeRef.current(message, false)
    }
    const off = window.api.on('plugins:changed', () => void check())
    void check()
    return () => {
      alive = false
      off()
    }
  }, [skin, activeId, pending, preview])
  const finishRef = useRef(finish)
  useLayoutEffect(() => {
    finishRef.current = finish
  })
  useEffect(() => {
    if (!preview) return
    const check = () => {
      if (!trial.current) return
      const seconds = Math.max(0, Math.ceil((trial.current.deadline - Date.now()) / 1000))
      setRemaining(seconds)
      if (!seconds) void finishRef.current(false, '预览超时，已还原。')
    }
    const cancel = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.isComposing &&
        !e.defaultPrevented &&
        !document.querySelector('dialog[open]')
      )
        void finishRef.current(false)
    }
    const failed = () => void finishRef.current(false, '预览过程中出现异常，已还原。')
    const timer = window.setInterval(check, 200)
    window.addEventListener('keydown', cancel)
    window.addEventListener('error', failed)
    window.addEventListener('unhandledrejection', failed)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('keydown', cancel)
      window.removeEventListener('error', failed)
      window.removeEventListener('unhandledrejection', failed)
    }
  }, [preview])
  const open = () => {
    if (!window.api?.skins) {
      notify('请在 ycIDE 桌面版管理皮肤。')
      return
    }
    if (!trial.current && !busy.current) store.setState({ skinDialog: true })
    else notify('请先完成当前切换。')
  }
  async function reset() {
    if (busy.current) return
    if (trial.current) await finish(false)
    if (!(await latest.current.closeDraft())) return
    await home()
  }
  return {
    skin,
    dialog,
    preview,
    activeId,
    pending,
    remaining,
    draftPreview,
    start,
    finish,
    open,
    reset,
    startup,
    close: () => store.setState({ skinDialog: false }),
    home,
  }
}
export type SkinController = ReturnType<typeof useSkins>
