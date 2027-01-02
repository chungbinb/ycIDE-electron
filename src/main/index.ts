import { libraryDefinition, librarySamples } from './libraryDefinition'
import { defaultModuleOptions, moduleTemplate, moduleTestTemplate } from '../shared/modules'
import { debugCommands } from '../shared/debugCommand'
import { convertCom, comMetadata } from './comSupport'
import { attachUpdater } from './updater'
import { attachCommunityAccount, communityAccess } from './community/ipc'
import { communityEndpoint } from './community/gateway'
import { communityModel } from '../shared/communityAccount'
import { registerIdeMcp, syncIdeMcp, revokeIdeMcpGrants, mcpBuildTask } from './ideMcp'
import { projectRenameFiles } from './projectRenameFiles'
import { registerOpenCode } from './openCodeIpc'
import { installWorkbenchWindows, fittedBounds } from './workbenchWindows'
import { registerSkins } from './skinIpc'
import { isWindowRect } from '../shared/workbenchGeometry'
import { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, shell, screen, safeStorage, type BrowserWindowConstructorOptions, type MenuItemConstructorOptions } from 'electron'
import { join, dirname, basename, extname } from 'path'
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, appendFileSync, copyFileSync, statSync, unlinkSync, rmSync } from 'fs'
import { readFile as readFileAsync, writeFile as writeFileAsync, readdir as readdirAsync, stat as statAsync } from 'fs/promises'
import { spawn as spawnPty, type IPty } from 'node-pty'
import { execFile } from 'child_process'
import iconv from 'iconv-lite'
import { parseEClipLongTextConstants, restoreLongTextConstantsInPastedText } from './eclipClipboard'
import { ensureCompilerWarm, getWarmupState, invalidateWarmup, onWarmupStateChange } from './compilerWarmup'
import { libraryManager } from './libraryManager'
import { runExecutable, stopExecutable, isRunning, readDebugMember, inspectDebugExecutable, pauseDebugExecutable, continueDebugExecutable, setCompilerHost, findZigCompiler } from './compiler'
import { mcpCompilerContext, compileViaWorker, notifyWorkerLibrariesChanged, setWorkerCompilerSettingsReader } from './compileWorkerClient'
import { setRuntimeEnv } from './runtimeEnv'
import { buildAndRunAndroidProject, shouldRunAsAndroid } from './android-runner'
import { normalizeRuntimePlatform } from '../shared/platform'
import { initPluginHost, getPluginService } from './plugins/electronPluginHost'
import { registerGit } from './git/ipc'
import { CompilerService, ZIG_COMPILER_ID, NATIVE_COMPILER_ID, readProjectValue, type CompilerEntry, type CompilerBackend } from './compilers/compilerService'
import { filterWindowUnits, projectWindowUi, resolveWindowProviders, validateProjectWindowUi } from './windowUiService'
import { collectWindowUiProviders, readWindowUiProject, requireWindowUiProvider } from '../shared/plugin/windowUiProviders'
import { buildContributionModel } from '../shared/plugin/contributions'
import { resolveMenubar, type ResolvedMenuItem } from '../shared/plugin/contributions'
import { buildTargetMenus, buildRecentOpenedEntries, buildThemeEntries, RECENT_OPENED_SUBMENU, THEMES_SUBMENU } from '../shared/plugin/workbenchMenus'
import {
  BUILTIN_DARK_THEME_ID,
  validateThemeImportConflictDecision,
  validateCustomThemeName,
  validateThemePortabilityImportPayload,
  portableTheme,
  THEME_CONFIG_VERSION,
  THEME_PORTABILITY_SCHEMA_VERSION,
  createDefaultThemeTokenPayload,
  createDefaultThemeConfig,
  isThemeConfigV1,
  isThemeConfigV2,
  resolveThemeTokenPayload,
  type SaveAsCustomThemeRequest,
  type SaveAsCustomThemeResult,
  type ThemeConfigErrorCode,
  type ThemeConfigV2,
  type ThemeDefinition,
  type ThemeId,
  type ThemeTokenPayload,
  type ThemeResolutionResult,
  type ThemeResolutionWarningCode,
  type ThemePortabilityExportDto,
  type ThemeImportConflictDecision,
  type ThemeImportValidationDiagnostic
} from '../shared/theme'
import { THEME_TOKEN_GROUPS } from '../shared/theme-tokens'
import { scanYcmdRegistry } from './ycmd-registry'
import { resolveIDESettings, type IDESettings } from '../shared/settings'
import type { AIChatRequest, AIChatWithToolsRequest, AIEditRequest, AIModelEndpoint } from '../shared/ai'
import { collectAIModels } from '../shared/plugin/aiContributions'
import { runAIChat, runAIChatStream, runAIChatWithTools, runAIEdit, runAIEditStream } from './ai-assistant'
import type { EProjectImportRequest, OpenProjectSelectionResult, OpenWorkspaceFolderSelectionResult } from '../shared/eprojectImport'
import { getEProjectImportTarget, importEProjectFile } from './eproject/importService'
import { manageModules } from './moduleManager'
import { initPathGuard, authorizeRoot, validatePath } from './security/pathGuard'
import { OFFICIAL_STORE_INDEX_KEYS } from './security/signature'
import { isSafeExternalUrl } from '../shared/urlSafety'
import { collectOpenFiles, fileOpenArguments } from './fileOpen'
import { registerWindowsFileAssociations } from './windowsFileAssociations'

const isDev = !app.isPackaged
// 隔离的发行包验收进程不接管用户文件关联、不触发在线更新，也不弹出资源管理器。
const verifyDistribution = app.commandLine.hasSwitch('ycide-verify-distribution') &&
  !!app.commandLine.getSwitchValue('user-data-dir')
if(!process.env.YCIDE_COM_HOME)process.env.YCIDE_COM_HOME=isDev?join(app.getAppPath(),'.ycide-com'):join(app.getPath('userData'),'com')
const runtimePlatform = normalizeRuntimePlatform(process.platform)
const startupFiles = fileOpenArguments(process.argv.slice(process.defaultApp ? 2 : 1), process.cwd())
const primaryInstance = app.requestSingleInstanceLock({ files: startupFiles })
const pendingExternalFiles: string[] = []
let externalOpenWindow: BrowserWindow | undefined
let workbenchReady = false

function enqueueExternalFiles(values: unknown, fromDrop = false): void {
  const files = collectOpenFiles(values, fromDrop)
  if (!files.length) return
  pendingExternalFiles.push(...files)
  if (externalOpenWindow && !externalOpenWindow.isDestroyed()) {
    externalOpenWindow.webContents.send('file:externalOpenPending')
  }
}

if (!primaryInstance) {
  app.exit(0)
} else {
  enqueueExternalFiles(startupFiles)
  app.on('open-file', (event, file) => {
    event.preventDefault()
    enqueueExternalFiles([file])
    if (workbenchReady && !externalOpenWindow) createWindow()
  })
  app.on('second-instance', (_event, commandLine, workingDirectory, additionalData) => {
    const files = (additionalData as { files?: unknown } | undefined)?.files
    enqueueExternalFiles(files ?? fileOpenArguments(commandLine.slice(1), workingDirectory))
    if (!workbenchReady) return
    if (!externalOpenWindow) createWindow()
    else {
      if (externalOpenWindow.isMinimized()) externalOpenWindow.restore()
      externalOpenWindow.show()
      externalOpenWindow.focus()
    }
  })
}

// ── 关于窗口的版本信息收集 ──
export interface AboutInfo {
  appVersion: string
  author: string
  license: string
  runtime: { electron: string; chromium: string; node: string; v8: string }
  zig: string
  libs: { react: string; monaco: string; xterm: string; nodePty: string; vite: string; typescript: string }
}

/** 去掉 npm 版本号前的范围符（^ ~ >= 等），只留纯版本 */
function cleanSemver(v?: string): string {
  return v ? v.replace(/^[\^~>=<\s]+/, '').trim() : ''
}

/** 读取打包内的 package.json（asar 也可 readFileSync）。失败返回空对象，不影响关于窗其它信息 */
function readPackageJson(): { author?: string; license?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } {
  try {
    return JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf-8'))
  } catch {
    return {}
  }
}

/** 跑一次 `zig version` 拿编译器版本；找不到编译器或超时返回空串 */
function readZigVersionForAbout(): Promise<string> {
  const zig = findZigCompiler()
  if (!zig) return Promise.resolve('')
  return new Promise<string>((resolve) => {
    execFile(zig, ['version'], { timeout: 5000 }, (err, stdout) => resolve(err ? '' : String(stdout || '').trim()))
  })
}

async function buildAboutInfo(): Promise<AboutInfo> {
  const pkg = readPackageJson()
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }
  const zig = await readZigVersionForAbout()
  return {
    appVersion: app.getVersion(),
    author: typeof pkg.author === 'string' && pkg.author ? pkg.author : 'chungbinb',
    license: pkg.license && pkg.license !== 'SEE LICENSE IN LICENSE' ? pkg.license : 'MITNC-1.0',
    // 运行时取真实版本（比 package.json 声明更准）
    runtime: {
      electron: process.versions.electron || '',
      chromium: process.versions.chrome || '',
      node: process.versions.node || '',
      v8: process.versions.v8 || '',
    },
    zig,
    libs: {
      react: cleanSemver(deps['react']),
      monaco: cleanSemver(deps['monaco-editor']),
      xterm: cleanSemver(deps['@xterm/xterm']),
      nodePty: cleanSemver(deps['node-pty']),
      vite: cleanSemver(deps['vite']),
      typescript: cleanSemver(deps['typescript']),
    },
  }
}
const APP_DISPLAY_NAME = 'ycIDE'
const BUILTIN_LIGHT_THEME_ID: ThemeId = '默认浅色'
const ENABLE_RENDERER_FILE_LOG = process.env.YCIDE_ENABLE_RENDERER_FILE_LOG === '1'

type RecentOpenedItem = {
  type: 'project' | 'file'
  path: string
  label: string
}

type ThemeMenuState = {
  themes: string[]
  currentTheme: string
}

let recentOpenedItems: RecentOpenedItem[] = []
let themeMenuState: ThemeMenuState = { themes: [], currentTheme: '' }
const BUILTIN_THEME_IDS: ThemeId[] = [BUILTIN_DARK_THEME_ID, BUILTIN_LIGHT_THEME_ID]
const BUILTIN_THEME_COMPARE_KEYS = THEME_TOKEN_GROUPS.flatMap(group => group.items.map(item => item.tokenKey))
let previousBuiltInThemeId: ThemeId = BUILTIN_DARK_THEME_ID
const closeBypassWindowIds = new Set<number>()
let terminalProcess: IPty | null = null
// 前端 xterm 拟合后回传的终端尺寸；重建终端进程时沿用（默认 80x24）
let terminalCols = 80
let terminalRows = 24
const terminalOutputBuffer: string[] = []
const terminalCommandHistory: string[] = []
// 输出块单调递增序号：前端 xterm 回放快照后，用它丢弃"快照与实时订阅重叠"的重复块（详见 OutputPanel）。
let terminalOutputSeq = 0
const TERMINAL_OUTPUT_LIMIT = 2000
const TERMINAL_COMMAND_LIMIT = 500

type MainWindowState = {
  width: number
  height: number
  x?: number
  y?: number
  isMaximized?: boolean
}

function normalizeEncodingName(raw?: string): string {
  const normalized = (raw || '').trim().toLowerCase().replace(/[_\s-]+/g, '')
  if (!normalized) return ''
  if (normalized === 'utf8' || normalized === 'utf') return 'UTF-8'
  if (normalized === 'utf8bom' || normalized === 'utf8sig') return 'UTF-8 BOM'
  if (normalized === 'gb18030') return 'GB18030'
  if (normalized === 'gbk' || normalized === 'cp936') return 'GBK'
  if (normalized === 'big5') return 'Big5'
  if (normalized === 'shiftjis' || normalized === 'sjis' || normalized === 'cp932') return 'Shift_JIS'
  if (normalized === 'utf16le') return 'UTF-16LE'
  if (normalized === 'utf16be') return 'UTF-16BE'
  if (normalized === 'windows1252' || normalized === 'win1252' || normalized === 'cp1252') return 'Windows-1252'
  return 'UTF-8'
}

function encodingToCodec(encoding: string): string {
  switch (encoding) {
    case 'UTF-8': return 'utf8'
    case 'UTF-8 BOM': return 'utf8'
    case 'GB18030': return 'gb18030'
    case 'GBK': return 'gbk'
    case 'Big5': return 'big5'
    case 'Shift_JIS': return 'shift_jis'
    case 'UTF-16LE': return 'utf16le'
    case 'UTF-16BE': return 'utf16-be'
    case 'Windows-1252': return 'win1252'
    default: return 'utf8'
  }
}

function detectEncodingByBom(buffer: Buffer): string {
  if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) return 'UTF-8 BOM'
  if (buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xFE) return 'UTF-16LE'
  if (buffer.length >= 2 && buffer[0] === 0xFE && buffer[1] === 0xFF) return 'UTF-16BE'
  return 'UTF-8'
}

function encodeTextByEncoding(content: string, encoding?: string): Buffer {
  const normalized = normalizeEncodingName(encoding)
  if (normalized === 'UTF-8 BOM') {
    return Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), iconv.encode(content, 'utf8')])
  }
  if (normalized === 'UTF-8') {
    return iconv.encode(content, 'utf8')
  }
  return iconv.encode(content, encodingToCodec(normalized || 'UTF-8'))
}

app.setName(APP_DISPLAY_NAME)

function resolveWindowIconPath(): string | undefined {
  const iconFileName = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  const candidates = [
    join(process.cwd(), 'resources', iconFileName),
    join(app.getAppPath(), 'resources', iconFileName),
    join(process.resourcesPath, iconFileName),
    join(process.resourcesPath, 'resources', iconFileName),
  ]
  return candidates.find(candidate => existsSync(candidate))
}

function pushTerminalOutput(text: string): void {
  if (!text) return
  terminalOutputSeq++
  terminalOutputBuffer.push(text)
  if (terminalOutputBuffer.length > TERMINAL_OUTPUT_LIMIT) {
    terminalOutputBuffer.splice(0, terminalOutputBuffer.length - TERMINAL_OUTPUT_LIMIT)
  }
  const seq = terminalOutputSeq
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('terminal:output', text, seq)
  }
}

function pushTerminalOutputUnique(text: string): void {
  if (!text) return
  const last = terminalOutputBuffer.length > 0 ? terminalOutputBuffer[terminalOutputBuffer.length - 1] : ''
  if (last === text) return
  pushTerminalOutput(text)
}

function pushTerminalCommand(command: string): void {
  const normalized = (command || '').trim()
  if (!normalized) return
  terminalCommandHistory.push(normalized)
  if (terminalCommandHistory.length > TERMINAL_COMMAND_LIMIT) {
    terminalCommandHistory.splice(0, terminalCommandHistory.length - TERMINAL_COMMAND_LIMIT)
  }
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('terminal:command', normalized)
  }
}

function createTerminalProcess(): void {
  if (terminalProcess) return
  const shell = process.platform === 'win32'
    ? (process.env.ComSpec || 'cmd.exe')
    : (process.env.SHELL || '/bin/bash')
  try {
    // 真伪终端（Windows 走 ConPTY）：交互式程序（copilot/vim/进度条动画）能正常渲染，
    // 颜色/光标/重绘由前端 xterm.js 解释。ConPTY 已做编码转换，onData 即正确 UTF-8 字符串。
    terminalProcess = spawnPty(shell, [], {
      name: 'xterm-256color',
      cols: terminalCols,
      rows: terminalRows,
      cwd: process.cwd(),
      env: { ...process.env, FORCE_COLOR: '1', CLICOLOR_FORCE: '1', COLORTERM: 'truecolor' } as Record<string, string>,
    })
  } catch (error) {
    pushTerminalOutput(`[terminal] 启动失败: ${(error as Error).message}\r\n`)
    terminalProcess = null
    return
  }

  // 注意：写入 xterm 的换行须用 \r\n（\n 只下移不回车），故所有注入文本都用 \r\n。
  pushTerminalOutputUnique(`[terminal] 已启动: ${shell}\r\n`)
  pushTerminalOutputUnique(`[terminal] 当前目录: ${process.cwd()}\r\n`)

  terminalProcess.onData((data: string) => {
    pushTerminalOutput(data)
  })
  terminalProcess.onExit(({ exitCode, signal }) => {
    pushTerminalOutput(`\r\n[terminal] 已退出 (code=${exitCode}, signal=${signal ?? 'null'})\r\n`)
    terminalProcess = null
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('terminal:exit', { code: exitCode, signal })
    }
  })
}

function ensureTerminalProcess(): IPty {
  if (!terminalProcess) createTerminalProcess()
  return terminalProcess as IPty
}

function stopTerminalProcess(): void {
  if (!terminalProcess) return
  try {
    terminalProcess.kill()
  } catch {
    // ignore
  }
  terminalProcess = null
}

function interruptTerminalProcess(): { ok: boolean; error?: string } {
  if (!terminalProcess) {
    return { ok: false, error: '终端未启动。' }
  }
  // 真终端下中断=向 PTY 写入 ETX(Ctrl+C)，由 ConPTY 投递给前台程序，只中断当前命令而不杀 shell。
  try {
    terminalProcess.write('\x03')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: (error as Error).message || '发送中断失败。' }
  }
}

function getRendererErrorLogPath(): string {
  const baseDir = isDev ? process.cwd() : dirname(process.execPath)
  const logDir = join(baseDir, 'debug_logs')
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true })
  return join(logDir, 'renderer-errors.log')
}

function getRendererDebugLogPath(): string {
  const baseDir = isDev ? process.cwd() : dirname(process.execPath)
  const logDir = join(baseDir, 'debug_logs')
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true })
  return join(logDir, 'renderer-debug.log')
}

function appendRendererErrorLog(payload: { source?: string; message: string; stack?: string; extra?: unknown }): void {
  if (!ENABLE_RENDERER_FILE_LOG) return
  const now = new Date().toISOString()
  const source = payload.source || 'renderer'
  const stack = payload.stack ? `\n${payload.stack}` : ''
  const extra = payload.extra === undefined ? '' : `\nextra=${JSON.stringify(payload.extra)}`
  const line = `[${now}] [${source}] ${payload.message}${stack}${extra}\n\n`
  appendFileSync(getRendererErrorLogPath(), line, 'utf-8')
}

function appendRendererDebugLog(payload: { source?: string; message: string; extra?: unknown }): void {
  if (!ENABLE_RENDERER_FILE_LOG) return
  const now = new Date().toISOString()
  const source = payload.source || 'renderer'
  const extra = payload.extra === undefined ? '' : `\nextra=${JSON.stringify(payload.extra)}`
  const line = `[${now}] [${source}] ${payload.message}${extra}\n\n`
  appendFileSync(getRendererDebugLogPath(), line, 'utf-8')
}

function getThemesDirPath(): string {
  // 桌面回归使用独立配置，编辑内置主题产生的自动副本也只能留在该次测试目录。
  if (isDev && process.env.CI === '1' && process.argv.includes('--isolated-themes')) {
    return join(app.getPath('userData'), 'themes')
  }
  return isDev ? join(app.getAppPath(), 'themes') : join(dirname(process.execPath), 'themes')
}

function getThemeConfigPath(): string {
  return join(app.getPath('userData'), 'theme-config.json')
}

function getIDESettingsPath(): string {
  return join(app.getPath('userData'), 'ide-settings.json')
}

function getMainWindowStatePath(): string {
  return join(app.getPath('userData'), 'main-window-state.json')
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function readMainWindowState(): MainWindowState | null {
  const filePath = getMainWindowStatePath()
  if (!existsSync(filePath)) return null
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Partial<MainWindowState>
    if (!isFiniteNumber(raw.width) || !isFiniteNumber(raw.height)) return null

    const width = Math.max(800, Math.round(raw.width))
    const height = Math.max(600, Math.round(raw.height))
    const x = isFiniteNumber(raw.x) ? Math.round(raw.x) : undefined
    const y = isFiniteNumber(raw.y) ? Math.round(raw.y) : undefined

    if (isWindowRect({x,y,width,height}) && x!==undefined && y!==undefined) {
      return {...fittedBounds({x,y,width,height},'main'),isMaximized:!!raw.isMaximized}
    }
    const area=screen.getPrimaryDisplay().workArea
    return {width:Math.min(width,area.width),height:Math.min(height,area.height),isMaximized:!!raw.isMaximized}
  } catch {
    return null
  }
}

function writeMainWindowState(state: MainWindowState): void {
  writeFileSync(getMainWindowStatePath(), JSON.stringify(state, null, 2), 'utf-8')
}

// ===== AI API Key 落盘加密（Electron safeStorage / OS keyring） =====
// 三处 key（aiDeepseekApiKey / aiGlmApiKey / aiCustomModels[].apiKey）此前明文存 ide-settings.json。
// 以 'enc:v1:'+base64 前缀标识密文，与存量明文迁移共存；加解密只在主进程读写漏斗内完成，
// renderer 始终只见明文。任何失败都优雅降级（返回明文/空串），绝不崩溃、绝不影响其它设置字段。
const SECRET_ENC_PREFIX = 'enc:v1:'

function encryptSecret(plain: string): string {
  if (!plain) return ''
  try {
    if (!safeStorage.isEncryptionAvailable()) return plain // Linux 无 keyring：回退明文
    return SECRET_ENC_PREFIX + safeStorage.encryptString(plain).toString('base64')
  } catch {
    return plain // 加密异常也不丢 key
  }
}

function decryptSecret(stored: unknown): string {
  if (typeof stored !== 'string' || !stored) return ''
  if (!stored.startsWith(SECRET_ENC_PREFIX)) return stored // 存量明文
  try {
    return safeStorage.decryptString(Buffer.from(stored.slice(SECRET_ENC_PREFIX.length), 'base64'))
  } catch {
    return '' // 换机/keyring 变化/密文损坏：降级为空，需重填
  }
}

function readIDESettings(): IDESettings {
  const filePath = getIDESettingsPath()
  if (!existsSync(filePath)) return resolveIDESettings()
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Partial<IDESettings>
    if (raw && typeof raw === 'object') {
      // 先解密三处 key（拿明文），再交 resolveIDESettings 做形状校验
      raw.aiDeepseekApiKey = decryptSecret(raw.aiDeepseekApiKey)
      raw.aiGlmApiKey = decryptSecret(raw.aiGlmApiKey)
      if (Array.isArray(raw.aiCustomModels)) {
        raw.aiCustomModels = raw.aiCustomModels.map(m =>
          m && typeof m === 'object' ? { ...m, apiKey: decryptSecret((m as { apiKey?: unknown }).apiKey) } : m,
        )
      }
      if (raw.aiProviderApiKeys && typeof raw.aiProviderApiKeys === 'object') {
        raw.aiProviderApiKeys = Object.fromEntries(
          Object.entries(raw.aiProviderApiKeys).map(([key, value]) => [key, decryptSecret(value)]),
        )
      }
    }
    return resolveIDESettings(raw)
  } catch {
    return resolveIDESettings()
  }
}

const BACKGROUND_IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}
const MAX_BACKGROUND_IMAGE_BYTES = 50 * 1024 * 1024

function writeIDESettings(settings: IDESettings): void {
  // 浅拷贝加密后落盘：绝不就地 mutate settings，否则 settings:save 回传给 renderer 的会是密文。
  const onDisk: IDESettings = {
    ...settings,
    aiDeepseekApiKey: encryptSecret(settings.aiDeepseekApiKey),
    aiGlmApiKey: encryptSecret(settings.aiGlmApiKey),
    aiCustomModels: settings.aiCustomModels.map(m => ({ ...m, apiKey: encryptSecret(m.apiKey) })),
    aiProviderApiKeys: Object.fromEntries(
      Object.entries(settings.aiProviderApiKeys).map(([key, value]) => [key, encryptSecret(value)]),
    ),
  }
  writeFileSync(getIDESettingsPath(), JSON.stringify(onDisk, null, 2), 'utf-8')
}

function listLocalThemeIds(): ThemeId[] {
  const themesDir = getThemesDirPath()
  if (!existsSync(themesDir)) return []
  try {
    return readdirSync(themesDir)
      .filter(file => file.endsWith('.json'))
      .map(file => file.replace('.json', ''))
  } catch {
    return []
  }
}

/** 插件贡献的主题（contributes.themes），ID → 文件路径 */
function getPluginThemeFiles(): Map<ThemeId, string> {
  const map = new Map<ThemeId, string>()
  for (const theme of getPluginService()?.getContributedThemes() ?? []) map.set(theme.id, theme.file)
  return map
}

/** 全部主题：themes 目录里的（内置与自定义）+ 插件贡献的；同名时 themes 目录里的优先 */
function listThemeIds(): ThemeId[] {
  const local = listLocalThemeIds()
  const localSet = new Set(local)
  return [...local, ...[...getPluginThemeFiles().keys()].filter(id => !localSet.has(id))]
}

type ThemeSource = 'builtin' | 'plugin' | 'custom'

function getThemeSource(themeId: ThemeId): ThemeSource {
  if (isBuiltinThemeId(themeId)) return 'builtin'
  if (existsSync(join(getThemesDirPath(), `${themeId}.json`))) return 'custom'
  return getPluginThemeFiles().has(themeId) ? 'plugin' : 'custom'
}

/** 只读主题：内置主题与插件提供的主题不能重命名、删除、被导入覆盖，修改时自动复制一份 */
function isReadonlyThemeId(themeId: ThemeId): boolean {
  return getThemeSource(themeId) !== 'custom'
}

function loadThemeDefinition(themeId: ThemeId): ThemeDefinition | null {
  const localPath = join(getThemesDirPath(), `${themeId}.json`)
  const filePath = existsSync(localPath) ? localPath : getPluginThemeFiles().get(themeId)
  if (!filePath || !existsSync(filePath)) return null
  try {
    const data = JSON.parse(readFileSync(filePath, 'utf-8')) as ThemeDefinition
    if (!data || typeof data !== 'object' || typeof data.name !== 'string' || !data.colors || typeof data.colors !== 'object') {
      return null
    }
    return data
  } catch {
    return null
  }
}

function saveThemeDefinition(themeId: ThemeId, theme: ThemeDefinition): void {
  const themesDir = getThemesDirPath()
  if (!existsSync(themesDir)) {
    mkdirSync(themesDir, { recursive: true })
  }
  const filePath = join(themesDir, `${themeId}.json`)
  writeFileSync(filePath, JSON.stringify(theme, null, 2), 'utf-8')
}

function createBuiltinThemeDefinition(themeId: ThemeId): ThemeDefinition {
  const darkDefaults = createDefaultThemeTokenPayload().tokenValues
  // 令牌组之外的界面级变量（菜单/面板/弹窗/按钮/强调色等）：主题只给令牌组会导致
  // 切主题时这些键残留上一主题的值（或落 CSS 缺省），内置基准必须给全。
  const darkUiExtras: Record<string, string> = {
    '--bg-hover': '#2a2d2e',
    '--bg-active': '#37373d',
    '--bg-selection': '#264f78',
    '--bg-input': '#3c3c3c',
    '--border-color': '#3c3c3c',
    '--border-focus': '#007fd4',
    '--text-disabled': '#5a5a5a',
    '--text-accent': '#4fc1ff',
    '--text-link': '#3794ff',
    '--accent': '#0078d4',
    '--accent-hover': '#1a8dea',
    '--accent-active': '#005a9e',
    '--error': '#f44747',
    '--warning': '#cca700',
    '--success': '#89d185',
    '--info': '#75beff',
    '--statusbar-item-hover': 'rgba(255, 255, 255, 0.12)',
    '--panel-bg': '#252526',
    '--dialog-bg': '#252526',
    '--dialog-border': '#454545',
    '--dialog-shadow': 'rgba(0, 0, 0, 0.5)',
    '--menu-shadow': 'rgba(0, 0, 0, 0.4)',
    '--danger': '#e81123',
    '--menu-text-on-accent': 'rgba(255, 255, 255, 0.8)',
    '--activity-icon-filter': 'brightness(0) invert(1)',
    '--button-secondary-bg': '#3c3c3c',
    '--button-secondary-border': '#555555',
    '--button-secondary-hover': '#4c4c4c',
  }
  if (themeId === BUILTIN_DARK_THEME_ID) {
    return {
      name: BUILTIN_DARK_THEME_ID,
      colors: { ...darkDefaults, ...darkUiExtras },
    }
  }

  const lightDefaults: Record<string, string> = {
    ...darkDefaults,
    // 浅色语法配色（VSCode Light 系）：深色默认的米黄函数/浅灰运算符在白底不可读
    '--syntax-keyword': '#0000ff',
    '--syntax-string': '#a31515',
    '--syntax-number': '#098658',
    '--syntax-comment': '#008000',
    '--syntax-function': '#795e26',
    '--syntax-type': '#267f99',
    '--syntax-variable': '#001080',
    '--syntax-operator': '#383838',
    '--table-cell-text': '#1f2328',
    '--bg-primary': '#f5f5f5',
    '--bg-secondary': '#ffffff',
    '--bg-tertiary': '#f7f7f9',
    '--bg-hover': '#eef3fb',
    '--bg-active': '#dde8fa',
    '--bg-selection': '#cfe6ff',
    '--bg-input': '#ffffff',
    '--border-color': '#d0d7de',
    '--border-focus': '#0969da',
    '--text-primary': '#1f2328',
    '--text-secondary': '#57606a',
    '--text-disabled': '#8c959f',
    '--text-accent': '#0969da',
    '--text-link': '#0969da',
    '--accent': '#0969da',
    '--accent-hover': '#1f7ae0',
    '--accent-active': '#0550ae',
    '--error': '#d1242f',
    '--warning': '#9a6700',
    '--success': '#1a7f37',
    '--info': '#0969da',
    '--titlebar-bg': '#f6f8fa',
    '--statusbar-bg': '#dbeafe',
    '--statusbar-text': '#1f2328',
    '--toolbar-icon-color': '#1f2328',
    '--toolbar-icon-disabled-color': '#8c959f',
    '--statusbar-item-hover': 'rgba(9, 105, 218, 0.14)',
    '--panel-bg': '#ffffff',
    '--dialog-bg': '#ffffff',
    '--dialog-border': '#d0d7de',
    '--dialog-shadow': 'rgba(15, 23, 42, 0.22)',
    '--menu-shadow': 'rgba(15, 23, 42, 0.16)',
    '--danger': '#cf222e',
    '--menu-text-on-accent': 'rgba(255, 255, 255, 0.9)',
    '--activity-icon-filter': 'none',
    '--button-secondary-bg': '#f6f8fa',
    '--button-secondary-border': '#d0d7de',
    '--button-secondary-hover': '#eaeef2',
    '--table-bg': '#ffffff',
    '--table-text': '#1f2328',
    '--table-border': '#d0d7de',
    '--table-header-bg': '#f3f4f6',
    '--table-header-text': '#1f2328',
    '--table-row-hover-bg': '#eef3fb',
    '--table-selection-bg': '#cfe6ff',
    '--flow-line-main': '#0969da',
    '--flow-line-branch': '#0969da',
    '--flow-line-loop': '#0969da',
    '--flow-line-arrow': '#0969da',
    '--flow-line-inner-link': '#0969da',
  }

  return {
    name: BUILTIN_LIGHT_THEME_ID,
    colors: lightDefaults,
  }
}

function isBuiltinThemeDefinitionValid(themeId: ThemeId, theme: ThemeDefinition | null): boolean {
  if (!theme) return false
  const expected = createBuiltinThemeDefinition(themeId)
  if (theme.name !== expected.name || !theme.colors || typeof theme.colors !== 'object') return false
  for (const tokenKey of BUILTIN_THEME_COMPARE_KEYS) {
    if (theme.colors[tokenKey] !== expected.colors[tokenKey]) {
      return false
    }
  }
  return true
}

function backupCorruptedBuiltinThemeFile(themeId: ThemeId): void {
  const filePath = join(getThemesDirPath(), `${themeId}.json`)
  if (!existsSync(filePath)) return
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupPath = join(getThemesDirPath(), `${themeId}.corrupted.${stamp}.bak.json`)
    copyFileSync(filePath, backupPath)
  } catch {
    // 备份失败不应阻塞修复流程
  }
}

function ensureBuiltinThemeFiles(): void {
  const themesDir = getThemesDirPath()
  if (!existsSync(themesDir)) {
    mkdirSync(themesDir, { recursive: true })
  }

  for (const themeId of BUILTIN_THEME_IDS) {
    const filePath = join(themesDir, `${themeId}.json`)
    const loaded = loadThemeDefinition(themeId)
    if (!isBuiltinThemeDefinitionValid(themeId, loaded)) {
      if (existsSync(filePath)) {
        backupCorruptedBuiltinThemeFile(themeId)
      }
      saveThemeDefinition(themeId, createBuiltinThemeDefinition(themeId))
    }
  }
}

function hasThemeIdConflict(themeId: ThemeId, existingThemeIds: ThemeId[]): boolean {
  const normalized = themeId.trim().toLowerCase()
  return existingThemeIds.some(item => item.trim().toLowerCase() === normalized)
}

function isBuiltinThemeId(themeId: ThemeId): boolean {
  return BUILTIN_THEME_IDS.some(item => item === themeId)
}

function resolvePreviousBuiltInThemeId(preferredThemeId?: ThemeId): ThemeId {
  const preferred = preferredThemeId || previousBuiltInThemeId
  if (isBuiltinThemeId(preferred) && !!loadThemeDefinition(preferred)) {
    return preferred
  }
  const available = listThemeIds()
  const fallback = BUILTIN_THEME_IDS.find(themeId => available.includes(themeId) && !!loadThemeDefinition(themeId))
  return fallback || BUILTIN_DARK_THEME_ID
}

function rememberPreviousBuiltInTheme(themeId: ThemeId): void {
  previousBuiltInThemeId = resolvePreviousBuiltInThemeId(themeId)
}

function getThemeTokenDefaults(themeId: ThemeId): Record<string, string> {
  const theme = loadThemeDefinition(themeId)
  const defaults: Record<string, string> = {}
  if (!theme) return defaults
  for (const item of THEME_TOKEN_GROUPS.flatMap(group => group.items)) {
    const value = theme.colors[item.tokenKey]
    if (typeof value === 'string') {
      defaults[item.tokenKey] = value
    }
  }
  return defaults
}

function normalizeThemePayload(themeId: ThemeId, payload?: ThemeTokenPayload): ThemeTokenPayload {
  return payload
    ? resolveThemeTokenPayload(payload, getThemeTokenDefaults(themeId))
    : createDefaultThemeTokenPayload(getThemeTokenDefaults(themeId))
}

function writeThemeConfig(config: ThemeConfigV2): void {
  const normalizedPayloads: Record<ThemeId, ThemeTokenPayload> = {}
  for (const [themeId, payload] of Object.entries(config.themePayloads || {})) {
    normalizedPayloads[themeId] = normalizeThemePayload(themeId, payload)
  }
  if (!normalizedPayloads[config.currentThemeId]) {
    normalizedPayloads[config.currentThemeId] = normalizeThemePayload(config.currentThemeId)
  }
  const payload: ThemeConfigV2 = {
    version: THEME_CONFIG_VERSION,
    currentThemeId: config.currentThemeId,
    themePayloads: normalizedPayloads,
    lastError: config.lastError,
    retainedInvalidTheme: config.retainedInvalidTheme,
  }
  writeFileSync(getThemeConfigPath(), JSON.stringify(payload, null, 2), 'utf-8')
}

function createThemeWarning(code: ThemeResolutionWarningCode, message: string) {
  return { code, message }
}

function buildError(code: ThemeConfigErrorCode, message?: string) {
  return { code, message, detectedAt: new Date().toISOString() }
}

function buildThemeMenuStatePayload(currentTheme: ThemeId): ThemeMenuState {
  return {
    themes: listThemeIds(),
    currentTheme,
  }
}

function syncThemeMenuState(currentTheme: ThemeId): ThemeMenuState {
  themeMenuState = buildThemeMenuStatePayload(currentTheme)
  if (runtimePlatform === 'macos') {
    setupNativeMenu()
  }
  return themeMenuState
}

type ThemeLifecycleState = {
  config: ThemeConfigV2
  themes: ThemeId[]
  currentTheme: ThemeId
  menuState: ThemeMenuState
}

type ThemeCreateFromCurrentResult =
  | ({ success: true; themeId: ThemeId; sourceThemeId: ThemeId } & ThemeLifecycleState)
  | ({ success: false; code: 'invalid_name' | 'duplicate_name' | 'source_theme_missing' | 'save_failed'; message: string })

type ThemeRenameResult =
  | ({ success: true; oldThemeId: ThemeId; newThemeId: ThemeId } & ThemeLifecycleState)
  | ({ success: false; code: 'invalid_name' | 'builtin_readonly' | 'theme_not_found' | 'duplicate_name' | 'rename_failed'; message: string })

type ThemeDeleteResult =
  | ({ success: true; deletedThemeId: ThemeId; notice: string | null } & ThemeLifecycleState)
  | ({ success: false; code: 'builtin_readonly' | 'theme_not_found' | 'confirm_name_mismatch' | 'delete_failed'; message: string })

type ThemeExportResult =
  | { success: true; filePath: string; fileName: string; themeId: ThemeId }
  | { success: false; canceled?: true; code?: 'theme_not_found' | 'export_failed'; message?: string }

type ThemeImportPrepareResult =
  | { status: 'canceled' }
  | { status: 'invalid'; diagnostics: ThemeImportValidationDiagnostic[]; sourceFilePath: string | null }
  | { status: 'conflict'; importedTheme: ThemeDefinition; existingThemeId: ThemeId; allowedDecisions: ThemeImportConflictDecision['decision'][]; sourceFilePath: string | null }
  | { status: 'ready'; importedTheme: ThemeDefinition; targetThemeId: ThemeId; sourceFilePath: string | null }

type ThemeImportCommitResult =
  | ({ success: true; importedThemeId: ThemeId; overwritten: boolean } & ThemeLifecycleState)
  | ({ success: false; code: 'builtin_readonly' | 'invalid_payload' | 'conflict_decision_required' | 'invalid_conflict_decision' | 'duplicate_name' | 'theme_not_found' | 'commit_failed'; message: string; diagnostics?: ThemeImportValidationDiagnostic[] })

function buildThemeLifecycleState(config: ThemeConfigV2): ThemeLifecycleState {
  const menuState = syncThemeMenuState(config.currentThemeId)
  return {
    config,
    themes: menuState.themes,
    currentTheme: menuState.currentTheme,
    menuState,
  }
}

function findThemeIdCaseInsensitive(themeId: ThemeId, existingThemeIds: ThemeId[]): ThemeId | null {
  const normalized = themeId.trim().toLowerCase()
  const matched = existingThemeIds.find(item => item.trim().toLowerCase() === normalized)
  return matched || null
}

function readThemeConfigForWrite(): ThemeConfigV2 {
  const themeConfigPath = getThemeConfigPath()
  if (!existsSync(themeConfigPath)) {
    return createDefaultThemeConfig(BUILTIN_DARK_THEME_ID, normalizeThemePayload(BUILTIN_DARK_THEME_ID))
  }

  try {
    const rawConfig = JSON.parse(readFileSync(themeConfigPath, 'utf-8'))
    if (isThemeConfigV2(rawConfig)) {
      const themePayloads: Record<ThemeId, ThemeTokenPayload> = {}
      for (const [themeId, payload] of Object.entries(rawConfig.themePayloads || {})) {
        themePayloads[themeId] = normalizeThemePayload(themeId, payload as ThemeTokenPayload)
      }
      return {
        version: THEME_CONFIG_VERSION,
        currentThemeId: rawConfig.currentThemeId,
        themePayloads,
        lastError: rawConfig.lastError || null,
        retainedInvalidTheme: rawConfig.retainedInvalidTheme || null,
      }
    }

    if (isThemeConfigV1(rawConfig)) {
      const themeId = rawConfig.currentTheme || BUILTIN_DARK_THEME_ID
      return createDefaultThemeConfig(themeId, normalizeThemePayload(themeId))
    }
  } catch {
    // fall through to default
  }

  return createDefaultThemeConfig(BUILTIN_DARK_THEME_ID, normalizeThemePayload(BUILTIN_DARK_THEME_ID))
}

function resolveThemeConfig(): ThemeResolutionResult {
  const themeConfigPath = getThemeConfigPath()
  const availableThemeIds = listThemeIds()
  const hasTheme = (themeId: ThemeId) => availableThemeIds.includes(themeId) && !!loadThemeDefinition(themeId)

  const fallback = (warningCode: ThemeResolutionWarningCode, warningMessage: string, selectedThemeId: ThemeId, errorCode: ThemeConfigErrorCode, errorMessage?: string, retainedInvalidTheme?: ThemeConfigV2['retainedInvalidTheme']) => {
    const config = createDefaultThemeConfig(BUILTIN_DARK_THEME_ID, normalizeThemePayload(BUILTIN_DARK_THEME_ID))
    config.lastError = buildError(errorCode, errorMessage || warningMessage)
    config.retainedInvalidTheme = retainedInvalidTheme || null
    writeThemeConfig(config)
    rememberPreviousBuiltInTheme(BUILTIN_DARK_THEME_ID)
    return {
      selectedThemeId,
      effectiveThemeId: BUILTIN_DARK_THEME_ID,
      themePayload: config.themePayloads[BUILTIN_DARK_THEME_ID],
      warning: createThemeWarning(warningCode, warningMessage),
    }
  }

  if (!existsSync(themeConfigPath)) {
    const config = createDefaultThemeConfig(BUILTIN_DARK_THEME_ID, normalizeThemePayload(BUILTIN_DARK_THEME_ID))
    writeThemeConfig(config)
    rememberPreviousBuiltInTheme(BUILTIN_DARK_THEME_ID)
    return {
      selectedThemeId: BUILTIN_DARK_THEME_ID,
      effectiveThemeId: BUILTIN_DARK_THEME_ID,
      themePayload: config.themePayloads[BUILTIN_DARK_THEME_ID],
      warning: createThemeWarning('config_missing', '主题配置不存在，已回退到默认深色主题。'),
    }
  }

  let rawConfig: unknown
  try {
    rawConfig = JSON.parse(readFileSync(themeConfigPath, 'utf-8'))
  } catch {
    return fallback(
      'config_parse_failed',
      '主题配置读取失败，已回退到默认深色主题。',
      BUILTIN_DARK_THEME_ID,
      'config_parse_failed'
    )
  }

  let config = createDefaultThemeConfig(BUILTIN_DARK_THEME_ID, normalizeThemePayload(BUILTIN_DARK_THEME_ID))
  let migrated = false

  if (isThemeConfigV2(rawConfig)) {
    const themePayloads: Record<ThemeId, ThemeTokenPayload> = {}
    for (const [themeId, payload] of Object.entries(rawConfig.themePayloads || {})) {
      themePayloads[themeId] = normalizeThemePayload(themeId, payload as ThemeTokenPayload)
    }
    config = {
      version: THEME_CONFIG_VERSION,
      currentThemeId: rawConfig.currentThemeId,
      themePayloads,
      lastError: rawConfig.lastError || null,
      retainedInvalidTheme: rawConfig.retainedInvalidTheme || null,
    }
  } else if (isThemeConfigV1(rawConfig)) {
    const migratedThemeId = rawConfig.currentTheme || BUILTIN_DARK_THEME_ID
    config = createDefaultThemeConfig(migratedThemeId, normalizeThemePayload(migratedThemeId))
    migrated = true
  } else {
    return fallback(
      'config_parse_failed',
      '主题配置格式无效，已回退到默认深色主题。',
      BUILTIN_DARK_THEME_ID,
      'config_parse_failed'
    )
  }

  const selectedThemeId = config.currentThemeId || BUILTIN_DARK_THEME_ID
  config.themePayloads[selectedThemeId] = normalizeThemePayload(selectedThemeId, config.themePayloads[selectedThemeId])
  if (!hasTheme(selectedThemeId)) {
    const retainedInvalidTheme = selectedThemeId === BUILTIN_DARK_THEME_ID
      ? null
      : { themeId: selectedThemeId, reason: 'theme_not_found_or_invalid', detectedAt: new Date().toISOString() }
    return fallback(
      selectedThemeId === BUILTIN_DARK_THEME_ID ? 'persisted_theme_missing' : 'repair_required',
      selectedThemeId === BUILTIN_DARK_THEME_ID
        ? '默认深色主题缺失或损坏，已使用安全回退。'
        : `主题“${selectedThemeId}”无效，已回退到默认深色主题，请修复该主题配置。`,
      selectedThemeId,
      selectedThemeId === BUILTIN_DARK_THEME_ID ? 'theme_load_failed' : 'repair_required',
      undefined,
      retainedInvalidTheme
    )
  }

  config.currentThemeId = selectedThemeId
  config.lastError = null
  if (config.retainedInvalidTheme?.themeId === selectedThemeId) {
    config.retainedInvalidTheme = null
  }
  writeThemeConfig(config)
  if (isBuiltinThemeId(selectedThemeId)) {
    rememberPreviousBuiltInTheme(selectedThemeId)
  }

  return {
    selectedThemeId,
    effectiveThemeId: selectedThemeId,
    themePayload: config.themePayloads[selectedThemeId],
    warning: migrated ? createThemeWarning('legacy_migrated', '已自动迁移旧版主题配置。') : null,
  }
}

function createWindow(): void {
  const windowIconPath = resolveWindowIconPath()
  const previousWindowState = readMainWindowState()
  const area=screen.getPrimaryDisplay().workArea
  const width=previousWindowState?.width ?? Math.min(1400,area.width)
  const height=previousWindowState?.height ?? Math.min(900,area.height)

  const chromeOptions: Pick<BrowserWindowConstructorOptions, 'frame' | 'titleBarStyle'> = runtimePlatform === 'macos'
    ? {
      frame: true,
      titleBarStyle: 'hiddenInset',
    }
    : {
      frame: false,
      titleBarStyle: 'hidden',
    }

  const mainWindow = new BrowserWindow({
    width,
    height,
    ...(previousWindowState?.x !== undefined ? { x: previousWindowState.x } : {}),
    ...(previousWindowState?.y !== undefined ? { y: previousWindowState.y } : {}),
    minWidth: Math.min(800,width),
    minHeight: Math.min(600,height),
    ...chromeOptions,
    ...(windowIconPath ? { icon: windowIconPath } : {}),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // preload 仅使用 contextBridge/ipcRenderer，可在沙箱内运行
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  externalOpenWindow = mainWindow
  if (!verifyDistribution) attachUpdater(mainWindow)
  mainWindow.webContents.on('did-stop-loading', syncIdeMcp)
  mainWindow.on('closed', () => {
    if (externalOpenWindow === mainWindow) externalOpenWindow = undefined
  })

  if (windowIconPath) {
    mainWindow.setIcon(windowIconPath)
  }

  let persistMainWindowStateTimer: ReturnType<typeof setTimeout> | undefined
  const flushMainWindowState = (): void => {
    if (persistMainWindowStateTimer !== undefined) {
      clearTimeout(persistMainWindowStateTimer)
      persistMainWindowStateTimer = undefined
    }
    if (mainWindow.isDestroyed()) return
    const bounds = mainWindow.getNormalBounds()
    writeMainWindowState({
      width: Math.max(800, Math.round(bounds.width)),
      height: Math.max(600, Math.round(bounds.height)),
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      isMaximized: mainWindow.isMaximized(),
    })
  }
  // resize/move 每秒可触发数十次，防抖写盘避免同步 writeFileSync 阻塞主进程事件循环。
  const persistMainWindowState = (): void => {
    if (persistMainWindowStateTimer !== undefined) clearTimeout(persistMainWindowStateTimer)
    persistMainWindowStateTimer = setTimeout(flushMainWindowState, 250)
  }

  mainWindow.on('resize', persistMainWindowState)
  mainWindow.on('move', persistMainWindowState)
  mainWindow.on('maximize', persistMainWindowState)
  mainWindow.on('unmaximize', persistMainWindowState)
  mainWindow.on('closed', () => {
    if (persistMainWindowStateTimer !== undefined) {
      clearTimeout(persistMainWindowStateTimer)
      persistMainWindowStateTimer = undefined
    }
  })

  mainWindow.on('ready-to-show', () => {
    if (previousWindowState?.isMaximized) {
      mainWindow.maximize()
    }
    mainWindow.show()
  })

  mainWindow.on('close', (event) => {
    flushMainWindowState()
    if (closeBypassWindowIds.has(mainWindow.id)) {
      closeBypassWindowIds.delete(mainWindow.id)
      return
    }
    event.preventDefault()
    mainWindow.webContents.send('app:requestClose')
  })

  // 外部链接在系统浏览器打开
  const popupBounds = installWorkbenchWindows(mainWindow)
  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (details.url === 'about:blank') {
      const editorWindow = details.frameName.startsWith('ycIDE-editor-')
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...popupBounds(details.frameName),
          autoHideMenuBar: true,
          frame: editorWindow,
          titleBarStyle: editorWindow ? 'default' : 'hidden',
          title: editorWindow ? 'ycIDE' : '主题管理器 - ycIDE',
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      }
    }
    if (isSafeExternalUrl(details.url)) shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // 开发模式加载 dev server，生产模式加载打包文件
  const devUrl = isDev ? process.env['ELECTRON_RENDERER_URL'] : undefined
  const rendererFile = join(__dirname, '../renderer/index.html')
  attachCommunityAccount(mainWindow, rendererFile, devUrl)
  if (devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(rendererFile)
  }
}

// 把菜单命令转发给渲染进程执行（命令处理函数注册在渲染进程的命令注册表里）
function emitMenuCommand(command: string, args?: unknown[]): void {
  const targetWindow = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
  targetWindow?.webContents.send('menu:action', { command, args: args ?? [] })
}

const pluginHostPlatform = runtimePlatform === 'windows' || runtimePlatform === 'macos' ? runtimePlatform : 'linux'

function toNativeMenuItem(item: ResolvedMenuItem): MenuItemConstructorOptions {
  if (item.kind === 'separator') return { type: 'separator' }
  if (item.kind === 'submenu') return { label: item.label, submenu: item.items.map(toNativeMenuItem) }
  if (item.nativeRole) return { role: item.nativeRole as MenuItemConstructorOptions['role'] }
  return {
    label: item.label,
    accelerator: item.accelerator,
    enabled: item.enabled,
    ...(item.checked !== undefined ? { type: 'radio' as const, checked: item.checked } : {}),
    click: () => emitMenuCommand(item.command, item.args),
  }
}

// macOS 使用系统原生菜单栏；菜单结构与自绘标题栏一样来自插件清单的贡献点
function setupNativeMenu(): void {
  if (runtimePlatform !== 'macos') {
    return
  }

  // 主进程不跟踪项目 / 文件的打开状态，原生菜单项一律可用，由命令处理函数自行判断
  const pluginMenus = resolveMenubar(getPluginService()?.getModel() ?? buildContributionModel([]), {
    platform: 'macos',
    showMnemonics: false,
    context: { projectOpen: true, workspaceOpen: true, fileOpen: true, compilerAvailable: compilerService.listCompilers().length > 0 },
    dynamicSubmenus: {
      ...buildTargetMenus(compilerService.listCompilers().length > 0),
      [RECENT_OPENED_SUBMENU]: buildRecentOpenedEntries(recentOpenedItems),
      [THEMES_SUBMENU]: buildThemeEntries(themeMenuState.themes, themeMenuState.currentTheme, BUILTIN_THEME_IDS),
    },
  })

  const template: MenuItemConstructorOptions[] = [
    {
      label: APP_DISPLAY_NAME,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ]
    },
    ...pluginMenus.map(menu => ({ label: menu.label, submenu: menu.items.map(toNativeMenuItem) })),
    {
      label: '窗口',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// 编译器由插件提供（设计稿 §6.5）：内置 Zig 编译器的实现在本进程，第三方编译器经插件命令实现
const builtinWindowCompiler = (entry: CompilerEntry): CompilerBackend => ({
      id: entry.id,
      displayName: entry.displayName,
      build: async request => libraryManager.getList().some(l => l.isCore) ? compileViaWorker({
        modulesEnabled: modulesEnabled(),
        projectDir: request.projectDir,
        debug: request.debug,
        arch: request.arch,
        mode: request.mode,
        target: request.target,
        breakpoints: request.breakpoints,
        previewWindow: request.previewWindow,
      }, request.editorFiles) : {
        success: false,
        outputFile: '',
        errorCount: 1,
        warningCount: 0,
        elapsedMs: 0,
        error: '核心支持库（ycide.krnln）已停用：内置 Zig 编译器生成的程序依赖核心库运行时，无法编译。请在插件管理中启用核心支持库。',
      },
      run: async outputFile => runExecutable(outputFile),
      stop: async () => stopExecutable(),
      isRunning: async () => isRunning(),
      continueDebug: async command => continueDebugExecutable(command),
    })
const compilerService = new CompilerService({
  getManifests: () => getPluginService()?.getState().manifests ?? [],
  builtinBackends: {
    [ZIG_COMPILER_ID]: builtinWindowCompiler,
    'ycide.eui-msvc': builtinWindowCompiler,
    [NATIVE_COMPILER_ID]: entry => ({
      id: entry.id,
      displayName: entry.displayName,
      build: ({ editorFiles, ...options }) => compileViaWorker({ ...options, modulesEnabled: modulesEnabled(), backend: 'native' }, editorFiles),
      run: async (outputFile, projectDir) => runExecutable(outputFile, projectDir, true),
      stop: async () => stopExecutable(),
      isRunning: async () => isRunning(),
      continueDebug: async command => continueDebugExecutable(command),
    }),
  },
  validateWindowUi: (projectDir, target, compilerId) => {
    if (compilerId === NATIVE_COMPILER_ID) return null // Native build validates its Win32 provider and supported controls.
    if (readProjectValue(projectDir, 'OutputType') !== 'WindowsApp') return null
    if (/^(android|ios|harmony)/.test(readProjectValue(projectDir, 'Platform'))) return null
    try {
      const provider = validateProjectWindowUi(getPluginService()?.getState().manifests ?? [], libraryManager.getAllWindowUnits(target), target, app.isPackaged ? dirname(process.execPath) : app.getAppPath(), projectDir)
      if ((provider.runtimeAdapter === 'eui' && provider.compilerId !== compilerId) ||
        (provider.runtimeAdapter === 'win32' && compilerId === 'ycide.eui-msvc')) return `窗口后端需要兼容编译器，当前选择 ${compilerId}。请恢复项目 Compiler 设置。`
      return null
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  },
  executeCommand: (command, args) => {
    const service = getPluginService()
    if (!service) return Promise.reject(new Error('插件服务尚未启动'))
    return service.executeCommand(command, args)
  },
  getDefaultCompilerId: () => readIDESettings().compilerId,
  getLibraryImplementationLanguages: targetPlatform => libraryManager.getLoadedImplementationLanguages(targetPlatform),
})

/** 核心支持库文件被篡改或缺失（启动校验失败）：视同停用 */
let coreLibraryTampered = false

function modulesEnabled(): boolean {
  return !!getPluginService()?.getState().plugins.some(p => p.id === 'ycide.modules' && p.builtin && p.status === 'enabled')
}

function coreLibraryDisabledByPlugin(): boolean {
  return getPluginService()?.getState().plugins.some(p => p.id === 'ycide.krnln' && p.status !== 'enabled') ?? false
}

/** 支持库数据插件被停用（或因依赖不可用、清单出错）时，对应支持库视同未安装 */
function syncLibraryPlugins(): void {
  const disabled = new Set<string>()
  for (const plugin of getPluginService()?.getState().plugins ?? []) {
    if (plugin.status === 'enabled') continue
    const manifest = getPluginService()!.getManifest(plugin.id)
    for (const lib of manifest?.contributes?.libraries ?? []) disabled.add(lib.name)
  }
  if (coreLibraryTampered) disabled.add('krnln')
  if (libraryManager.setDisabledLibraries(disabled)) {
    BrowserWindow.getAllWindows().forEach(w => { if (!w.isDestroyed()) w.webContents.send('library:loaded') })
    notifyWorkerLibrariesChanged()
  }
}

function broadcastCompilerOutput(msg: { type: 'info' | 'warning' | 'error' | 'success'; text: string }): void {
  BrowserWindow.getAllWindows().forEach(w => { if (!w.isDestroyed()) w.webContents.send('compiler:output', msg) })
}

/** 当前默认要用的编译器是不是内置 Zig（只有它需要预热编译缓存） */
function usesBuiltinZig(): boolean {
  return compilerService.pickCompiler()?.id === ZIG_COMPILER_ID
}

/** 预热状态：内置 Zig 走真实预热；用其他编译器时直接就绪；没有编译器时提示安装 */
function getEffectiveWarmupState(projectDir?: string): ReturnType<typeof getWarmupState> {
  const picked = compilerService.pickCompiler(projectDir)
  if (!picked) return { phase: 'no-compiler', message: '没有可用的编译器：请在插件管理中启用编译器插件。' }
  if (picked.id !== ZIG_COMPILER_ID) return { phase: 'ready', message: '' }
  if (projectDir && getWarmupState().phase === 'idle') void ensureCompilerWarm(findZigCompiler())
  return getWarmupState()
}

if (primaryInstance) void app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.ycide.app')
    if (app.isPackaged && !verifyDistribution) registerWindowsFileAssociations(process.execPath)
  }

  // 存量明文 API Key 一次性升级为密文（仅在真检测到明文时重写，避免每次启动 churn）。
  try {
    if (safeStorage.isEncryptionAvailable() && existsSync(getIDESettingsPath())) {
      const rawText = readFileSync(getIDESettingsPath(), 'utf-8')
      const raw = JSON.parse(rawText) as Partial<IDESettings>
      const hasPlaintextSecret = [raw?.aiDeepseekApiKey, raw?.aiGlmApiKey,
        ...(Array.isArray(raw?.aiCustomModels) ? raw!.aiCustomModels.map(m => (m as { apiKey?: unknown })?.apiKey) : [])]
        .some(v => typeof v === 'string' && v && !v.startsWith(SECRET_ENC_PREFIX))
      if (hasPlaintextSecret) writeIDESettings(readIDESettings()) // 读得明文 → 写回密文
    }
  } catch { /* 迁移失败不阻断启动 */ }

  // 注入运行环境与编译器宿主：必须在任何 libraryManager / compiler 调用之前。
  // 这样这些模块不再直接依赖 electron，可在 worker_threads 中复用（worker 端会注入各自的实现）。
  setRuntimeEnv({
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    userDataPath: app.getPath('userData'),
    appVersion: app.getVersion(),
  })
  setWorkerCompilerSettingsReader(() => {
    const s = readIDESettings()
    return { zigPath: s.compilerZigPath || '', optimizeLevel: s.compilerOptimizeLevel, vc6Style: s.designerVc6Style }
  })

  // 预热状态推送给渲染进程（禁用运行/编译按钮 + 状态栏进度）
  onWarmupStateChange(() => {
    const state = getEffectiveWarmupState()
    BrowserWindow.getAllWindows().forEach(w => w.webContents.send('compiler:warmupState', state))
  })

  setCompilerHost({
    // 编译器路径与优化级别取自用户设置（每次读取，改设置后无需重启）
    readCompilerSettings: () => {
      const s = readIDESettings()
      return { zigPath: s.compilerZigPath || '', optimizeLevel: s.compilerOptimizeLevel, vc6Style: s.designerVc6Style }
    },
    emitOutput: (msg) => {
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('compiler:output', msg))
    },
    requestFocusIdeWindow: () => {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
      if (!win || win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      if (!win.isVisible()) win.show()
      win.focus()
      if (process.platform === 'win32') {
        try {
          win.moveTop()
          win.setAlwaysOnTop(true)
          win.setAlwaysOnTop(false)
          win.focus()
        } catch {
          // ignore focus promotion failures
        }
      }
    },
    notifyProcessExit: (code) => {
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('compiler:processExit', code))
    },
    openPathExternally: (targetPath) => shell.openPath(targetPath),
  })

  if (ENABLE_RENDERER_FILE_LOG) {
    try {
      appendRendererDebugLog({
        source: 'main',
        message: 'debug-log-ready',
        extra: {
          isDev,
          runtimePlatform,
          pid: process.pid,
        },
      })
    } catch (error) {
      console.error('[renderer-debug] failed to write startup heartbeat', error)
    }
  }

  // 商店索引签名：官方公钥 + 设置里追加的公钥；有公钥时索引必须带有效签名
  libraryManager.setTrustedIndexKeysProvider(() => [...OFFICIAL_STORE_INDEX_KEYS, ...readIDESettings().storeIndexPublicKeys])

  // IPC 路径白名单：静态根 + 用户经对话框选择的目录（持久化在 userData）
  initPathGuard(
    [
      app.getPath('userData'),
      join(app.getPath('documents'), 'ycIDE Projects'),
      getThemesDirPath(),
      app.getPath('temp'),
    ],
    join(app.getPath('userData'), 'authorized-roots.json'),
  )
  const fromWorkbench = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean =>
    event.sender === externalOpenWindow?.webContents && event.senderFrame === event.sender.mainFrame
  registerSkins(() => externalOpenWindow, fromWorkbench, () => getPluginService()?.getContributedSkins() ?? [])
  registerGit(() => externalOpenWindow, fromWorkbench, () =>
    !!getPluginService()?.getState().plugins.some(p => p.id === 'ycide.git' && p.builtin && p.status === 'enabled'))
  ipcMain.on('file:externalDrop', (event, files: unknown) => {
    if (fromWorkbench(event)) enqueueExternalFiles(files, true)
  })
  ipcMain.handle('file:takeExternalOpenFiles', event => {
    if (!fromWorkbench(event)) return []
    const files = [...new Set(pendingExternalFiles.splice(0))]
    for (const file of files) authorizeRoot(file, 'file')
    return files.sort((left, right) =>
      Number(extname(right).toLowerCase() === '.epp') - Number(extname(left).toLowerCase() === '.epp'))
  })

  ensureBuiltinThemeFiles()
  // 插件：解析内置与用户插件、激活 onStartup 插件；插件变化时重建 macOS 原生菜单
  registerIdeMcp(() => externalOpenWindow, () =>
    !!getPluginService()?.getState().manifests.some(m => m.id === 'ycide.mcp' && m.builtin), readIDESettings)
  void initPluginHost(pluginHostPlatform, () => {
    syncIdeMcp()
    // 插件增删、启停可能改变主题列表（插件贡献的主题），同步主题子菜单
    syncThemeMenuState(themeMenuState.currentTheme || readThemeConfigForWrite().currentThemeId)
    // 支持库数据插件被停用时，对应支持库视同未安装
    syncLibraryPlugins()
    setupNativeMenu()
  }).start()
  setupNativeMenu()

  ipcMain.on('menu:updateRecentOpened', (_event, items: unknown) => {
    if (!Array.isArray(items)) return
    recentOpenedItems = items
      .filter((item): item is RecentOpenedItem => !!item
        && typeof item === 'object'
        && ((item as RecentOpenedItem).type === 'project' || (item as RecentOpenedItem).type === 'file')
        && typeof (item as RecentOpenedItem).path === 'string'
        && typeof (item as RecentOpenedItem).label === 'string')
      .slice(0, 10)

    if (runtimePlatform === 'macos') {
      setupNativeMenu()
    }
  })

  ipcMain.on('menu:updateThemes', (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return
    const state = payload as { themes?: unknown; currentTheme?: unknown }
    const themes = Array.isArray(state.themes)
      ? state.themes.filter((item): item is string => typeof item === 'string')
      : []
    const currentTheme = typeof state.currentTheme === 'string' ? state.currentTheme : ''

    themeMenuState = { themes, currentTheme }

    if (runtimePlatform === 'macos') {
      setupNativeMenu()
    }
  })

  // 窗口控制 IPC
  ipcMain.on('window:ensureWorkspaceWidth', (event, width: unknown, side: unknown) => {
    const win = externalOpenWindow
    if (!win || event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame ||
        win.isMaximized() || win.isFullScreen() || win.isMinimized() ||
        typeof width !== 'number' || !Number.isFinite(width) || (side !== 'left' && side !== 'right')) return
    const bounds = win.getBounds()
    const area = screen.getDisplayMatching(bounds).workArea
    const frame = bounds.width - win.getContentBounds().width
    const target = Math.min(area.width, Math.ceil(width * event.sender.getZoomFactor()) + frame)
    if (target <= bounds.width) return
    const preferredX = side === 'left' ? bounds.x + bounds.width - target : bounds.x
    const x = Math.max(area.x, Math.min(preferredX, area.x + area.width - target))
    win.setBounds({ ...bounds, x, width: target })
  })

  ipcMain.on('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.on('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) {
      if (win.isMaximized()) {
        win.unmaximize()
      } else {
        win.maximize()
      }
    }
  })
  ipcMain.on('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    win?.webContents.send('app:requestClose')
  })
  ipcMain.on('window:setOpacity', (event, opacity: unknown) => {
    if (typeof opacity !== 'number' || !Number.isFinite(opacity)) return
    BrowserWindow.fromWebContents(event.sender)?.setOpacity(Math.max(0.3, Math.min(1, opacity)))
  })
  ipcMain.on('window:forceClose', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    closeBypassWindowIds.add(win.id)
    win.close()
  })

  ipcMain.handle('dialog:confirmSaveBeforeClose', async (event, fileLabel: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow()
    if (!win) return 'cancel'
    const result = await dialog.showMessageBox(win, {
      type: 'question',
      title: '未保存更改',
      message: `文件“${fileLabel}”已修改。`,
      detail: '是否在关闭前保存更改？',
      buttons: ['保存', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    })
    if (result.response === 0) return 'save'
    if (result.response === 1) return 'discard'
    return 'cancel'
  })

  ipcMain.handle('dialog:confirmProjectOverwrite', async (event, projectDir: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow()
    if (!win) return 'cancel'
    const result = await dialog.showMessageBox(win, {
      type: 'warning',
      title: '项目已存在',
      message: '目标项目文件夹已存在。',
      detail: `是否覆盖此文件夹？\n${projectDir}\n\n覆盖会删除该文件夹中的现有内容。`,
      buttons: ['覆盖', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    return result.response === 0 ? 'overwrite' : 'cancel'
  })

  ipcMain.handle('dialog:confirmUnsavedThemeDraftClose', async (event, intent: 'close-button' | 'overlay' | 'escape' | 'app-exit') => {
    const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow()
    if (!win) return 'continue'
    const detail = intent === 'app-exit'
      ? '当前存在未保存的主题草稿。退出应用前请选择处理方式。'
      : '当前存在未保存的主题草稿。关闭设置前请选择处理方式。'
    const result = await dialog.showMessageBox(win, {
      type: 'question',
      title: '未保存主题草稿',
      message: '主题改动尚未保存。',
      detail,
      buttons: ['保存', '放弃改动', '继续编辑'],
      defaultId: 2,
      cancelId: 2,
      noLink: true,
    })
    if (result.response === 0) return 'save'
    if (result.response === 1) return 'discard'
    return 'continue'
  })

  ipcMain.handle('project:modules', async (_event, dir: string, action: import('../shared/modules').ModuleAction, ref: string) => {
    return manageModules(validatePath(dir), action, ref, () => true, async () => {
      const win = BrowserWindow.getFocusedWindow()
      if (!win) return undefined
      const result = await dialog.showOpenDialog(win, {
        title: '选择模块并复制到当前工程', properties: ['openFile'],
        filters: [{ name: '易语言与 ycIDE 模块', extensions: ['ec', 'e', 'ycm', 'yec'] }],
      })
      return result.canceled ? undefined : result.filePaths[0]
    })
  })

  // 项目管理 IPC
  ipcMain.handle('project:getDefaultPath', () => {
    return readIDESettings().defaultProjectPath || join(app.getPath('documents'), 'ycIDE Projects')
  })

  ipcMain.handle('project:selectDirectory', async () => {
    const win = BrowserWindow.getFocusedWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: '选择项目保存位置',
      properties: ['openDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    authorizeRoot(result.filePaths[0])
    return result.filePaths[0]
  })

  ipcMain.handle('project:checkCreateTarget', (_event, info: { name: string; path: string }) => {
    const projectDir = join(validatePath(info.path), info.name)
    return { projectDir, exists: existsSync(projectDir) }
  })

  ipcMain.handle('project:windowUiProviders', (_event, target: string) => {
    return resolveWindowProviders(getPluginService()?.getState().manifests ?? [], libraryManager.getAllWindowUnits(target), target, app.isPackaged ? dirname(process.execPath) : app.getAppPath())
  })
  ipcMain.handle('project:create', (_event, info: { name: string; path: string; type: string; platform: string; uiProvider?: string; overwrite?: boolean; module?: import('../shared/modules').ModuleProjectOptions }) => {
    const providers = info.type === 'windows-app'
      ? resolveWindowProviders(getPluginService()?.getState().manifests ?? [], libraryManager.getAllWindowUnits(info.platform), info.platform, app.isPackaged ? dirname(process.execPath) : app.getAppPath())
      : []
    const available = providers.filter(provider => provider.available)
    if (info.type === 'windows-app' && !info.uiProvider && available.length !== 1) {
      throw new Error(available.length ? '多个窗口 UI 支持库可用，请明确选择。' : '当前目标没有可用窗口 UI 支持库。')
    }
    const selected = info.type === 'windows-app'
      ? requireWindowUiProvider(providers, { uiProvider: info.uiProvider || (available.length === 1 ? available[0].id : '') })
      : undefined
    const projectDir = join(validatePath(info.path), info.name)
    if (existsSync(projectDir)) {
      if (!info.overwrite) {
        return { status: 'exists', projectDir }
      }
      rmSync(projectDir, { recursive: true, force: true })
    }

    // 创建项目目录结构
    mkdirSync(dirname(projectDir), { recursive: true })
    mkdirSync(projectDir)
    mkdirSync(join(projectDir, 'logs'), { recursive: true })
    mkdirSync(join(projectDir, 'output'), { recursive: true })
    mkdirSync(join(projectDir, 'temp'), { recursive: true })

    // 生成 OutputType
    const outputTypeMap: Record<string, string> = {
      'windows-app': 'WindowsApp',
      'console': 'Console',
      'dll': 'DynamicLibrary',
      'module': 'Module',
      'mobile-app': 'WindowsApp',
      'mobile-native-module': 'DynamicLibrary',
      'mobile-shared-library': 'DynamicLibrary',
    }
    const outputType = outputTypeMap[info.type] || 'WindowsApp'

    // 生成文件列表
    const files: string[] = []
    const isMobileApp = info.type === 'mobile-app'
    const isWindowsApp = info.type === 'windows-app' || isMobileApp

    if (isWindowsApp) {
      // 窗口程序：创建窗口文件 + 代码文件
      const mobileFormSize = info.platform === 'ios'
        ? { width: 390, height: 844 }
        : { width: 360, height: 800 }
      const efwData = JSON.stringify({
        type: 'window',
        name: '_启动窗口',
        title: info.name,
        width: isMobileApp ? mobileFormSize.width : 592,
        height: isMobileApp ? mobileFormSize.height : 384,
        sourceFile: '_启动窗口.eyc',
        controls: []
      }, null, 2)
      writeFileSync(join(projectDir, '_启动窗口.efw'), efwData, 'utf-8')

      const eycData = '.\u7248\u672c 2\n.\u7a0b\u5e8f\u96c6 \u7a97\u53e3\u7a0b\u5e8f\u96c6_\u542f\u52a8\u7a97\u53e3\n\n'
      writeFileSync(join(projectDir, '_启动窗口.eyc'), eycData, 'utf-8')

      files.push('File=EFW|_启动窗口.efw|1')
      files.push('File=EYC|_启动窗口.eyc|0')
    } else if (info.type === 'module') {
      const language = info.module?.language === 3 ? 3 : 2
      writeFileSync(join(projectDir, '程序集1.eyc'), moduleTemplate(language))
      writeFileSync(join(projectDir, '模块测试.eyc'), moduleTestTemplate(language))
      files.push('File=EYC|程序集1.eyc|1','File=EYC|模块测试.eyc|0','ModuleTest=模块测试.eyc')
    } else {
      // 控制台/DLL：只创建代码文件
      const eycData = '.\u7248\u672c 2\n.\u7a0b\u5e8f\u96c6 \u7a0b\u5e8f\u96c6\n\n.\u5b50\u7a0b\u5e8f _\u542f\u52a8\u5b50\u7a0b\u5e8f\n\n'
      writeFileSync(join(projectDir, `${info.name}.eyc`), eycData, 'utf-8')
      files.push(`File=EYC|${info.name}.eyc|1`)
    }

    // 生成 .epp 项目文件
    const eppLines = [
      '# YiCode Project File',
      'Version=1',
      `ProjectName=${info.name}`,
      `OutputType=${outputType}`,
      `Platform=${info.platform}`,
      ...(info.type === 'module' ? ['Compiler=ycide.native', 'ModuleOptions=' + JSON.stringify(info.module ?? defaultModuleOptions)] : []),
      ...(selected ? [
        `UiProvider=${selected.id}`,
        `UiProviderApiVersion=${selected.apiVersion}`,
        `UiProviderPluginVersion=${selected.pluginVersion}`,
        ...(selected.runtimeAdapter === 'eui' ? [`Compiler=${selected.compilerId}`] : []),
      ] : []),
      '',
      ...files
    ]
    const eppPath = join(projectDir, `${info.name}.epp`)
    writeFileSync(eppPath, eppLines.join('\n'), 'utf-8')

    return { status: 'created', projectDir, eppPath }
  })

  ipcMain.handle('project:readFile', async (_event, filePath: string) => {
    const safePath = validatePath(filePath)
    try {
      return await readFileAsync(safePath, 'utf-8')
    } catch {
      return null
    }
  })

  ipcMain.handle('project:readFileWithEncoding', async (_event, filePath: string, preferredEncoding?: string) => {
    const safePath = validatePath(filePath)
    try {
      const buffer = await readFileAsync(safePath)
      const hasUtf8Bom = buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF
      const hasUtf16LeBom = buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xFE
      const hasUtf16BeBom = buffer.length >= 2 && buffer[0] === 0xFE && buffer[1] === 0xFF

      const encoding = normalizeEncodingName(preferredEncoding) || detectEncodingByBom(buffer)
      let payload = buffer
      if (encoding === 'UTF-8 BOM' && hasUtf8Bom) payload = buffer.subarray(3)
      if (encoding === 'UTF-16LE' && hasUtf16LeBom) payload = buffer.subarray(2)
      if (encoding === 'UTF-16BE' && hasUtf16BeBom) payload = buffer.subarray(2)

      const content = iconv.decode(payload, encodingToCodec(encoding))
      return { content, encoding }
    } catch {
      return null
    }
  })

  // 解析 epp 项目文件，返回项目信息和关联文件列表
  ipcMain.handle('project:renameFiles', (_event, dir: string, manifest: string) => projectRenameFiles(dir, manifest))
  ipcMain.handle('project:parseEpp', async (_event, eppPath: string) => {
    const safeEppPath = validatePath(eppPath)
    if (!existsSync(safeEppPath)) return null
    const content = await readFileAsync(safeEppPath, 'utf-8')
    const lines = content.split('\n').map(l => l.trim())
    const info: Record<string, string> = {}
    const files: Array<{ type: string; fileName: string; flag: number }> = []
    for (const line of lines) {
      if (line.startsWith('#') || line === '') continue
      if (line.startsWith('File=')) {
        const parts = line.substring(5).split('|')
        if (parts.length >= 2) {
          files.push({
            type: parts[0],
            fileName: parts[1],
            flag: parts[2] ? parseInt(parts[2], 10) : 0
          })
        }
      } else {
        const eqIdx = line.indexOf('=')
        if (eqIdx > 0) {
          info[line.substring(0, eqIdx)] = line.substring(eqIdx + 1)
        }
      }
    }
    const projectDir = join(safeEppPath, '..')
    return { projectName: info['ProjectName'] || '', outputType: info['OutputType'] || '', platform: info['Platform'] || '', ...readWindowUiProject(content), files, projectDir }
  })

  // 更新项目文件中的平台架构
  ipcMain.handle('project:updatePlatform', async (_event, projectDir: string, platform: string) => {
    const safeDir = validatePath(projectDir)
    const files = await readdirAsync(safeDir)
    const eppFile = files.find(f => f.endsWith('.epp'))
    if (!eppFile) return
    const eppPath = join(safeDir, eppFile)
    let content = await readFileAsync(eppPath, 'utf-8')
    if (!/^(windows|linux|macos)(-(x64|x86|arm64))?$/.test(platform)) throw new Error(`无效的项目目标平台：${platform}`)
    if (content.match(/^Platform=.*/m)) {
      content = content.replace(/^Platform=.*/m, `Platform=${platform}`)
    } else {
      // 在 OutputType 行之后插入
      content = content.replace(/^(OutputType=.*)$/m, `$1\nPlatform=${platform}`)
    }
    await writeFileAsync(eppPath, content, 'utf-8')
  })

  // 保存打开的标签页会话到项目目录
  ipcMain.handle('project:saveOpenTabs', async (_event, projectDir: string, session: { openTabs: string[]; activeTabPath?: string }) => {
    const sessionPath = join(validatePath(projectDir), '.ycide-session.json')
    await writeFileAsync(sessionPath, JSON.stringify({ openTabs: session.openTabs || [], activeTabPath: session.activeTabPath || undefined }, null, 2), 'utf-8')
  })

  // 读取保存的标签页会话（兼容旧格式：string[]）
  ipcMain.handle('project:loadOpenTabs', async (_event, projectDir: string) => {
    const sessionPath = join(validatePath(projectDir), '.ycide-session.json')
    if (!existsSync(sessionPath)) return { openTabs: [] }
    try {
      const data = JSON.parse(await readFileAsync(sessionPath, 'utf-8'))
      if (Array.isArray(data)) {
        return { openTabs: data }
      }
      if (data && Array.isArray(data.openTabs)) {
        return {
          openTabs: data.openTabs,
          activeTabPath: typeof data.activeTabPath === 'string' ? data.activeTabPath : undefined,
        }
      }
      return { openTabs: [] }
    } catch {
      return { openTabs: [] }
    }
  })

  // AI 聊天记录：按项目目录持久化到 .ycide-ai-chat.json（与标签会话分文件，互不覆盖）
  ipcMain.handle('project:saveAiChat', async (_event, projectDir: string, payload: unknown) => {
    const chatPath = join(validatePath(projectDir), '.ycide-ai-chat.json')
    await writeFileAsync(chatPath, JSON.stringify(payload ?? {}), 'utf-8')
  })

  ipcMain.handle('project:loadAiChat', async (_event, projectDir: string) => {
    const chatPath = join(validatePath(projectDir), '.ycide-ai-chat.json')
    if (!existsSync(chatPath)) return null
    try {
      return JSON.parse(await readFileAsync(chatPath, 'utf-8'))
    } catch {
      return null
    }
  })

  // 打开项目文件对话框（支持 .epp/.e/.ec）
  ipcMain.handle('project:openEpp', async (_event, importOnly = false): Promise<OpenProjectSelectionResult> => {
    const win = BrowserWindow.getFocusedWindow()
    if (!win) return { status: 'canceled' }
    const result = await dialog.showOpenDialog(win, {
      title: importOnly ? '导入易语言工程或模块' : '打开项目',
      filters: [{ name: '易语言项目', extensions: importOnly ? ['e','ec'] : ['epp', 'e', 'ec'] }],
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) return { status: 'canceled' }
    const selectedPath = result.filePaths[0]
    authorizeRoot(selectedPath, 'file')
    const selectedExt = extname(selectedPath).toLowerCase()
    if (selectedExt === '.epp') return { status: 'epp', eppPath: selectedPath }
    const target = getEProjectImportTarget(selectedPath)
    return { status: 'eFile', eFilePath: selectedPath, projectName: target.projectName, targetDir: target.targetDir, targetExists: target.targetExists }
  })

  ipcMain.handle('project:openWorkspaceFolder', async (): Promise<OpenWorkspaceFolderSelectionResult> => {
    const win = BrowserWindow.getFocusedWindow()
    if (!win) return { status: 'canceled' }
    const result = await dialog.showOpenDialog(win, {
      title: '打开文件夹工作区',
      properties: ['openDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return { status: 'canceled' }

    const folderPath = result.filePaths[0]
    authorizeRoot(folderPath)
    try {
      const entries = readdirSync(folderPath)
      const eppFileName = entries.find(name => extname(name).toLowerCase() === '.epp')
      if (eppFileName) {
        return { status: 'epp', eppPath: join(folderPath, eppFileName) }
      }
    } catch {
      // ignore read errors and fallback to folder workspace
    }
    return { status: 'folder', folderPath }
  })

  ipcMain.handle('project:importEFile', (_event, request: EProjectImportRequest) => {
    return importEProjectFile(request, modulesEnabled())
  })

  // 保存文件内容
  // 易语言剪贴板私有格式：粘贴时把占位 `<文本长度: N>` 还原成真实长文本（渲染进程读不到自定义剪贴板格式）
  ipcMain.handle('clipboard:restoreEycLongTexts', (_event, pastedText: string): { text: string; restored: number } | null => {
    try {
      if (!clipboard.has('EClipFormat')) return null
      const buf = clipboard.readBuffer('EClipFormat')
      if (!buf || buf.length === 0) return null
      return restoreLongTextConstantsInPastedText(pastedText, parseEClipLongTextConstants(buf))
    } catch {
      return null   // 私有格式解析失败一律回落普通文本粘贴，绝不阻断
    }
  })

  ipcMain.handle('file:openDialog', async (): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: '打开文件',
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    authorizeRoot(result.filePaths[0], 'file')
    return result.filePaths[0]
  })

  ipcMain.handle('file:saveDialog', async (_event, defaultPath?: string): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow()
    if (!win) return null
    const result = await dialog.showSaveDialog(win, {
      title: '另存为',
      defaultPath: typeof defaultPath === 'string' && defaultPath.trim() ? defaultPath.trim() : undefined,
    })
    if (result.canceled || !result.filePath) return null
    authorizeRoot(result.filePath, 'file')
    return result.filePath
  })

  ipcMain.handle('file:save', async (_event, filePath: string, content: string, encoding?: string) => {
    const safePath = validatePath(filePath)
    const output = encodeTextByEncoding(content, encoding)
    await writeFileAsync(safePath, output)
    return true
  })

  // 起始页只核对本地工程是否存在，不读取工程内容，也不自动访问 UNC 共享。
  ipcMain.handle('file:recentProjectState', async (event, path: string) => {
    if (!fromWorkbench(event) || typeof path !== 'string' || !path || /^[\\/]{2}/.test(path)) return 'unknown'
    try {
      const info = await statAsync(validatePath(path))
      return (/\.epp$/i.test(path) ? info.isFile() : info.isDirectory()) ? 'available' : 'missing'
    } catch (error) {
      return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code || '') ? 'missing' : 'unknown'
    }
  })
  // 读取目录内容
  ipcMain.handle('file:readDir', async (_event, dirPath: string) => {
    const safeDir = validatePath(dirPath)
    try {
      const dirStat = await statAsync(safeDir)
      if (!dirStat.isDirectory()) return null
      return await readdirAsync(safeDir)
    } catch {
      return null
    }
  })

  ipcMain.handle('terminal:start', () => {
    const wasRunning = !!terminalProcess
    if (!wasRunning) {
      terminalOutputBuffer.length = 0
    }
    ensureTerminalProcess()
    return {
      running: !!terminalProcess,
      output: terminalOutputBuffer,
      commands: terminalCommandHistory,
      lastCommand: terminalCommandHistory.length > 0 ? terminalCommandHistory[terminalCommandHistory.length - 1] : '',
      seq: terminalOutputSeq,
    }
  })

  // 程序化整行执行（如"在终端运行"入口）。PTY 会自行回显输入，这里不再手动 push `> cmd`。
  ipcMain.handle('terminal:send', (_event, command: string) => {
    const toSend = typeof command === 'string' ? command : ''
    const proc = ensureTerminalProcess()
    if (!proc) {
      return { ok: false, error: '终端未启动。' }
    }
    pushTerminalCommand(toSend)
    proc.write(`${toSend}\r`)
    return { ok: true }
  })

  // 交互式原始输入：xterm 每次按键/粘贴直接透传给 PTY（高频，用 send/on 免 invoke 开销）。
  ipcMain.on('terminal:input', (_event, data: string) => {
    if (terminalProcess && typeof data === 'string') {
      terminalProcess.write(data)
    }
  })

  // xterm FitAddon 拟合后回传行列，PTY 同步尺寸（否则全屏程序按 80x24 排版会错位）。
  ipcMain.on('terminal:resize', (_event, cols: number, rows: number) => {
    if (typeof cols === 'number' && typeof rows === 'number' && cols > 0 && rows > 0) {
      terminalCols = Math.floor(cols)
      terminalRows = Math.floor(rows)
      if (terminalProcess) {
        try {
          terminalProcess.resize(terminalCols, terminalRows)
        } catch {
          // 尺寸非法/进程刚退出，忽略
        }
      }
    }
  })

  ipcMain.handle('terminal:getSnapshot', () => {
    return {
      running: !!terminalProcess,
      output: terminalOutputBuffer,
      commands: terminalCommandHistory,
      lastCommand: terminalCommandHistory.length > 0 ? terminalCommandHistory[terminalCommandHistory.length - 1] : '',
      seq: terminalOutputSeq,
    }
  })

  ipcMain.handle('terminal:getLastCommand', () => {
    return terminalCommandHistory.length > 0 ? terminalCommandHistory[terminalCommandHistory.length - 1] : ''
  })

  ipcMain.handle('terminal:interrupt', () => {
    return interruptTerminalProcess()
  })

  // 窗口重命名：重命名文件、更新 .epp、更新所有 .eyc 内容引用
  ipcMain.handle('project:renameWindow', (_event, projectDir: string, oldName: string, newName: string, openEycPaths: string[]) => {
    projectDir = validatePath(projectDir)
    for (const name of [oldName, newName]) {
      if (name.includes('/') || name.includes('\\') || name.includes('..')) {
        throw new Error('无效的窗口名称。')
      }
    }
    const oldEfw = join(projectDir, oldName + '.efw')
    const newEfw = join(projectDir, newName + '.efw')
    const oldEyc = join(projectDir, oldName + '.eyc')
    const newEyc = join(projectDir, newName + '.eyc')
    const openSet = new Set(openEycPaths)

    // 1. 重命名 .efw 文件
    if (existsSync(oldEfw)) renameSync(oldEfw, newEfw)

    // 2. 重命名 .eyc 文件
    if (existsSync(oldEyc)) renameSync(oldEyc, newEyc)

    // 3. 更新 .epp 项目文件中的文件引用
    const eppFiles = readdirSync(projectDir).filter(f => f.endsWith('.epp'))
    if (eppFiles.length > 0) {
      const eppPath = join(projectDir, eppFiles[0])
      let eppContent = readFileSync(eppPath, 'utf-8')
      eppContent = eppContent.split(oldName + '.efw').join(newName + '.efw')
      eppContent = eppContent.split(oldName + '.eyc').join(newName + '.eyc')
      writeFileSync(eppPath, eppContent, 'utf-8')
    }

    // 4. 更新 .efw 中的 sourceFile 引用
    if (existsSync(newEfw)) {
      try {
        const efwData = JSON.parse(readFileSync(newEfw, 'utf-8'))
        if (efwData.sourceFile === oldName + '.eyc') {
          efwData.sourceFile = newName + '.eyc'
          writeFileSync(newEfw, JSON.stringify(efwData, null, 2), 'utf-8')
        }
      } catch { /* ignore */ }
    }

    // 5. 更新磁盘上所有 .eyc 文件的内容引用（跳过已在编辑器中打开的）。
    // 命名约定：**程序集名**用剥前导下划线的核心名（_启动窗口 → 窗口程序集_启动窗口，
    // 前导下划线兼作分隔符）；**窗口事件名**用原始名（_启动窗口 的事件是「__启动窗口_创建完毕」，
    // 双下划线合法）；跨窗口成员引用（旧名.）用原始名。与渲染层 applyWindowRenameToContent 一致。
    const eycFiles = readdirSync(projectDir).filter(f => f.toLowerCase().endsWith('.eyc'))
    const oldCore = oldName.replace(/^_+/, '')
    const newCore = newName.replace(/^_+/, '')
    const escapedOldName = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const escapedOldCore = oldCore.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const ownAssemblyLineRe = new RegExp(
      '^(\\s*\\.程序集\\s+)(窗口程序集_' + escapedOldCore + '|' + escapedOldName + ')(?=\\s|,|$)',
      'm'
    )
    for (const fileName of eycFiles) {
      const filePath = join(projectDir, fileName)
      if (openSet.has(filePath)) continue
      let content = readFileSync(filePath, 'utf-8')
      const isOwnRenamedSource = filePath.toLowerCase() === newEyc.toLowerCase()
      if (!content.includes(oldName) && !content.includes(oldCore) && !isOwnRenamedSource) continue
      // 更新程序集名：窗口程序集_旧核心名 → 窗口程序集_新核心名
      content = content.split('窗口程序集_' + oldCore).join('窗口程序集_' + newCore)
      if (isOwnRenamedSource) {
        content = content.replace(ownAssemblyLineRe, '$1窗口程序集_' + newCore)
      }
      // 更新事件引用：_原始旧名_ → _原始新名_
      content = content.split('_' + oldName + '_').join('_' + newName + '_')
      // 更新跨窗口引用：旧名. → 新名.  (如 窗口1.按钮1.禁止)
      content = content.split(oldName + '.').join(newName + '.')
      writeFileSync(filePath, content, 'utf-8')
    }

    return { newEfwPath: newEfw, newEycPath: newEyc }
  })

  // 类模块重命名：重命名 .ecc、更新 .epp、更新项目源码中的类名引用
  ipcMain.handle('project:renameClassModule', (_event, projectDir: string, oldFileName: string, newFileName: string, oldClassName: string, newClassName: string, openSourcePaths: string[]) => {
    projectDir = validatePath(projectDir)
    for (const name of [oldFileName, newFileName]) {
      if (name.includes('/') || name.includes('\\') || name.includes('..')) {
        throw new Error('无效的文件名。')
      }
    }
    const oldClassPath = join(projectDir, oldFileName)
    const newClassPath = join(projectDir, newFileName)
    const openSet = new Set(openSourcePaths.map(p => p.toLowerCase()))

    if (oldClassPath.toLowerCase() !== newClassPath.toLowerCase() && existsSync(newClassPath)) {
      return { success: false as const, reason: 'exists' as const, newClassPath }
    }

    try {
      // 1. 重命名 .ecc 文件
      if (existsSync(oldClassPath) && oldClassPath.toLowerCase() !== newClassPath.toLowerCase()) {
        renameSync(oldClassPath, newClassPath)
      }

      // 2. 更新 .epp 项目文件中的文件引用
      const eppFiles = readdirSync(projectDir).filter(f => f.endsWith('.epp'))
      if (eppFiles.length > 0) {
        const eppPath = join(projectDir, eppFiles[0])
        let eppContent = readFileSync(eppPath, 'utf-8')
        eppContent = eppContent.split(oldFileName).join(newFileName)
        writeFileSync(eppPath, eppContent, 'utf-8')
      }

      // 3. 更新磁盘上未打开源码文件中的类名引用
      const escaped = oldClassName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const classNameRegex = new RegExp(
        '(?<=[^\\u4e00-\\u9fa5\\u3400-\\u4dbf\\uac00-\\ud7a3\\u3040-\\u30ffA-Za-z0-9_.]|^)' + escaped + '(?=[^\\u4e00-\\u9fa5\\u3400-\\u4dbf\\uac00-\\ud7a3\\u3040-\\u30ffA-Za-z0-9_.]|$)',
        'g'
      )
      const sourceFiles = readdirSync(projectDir).filter(f => /\.(eyc|ecc|egv|ecs|edt|ell)$/i.test(f))
      for (const fileName of sourceFiles) {
        const filePath = join(projectDir, fileName)
        if (openSet.has(filePath.toLowerCase())) continue
        const content = readFileSync(filePath, 'utf-8')
        if (!content.includes(oldClassName)) continue
        const next = content.replace(classNameRegex, newClassName)
        if (next !== content) writeFileSync(filePath, next, 'utf-8')
      }

      return { success: true as const, newClassPath }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false as const, reason: 'error' as const, message, newClassPath }
    }
  })

  // 向项目添加文件（创建文件 + 更新 .epp）
  ipcMain.handle('project:addFile', (_event, projectDir: string, fileName: string, fileType: string, content: string) => {
    projectDir = validatePath(projectDir)
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      throw new Error('无效的文件名。')
    }
    const filePath = join(projectDir, fileName)
    writeFileSync(filePath, content, 'utf-8')
    // 更新 .epp 文件
    const eppFiles = readdirSync(projectDir).filter(f => f.endsWith('.epp'))
    if (eppFiles.length > 0) {
      const eppPath = join(projectDir, eppFiles[0])
      const eppContent = readFileSync(eppPath, 'utf-8')
      const flag = fileType === 'EFW' ? '1' : '0'
      const newLine = `File=${fileType}|${fileName}|${flag}`
      const escapedFileName = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const existed = new RegExp(`^File=[^|]+\\|${escapedFileName}\\|\\d+$`, 'm').test(eppContent)
      if (!existed) {
        writeFileSync(eppPath, eppContent.trimEnd() + '\n' + newLine + '\n', 'utf-8')
      }
    }
    return filePath
  })

  // 从项目移除文件：删除 .epp 中的 File 行，并把文件移入回收站（失败则直接删除）
  ipcMain.handle('project:removeFile', async (_event, projectDir: string, fileName: string) => {
    projectDir = validatePath(projectDir)
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      throw new Error('无效的文件名。')
    }
    const filePath = join(projectDir, fileName)
    const eppFiles = readdirSync(projectDir).filter(f => f.endsWith('.epp'))
    if (eppFiles.length > 0) {
      const eppPath = join(projectDir, eppFiles[0])
      const eppContent = readFileSync(eppPath, 'utf-8')
      const escapedFileName = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const lineRe = new RegExp(`^File=[^|]+\\|${escapedFileName}\\|\\d+$`)
      const nextContent = eppContent
        .split(/\r?\n/)
        .filter(line => !lineRe.test(line.trim()))
        .join('\n')
      if (nextContent !== eppContent) {
        writeFileSync(eppPath, nextContent.endsWith('\n') ? nextContent : nextContent + '\n', 'utf-8')
      }
    }
    if (existsSync(filePath)) {
      try {
        await shell.trashItem(filePath)
      } catch {
        try { unlinkSync(filePath) } catch { /* 文件可能被占用，忽略 */ }
      }
    }
    return true
  })

  // 导入资源文件到项目目录并写入 .epp
  ipcMain.handle('project:addResources', async (_event, projectDir: string) => {
    projectDir = validatePath(projectDir)
    const win = BrowserWindow.getFocusedWindow()
    if (!win || !existsSync(projectDir)) return []

    const result = await dialog.showOpenDialog(win, {
      title: '选择资源文件',
      properties: ['openFile', 'multiSelections'],
    })
    if (result.canceled || result.filePaths.length === 0) return []

    const eppFiles = readdirSync(projectDir).filter(f => f.endsWith('.epp'))
    const eppPath = eppFiles.length > 0 ? join(projectDir, eppFiles[0]) : ''
    let eppContent = eppPath && existsSync(eppPath) ? readFileSync(eppPath, 'utf-8') : ''
    const imported: string[] = []
    const resourceDir = join(projectDir, 'rc')
    if (!existsSync(resourceDir)) {
      mkdirSync(resourceDir, { recursive: true })
    }
    const resourceTableFileName = '资源表.erc'
    const resourceTablePath = join(projectDir, resourceTableFileName)
    const inferResourceType = (name: string): string => {
      const ext = (extname(name) || '').toLowerCase().replace('.', '')
      const imageExt = new Set(['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'svg', 'ico', 'tif', 'tiff'])
      const audioExt = new Set(['wav', 'mp3', 'ogg', 'wma', 'aac', 'flac', 'm4a', 'mid', 'midi'])
      const videoExt = new Set(['mp4', 'avi', 'mov', 'wmv', 'mkv', 'webm', 'flv', 'm4v', 'mpeg', 'mpg'])
      if (imageExt.has(ext)) return '图片'
      if (audioExt.has(ext)) return '声音'
      if (videoExt.has(ext)) return '视频'
      return '其它'
    }

    const ensureEppLine = (fileType: string, fileName: string): void => {
      if (!eppPath) return
      const escapedFileName = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const existed = new RegExp(`^File=[^|]+\\|${escapedFileName}\\|\\d+$`, 'm').test(eppContent)
      if (!existed) {
        const newLine = `File=${fileType}|${fileName}|0`
        eppContent = eppContent.trimEnd() + '\n' + newLine + '\n'
      }
    }

    const ensureUniqueName = (name: string): string => {
      const ext = extname(name)
      const stem = ext ? name.slice(0, -ext.length) : name
      let candidate = name
      let idx = 1
      while (existsSync(join(resourceDir, candidate))) {
        candidate = `${stem}_${idx}${ext}`
        idx++
      }
      return candidate
    }

    for (const srcPath of result.filePaths) {
      const srcName = basename(srcPath)
      const targetName = ensureUniqueName(srcName)
      const targetPath = join(resourceDir, targetName)
      copyFileSync(srcPath, targetPath)
      imported.push(targetName)
      ensureEppLine('RES', targetName)
    }

    // 将资源记录写入 资源表.erc（资源表风格）
    let tableContent = existsSync(resourceTablePath)
      ? readFileSync(resourceTablePath, 'utf-8')
      : '.版本 2\n\n'

    const existingResNames = new Set<string>()
    let maxResourceIndex = 0
    const rowRe = /^\s*\.(?:资源|常量)\s+([^,\s]+)\s*,\s*["“]([^"”]+)["”]/gm
    let m: RegExpExecArray | null
    while ((m = rowRe.exec(tableContent)) !== null) {
      const resName = (m[1] || '').trim()
      const fileName = (m[2] || '').trim()
      if (fileName) existingResNames.add(fileName)
      const idxMatch = /^资源(\d+)$/.exec(resName)
      if (idxMatch) maxResourceIndex = Math.max(maxResourceIndex, parseInt(idxMatch[1], 10))
    }

    for (const fileName of imported) {
      if (existingResNames.has(fileName)) continue
      maxResourceIndex += 1
      const resourceType = inferResourceType(fileName)
      tableContent = tableContent.trimEnd() + `\n.资源 资源${maxResourceIndex}, "${fileName}", ${resourceType}\n`
      existingResNames.add(fileName)
    }

    writeFileSync(resourceTablePath, tableContent.endsWith('\n') ? tableContent : tableContent + '\n', 'utf-8')
    ensureEppLine('ERC', resourceTableFileName)

    if (eppPath) {
      writeFileSync(eppPath, eppContent, 'utf-8')
    }

    return imported
  })

  // 替换项目中的现有资源文件内容（保持资源文件名不变）
  ipcMain.handle('project:replaceResourceFile', async (_event, projectDir: string, targetFileName: string) => {
    projectDir = validatePath(projectDir)
    const win = BrowserWindow.getFocusedWindow()
    if (!win || !existsSync(projectDir) || !targetFileName) {
      return { success: false as const, canceled: false as const, message: '无效参数' }
    }
    if (targetFileName.includes('/') || targetFileName.includes('\\') || targetFileName.includes('..')) {
      return { success: false as const, canceled: false as const, message: '无效的资源文件名' }
    }

    const targetPath = (() => {
      const rcPath = join(projectDir, 'rc', targetFileName)
      if (existsSync(rcPath)) return rcPath
      const legacyPath = join(projectDir, targetFileName)
      if (existsSync(legacyPath)) return legacyPath
      return rcPath
    })()
    const result = await dialog.showOpenDialog(win, {
      title: `替换资源文件：${targetFileName}`,
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false as const, canceled: true as const }
    }

    try {
      copyFileSync(result.filePaths[0], targetPath)
      return { success: true as const, targetFileName }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false as const, canceled: false as const, message }
    }
  })

  // 导入单个资源文件到项目目录（不改资源表），返回导入后的文件名
  ipcMain.handle('project:importResourceFile', async (_event, projectDir: string) => {
    projectDir = validatePath(projectDir)
    const win = BrowserWindow.getFocusedWindow()
    if (!win || !existsSync(projectDir)) {
      return { success: false as const, canceled: false as const, message: '无效参数' }
    }

    const result = await dialog.showOpenDialog(win, {
      title: '选择资源文件',
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false as const, canceled: true as const }
    }

    const resourceDir = join(projectDir, 'rc')
    if (!existsSync(resourceDir)) {
      mkdirSync(resourceDir, { recursive: true })
    }

    const srcPath = result.filePaths[0]
    const srcName = basename(srcPath)
    const ext = extname(srcName)
    const stem = ext ? srcName.slice(0, -ext.length) : srcName
    let targetName = srcName
    let idx = 1
    while (existsSync(join(resourceDir, targetName))) {
      targetName = `${stem}_${idx}${ext}`
      idx++
    }

    try {
      const targetPath = join(resourceDir, targetName)
      copyFileSync(srcPath, targetPath)

      const eppFiles = readdirSync(projectDir).filter(f => f.endsWith('.epp'))
      if (eppFiles.length > 0) {
        const eppPath = join(projectDir, eppFiles[0])
        let eppContent = readFileSync(eppPath, 'utf-8')
        const escaped = targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const existed = new RegExp(`^File=[^|]+\\|${escaped}\\|\\d+$`, 'm').test(eppContent)
        if (!existed) {
          eppContent = eppContent.trimEnd() + `\nFile=RES|${targetName}|0\n`
          writeFileSync(eppPath, eppContent, 'utf-8')
        }
      }

      return { success: true as const, fileName: targetName }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false as const, canceled: false as const, message }
    }
  })

  // 获取资源预览数据（可选 base64），避免渲染进程直接 file:// 读取失败
  ipcMain.handle('project:getResourcePreviewData', async (_event, projectDir: string, fileName: string, withContent = true) => {
    if (!projectDir || !fileName) {
      return { success: false as const, message: '无效参数' }
    }
    projectDir = validatePath(projectDir)
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      return { success: false as const, message: '无效的资源文件名' }
    }

    const filePath = (() => {
      const rcPath = join(projectDir, 'rc', fileName)
      if (existsSync(rcPath)) return rcPath
      const legacyPath = join(projectDir, fileName)
      if (existsSync(legacyPath)) return legacyPath
      return ''
    })()

    if (!filePath) {
      return { success: false as const, message: '资源文件不存在' }
    }

    let stat
    try {
      stat = statSync(filePath)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false as const, message }
    }

    const ext = (extname(fileName) || '').toLowerCase().replace('.', '')
    const mimeMap: Record<string, string> = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
      mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', m4a: 'audio/mp4', flac: 'audio/flac',
      mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
    }
    const mime = mimeMap[ext] || 'application/octet-stream'

    if (!withContent) {
      return {
        success: true as const,
        mime,
        ext,
        filePath,
        sizeBytes: stat.size,
        modifiedAtMs: stat.mtimeMs,
      }
    }

    try {
      // 大资源文件读取 + base64 编码走异步，避免阻塞主进程
      const buf = await readFileAsync(filePath)
      return {
        success: true as const,
        mime,
        ext,
        filePath,
        sizeBytes: stat.size,
        modifiedAtMs: stat.mtimeMs,
        base64: buf.toString('base64'),
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { success: false as const, message }
    }
  })

  // 支持库变更后统一广播：通知渲染进程刷新，并让常驻编译 worker 重扫（避免库快照冻结）。
  const broadcastLibrariesChanged = (): void => {
    BrowserWindow.getAllWindows().forEach(w => w.webContents.send('library:loaded'))
    notifyWorkerLibrariesChanged()
  }

  // 支持库 IPC
  ipcMain.handle('library:convertCom',async event=>{
    const win=BrowserWindow.fromWebContents(event.sender)
    if(win && await convertCom(win))broadcastLibrariesChanged()
  })
  ipcMain.handle('library:scan', (_event, folder?: string) => {
    return libraryManager.scan(folder)
  })
  ipcMain.handle('library:load', async (_event, name: string) => {
    const result = libraryManager.load(name)
    if (result.success) {
      broadcastLibrariesChanged()
    }
    return result
  })
  ipcMain.handle('library:unload', (_event, name: string) => {
    const result = libraryManager.unload(name)
    if (result.success) {
      broadcastLibrariesChanged()
    }
    return result
  })
  ipcMain.handle('library:loadAll', async () => {
    const result = libraryManager.loadAll()
    const failures = libraryManager.getLoadErrors()
    if (failures.length) dialog.showErrorBox('部分支持库未加载', failures.join('\n'))
    broadcastLibrariesChanged()
    return result
  })
  ipcMain.handle('library:applySelection', async (_event, selectedNames: string[]) => {
    const result = libraryManager.applySelection(selectedNames)
    broadcastLibrariesChanged()
    return result
  })
  ipcMain.handle('library:getList', (_event, cached?: boolean) => {
    // 编辑器挂载只消费当前已加载的集合。管理和刷新入口保留原本的扫盘行为。
    return cached === true ? libraryManager.getCachedList() : libraryManager.getList()
  })
  ipcMain.handle('library:getStoreCards', async () => {
    const settings = readIDESettings()
    return libraryManager.getStoreCards(settings.libraryStoreIndexUrl)
  })
  ipcMain.handle('library:getRemoteIndex', async () => {
    const settings = readIDESettings()
    return libraryManager.getRemoteIndex(settings.libraryStoreIndexUrl)
  })
  ipcMain.handle('library:installLocal', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const choice = await dialog.showOpenDialog(win, {
      title: '安装本地支持库', filters: [{ name: 'ycIDE 支持库', extensions: ['yclib'] }], properties: ['openFile'],
    })
    if (choice.canceled || !choice.filePaths[0]) return null
    const result = await libraryManager.installLocal(choice.filePaths[0])
    if (result.ok) broadcastLibrariesChanged()
    return result
  })
  ipcMain.handle('library:installFromRemote', async (_event, name: string) => {
    const settings = readIDESettings()
    const result = await libraryManager.installFromRemote(name, settings.libraryStoreIndexUrl)
    if (result.ok) {
      broadcastLibrariesChanged()
    }
    return result
  })
  ipcMain.handle('library:removeInstalled', (_event, name: string) => {
    const result = libraryManager.removeInstalled(name)
    if (result.ok) {
      broadcastLibrariesChanged()
    }
    return result
  })
  ipcMain.handle('library:definition', async (_event,id:string,command:string,platform:string)=>{
    if (!/^[a-zA-Z0-9_.-]+$/.test(id) || id.startsWith('.') || !['windows','linux','macos','android','ios','harmony'].includes(platform)) return null
    const info=libraryManager.getLibInfo(id)
    if (!info || info.fileName!==id) return null
    return libraryDefinition(join(libraryManager.getLibFolder(),id),info,command,platform,app.getVersion()).catch(()=>null)
  })
  ipcMain.handle('library:getInfo', async (_event, name: string, withSamples?: boolean) => {
    const info = libraryManager.getLibInfo(name)
    if (!withSamples || !info) return info
    const item = libraryManager.getList().find(lib => lib.name === name && lib.source === 'bundled')
    if (!item || item.name !== info.fileName) return info
    const verifiedSamples = await librarySamples(item.filePath, info, app.getVersion()).catch(() => undefined)
    return verifiedSamples ? { ...info, verifiedSamples } : info
  })
  ipcMain.handle('library:getAllCommands', (_event, targetPlatform?: string) => {
    return libraryManager.getAllCommands(targetPlatform).concat(comMetadata().commands)
  })
  ipcMain.handle('library:getAllDataTypes', (_event, targetPlatform?: string) => {
    return libraryManager.getAllDataTypes(targetPlatform).concat(comMetadata().types)
  })
  ipcMain.handle('library:getWindowUnits', (_event, targetPlatform?: string, projectDir?: string) => {
    const directory = projectDir ? validatePath(projectDir) : undefined
    const hasProject = directory && readdirSync(directory).some(file => file.toLowerCase().endsWith('.epp'))
    const target = targetPlatform || (directory ? readProjectValue(directory, 'Platform') : undefined) || 'windows'
    const controlLibraries = directory && hasProject ? readProjectValue(directory, 'ControlLibraries').split(',') : []
    const units = libraryManager.getAllWindowUnits(undefined, controlLibraries).concat(comMetadata().units)
    const providerId = hasProject ? projectWindowUi(directory).uiProvider : undefined
    const provider = providerId
      ? collectWindowUiProviders(getPluginService()?.getState().manifests ?? [], target).find(entry => entry.id === providerId)
      : undefined
    return filterWindowUnits(units, providerId, target, provider?.controlAdapters)
  })

  ipcMain.handle('ycmd:scan', (_event, rootPath?: string) => {
    return scanYcmdRegistry(rootPath)
  })

  // 系统设置 IPC
  ipcMain.handle('settings:get', () => {
    const settings = readIDESettings()
    // 性能测试（tests/perf）用环境变量临时指定流程线渲染后端，不写进设置文件
    if (process.env.YCIDE_TABLE_RENDERER) settings.tableRendererId = process.env.YCIDE_TABLE_RENDERER
    return settings
  })

  ipcMain.handle('settings:save', (_event, partial: Partial<IDESettings>) => {
    const current = readIDESettings()
    const merged = resolveIDESettings({ ...current, ...partial })
    writeIDESettings(merged)
    if(current.mcpSessionEdits!==merged.mcpSessionEdits || current.mcpSessionCompile!==merged.mcpSessionCompile)revokeIdeMcpGrants()
    // 换了编译器路径：作废预热就绪态并对新编译器重新检测/预热
    if (merged.compilerZigPath !== current.compilerZigPath) {
      invalidateWarmup()
      void ensureCompilerWarm(findZigCompiler())
    } else if (merged.compilerId !== current.compilerId) {
      if (usesBuiltinZig()) void ensureCompilerWarm(findZigCompiler())
      const state = getEffectiveWarmupState()
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('compiler:warmupState', state))
    }
    return merged
  })

  // 背景图：只允许读取本会话用对话框选中的、或设置里已保存的图片，避免渲染进程借此读任意文件
  const pickedBackgroundImages = new Set<string>()
  ipcMain.handle('appearance:pickBackgroundImage', async (event): Promise<string | null> => {
    const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow()
    const options: Electron.OpenDialogOptions = {
      title: '选择背景图',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: Object.keys(BACKGROUND_IMAGE_MIME) }],
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    pickedBackgroundImages.add(result.filePaths[0])
    return result.filePaths[0]
  })
  ipcMain.handle('appearance:loadBackgroundImage', async (_event, filePath: unknown): Promise<string | null> => {
    if (typeof filePath !== 'string' || !filePath) return null
    if (!pickedBackgroundImages.has(filePath) && readIDESettings().backgroundImagePath !== filePath) return null
    const mime = BACKGROUND_IMAGE_MIME[extname(filePath).slice(1).toLowerCase()]
    if (!mime) return null
    try {
      const info = await statAsync(filePath)
      if (!info.isFile() || info.size > MAX_BACKGROUND_IMAGE_BYTES) return null
      const data = await readFileAsync(filePath)
      return `data:${mime};base64,${data.toString('base64')}`
    } catch {
      return null
    }
  })

  // 编译环境预热：状态查询 + 主动触发（渲染进程据此禁用运行/编译按钮并显示进度）
  ipcMain.handle('compiler:warmupState', (_event, projectDir?: string) => getEffectiveWarmupState(projectDir))
  ipcMain.handle('compiler:ensureWarm', () => (usesBuiltinZig() ? ensureCompilerWarm(findZigCompiler()) : getEffectiveWarmupState()))

  // AI 请求：模型来自插件贡献的 aiProviders（内置 DeepSeek / GLM 也是插件）+ 用户自定义模型；
  // API Key 按模型所属提供方取：内置提供方用原有设置字段，第三方提供方用 aiProviderApiKeys
  const resolveAIRequest = (modelId: string, event: Electron.IpcMainInvokeEvent): { apiKey: string; models: AIModelEndpoint[] } => {
    const hosted = communityModel(modelId)
    if (hosted) {
      return { apiKey: '', models: [communityEndpoint(hosted, communityAccess(event))] }
    }
    const settings = readIDESettings()
    const pluginModels = collectAIModels(getPluginService()?.getState().manifests ?? [])
    const models: AIModelEndpoint[] = [
      ...pluginModels.map(m => ({ id: m.id, endpoint: m.endpoint, modelName: m.model, envKey: m.envKey })),
      ...settings.aiCustomModels,
    ]
    const pluginModel = pluginModels.find(m => m.id === modelId)
    const apiKey = pluginModel
      ? (pluginModel.apiKey.kind === 'setting' ? settings[pluginModel.apiKey.setting] : settings.aiProviderApiKeys[pluginModel.apiKey.key] || '')
      : (settings.aiCustomModels.find(item => item.id === modelId)?.apiKey || '')
    return { apiKey, models }
  }

  registerOpenCode((id, event) => {
    const { apiKey, models } = resolveAIRequest(id, event)
    const entry = models.find(m => m.id === id)
    if (!entry) return
    if (entry.request) {
      if (!entry.session) throw new Error('请先在左侧「社区账号」登录，再使用社区额度。')
      return { endpoint: entry.endpoint, model: entry.modelName, key: '', request: entry.request, session: entry.session }
    }
    return { endpoint: entry.endpoint, model: entry.modelName, key: apiKey || (entry.envKey && process.env[entry.envKey]) || '' }
  }, () => !!getPluginService()?.getState().manifests.some(m => m.id === 'ycide.agent-opencode' && m.builtin))

  ipcMain.handle('ai:chat', (event, request: AIChatRequest) => {
    const { apiKey, models } = resolveAIRequest(request.model, event)
    return runAIChat(request, apiKey, models)
  })

  ipcMain.handle('ai:chatWithTools', (event, request: AIChatWithToolsRequest) => {
    const { apiKey, models } = resolveAIRequest(request.model, event)
    return runAIChatWithTools(request, apiKey, models)
  })

  ipcMain.handle('ai:chatStream', (event, request: AIChatRequest, requestId: string) => {
    const { apiKey, models } = resolveAIRequest(request.model, event)

    const sender = event.sender
    return runAIChatStream(
      request,
      (delta) => {
        sender.send('ai:chatStream:chunk', { requestId, delta, done: false })
      },
      apiKey,
      models,
    ).then((result) => {
      sender.send('ai:chatStream:chunk', { requestId, delta: '', done: true, error: result.ok ? '' : (result.error || '') })
      return result
    })
  })

  ipcMain.handle('ai:proposeEdit', (event, request: AIEditRequest) => {
    const { apiKey, models } = resolveAIRequest(request.model, event)
    return runAIEdit(request, apiKey, models)
  })

  ipcMain.handle('ai:proposeEditStream', (event, request: AIEditRequest, requestId: string) => {
    const { apiKey, models } = resolveAIRequest(request.model, event)

    const sender = event.sender
    return runAIEditStream(
      request,
      (delta) => {
        sender.send('ai:proposeEditStream:chunk', { requestId, delta, type: 'content', done: false })
      },
      apiKey,
      models,
      (delta) => {
        sender.send('ai:proposeEditStream:chunk', { requestId, delta, type: 'reasoning', done: false })
      },
    ).then((result) => {
      sender.send('ai:proposeEditStream:chunk', { requestId, delta: '', type: 'content', done: true, error: result.ok ? '' : (result.error || '') })
      return result
    })
  })

  // 主题 IPC
  // 每个主题的来源：builtin（内置）/ plugin（插件提供）/ custom（用户自定义）；前两者只读
  ipcMain.handle('theme:getSources', (): Record<ThemeId, ThemeSource> =>
    Object.fromEntries(listThemeIds().map(id => [id, getThemeSource(id)])))

  ipcMain.handle('theme:getList', () => {
    return listThemeIds()
  })

  ipcMain.handle('theme:load', (_event, name: string) => {
    return loadThemeDefinition(name)
  })

  ipcMain.handle('theme:getCurrent', () => {
    const resolved = resolveThemeConfig()
    const config = readThemeConfigForWrite()
    return {
      ...resolved,
      config,
    }
  })

  ipcMain.handle('theme:saveCurrent', (_event, name: ThemeId, themePayload?: ThemeTokenPayload) => {
    const availableThemeIds = listThemeIds()
    const targetThemeId = availableThemeIds.includes(name) && !!loadThemeDefinition(name) ? name : BUILTIN_DARK_THEME_ID
    const config = readThemeConfigForWrite()
    config.currentThemeId = targetThemeId
    config.themePayloads[targetThemeId] = normalizeThemePayload(targetThemeId, themePayload || config.themePayloads[targetThemeId])
    config.version = THEME_CONFIG_VERSION
    if (targetThemeId !== name) {
      config.lastError = buildError('repair_required', `无法应用主题“${name}”，已回退到默认深色。`)
      config.retainedInvalidTheme = {
        themeId: name,
        reason: 'theme_not_found_or_invalid',
        detectedAt: new Date().toISOString(),
      }
    } else {
      config.lastError = null
      if (config.retainedInvalidTheme?.themeId === targetThemeId) {
        config.retainedInvalidTheme = null
      }
    }
    writeThemeConfig(config)
    if (isBuiltinThemeId(targetThemeId)) {
      rememberPreviousBuiltInTheme(targetThemeId)
    }
    syncThemeMenuState(config.currentThemeId)
    return config
  })

  ipcMain.handle('theme:setCurrent', (_event, name: ThemeId) => {
    const availableThemeIds = listThemeIds()
    const targetThemeId = availableThemeIds.includes(name) && !!loadThemeDefinition(name) ? name : BUILTIN_DARK_THEME_ID
    const config = readThemeConfigForWrite()
    const existingPayload = config.themePayloads[targetThemeId]
    config.currentThemeId = targetThemeId
    config.themePayloads[targetThemeId] = normalizeThemePayload(targetThemeId, existingPayload)
    config.version = THEME_CONFIG_VERSION
    if (targetThemeId !== name) {
      config.lastError = buildError('repair_required', `无法应用主题“${name}”，已回退到默认深色。`)
      config.retainedInvalidTheme = {
        themeId: name,
        reason: 'theme_not_found_or_invalid',
        detectedAt: new Date().toISOString(),
      }
    } else {
      config.lastError = null
      if (config.retainedInvalidTheme?.themeId === targetThemeId) {
        config.retainedInvalidTheme = null
      }
    }
    writeThemeConfig(config)
    if (isBuiltinThemeId(targetThemeId)) {
      rememberPreviousBuiltInTheme(targetThemeId)
    }
    syncThemeMenuState(config.currentThemeId)
    return config
  })

  ipcMain.handle('theme:saveAsCustom', (_event, request: SaveAsCustomThemeRequest): SaveAsCustomThemeResult => {
    const validation = validateCustomThemeName(request?.name || '')
    if (!validation.valid) {
      return {
        success: false,
        code: 'invalid_name',
        message: validation.message || '主题名称无效。',
        validation,
      }
    }

    const themeId = validation.normalizedName
    const existingThemeIds = listThemeIds()
    if (hasThemeIdConflict(themeId, existingThemeIds)) {
      return {
        success: false,
        code: 'duplicate_name',
        message: `主题名称“${themeId}”已存在，请更换名称。`,
      }
    }

    const sourceThemeId = request?.sourceThemeId || readThemeConfigForWrite().currentThemeId
    const sourceTheme = loadThemeDefinition(sourceThemeId)
    if (!sourceTheme?.colors) {
      return {
        success: false,
        code: 'source_theme_missing',
        message: `无法保存：基线主题“${sourceThemeId}”不存在或损坏。`,
      }
    }

    try {
      const sourceDefaults = { ...sourceTheme.colors, ...(request?.themePayload?.tokenValues || {}) }
      const normalizedPayload = resolveThemeTokenPayload(request?.themePayload, sourceDefaults)
      const activeFlowLineMain = normalizedPayload.flowLine.mode === 'multi'
        ? normalizedPayload.flowLine.multi.mainColor
        : normalizedPayload.flowLine.single.mainColor
      const customTheme: ThemeDefinition = {
        name: themeId,
        colors: {
          ...sourceTheme.colors,
          ...normalizedPayload.tokenValues,
          '--flow-line-main': activeFlowLineMain,
        },
      }
      saveThemeDefinition(themeId, customTheme)

      const config = readThemeConfigForWrite()
      if (request.activate !== false) config.currentThemeId = themeId
      config.themePayloads[themeId] = normalizeThemePayload(themeId, normalizedPayload)
      config.version = THEME_CONFIG_VERSION
      config.lastError = null
      if (config.retainedInvalidTheme?.themeId === themeId) {
        config.retainedInvalidTheme = null
      }
      writeThemeConfig(config)
      syncThemeMenuState(config.currentThemeId)

      return {
        success: true,
        themeId,
        themePayload: config.themePayloads[themeId],
        config,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        code: 'save_failed',
        message: `保存主题失败：${message}`,
      }
    }
  })

  ipcMain.handle('theme:createFromCurrent', (_event, request: { name: string; themePayload?: ThemeTokenPayload }): ThemeCreateFromCurrentResult => {
    const validation = validateCustomThemeName(request?.name || '')
    if (!validation.valid) {
      return {
        success: false,
        code: 'invalid_name',
        message: validation.message || '主题名称无效。',
      }
    }

    const themeId = validation.normalizedName
    const existingThemeIds = listThemeIds()
    if (hasThemeIdConflict(themeId, existingThemeIds)) {
      return {
        success: false,
        code: 'duplicate_name',
        message: `主题名称“${themeId}”已存在，请更换名称。`,
      }
    }

    const config = readThemeConfigForWrite()
    const sourceThemeId = config.currentThemeId
    const sourceTheme = loadThemeDefinition(sourceThemeId)
    if (!sourceTheme?.colors) {
      return {
        success: false,
        code: 'source_theme_missing',
        message: `无法创建：基线主题“${sourceThemeId}”不存在或损坏。`,
      }
    }

    try {
      const sourceDefaults = { ...sourceTheme.colors, ...(request?.themePayload?.tokenValues || {}) }
      const normalizedPayload = resolveThemeTokenPayload(request?.themePayload, sourceDefaults)
      const activeFlowLineMain = normalizedPayload.flowLine.mode === 'multi'
        ? normalizedPayload.flowLine.multi.mainColor
        : normalizedPayload.flowLine.single.mainColor
      const customTheme: ThemeDefinition = {
        name: themeId,
        colors: {
          ...sourceTheme.colors,
          ...normalizedPayload.tokenValues,
          '--flow-line-main': activeFlowLineMain,
        },
      }
      saveThemeDefinition(themeId, customTheme)

      config.currentThemeId = themeId
      config.themePayloads[themeId] = normalizeThemePayload(themeId, normalizedPayload)
      config.lastError = null
      if (config.retainedInvalidTheme?.themeId === themeId) {
        config.retainedInvalidTheme = null
      }
      writeThemeConfig(config)
      return {
        success: true,
        themeId,
        sourceThemeId,
        ...buildThemeLifecycleState(config),
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        code: 'save_failed',
        message: `创建主题失败：${message}`,
      }
    }
  })

  ipcMain.handle('theme:rename', (_event, request: { themeId: ThemeId; newName: string }): ThemeRenameResult => {
    const themeId = request?.themeId || ''
    if (isReadonlyThemeId(themeId)) {
      return {
        success: false,
        code: 'builtin_readonly',
        message: '内置主题和插件提供的主题不可重命名。',
      }
    }
    const sourceTheme = loadThemeDefinition(themeId)
    if (!sourceTheme) {
      return {
        success: false,
        code: 'theme_not_found',
        message: `主题“${themeId}”不存在。`,
      }
    }

    const validation = validateCustomThemeName(request?.newName || '')
    if (!validation.valid) {
      return {
        success: false,
        code: 'invalid_name',
        message: validation.message || '主题名称无效。',
      }
    }
    const targetThemeId = validation.normalizedName
    const existingThemeIds = listThemeIds().filter(item => item !== themeId)
    if (hasThemeIdConflict(targetThemeId, existingThemeIds)) {
      return {
        success: false,
        code: 'duplicate_name',
        message: `主题名称“${targetThemeId}”已存在，请更换名称。`,
      }
    }

    try {
      renameSync(join(getThemesDirPath(), `${themeId}.json`), join(getThemesDirPath(), `${targetThemeId}.json`))
      saveThemeDefinition(targetThemeId, {
        ...sourceTheme,
        name: targetThemeId,
      })

      const config = readThemeConfigForWrite()
      const sourcePayload = config.themePayloads[themeId]
      delete config.themePayloads[themeId]
      config.themePayloads[targetThemeId] = normalizeThemePayload(targetThemeId, sourcePayload)
      if (config.currentThemeId === themeId) {
        config.currentThemeId = targetThemeId
      }
      config.lastError = null
      writeThemeConfig(config)
      return {
        success: true,
        oldThemeId: themeId,
        newThemeId: targetThemeId,
        ...buildThemeLifecycleState(config),
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        code: 'rename_failed',
        message: `重命名主题失败：${message}`,
      }
    }
  })

  ipcMain.handle('theme:delete', (_event, request: { themeId: ThemeId; confirmThemeName: string }): ThemeDeleteResult => {
    const themeId = request?.themeId || ''
    if (isReadonlyThemeId(themeId)) {
      return {
        success: false,
        code: 'builtin_readonly',
        message: '内置主题和插件提供的主题不可删除。',
      }
    }

    const confirmThemeName = (request?.confirmThemeName || '').trim()
    if (confirmThemeName !== themeId) {
      return {
        success: false,
        code: 'confirm_name_mismatch',
        message: '确认名称不匹配，删除已取消。',
      }
    }

    if (!loadThemeDefinition(themeId)) {
      return {
        success: false,
        code: 'theme_not_found',
        message: `主题“${themeId}”不存在。`,
      }
    }

    try {
      unlinkSync(join(getThemesDirPath(), `${themeId}.json`))

      const config = readThemeConfigForWrite()
      delete config.themePayloads[themeId]

      let notice: string | null = null
      if (config.currentThemeId === themeId) {
        const fallbackThemeId = resolvePreviousBuiltInThemeId(previousBuiltInThemeId)
        config.currentThemeId = fallbackThemeId
        config.themePayloads[fallbackThemeId] = normalizeThemePayload(fallbackThemeId, config.themePayloads[fallbackThemeId])
        rememberPreviousBuiltInTheme(fallbackThemeId)
        const fallbackNotice = `已删除主题“${themeId}”，并回退到删除前记录的 previous built-in 主题“${fallbackThemeId}”。`
        notice = fallbackNotice
      }

      config.lastError = null
      writeThemeConfig(config)
      return {
        success: true,
        deletedThemeId: themeId,
        notice,
        ...buildThemeLifecycleState(config),
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        code: 'delete_failed',
        message: `删除主题失败：${message}`,
      }
    }
  })

  ipcMain.handle('theme:export', async (_event, request: { themeId: ThemeId }): Promise<ThemeExportResult> => {
    const themeId = request?.themeId || ''
    const theme = loadThemeDefinition(themeId)
    if (!theme) {
      return {
        success: false,
        code: 'theme_not_found',
        message: `主题“${themeId}”不存在。`,
      }
    }
    // built-in 主题也允许导出
    const fileName = `${themeId}.ycide-theme.json`
    const targetWindow = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
    const saveResult = await dialog.showSaveDialog(targetWindow || undefined, {
      title: '导出主题',
      defaultPath: fileName,
      filters: [{ name: 'ycIDE Theme', extensions: ['json'] }],
    })
    if (saveResult.canceled || !saveResult.filePath) {
      return { success: false, canceled: true }
    }

    try {
      const config = readThemeConfigForWrite()
      const payload: ThemePortabilityExportDto = {
        schemaVersion: THEME_PORTABILITY_SCHEMA_VERSION,
        theme: portableTheme(theme, config.themePayloads[themeId], isReadonlyThemeId(themeId)),
      }
      writeFileSync(saveResult.filePath, JSON.stringify(payload, null, 2), 'utf-8')
      return {
        success: true,
        filePath: saveResult.filePath,
        fileName,
        themeId,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        code: 'export_failed',
        message: `导出主题失败：${message}`,
      }
    }
  })

  ipcMain.handle('theme:import', async (_event, request?: { filePath?: string; fileContent?: string }): Promise<ThemeImportPrepareResult> => {
    let sourceFilePath: string | null = null
    let rawContent = request?.fileContent

    if (typeof rawContent !== 'string') {
      sourceFilePath = (request?.filePath || '').trim() || null
      if (!sourceFilePath) {
        const targetWindow = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
        const openResult = await dialog.showOpenDialog(targetWindow || undefined, {
          title: '导入主题',
          filters: [{ name: 'ycIDE Theme', extensions: ['json'] }],
          properties: ['openFile'],
        })
        if (openResult.canceled || !openResult.filePaths[0]) {
          return { status: 'canceled' }
        }
        sourceFilePath = openResult.filePaths[0]
      }
      try {
        rawContent = readFileSync(sourceFilePath, 'utf-8')
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          status: 'invalid',
          diagnostics: [{
            path: '$',
            code: 'invalid_value',
            message: `读取导入文件失败：${message}`,
          }],
          sourceFilePath,
        }
      }
    }

    let parsedPayload: unknown
    try {
      parsedPayload = JSON.parse(rawContent)
    } catch {
      return {
        status: 'invalid',
        diagnostics: [{
          path: '$',
          code: 'invalid_value',
          message: '导入文件不是有效 JSON。',
        }],
        sourceFilePath,
      }
    }

    const validation = validateThemePortabilityImportPayload(parsedPayload)
    if (!validation.success) {
      return {
        status: 'invalid',
        diagnostics: validation.diagnostics,
        sourceFilePath,
      }
    }

    const importedTheme: ThemeDefinition = {
      ...validation.value.theme,
      name: validation.value.theme.name.trim(),
      colors: { ...validation.value.theme.colors },
    }
    const existingThemeId = findThemeIdCaseInsensitive(importedTheme.name, listThemeIds())
    if (existingThemeId) {
      const allowedDecisions: ('rename-import' | 'overwrite')[] = isReadonlyThemeId(existingThemeId)
        ? ['rename-import']
        : ['rename-import', 'overwrite']
      return {
        status: 'conflict',
        importedTheme,
        existingThemeId,
        allowedDecisions,
        sourceFilePath,
      }
    }

    return {
      status: 'ready',
      importedTheme,
      targetThemeId: importedTheme.name,
      sourceFilePath,
    }
  })

  ipcMain.handle('theme:importCommit', (_event, request: { importedTheme: ThemeDefinition; decision?: ThemeImportConflictDecision }): ThemeImportCommitResult => {
    const payloadValidation = validateThemePortabilityImportPayload({
      schemaVersion: THEME_PORTABILITY_SCHEMA_VERSION,
      theme: request?.importedTheme,
    })
    if (!payloadValidation.success) {
      return {
        success: false,
        code: 'invalid_payload',
        message: '导入主题无效，无法提交。',
        diagnostics: payloadValidation.diagnostics,
      }
    }

    const importedTheme = payloadValidation.value.theme
    const existingThemeIds = listThemeIds()
    const existingThemeId = findThemeIdCaseInsensitive(importedTheme.name, existingThemeIds)
    let targetThemeId = importedTheme.name
    let overwritten = false

    if (existingThemeId) {
      if (!request?.decision) {
        return {
          success: false,
          code: 'conflict_decision_required',
          message: '检测到同名主题，请先选择 rename-import 或 overwrite（overwrite 需 overwriteConfirmed=true）。',
        }
      }

      const decisionValidation = validateThemeImportConflictDecision(request.decision)
      if (!decisionValidation.success) {
        return {
          success: false,
          code: 'invalid_conflict_decision',
          message: '冲突决策无效，overwrite 必须携带 overwriteConfirmed=true。',
          diagnostics: decisionValidation.diagnostics,
        }
      }

      if (decisionValidation.value.decision === 'rename-import') {
        const renamedValidation = validateCustomThemeName(decisionValidation.value.newThemeName)
        if (!renamedValidation.valid) {
          return {
            success: false,
            code: 'duplicate_name',
            message: renamedValidation.message || '导入名称无效。',
          }
        }
        targetThemeId = renamedValidation.normalizedName
        if (findThemeIdCaseInsensitive(targetThemeId, existingThemeIds)) {
          return {
            success: false,
            code: 'duplicate_name',
            message: `主题名称“${targetThemeId}”已存在，请更换名称。`,
          }
        }
      } else {
        const overwriteTarget = findThemeIdCaseInsensitive(decisionValidation.value.overwriteThemeId, existingThemeIds)
        if (!overwriteTarget) {
          return {
            success: false,
            code: 'theme_not_found',
            message: `覆盖目标“${decisionValidation.value.overwriteThemeId}”不存在。`,
          }
        }
        if (isReadonlyThemeId(overwriteTarget)) {
          return {
            success: false,
            code: 'builtin_readonly',
            message: '内置主题和插件提供的主题不可覆盖。',
          }
        }
        targetThemeId = overwriteTarget
        overwritten = true
      }
    }

    const targetTheme: ThemeDefinition = {
      ...importedTheme,
      name: targetThemeId,
      colors: { ...importedTheme.colors },
    }
    const rollbackTheme = loadThemeDefinition(targetThemeId)
    const rollbackConfig = readThemeConfigForWrite()

    try {
      saveThemeDefinition(targetThemeId, targetTheme)

      const config = readThemeConfigForWrite()
      config.themePayloads[targetThemeId] = normalizeThemePayload(
        targetThemeId,
        resolveThemeTokenPayload(targetTheme, targetTheme.colors)
      )
      config.lastError = null
      if (config.retainedInvalidTheme?.themeId === targetThemeId) {
        config.retainedInvalidTheme = null
      }
      writeThemeConfig(config)

      return {
        success: true,
        importedThemeId: targetThemeId,
        overwritten,
        ...buildThemeLifecycleState(config),
      }
    } catch (error) {
      try {
        if (rollbackTheme) {
          saveThemeDefinition(targetThemeId, rollbackTheme)
        } else {
          const targetPath = join(getThemesDirPath(), `${targetThemeId}.json`)
          if (existsSync(targetPath)) {
            unlinkSync(targetPath)
          }
        }
        writeThemeConfig(rollbackConfig)
      } catch {
        // rollback best-effort
      }
      const message = error instanceof Error ? error.message : String(error)
      return {
        success: false,
        code: 'commit_failed',
        message: `导入提交失败，已回滚：${message}`,
      }
    }
  })

  // 编译器 IPC
  ipcMain.handle('compiler:compile', async (_event, projectDir: string, editorFilesObj?: Record<string, string>, arch?: string, target?: import('../shared/buildTargets').BuildTarget, mcpId?:string) => {
    // 编译器由插件提供（内置 Zig 编译器走工作线程，避免阻塞主进程导致 IDE「停止响应」）。
    // 普通编译 = 发布编译：debug=false → 关掉断点/逐行调试输出（YC_DEBUG_BUILD=0），
    // 并让编译走用户在设置里选的优化级别（运行 F5 才强制 O0 保证响应速度）。
    const compile = () => compilerService.compile(
      { projectDir, debug: false, arch, mode: 'compile', editorFiles: editorFilesObj, target },
      readProjectValue(projectDir, 'Platform') || runtimePlatform,
    )
    const result=mcpId ? await mcpCompilerContext.run(mcpBuildTask(mcpId,projectDir),compile) : await compile()
    if (result.error) broadcastCompilerOutput({ type: 'error', text: result.error })
    // 编译成功后在资源管理器里打开输出目录并选中产物，方便用户直接取用 exe
    if (!verifyDistribution && !mcpId && result.success && result.outputFile) {
      try { shell.showItemInFolder(result.outputFile) } catch { /* 打开资源管理器失败无害，不影响编译结果 */ }
    }
    return result
  })

  // 关于窗口：版本信息 + 打开外部链接
  ipcMain.handle('about:getInfo', async () => buildAboutInfo())
  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    // 安全：只放行 http/https，杜绝被诱导打开 file:// 或自定义协议
    if (!isSafeExternalUrl(url)) return false
    try { await shell.openExternal(url); return true } catch { return false }
  })

  ipcMain.handle('compiler:run', async (_event, projectDir: string, editorFilesObj?: Record<string, string>, arch?: string, debugOptions?: { breakpoints?: Record<string, number[]>; previewWindow?: string }) => {
    if (shouldRunAsAndroid(projectDir)) {
      const settings = readIDESettings()
      const editorFiles = editorFilesObj ? new Map(Object.entries(editorFilesObj)) : undefined
      return buildAndRunAndroidProject(projectDir, settings, editorFiles)
    }
    // 内置 Zig 编译器：编译在工作线程完成（不卡界面）；运行 exe 仍在主进程（本就用子进程，不阻塞，且涉及调试交互）。
    const result = await compilerService.compileAndRun(
      { projectDir, debug: true, arch, mode: 'run', breakpoints: debugOptions?.breakpoints || {}, previewWindow: debugOptions?.previewWindow, editorFiles: editorFilesObj },
      runtimePlatform,
    )
    if (result.error) broadcastCompilerOutput({ type: 'error', text: result.error })
    return result
  })

  ipcMain.handle('compiler:stop', () => compilerService.stop())

  ipcMain.handle('compiler:isRunning', () => compilerService.isRunning())

  // 渲染进程诊断日志
  ipcMain.handle('debug:logRendererError', (_event, payload: { source?: string; message: string; stack?: string; extra?: unknown }) => {
    try {
      appendRendererErrorLog(payload)
      console.error('[renderer-error]', payload)
      return { success: true }
    } catch (error) {
      console.error('[renderer-error] failed to persist log', error)
      return { success: false }
    }
  })

  ipcMain.handle('debug:getRendererErrorLogPath', () => {
    return getRendererErrorLogPath()
  })

  ipcMain.handle('debug:logRendererEvent', (_event, payload: { source?: string; message: string; extra?: unknown }) => {
    try {
      appendRendererDebugLog(payload)
      return { success: true }
    } catch (error) {
      console.error('[renderer-debug] failed to persist log', error)
      return { success: false }
    }
  })

  ipcMain.handle('debug:getRendererDebugLogPath', () => {
    return getRendererDebugLogPath()
  })

  ipcMain.handle('debug:readMember', (_, frame, slot, index) => readDebugMember(frame, slot, index))
  ipcMain.handle('debug:inspect', (_, request) => inspectDebugExecutable(request))
  ipcMain.handle('debug:pause', () => pauseDebugExecutable())
  ipcMain.handle('debug:continue', (_, command = 'continue') => debugCommands.includes(command) && compilerService.continueDebug(command))

  // 核心支持库也是可卸载的插件（设计稿 §6.6）：校验失败不再退出，停用核心库并以空壳模式运行
  if (!coreLibraryDisabledByPlugin()) {
    const coreLibraryValidation = libraryManager.validateCoreLibraryIntegrity()
    if (!coreLibraryValidation.ok) {
      coreLibraryTampered = true
      syncLibraryPlugins()
      dialog.showErrorBox(
        '核心支持库校验失败',
        `${coreLibraryValidation.errors.join('\n')}\n\n已停用核心支持库，IDE 将以空壳模式运行：可以编辑代码，但没有核心命令和基础窗口组件，也无法编译。重新安装 ycIDE 可恢复。`,
      )
    }
  }

  // 启动时自动扫描并加载上次已加载的支持库
  libraryManager.scanAndAutoLoad()
  const libraryErrors = libraryManager.getLoadErrors()
  if (libraryErrors.length) dialog.showErrorBox('支持库加载失败', libraryErrors.join('\n'))

  workbenchReady = true
  createWindow()

  // 启动即在后台检查/预热编译环境：热则 1 秒内就绪，冷则边预热边由状态栏提示、
  // 期间运行/编译按钮禁用（详见 compilerWarmup.ts）。不阻塞窗口创建。
  setTimeout(() => { if (usesBuiltinZig()) void ensureCompilerWarm(findZigCompiler()) }, 1200)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  stopTerminalProcess()
})
