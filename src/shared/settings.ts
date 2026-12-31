import type { AICustomModelConfig, AISupportedModel } from './ai'
import { DEFAULT_LIBRARY_STORE_INDEX_URL } from './library-store'

/** 系统设置 */

export interface IDESettings {
  /** 标题栏高度 (px) */
  titlebarHeight: number
  /** 工具栏高度 (px) */
  toolbarHeight: number
  /** 工具栏图标大小 (px) */
  toolbarIconSize: number
  /** 标题栏菜单字体 */
  titlebarMenuFontFamily: string
  /** 标题栏菜单字号 (px) */
  titlebarMenuFontSize: number
  /** 界面字体 */
  fontFamily: string
  /** 界面字号 (px) */
  fontSize: number
  /** 编辑器字体 */
  editorFontFamily: string
  /** 编辑器字号 (px) */
  editorFontSize: number
  /** 编辑器行高 (px) */
  editorLineHeight: number
  /** 子程序表头冻结 */
  editorFreezeSubTableHeader: boolean
  /** 代码预览区（缩略图） */
  editorShowMinimapPreview: boolean
  /** 编辑器右侧变量汇总面板 */
  editorShowVarSummaryPanel: boolean
  /**
   * 可视化设计器画布模式。
   * 'center'：窗体居中显示，缩放以中心/光标为基准，按住空格可任意平移。
   * 'topleft'：易语言风格，窗体固定在画布左上角，缩放以窗体左上角为基准，不支持空格平移（默认）。
   */
  designerCanvasMode: 'center' | 'topleft'
  restoreLastProject: boolean
  compilerDefaultStaticLink: boolean
  mcpSessionEdits: boolean
  mcpSessionCompile: boolean
  defaultProjectPath: string
  /**
   * VC6 现代样式（默认启用）：编译出的 Windows 程序使用 comctl32 v6 视觉主题
   * （嵌入清单 + 启动时显式建立激活上下文）。关闭则不嵌清单，控件呈经典 Win32 灰样式。
   */
  designerVc6Style: boolean
  /** 背景图路径；空 = 不显示背景图 */
  backgroundImagePath: string
  /** 背景图填充方式 */
  backgroundImageFit: 'cover' | 'contain' | 'stretch' | 'tile' | 'center'
  /** 磨砂玻璃：背景图模糊处理；仅在设置了背景图时生效 */
  backgroundFrostedGlass: boolean
  /** 磨砂强度：背景图模糊半径 (px) */
  backgroundFrostedBlur: number
  /** 前景（界面）不透明度 (%)：越低背景图越明显；100 = 背景图不可见 */
  backgroundForegroundOpacity: number
  /** 整体（窗口）不透明度 (%) */
  windowOpacity: number
  /** AI 助手字体 */
  aiFontFamily: string
  /** AI 助手字号 (px) */
  aiFontSize: number
  /** AI 默认模型 */
  aiModel: AISupportedModel
  /** DeepSeek API Key */
  aiDeepseekApiKey: string
  /** GLM API Key */
  aiGlmApiKey: string
  /** 自定义模型列表 */
  aiCustomModels: AICustomModelConfig[]
  /** 插件提供的模型的 API Key：键为「插件ID:提供方ID」（内置 DeepSeek / GLM 仍用上面两个字段） */
  aiProviderApiKeys: Record<string, string>
  /** 默认编译器的插件贡献 ID。空值按工程目标自动选择，项目文件里的 Compiler= 优先。 */
  compilerId: string
  /** 表格编辑器流程线的渲染后端（渲染后端插件提供的 ID）；空 = 默认（DOM） */
  tableRendererId: string
  /** 支持库在线索引地址 */
  libraryStoreIndexUrl: string
  /** 商店索引签名公钥（SPKI DER 的 base64），自建商店时填写；有公钥时索引必须带有效签名 */
  storeIndexPublicKeys: string[]
  /**
   * Zig 编译器可执行文件路径（绿色版解压后手动指定）。
   * 空 = 按内置目录（IDE 目录下 compiler/zig 等）自动查找。
   */
  compilerZigPath: string
  /**
   * 编译（生成可执行文件）时的优化级别。
   * 「运行/调试」始终用 O0 保证响应速度，不受此项影响。
   */
  compilerOptimizeLevel: 'O0' | 'O1' | 'O2' | 'Os'
  androidSdkPath: string
  androidGradlePath: string
  androidAdbPath: string
  androidGradlePluginVersion: string
  androidCompileSdk: number
  androidMinSdk: number
  androidTargetSdk: number
  androidPackagePrefix: string
  androidEmulatorKind: 'ldplayer' | 'android-studio' | 'custom'
  androidEmulatorExePath: string
  androidEmulatorLaunchArgs: string
  androidAdbConnectAddress: string
  androidAdbDeviceId: string
  androidAutoStartEmulator: boolean
}

export const DEFAULT_IDE_SETTINGS: IDESettings = {
  titlebarHeight: 32,
  toolbarHeight: 36,
  toolbarIconSize: 16,
  titlebarMenuFontFamily: '"Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif',
  titlebarMenuFontSize: 13,
  fontFamily: '"Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif',
  fontSize: 13,
  editorFontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace',
  editorFontSize: 14,
  editorLineHeight: 20,
  editorFreezeSubTableHeader: false,
  editorShowMinimapPreview: true,
  editorShowVarSummaryPanel: true,
  designerCanvasMode: 'topleft',
  restoreLastProject: false,
  compilerDefaultStaticLink: false,
  mcpSessionEdits: false,
  mcpSessionCompile: false,
  defaultProjectPath: '',
  designerVc6Style: true,
  backgroundImagePath: '',
  backgroundImageFit: 'cover',
  backgroundFrostedGlass: false,
  backgroundFrostedBlur: 8,
  backgroundForegroundOpacity: 85,
  windowOpacity: 100,
  aiFontFamily: '"Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif',
  aiFontSize: 13,
  aiModel: 'deepseek-flash',
  aiDeepseekApiKey: '',
  aiGlmApiKey: '',
  aiCustomModels: [],
  aiProviderApiKeys: {},
  compilerId: '',
  tableRendererId: '',
  libraryStoreIndexUrl: DEFAULT_LIBRARY_STORE_INDEX_URL,
  storeIndexPublicKeys: [],
  compilerZigPath: '',
  compilerOptimizeLevel: 'O2',
  androidSdkPath: '',
  androidGradlePath: '',
  androidAdbPath: '',
  androidGradlePluginVersion: '8.5.2',
  androidCompileSdk: 35,
  androidMinSdk: 23,
  androidTargetSdk: 35,
  androidPackagePrefix: 'com.ycide.app',
  androidEmulatorKind: 'ldplayer',
  androidEmulatorExePath: '',
  androidEmulatorLaunchArgs: '',
  androidAdbConnectAddress: '',
  androidAdbDeviceId: '',
  androidAutoStartEmulator: false,
}

/** 前景不透明度下限 (%)：再低界面文字基本看不清 */
export const MIN_FOREGROUND_OPACITY = 20
/** 磨砂强度上限 (px) */
export const MAX_FROSTED_BLUR = 40
/** 窗口不透明度下限 (%)：防止把窗口调到完全看不见、找不回设置入口 */
export const MIN_WINDOW_OPACITY = 30

export function resolveIDESettings(raw?: Partial<IDESettings> | null): IDESettings {
  const d = DEFAULT_IDE_SETTINGS
  if (!raw || typeof raw !== 'object') return { ...d }

  const aiCustomModels = resolveCustomModels(raw.aiCustomModels)
  const resolvedFontFamily = typeof raw.fontFamily === 'string' && raw.fontFamily.trim() ? raw.fontFamily.trim() : d.fontFamily
  const resolvedFontSize = clampInt(raw.fontSize, 10, 24, d.fontSize)

  return {
    titlebarHeight: clampInt(raw.titlebarHeight, 24, 60, d.titlebarHeight),
    toolbarHeight: clampInt(raw.toolbarHeight, 24, 60, d.toolbarHeight),
    toolbarIconSize: clampInt(raw.toolbarIconSize, 12, 32, d.toolbarIconSize),
    titlebarMenuFontFamily: typeof raw.titlebarMenuFontFamily === 'string' && raw.titlebarMenuFontFamily.trim()
      ? raw.titlebarMenuFontFamily.trim()
      : resolvedFontFamily,
    titlebarMenuFontSize: clampInt(raw.titlebarMenuFontSize, 10, 24, resolvedFontSize),
    fontFamily: resolvedFontFamily,
    fontSize: resolvedFontSize,
    editorFontFamily: typeof raw.editorFontFamily === 'string' && raw.editorFontFamily.trim()
      ? raw.editorFontFamily.trim()
      : d.editorFontFamily,
    editorFontSize: clampInt(raw.editorFontSize, 10, 30, d.editorFontSize),
    editorLineHeight: clampInt(raw.editorLineHeight, 14, 54, d.editorLineHeight),
    editorFreezeSubTableHeader: typeof raw.editorFreezeSubTableHeader === 'boolean'
      ? raw.editorFreezeSubTableHeader
      : d.editorFreezeSubTableHeader,
    editorShowMinimapPreview: typeof raw.editorShowMinimapPreview === 'boolean'
      ? raw.editorShowMinimapPreview
      : d.editorShowMinimapPreview,
    editorShowVarSummaryPanel: typeof raw.editorShowVarSummaryPanel === 'boolean'
      ? raw.editorShowVarSummaryPanel
      : d.editorShowVarSummaryPanel,
    restoreLastProject: raw.restoreLastProject === true,
    compilerDefaultStaticLink: raw.compilerDefaultStaticLink === true,
    mcpSessionEdits: raw.mcpSessionEdits === true,
    mcpSessionCompile: raw.mcpSessionCompile === true,
    defaultProjectPath: typeof raw.defaultProjectPath === 'string' ? raw.defaultProjectPath.trim() : '',
    designerCanvasMode: resolveDesignerCanvasMode(raw.designerCanvasMode, d.designerCanvasMode),
    designerVc6Style: typeof raw.designerVc6Style === 'boolean' ? raw.designerVc6Style : d.designerVc6Style,
    backgroundImagePath: resolvePath(raw.backgroundImagePath, d.backgroundImagePath),
    backgroundImageFit: resolveBackgroundImageFit(raw.backgroundImageFit, d.backgroundImageFit),
    backgroundFrostedGlass: typeof raw.backgroundFrostedGlass === 'boolean' ? raw.backgroundFrostedGlass : d.backgroundFrostedGlass,
    backgroundFrostedBlur: clampInt(raw.backgroundFrostedBlur, 1, MAX_FROSTED_BLUR, d.backgroundFrostedBlur),
    backgroundForegroundOpacity: clampInt(raw.backgroundForegroundOpacity, MIN_FOREGROUND_OPACITY, 100, d.backgroundForegroundOpacity),
    windowOpacity: clampInt(raw.windowOpacity, MIN_WINDOW_OPACITY, 100, d.windowOpacity),
    aiFontFamily: typeof raw.aiFontFamily === 'string' && raw.aiFontFamily.trim()
      ? raw.aiFontFamily.trim()
      : d.aiFontFamily,
    aiFontSize: clampInt(raw.aiFontSize, 10, 24, d.aiFontSize),
    aiModel: resolveAIModel(raw.aiModel, d.aiModel, aiCustomModels),
    aiDeepseekApiKey: resolveSecret(raw.aiDeepseekApiKey, d.aiDeepseekApiKey),
    aiGlmApiKey: resolveSecret(raw.aiGlmApiKey, d.aiGlmApiKey),
    aiCustomModels,
    aiProviderApiKeys: resolveProviderApiKeys(raw.aiProviderApiKeys),
    compilerId: typeof raw.compilerId === 'string' ? raw.compilerId.trim() : d.compilerId,
    tableRendererId: typeof raw.tableRendererId === 'string' ? raw.tableRendererId.trim() : d.tableRendererId,
    libraryStoreIndexUrl: resolveUrl(raw.libraryStoreIndexUrl, d.libraryStoreIndexUrl),
    storeIndexPublicKeys: Array.isArray(raw.storeIndexPublicKeys)
      ? raw.storeIndexPublicKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map(k => k.trim())
      : d.storeIndexPublicKeys,
    compilerZigPath: resolvePath(raw.compilerZigPath, d.compilerZigPath),
    compilerOptimizeLevel: resolveOptimizeLevel(raw.compilerOptimizeLevel, d.compilerOptimizeLevel),
    androidSdkPath: resolvePath(raw.androidSdkPath, d.androidSdkPath),
    androidGradlePath: resolvePath(raw.androidGradlePath, d.androidGradlePath),
    androidAdbPath: resolvePath(raw.androidAdbPath, d.androidAdbPath),
    androidGradlePluginVersion: resolveText(raw.androidGradlePluginVersion, d.androidGradlePluginVersion),
    androidCompileSdk: clampInt(raw.androidCompileSdk, 23, 99, d.androidCompileSdk),
    androidMinSdk: clampInt(raw.androidMinSdk, 21, 99, d.androidMinSdk),
    androidTargetSdk: clampInt(raw.androidTargetSdk, 23, 99, d.androidTargetSdk),
    androidPackagePrefix: resolvePackagePrefix(raw.androidPackagePrefix, d.androidPackagePrefix),
    androidEmulatorKind: resolveAndroidEmulatorKind(raw.androidEmulatorKind, d.androidEmulatorKind),
    androidEmulatorExePath: resolvePath(raw.androidEmulatorExePath, d.androidEmulatorExePath),
    androidEmulatorLaunchArgs: resolveText(raw.androidEmulatorLaunchArgs, d.androidEmulatorLaunchArgs),
    androidAdbConnectAddress: resolveText(raw.androidAdbConnectAddress, d.androidAdbConnectAddress),
    androidAdbDeviceId: resolveText(raw.androidAdbDeviceId, d.androidAdbDeviceId),
    androidAutoStartEmulator: typeof raw.androidAutoStartEmulator === 'boolean'
      ? raw.androidAutoStartEmulator
      : d.androidAutoStartEmulator,
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

function resolveAIModel(value: unknown, fallback: AISupportedModel, custom: AICustomModelConfig[]): AISupportedModel {
  if (typeof value !== 'string') return fallback
  const normalized = value.trim()
  if ((normalized === 'deepseek-v4-flash' || normalized === 'deepseek-v3.2') && !custom.some(m => m.id === normalized)) {
    return 'deepseek-flash'
  }
  return normalized || fallback
}

function resolveSecret(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  return value.trim()
}

function resolveText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  return value.trim()
}

function resolvePath(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  return value.trim()
}

function resolvePackagePrefix(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/\.+/g, '.')
    .replace(/^\.|\.$/g, '')
  return normalized.includes('.') ? normalized : fallback
}

function resolveAndroidEmulatorKind(value: unknown, fallback: IDESettings['androidEmulatorKind']): IDESettings['androidEmulatorKind'] {
  if (value === 'ldplayer' || value === 'android-studio' || value === 'custom') return value
  return fallback
}

function resolveUrl(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  return trimmed || fallback
}

function resolveCustomModels(value: unknown): AICustomModelConfig[] {
  if (!Array.isArray(value)) return []
  const out: AICustomModelConfig[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<AICustomModelConfig>
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    const label = typeof raw.label === 'string' ? raw.label.trim() : ''
    const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint.trim() : ''
    const modelName = typeof raw.modelName === 'string' ? raw.modelName.trim() : ''
    const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : ''
    if (!id || !label || !endpoint || !modelName) continue
    out.push({ id, label, endpoint, modelName, apiKey })
  }
  return out
}

function resolveProviderApiKeys(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, secret] of Object.entries(value as Record<string, unknown>)) {
    if (typeof secret === 'string' && secret.trim() && key.trim()) out[key.trim()] = secret.trim()
  }
  return out
}

/** 优化级别：只认白名单，非法值回落默认（避免脏配置把非法参数传给编译器） */
function resolveOptimizeLevel(value: unknown, fallback: IDESettings['compilerOptimizeLevel']): IDESettings['compilerOptimizeLevel'] {
  return (value === 'O0' || value === 'O1' || value === 'O2' || value === 'Os') ? value : fallback
}

/** 设计器画布模式：只认 'center' / 'topleft'，非法值回落默认 */
function resolveDesignerCanvasMode(value: unknown, fallback: IDESettings['designerCanvasMode']): IDESettings['designerCanvasMode'] {
  return (value === 'center' || value === 'topleft') ? value : fallback
}

/** 背景图填充方式：只认白名单，非法值回落默认 */
function resolveBackgroundImageFit(value: unknown, fallback: IDESettings['backgroundImageFit']): IDESettings['backgroundImageFit'] {
  return (value === 'cover' || value === 'contain' || value === 'stretch' || value === 'tile' || value === 'center') ? value : fallback
}
