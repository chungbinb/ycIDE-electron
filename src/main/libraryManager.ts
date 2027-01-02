/**
 * 支持库管理器（ycmd 版）
 * 扫描 lib 目录中的 *.ycmd.json 清单，并补充窗口单元元数据。
 */
import { decodeLibrary, maxSize } from '../../sdk/native/yclib.mjs'
import { isBundledId, readSdkPackage, validateSdkPackage, type SdkReference } from './nativeSdk'
import { getRuntimeEnv } from './runtimeEnv'
import { normalizeLibraryId as normalizeControlLibraryId, parseEuiControlType, type EuiControlType } from '../shared/plugin/windowControls'
import { createHash, randomUUID } from 'crypto'
import AdmZip from 'adm-zip'
import { dirname, join, resolve, sep } from 'path'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { getYcmdCommands, scanYcmdRegistry, invalidateYcmdRegistryCache, manifestSupportsTargetPlatform, type YcmdResolvedCommand, type YcmdTargetPlatform } from './ycmd-registry'
import { languageOfImplementation } from './compilers/compilerService'
import {
  STORE_PLATFORM_ORDER,
  type InstalledLibraryState,
  type LibraryInstallResult,
  type LibraryInstallSource,
  type LibraryInstallStateFile,
  type LibraryPackageEntry,
  type LibraryRemoteIndex,
  type LibraryRemoteIndexResult,
  type LibraryRemoveResult,
  type Platform,
  type StoreLibraryCard,
  type StorePackageKind,
} from '../shared/library-store'
import coreLibraryHashes from './coreLibraryHashes.json'
import { createRequire } from 'node:module'
import { OFFICIAL_STORE_INDEX_KEYS, verifyEd25519 } from './security/signature'
import { assertSafeZipEntry, MAX_ZIP_ENTRIES, MAX_ZIP_TOTAL_BYTES } from './security/safeZip'

export interface LibraryParam {
  name: string
  type: string
  description: string
  optional: boolean
  isVariable: boolean
  isArray: boolean
  repeatable?: boolean
}

export interface LibraryCommand {
  interfaceOnly?: boolean
  aliases?: string[]
  name: string
  englishName: string
  description: string
  returnType: string
  category: string
  supportedPlatforms?: string[]
  params: LibraryParam[]
  isHidden: boolean
  isMember: boolean
  ownerTypeName: string
  commandIndex: number
  nativeSymbol?: string
  libraryName: string
  libraryFileName: string
  source: 'ycmd' | 'core'
  manifestPath: string
}

export interface LibraryDataType {
  name: string
  englishName: string
  description: string
  isWindowUnit: boolean
  isEnum?: boolean
  nativeType?: string
  members?: Array<{ name: string; type: string; description: string; value?: string }>
}

export interface LibraryConstant {
  name: string
  englishName: string
  description: string
  type: 'null' | 'number' | 'bool' | 'text'
  value: string
}

export interface LibraryWindowUnitProperty {
  name: string
  /** WCM_SETPROP 使用的原始索引，不受公共属性合并影响。 */
  messageIndex?: number
  englishName: string
  description: string
  type: number
  typeName: string
  isReadOnly: boolean
  pickOptions: string[]
  defaultValue?: string | number | boolean
}

export interface LibraryWindowUnitEventArg {
  name: string
  description: string
  dataType: string
  isByRef: boolean
}

export interface LibraryWindowUnitEvent {
  name: string
  description: string
  /** 事件处理子程序的返回类型（如「逻辑型」，空=无返回值）；驱动生成 .子程序 存根的返回类型字段 */
  returnType: string
  args: LibraryWindowUnitEventArg[]
}

export interface LibraryWindowUnit {
  /** 通过名称和直接回调使用，不创建 Win32 窗口。 */
  nonVisual?: boolean
  runtimeType?: EuiControlType
  controlAdapters?: WindowControlAdapter[]
  supportedTargets?: string[]
  targetSupported?: boolean
  targetSupportReason?: string
  previewTheme?: WindowUiPreviewTheme
  uiProviders?: string[]
  previewType?: string
  topLevel?: boolean
  name: string
  englishName: string
  description: string
  className: string
  style: string
  iconFileName?: string
  properties: LibraryWindowUnitProperty[]
  events: LibraryWindowUnitEvent[]
  libraryName: string
  /** 是否来自核心支持库（krnln）；工具箱第一层「核心组件 / 第三方组件」的判定依据 */
  isCore: boolean
  /** 组件箱分类·第二层「型」（系统原生控件 / GDI控件 / WebView2控件 / 功能组件…），设计器工具箱分组显示 */
  toolboxCategory: string
}

/** 工具箱第二层「型」缺省值：有窗口类名的可视控件默认归系统原生控件 */
export const DEFAULT_TOOLBOX_CATEGORY = '系统原生控件'
/** GDI 自绘控件分类 */
const TOOLBOX_CATEGORY_GDI = 'GDI控件'
/** 非可视功能组件分类（无窗口类名，如时钟 / 通用对话框 / 菜单 / 字体等） */
const TOOLBOX_CATEGORY_FUNCTIONAL = '功能组件'
/** 核心库中按 GDI 自绘的组件（英文名）——画板 DrawPanel、外形框 ShapeBox */
const CORE_GDI_UNIT_ENGLISH_NAMES = new Set(['DrawPanel', 'ShapeBox'])
/** 旧分类值 → 新「型」名的归一化映射（兼容早期 manifest 声明） */
const TOOLBOX_CATEGORY_ALIASES: Record<string, string> = {
  '通用Win32': '系统原生控件',
  'Win32控件': '系统原生控件',
  'WebView2': 'WebView2控件',
}

/** 归一化工具箱「型」名：去空白 + 旧值别名映射；空串表示未声明 */
function normalizeToolboxCategory(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  return TOOLBOX_CATEGORY_ALIASES[text] || text
}

/**
 * 定稿窗口组件的工具箱「型」（第二层分类）。
 * 优先级：单元显式声明 > 无窗口类名判「功能组件」 > 核心库 GDI 名单判「GDI控件」 > 缺省「系统原生控件」。
 * 第三方支持库通过在 windowUnits[].toolboxCategory 显式声明自己的型（如「WebView2控件」）即可自动归入对应子分类。
 */
function resolveToolboxCategory(params: {
  explicit: unknown
  className: string
  englishName: string
  isCore: boolean
}): string {
  const explicit = normalizeToolboxCategory(params.explicit)
  if (explicit) return explicit
  if (!params.className.trim()) return TOOLBOX_CATEGORY_FUNCTIONAL
  if (params.isCore && CORE_GDI_UNIT_ENGLISH_NAMES.has(params.englishName)) return TOOLBOX_CATEGORY_GDI
  return DEFAULT_TOOLBOX_CATEGORY
}

export interface LibraryInfo {
  /** 查看器专用，按架构记录通过验收的库样例构建方式。 */
  verifiedSamples?: { x86: string[]; x64: string[] }
  name: string
  guid: string
  version: string
  description: string
  author: string
  zipCode: string
  address: string
  phone: string
  qq: string
  email: string
  homePage: string
  otherInfo: string
  fileName: string
  commands: LibraryCommand[]
  dataTypes: LibraryDataType[]
  constants: LibraryConstant[]
  windowUnits: LibraryWindowUnit[]
}

export interface LibraryItem {
  loadError?: string
  sdkFingerprint?: string
  name: string
  interfaceOnly?: boolean
  filePath: string
  loaded: boolean
  isCore: boolean
  source?: LibraryInstallSource
  libName?: string
  version?: string
  cmdCount?: number
  dtCount?: number
}

/** 支持库声明的控件特征（control-traits.json，合并所有已安装、未停用的支持库） */
export interface ControlTraits {
  /** 特征 → 组件名集合 */
  traits: Record<string, Set<string>>
  /** 特征 → 组件名列表（保持声明顺序） */
  traitNames: Record<string, string[]>
  win32ClassNames: Record<string, string>
  win32Styles: Record<string, string>
}

export interface LoadResult {
  success: boolean
  info: LibraryInfo | null
  error?: string
}

interface LibraryMetadataFile {
  guid?: string
  description?: string
  author?: string
  qq?: string
  email?: string
  homePage?: string
  otherInfo?: string
  dataTypes?: unknown
  constants?: unknown
  commonMouseEvents?: unknown
  windowUnits?: unknown
  controlBindings?: unknown
  eventBindings?: unknown
}

interface LibraryProtocolControlBinding {
  unit: string
  unitEnglishName: string
  className: string
  style: string
  toolboxCategory: string
}

interface LibraryProtocolEventBinding {
  unit: string
  event: string
}

interface LibraryUnitIconIndexItem {
  eName: string
  cName: string
  iCons: string
}

interface ParsedLibraryMetadata {
  guid: string
  description: string
  author: string
  qq: string
  email: string
  homePage: string
  otherInfo: string
  dataTypes: LibraryDataType[]
  constants: LibraryConstant[]
  windowUnits: LibraryWindowUnit[]
}

/** 支持库代码生成函数：编译器按名称调用（组件属性、窗口属性、事件名映射、方法翻译等） */
export type ControlCodegenFunction = (...args: unknown[]) => unknown

// 加载支持库代码生成脚本（.cjs）；用 createRequire，打包后与开发时都按绝对路径加载
const nodeRequire = createRequire(__filename)

const CORE_LIBRARY_NAME = '系统核心支持库'
const CORE_LIBRARY_FILE_NAME = 'krnln'
const CORE_LIBRARY_GUID = 'D09F2340818511D396F6AE4C17150413'

// 核心支持库完整性哈希：由 scripts/update-core-hashes.mjs 生成（换行统一为 LF 后计算），
// 过期时 tests/unit/coreLibraryHashes.spec.ts 会失败
const CORE_LIBRARY_EXPECTED_SHA256: Record<string, string> = coreLibraryHashes

const DEFAULT_PROTOCOL_UNIT_PROPERTIES: LibraryWindowUnitProperty[] = [
  { name: '标题', englishName: 'text', description: '控件显示文本。', type: 0, typeName: '文本型', isReadOnly: false, pickOptions: [] },
  { name: '左边', englishName: 'left', description: '控件左边位置。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '顶边', englishName: 'top', description: '控件顶边位置。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '宽度', englishName: 'width', description: '控件宽度。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '高度', englishName: 'height', description: '控件高度。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '标记', englishName: 'tag', description: '控件标记文本。', type: 0, typeName: '文本型', isReadOnly: false, pickOptions: [] },
  { name: '可视', englishName: 'visible', description: '是否可见。', type: 0, typeName: '逻辑型', isReadOnly: false, pickOptions: [] },
  { name: '禁止', englishName: 'disable', description: '是否禁用。', type: 0, typeName: '逻辑型', isReadOnly: false, pickOptions: [] },
  { name: '鼠标指针', englishName: 'MousePointer', description: '鼠标指针类型。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
]

const FIXED_COMMON_UNIT_PROPERTIES: LibraryWindowUnitProperty[] = [
  { name: '标题', englishName: 'text', description: '控件显示文本。', type: 0, typeName: '文本型', isReadOnly: false, pickOptions: [] },
  { name: '左边', englishName: 'left', description: '控件左边位置。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '顶边', englishName: 'top', description: '控件顶边位置。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '宽度', englishName: 'width', description: '控件宽度。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '高度', englishName: 'height', description: '控件高度。', type: 0, typeName: '整数型', isReadOnly: false, pickOptions: [] },
  { name: '标记', englishName: 'tag', description: '控件标记文本。', type: 0, typeName: '文本型', isReadOnly: false, pickOptions: [] },
  { name: '可视', englishName: 'visible', description: '是否可见。', type: 0, typeName: '逻辑型', isReadOnly: false, pickOptions: [] },
  { name: '禁止', englishName: 'disable', description: '是否禁用。', type: 0, typeName: '逻辑型', isReadOnly: false, pickOptions: [] },
  {
    name: '鼠标指针',
    englishName: 'MousePointer',
    description: '鼠标指针类型。',
    type: 0,
    typeName: '选择整数',
    isReadOnly: false,
    pickOptions: [
      '0.默认型',
      '1.标准箭头型',
      '2.十字型',
      '3.文本编辑型',
      '4.沙漏型',
      '5.箭头问号型',
      '6.箭头及沙漏型',
      '7.禁止符型',
      '8.四向箭头型',
      '9.北向箭头型',
      '10.北<->南箭头型',
      '11.东<->西箭头型',
      '12.西北<->东南箭头型',
      '13.东北<->西南箭头型',
      '14.手型',
      '15.自定义型',
    ],
  },
]

function mergeWithFixedCommonProperties(properties: LibraryWindowUnitProperty[]): LibraryWindowUnitProperty[] {
  const byName = new Map(properties.map(item => [item.name, item]))
  const fixedNames = new Set(FIXED_COMMON_UNIT_PROPERTIES.map(item => item.name))

  const merged: LibraryWindowUnitProperty[] = FIXED_COMMON_UNIT_PROPERTIES.map(item => {
    const fromUnit = byName.get(item.name)
    const source = fromUnit || item
    const pickOptions = source.pickOptions && source.pickOptions.length > 0
      ? [...source.pickOptions]
      : [...item.pickOptions]
    return {
      ...source,
      pickOptions,
    }
  })

  for (const item of properties) {
    if (fixedNames.has(item.name)) continue
    merged.push({
      ...item,
      pickOptions: [...(item.pickOptions || [])],
    })
  }

  return merged
}

const LIBRARY_INSTALL_STATE_VERSION = '1.0'

function normalizeLibraryId(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
}

function normalizeRemoteIndex(raw: unknown): LibraryRemoteIndex {
  const input = raw && typeof raw === 'object' ? raw as Partial<LibraryRemoteIndex> : {}
  const libraries = Array.isArray(input.libraries) ? input.libraries : []
  return {
    schemaVersion: typeof input.schemaVersion === 'string' && input.schemaVersion.trim() ? input.schemaVersion.trim() : '1.0',
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt.trim() : undefined,
    libraries: libraries
      .filter(item => !!item && typeof item === 'object')
      .map(item => {
        const id = normalizeLibraryId(item.id)
        const packageFileName = typeof item.packageFileName === 'string' ? item.packageFileName.trim()
          : item.kind === 'plugin' || item.kind === 'theme' || /\.zip(?:[?#]|$)/i.test(item.packageUrl ?? '') ? `${id}.zip` : `${id}.yclib`
        const platforms = Array.isArray(item.supportedPlatforms)
          ? item.supportedPlatforms.filter((platform): platform is Platform => STORE_PLATFORM_ORDER.includes(platform as Platform))
          : []
        const kind: StorePackageKind = item.kind === 'plugin' || item.kind === 'theme' ? item.kind : 'library'
        return {
          id,
          kind,
          displayName: typeof item.displayName === 'string' && item.displayName.trim() ? item.displayName.trim() : id,
          version: typeof item.version === 'string' && item.version.trim() ? item.version.trim() : '-',
          packageFileName,
          packageUrl: typeof item.packageUrl === 'string' ? item.packageUrl.trim() : '',
          packageSha256: typeof item.packageSha256 === 'string' ? item.packageSha256.trim().toLowerCase() : '',
          size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : undefined,
          supportedPlatforms: platforms,
          minYcideVersion: typeof item.minYcideVersion === 'string' ? item.minYcideVersion.trim() : undefined,
          publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt.trim() : undefined,
          summary: typeof item.summary === 'string' ? item.summary.trim() : undefined,
          publisher: typeof item.publisher === 'string' ? item.publisher.trim() : undefined,
          signature: typeof item.signature === 'string' ? item.signature.trim() : undefined,
          permissions: Array.isArray(item.permissions) ? item.permissions.filter((p): p is string => typeof p === 'string') : undefined,
        }
      })
      .filter(item => item.id.length > 0 && item.packageUrl.length > 0 && item.id !== CORE_LIBRARY_FILE_NAME),
    publishers: input.publishers && typeof input.publishers === 'object'
      ? Object.fromEntries(Object.entries(input.publishers).filter(([, key]) => typeof key === 'string')) as Record<string, string>
      : undefined,
  }
}

/** 文本文件哈希：换行统一为 LF，Windows 的 CRLF 检出与其它平台结果一致 */
export function normalizedTextSha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer.toString('utf-8').replace(/\r\n/g, '\n'), 'utf-8').digest('hex')
}

function sha256Buffer(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

// 解压限额：防止恶意构造的 zip 炸弹耗尽磁盘/内存
function normalizeTargetPlatform(value?: string): YcmdTargetPlatform | undefined {
  if (value === 'windows' || value === 'macos' || value === 'linux' || value === 'android' || value === 'ios' || value === 'harmony') return value
  return undefined
}

// 核心命令现已统一维护在 lib/krnln/krnln.commands.ycmd.json。

class LibraryManager {
  private libraries: LibraryItem[] = []
  private metadataCache = new Map<string, ParsedLibraryMetadata | null>()
  // getAllCommands 把全部已加载库的命令映射成 LibraryCommand（krnln 等库各成百上千条）开销不小，
  // 而一次编译里 buildCommandMap / buildCommandSignatureMap / collectUsed... 会调它 4+ 次，纯 CPU 重复劳动。
  // 按目标平台缓存结果；库集合或 ycmd 注册表变更都唯一经过 scan()，在那里统一清空即可保证正确性。
  private allCommandsCache = new Map<string, LibraryCommand[]>()

  private shouldEnforceCoreLibraryIntegrity(): boolean {
    const { isPackaged, appVersion } = getRuntimeEnv()
    if (!isPackaged) return false
    const version = (appVersion || '').toLowerCase()
    // 仅在稳定正式版强制校验，开发/预发布阶段允许核心库频繁迭代。
    return !/(alpha|beta|rc|pre|preview|dev|canary)/.test(version)
  }

  private getConfigPath(): string {
    return join(getRuntimeEnv().userDataPath, 'library-state.json')
  }

  private getInstalledRootPath(): string {
    return join(getRuntimeEnv().userDataPath, 'libraries')
  }

  private getInstallStatePath(): string {
    return join(this.getInstalledRootPath(), 'library-install-state.json')
  }

  private readInstallState(): LibraryInstallStateFile {
    try {
      const filePath = this.getInstallStatePath()
      if (!existsSync(filePath)) return { schemaVersion: LIBRARY_INSTALL_STATE_VERSION, libraries: {} }
      const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Partial<LibraryInstallStateFile>
      const libraries = raw && typeof raw.libraries === 'object' && raw.libraries ? raw.libraries : {}
      return { schemaVersion: LIBRARY_INSTALL_STATE_VERSION, libraries: libraries as Record<string, InstalledLibraryState> }
    } catch {
      return { schemaVersion: LIBRARY_INSTALL_STATE_VERSION, libraries: {} }
    }
  }

  private writeInstallState(state: LibraryInstallStateFile): void {
    mkdirSync(this.getInstalledRootPath(), { recursive: true })
    writeFileSync(this.getInstallStatePath(), JSON.stringify({ schemaVersion: LIBRARY_INSTALL_STATE_VERSION, libraries: state.libraries }, null, 2), 'utf-8')
  }

  private getInstalledLibraryRoot(name: string): string {
    return join(this.getInstalledRootPath(), normalizeLibraryId(name))
  }

  private trustedIndexKeysProvider: () => string[] = () => [...OFFICIAL_STORE_INDEX_KEYS]

  /** 商店索引签名的可信公钥（官方公钥 + 设置里追加的）；有公钥时索引必须带有效签名 */
  setTrustedIndexKeysProvider(provider: () => string[]): void {
    this.trustedIndexKeysProvider = provider
  }

  async getRemoteIndex(indexUrl: string): Promise<LibraryRemoteIndexResult> {
    try {
      const response = await fetch(indexUrl, { cache: 'no-store' })
      if (!response.ok) return { ok: false, error: `读取支持库索引失败: HTTP ${response.status}` }
      const raw = Buffer.from(await response.arrayBuffer())
      const keys = this.trustedIndexKeysProvider().filter(Boolean)
      if (keys.length > 0) {
        // 索引签名放在同目录的 <索引文件>.sig（对索引原始字节的 Ed25519 签名，base64）
        const sigResponse = await fetch(`${indexUrl}.sig`, { cache: 'no-store' })
        if (!sigResponse.ok) return { ok: false, error: `商店索引缺少签名（${indexUrl}.sig: HTTP ${sigResponse.status}），已拒绝` }
        const signature = (await sigResponse.text()).trim()
        if (!keys.some(key => verifyEd25519(raw, signature, key))) {
          return { ok: false, error: '商店索引签名校验失败，可能被篡改，已拒绝' }
        }
      }
      const json = JSON.parse(raw.toString('utf-8').replace(/^\uFEFF/, ''))
      return { ok: true, index: normalizeRemoteIndex(json) }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ok: false, error: `读取支持库索引失败: ${message}` }
    }
  }

  async installFromRemote(name: string, indexUrl: string): Promise<LibraryInstallResult> {
    const libraryId = normalizeLibraryId(name)
    if (!libraryId) return { ok: false, error: '支持库标识无效' }
    if (this.isCore(libraryId)) return { ok: false, error: '核心支持库随 ycIDE 版本发布，不支持从服务器安装' }
    const indexResult = await this.getRemoteIndex(indexUrl)
    if (!indexResult.ok) return indexResult
    const entry = indexResult.index.libraries.find(item => item.id === libraryId && (item.kind ?? 'library') === 'library')
    if (!entry) return { ok: false, error: `在线索引中未找到支持库 ${libraryId}` }
    return this.installPackage(entry)
  }

  async installLocal(path: string): Promise<LibraryInstallResult> {
    try {
      const stat = lstatSync(path)
      if (!/\.yclib$/i.test(path) || !stat.isFile() || stat.size > maxSize) throw Error('请选择有效的 .yclib 文件')
      const buffer = readFileSync(path)
      const { id, files } = decodeLibrary(buffer)
      const meta = JSON.parse(files.get(id + '.commands.ycmd.json')!.toString('utf8'))
      return await this.installPackage({ id, displayName: id, version: meta.libraryVersion,
        packageFileName: id + '.yclib', packageUrl: '', packageSha256: sha256Buffer(buffer), supportedPlatforms: ['windows'] }, buffer)
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  private async installPackage(entry: LibraryPackageEntry, local?: Buffer): Promise<LibraryInstallResult> {
    const libraryId = normalizeLibraryId(entry.id)
    if (this.isCore(libraryId)) return { ok: false, error: '核心支持库随 ycIDE 版本发布，不支持从服务器安装' }
    if (!/^[a-z][a-z0-9_]{0,47}$/.test(libraryId) || isBundledId(libraryId)) return { ok: false, error: '库 ID 无效或与内置库冲突' }
    const installRoot = this.getInstalledLibraryRoot(libraryId)
    const tempRoot = join(this.getInstalledRootPath(), `.install-${libraryId}-${randomUUID()}`)
    try {
      let buffer = local
      if (!buffer) {
        const response = await fetch(entry.packageUrl, { cache: 'no-store' })
        if (!response.ok) return { ok: false, error: `下载 ${entry.displayName || libraryId} 失败: HTTP ${response.status}` }
        if (Number(response.headers?.get('content-length')) > maxSize) throw Error('支持库包过大')
        buffer = Buffer.from(await response.arrayBuffer())
      }
      if (buffer.length > maxSize) throw Error('支持库包过大')
      const actualHash = sha256Buffer(buffer)
      if (entry.packageSha256 && actualHash !== entry.packageSha256.toLowerCase()) {
        return { ok: false, error: `支持库包校验失败: ${actualHash}` }
      }

      let entries: Map<string, Buffer>
      if (local || /\.yclib$/i.test(entry.packageFileName ?? '') || buffer.toString('ascii', 0, 6) === 'YCLIB1') {
        const archive = decodeLibrary(buffer)
        if (archive.id !== libraryId) throw Error('支持库包标识与索引不匹配')
        entries = archive.files
      } else {
        // Keep existing signed index entries for legacy flat ABI v1 ZIPs readable.
        entries = new Map()
        const zip = new AdmZip(buffer).getEntries()
        if (zip.length > MAX_ZIP_ENTRIES) throw Error('ZIP 条目过多')
        let total = 0
        for (const item of zip) {
          if (item.isDirectory) continue
          const name = assertSafeZipEntry(item.entryName)
          if (name !== item.entryName || ![libraryId + '.commands.ycmd.json', 'yc-' + libraryId + '-v1.dll',
            'yc-' + libraryId + '-v1-x86.dll'].includes(name) || entries.has(name)) throw Error('第三方支持库文件不符合 ABI v1 或重复：' + name)
          total += item.header.size
          if (total > MAX_ZIP_TOTAL_BYTES) throw Error('ZIP 解压总大小超过限制')
          entries.set(name, item.getData())
        }
      }
      validateSdkPackage(libraryId, entries)
      const files = [...entries.keys()]
      mkdirSync(this.getInstalledRootPath(), { recursive: true })
      mkdirSync(tempRoot)
      for (const [name, bytes] of entries) writeFileSync(join(tempRoot, name), bytes, { flag: 'wx' })
      const state = this.readInstallState()
      const backup = tempRoot + '-previous'
      const replacing = existsSync(installRoot)
      if (replacing) {
        if (!lstatSync(installRoot).isDirectory()) throw Error('安装目标不是普通目录')
        if (!state.libraries[libraryId]?.installed) readSdkPackage(installRoot, libraryId)
        renameSync(installRoot, backup)
      }
      const previousLoaded = state.libraries[libraryId]?.loaded ?? this.libraries.find(lib => lib.name === libraryId)?.loaded ?? false
      const installed: InstalledLibraryState = {
        id: libraryId,
        downloaded: true,
        installed: true,
        loaded: previousLoaded,
        version: entry.version || '-',
        packageSha256: actualHash,
        sourceUrl: entry.packageUrl,
        installedAt: new Date().toISOString(),
        files: files.sort((a, b) => a.localeCompare(b)),
        updateAvailable: false,
        lastError: '',
        disabledReason: '',
        source: 'installed',
      }
      state.libraries[libraryId] = installed
      let swapped = false
      try {
        renameSync(tempRoot, installRoot)
        swapped = true
        this.writeInstallState(state)
      } catch (err) {
        if (swapped) renameSync(installRoot, tempRoot)
        if (replacing) renameSync(backup, installRoot)
        throw err
      }
      if (replacing) rmSync(backup, { recursive: true, force: true })
      this.metadataCache.clear()
      this.scan()
      return { ok: true, library: installed }
    } catch (error) {
      rmSync(tempRoot, { recursive: true, force: true })
      const message = error instanceof Error ? error.message : String(error)
      const state = this.readInstallState()
      const previous = state.libraries[libraryId]
      state.libraries[libraryId] = {
        id: libraryId,
        downloaded: previous?.downloaded ?? false,
        installed: previous?.installed ?? false,
        loaded: previous?.loaded ?? false,
        version: previous?.version || entry.version || '-',
        packageSha256: previous?.packageSha256 || entry.packageSha256 || '',
        sourceUrl: entry.packageUrl,
        installedAt: previous?.installedAt || '',
        files: previous?.files || [],
        updateAvailable: previous?.updateAvailable ?? false,
        lastError: message,
        disabledReason: previous?.disabledReason || '',
        source: 'installed',
      }
      this.writeInstallState(state)
      return { ok: false, error: message }
    }
  }

  removeInstalled(name: string): LibraryRemoveResult {
    const libraryId = normalizeLibraryId(name)
    if (!libraryId) return { ok: false, error: '支持库标识无效' }
    if (this.isCore(libraryId)) return { ok: false, error: '核心支持库不可移除' }
    rmSync(this.getInstalledLibraryRoot(libraryId), { recursive: true, force: true })
    const state = this.readInstallState()
    delete state.libraries[libraryId]
    this.writeInstallState(state)
    this.metadataCache.clear()
    this.scan()
    return { ok: true }
  }

  private getSavedLoadedNames(): string[] | null {
    // 返回 null = 无有效配置，遵循清单的默认设置；返回 [] = 用户确实全部卸载。
    // 二者绝不能混淆：文件缺失/损坏/字段非数组一律 null，否则损坏的配置会静默卸载全部支持库、
    // 所有项目命令报"未知命令"，且无任何指向配置文件的提示。
    const cfgPath = this.getConfigPath()
    if (!existsSync(cfgPath)) return null
    try {
      const data = JSON.parse(readFileSync(cfgPath, 'utf-8')) as { loadedLibs?: unknown }
      if (!Array.isArray(data.loadedLibs)) return null
      return data.loadedLibs.filter((x): x is string => typeof x === 'string')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[libraryManager] 支持库加载状态文件损坏，已按默认设置加载：${cfgPath}（${message}）`)
      return null
    }
  }

  private saveLoadedState(): void {
    this.allCommandsCache.clear()
    try {
      const loadedLibs = this.libraries.filter(l => l.loaded).map(l => l.name)
      writeFileSync(this.getConfigPath(), JSON.stringify({ loadedLibs }, null, 2), 'utf-8')
    } catch {
      // ignore
    }
  }

  private getLibraryDisplayMeta(customFolder?: string): Map<string, { libName: string; version: string; cmdCount: number }> {
    const root = customFolder || this.getLibFolder()
    const scan = scanYcmdRegistry(root)
    const map = new Map<string, { libName: string; version: string; cmdCount: number }>()

    for (const lib of scan.libraries) {
      let libName = lib.name
      let version = '-'
      let cmdCount = 0

      for (const item of lib.manifests) {
        if (!item.valid || !item.manifest) continue
        cmdCount += item.manifest.commands?.filter(cmd => !('__section' in cmd) && !cmd.isHidden).length ?? 1
        const manifest = item.manifest as {
          library?: string
          libraryDisplayName?: string
          libraryVersion?: string
          contractVersion?: string
        }

        if (typeof manifest.libraryDisplayName === 'string' && manifest.libraryDisplayName.trim()) {
          libName = manifest.libraryDisplayName.trim()
        } else if (typeof manifest.library === 'string' && manifest.library.trim() && libName === lib.name) {
          libName = manifest.library.trim()
        }

        if (typeof manifest.libraryVersion === 'string' && manifest.libraryVersion.trim()) {
          version = manifest.libraryVersion.trim()
        } else if (version === '-' && typeof manifest.contractVersion === 'string' && manifest.contractVersion.trim()) {
          version = manifest.contractVersion.trim()
        }
      }

      map.set(lib.name, { libName, version, cmdCount })
    }

    return map
  }

  private getLibraryFolder(name: string): string {
    const scanned = this.libraries.find(lib => lib.name === name)
    return scanned?.filePath || join(this.getLibFolder(), name)
  }

  private getMetadataFileCandidates(name: string, folderPath: string): string[] {
    if (this.libraries.some(l => l.name === name && l.sdkFingerprint)) return [join(folderPath, name + '.commands.ycmd.json')]
    return [
      join(folderPath, `${name}.library.json`),
      join(folderPath, `${name}.metadata.json`),
      join(folderPath, `${name}.identity.json`),
      join(folderPath, `${name}.protocol.json`),
      join(folderPath, `${name}.compile-protocol.json`),
      join(folderPath, `${name}.constants.json`),
      join(folderPath, 'library.json'),
      join(folderPath, 'identity.json'),
      join(folderPath, 'window-units.json'),
      join(folderPath, `${name}.window-units.json`),
    ]
  }

  private getIconIndexCandidates(name: string, folderPath: string): string[] {
    return [
      join(folderPath, 'icon', 'icon.json'),
      join(folderPath, 'icons', 'icon.json'),
      join(folderPath, `${name}.icon.json`),
      join(folderPath, 'icon.json'),
    ]
  }

  private mergeTextField(current: string, value: unknown): string {
    if (typeof value !== 'string') return current
    const trimmed = value.trim()
    return trimmed || current
  }

  private parseLibraryDataTypes(value: unknown): LibraryDataType[] {
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        name: typeof item.name === 'string' ? item.name.trim() : '',
        englishName: typeof item.englishName === 'string' ? item.englishName.trim() : '',
        description: typeof item.description === 'string' ? item.description.trim() : '',
        isWindowUnit: item.isWindowUnit === true,
        isEnum: item.isEnum === true,
        nativeType: typeof item.nativeType === 'string' && /^[a-zA-Z_]\w*(?:::[a-zA-Z_]\w*)*$/.test(item.nativeType)
          ? item.nativeType : undefined,
        members: Array.isArray(item.members) ? item.members.flatMap(member => {
          if (!member || typeof member.name !== 'string' || !member.name.trim()) return []
          return [{
            name: member.name.trim(),
            type: typeof member.type === 'string' ? member.type : '',
            description: typeof member.description === 'string' ? member.description : '',
            value: typeof member.value === 'string' ? member.value : undefined,
          }]
        }) : undefined,
      }))
      .filter(item => item.name.length > 0)
  }

  private parseLibraryConstants(value: unknown): LibraryConstant[] {
    if (!Array.isArray(value)) return []
    const parsed: LibraryConstant[] = []
    for (const entry of value) {
      if (!entry || typeof entry !== 'object') continue
      const item = entry as Record<string, unknown>
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      if (!name) continue

      let constantType: LibraryConstant['type'] = 'null'
      if (item.type === 'number' || item.type === 'bool' || item.type === 'text') {
        constantType = item.type
      }

      parsed.push({
        name: typeof item.name === 'string' ? item.name.trim() : '',
        englishName: typeof item.englishName === 'string' ? item.englishName.trim() : '',
        description: typeof item.description === 'string' ? item.description.trim() : '',
        type: constantType,
        value: typeof item.value === 'string' ? item.value : String(item.value ?? ''),
      })
    }

    return parsed
  }

  private parseWindowUnitProperties(value: unknown): LibraryWindowUnitProperty[] {
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        name: typeof item.name === 'string' ? item.name.trim() : '',
        englishName: typeof item.englishName === 'string' ? item.englishName.trim() : '',
        description: typeof item.description === 'string' ? item.description.trim() : '',
        type: typeof item.type === 'number' ? item.type : 0,
        typeName: typeof item.typeName === 'string' ? item.typeName.trim() : '文本型',
        ...(typeof item.messageIndex === 'number' && Number.isSafeInteger(item.messageIndex) && item.messageIndex >= 0
          ? { messageIndex: item.messageIndex } : {}),
        isReadOnly: item.isReadOnly === true,
        pickOptions: Array.isArray(item.pickOptions)
          ? item.pickOptions.filter((entry): entry is string => typeof entry === 'string')
          : [],
        ...(typeof item.defaultValue === 'string' || typeof item.defaultValue === 'number' || typeof item.defaultValue === 'boolean'
          ? { defaultValue: item.defaultValue }
          : {}),
      }))
      .filter(item => item.name.length > 0)
  }

  private parseWindowUnitEvents(value: unknown): LibraryWindowUnitEvent[] {
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        name: typeof item.name === 'string' ? item.name.trim() : '',
        description: typeof item.description === 'string' ? item.description.trim() : '',
        returnType: typeof item.returnType === 'string' ? item.returnType.trim() : '',
        args: Array.isArray(item.args)
          ? item.args
              .filter((arg): arg is Record<string, unknown> => !!arg && typeof arg === 'object')
              .map(arg => ({
                name: typeof arg.name === 'string' ? arg.name.trim() : '',
                description: typeof arg.description === 'string' ? arg.description.trim() : '',
                dataType: typeof arg.dataType === 'string' ? arg.dataType.trim() : '整数型',
                isByRef: arg.isByRef === true,
              }))
              .filter(arg => arg.name.length > 0)
          : [],
      }))
      .filter(item => item.name.length > 0)
  }

  private parseWindowUnits(value: unknown, libraryName: string): LibraryWindowUnit[] {
    if (!Array.isArray(value)) return []
    const isCore = this.isCore(libraryName)
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => {
        const englishName = typeof item.englishName === 'string' ? item.englishName.trim() : ''
        const className = typeof item.className === 'string' ? item.className.trim() : ''
        const uiProviders = Array.isArray(item.uiProviders) ? item.uiProviders.filter((id): id is string => typeof id === 'string') : undefined
        const runtimeType = parseEuiControlType(item.runtimeType)
        const explicitAdapters = Array.isArray(item.controlAdapters)
          ? item.controlAdapters.filter((adapter): adapter is WindowControlAdapter => adapter === 'eui' || adapter === 'win32')
          : undefined
        const controlAdapters = explicitAdapters ?? uiProviders?.flatMap(id =>
          id === 'ycide.eui.selfdraw' ? ['eui' as const] : id === 'ycide.krnln.win32' ? ['win32' as const] : [])
        const supportedTargets = Array.isArray(item.supportedTargets)
          ? item.supportedTargets.filter((target): target is string => typeof target === 'string')
          : controlAdapters?.includes('win32') || className ? ['windows'] : undefined
        return {
          uiProviders,
          controlAdapters: controlAdapters?.length ? [...new Set(controlAdapters)] : undefined,
          supportedTargets,
          previewType: typeof item.previewType === 'string' ? item.previewType : undefined,
          runtimeType,
          nonVisual: item.nonVisual === true,
          topLevel: item.topLevel === true,
          previewTheme: parseWindowUiPreviewTheme(item.previewTheme),
          name: typeof item.name === 'string' ? item.name.trim() : '',
          englishName,
          description: typeof item.description === 'string' ? item.description.trim() : '',
          className,
          style: typeof item.style === 'string' ? item.style.trim() : '',
          iconFileName: typeof item.iconFileName === 'string'
            ? item.iconFileName.trim()
            : (typeof item.icon === 'string' ? item.icon.trim() : ''),
          properties: item.nonVisual === true || (Array.isArray(item.uiProviders) && !item.uiProviders.includes('ycide.krnln.win32'))
            ? this.parseWindowUnitProperties(item.properties)
            : mergeWithFixedCommonProperties(this.parseWindowUnitProperties(item.properties)),
          events: this.parseWindowUnitEvents(item.events),
          libraryName,
          isCore,
          toolboxCategory: resolveToolboxCategory({ explicit: item.toolboxCategory, className, englishName, isCore }),
        }
      })
      .filter(item => item.name.length > 0)
  }

  private parseProtocolControlBindings(value: unknown): LibraryProtocolControlBinding[] {
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        unit: typeof item.unit === 'string' ? item.unit.trim() : '',
        unitEnglishName: typeof item.unitEnglishName === 'string' ? item.unitEnglishName.trim() : '',
        className: typeof item.className === 'string' ? item.className.trim() : '',
        style: typeof item.style === 'string' ? item.style.trim() : '',
        toolboxCategory: typeof item.toolboxCategory === 'string' ? item.toolboxCategory.trim() : '',
      }))
      .filter(item => item.unit.length > 0)
  }

  private parseProtocolEventBindings(value: unknown): LibraryProtocolEventBinding[] {
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        unit: typeof item.unit === 'string' ? item.unit.trim() : '',
        event: typeof item.event === 'string' ? item.event.trim() : '',
      }))
      .filter(item => item.unit.length > 0 && item.event.length > 0)
  }

  private parseWindowUnitsFromProtocol(raw: LibraryMetadataFile, libraryName: string): LibraryWindowUnit[] {
    const controls = this.parseProtocolControlBindings(raw.controlBindings)
    if (controls.length === 0) return []

    const eventMap = new Map<string, LibraryWindowUnitEvent[]>()
    for (const eventBinding of this.parseProtocolEventBindings(raw.eventBindings)) {
      const existing = eventMap.get(eventBinding.unit) ?? []
      if (!existing.some(item => item.name === eventBinding.event)) {
        existing.push({
          name: eventBinding.event,
          description: `${eventBinding.unit}的${eventBinding.event}事件。`,
          returnType: '',
          args: [],
        })
      }
      eventMap.set(eventBinding.unit, existing)
    }

    const isCore = this.isCore(libraryName)
    return controls.map(control => ({
      name: control.unit,
      englishName: control.unitEnglishName,
      description: `${control.unit}控件。`,
      className: control.className,
      style: control.style,
      iconFileName: '',
      properties: mergeWithFixedCommonProperties(DEFAULT_PROTOCOL_UNIT_PROPERTIES),
      events: eventMap.get(control.unit) ?? [],
      isCore,
      toolboxCategory: resolveToolboxCategory({
        explicit: control.toolboxCategory,
        className: control.className,
        englishName: control.unitEnglishName,
        isCore,
      }),
      libraryName,
    }))
  }

  private parseUnitIconIndex(value: unknown): LibraryUnitIconIndexItem[] {
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(item => ({
        eName: typeof item.eName === 'string' ? item.eName.trim() : '',
        cName: typeof item.cName === 'string' ? item.cName.trim() : '',
        iCons: typeof item.iCons === 'string' ? item.iCons.trim() : '',
      }))
      .filter(item => item.iCons.length > 0 && (item.cName.length > 0 || item.eName.length > 0))
  }

  private readWindowUnitIconIndex(name: string, folderPath: string): LibraryUnitIconIndexItem[] {
    for (const candidate of this.getIconIndexCandidates(name, folderPath)) {
      if (!existsSync(candidate)) continue
      try {
        const raw = JSON.parse(readFileSync(candidate, 'utf-8'))
        const parsed = this.parseUnitIconIndex(raw)
        if (parsed.length > 0) return parsed
      } catch {
        // ignore malformed icon index and continue with other candidates
      }
    }
    return []
  }

  private applyWindowUnitIconIndex(windowUnits: LibraryWindowUnit[], iconIndex: LibraryUnitIconIndexItem[]): LibraryWindowUnit[] {
    if (windowUnits.length === 0 || iconIndex.length === 0) return windowUnits

    const byCnName = new Map<string, string>()
    const byEnName = new Map<string, string>()
    for (const item of iconIndex) {
      if (item.cName) byCnName.set(item.cName, item.iCons)
      if (item.eName) byEnName.set(item.eName.toLowerCase(), item.iCons)
    }

    return windowUnits.map(unit => {
      const fromCn = byCnName.get(unit.name)
      const fromEn = unit.englishName ? byEnName.get(unit.englishName.toLowerCase()) : undefined
      const iconFileName = unit.iconFileName || fromCn || fromEn || ''
      if (!iconFileName) return unit
      return {
        ...unit,
        iconFileName,
      }
    })
  }

  private mergeWindowUnits(primary: LibraryWindowUnit[], fallback: LibraryWindowUnit[]): LibraryWindowUnit[] {
    if (fallback.length === 0) return primary
    if (primary.length === 0) return fallback

    const map = new Map(primary.map(item => [item.name, item]))
    for (const unit of fallback) {
      const existing = map.get(unit.name)
      if (!existing) {
        map.set(unit.name, unit)
        continue
      }

      const mergedEvents = existing.events.length > 0
        ? existing.events
        : unit.events
      const mergedProperties = existing.properties.length > 0
        ? existing.properties
        : unit.properties
      map.set(unit.name, {
        ...existing,
        className: existing.className || unit.className,
        style: existing.style || unit.style,
        iconFileName: existing.iconFileName || unit.iconFileName,
        events: mergedEvents,
        properties: mergeWithFixedCommonProperties(mergedProperties),
      })
    }

    return Array.from(map.values())
  }

  private getLibraryMetadata(name: string): ParsedLibraryMetadata | null {
    if (this.metadataCache.has(name)) {
      return this.metadataCache.get(name) ?? null
    }

    const folderPath = this.getLibraryFolder(name)
    const parsed: ParsedLibraryMetadata = {
      guid: '',
      description: '',
      author: '',
      qq: '',
      email: '',
      homePage: '',
      otherInfo: '',
      dataTypes: [],
      constants: [],
      windowUnits: [],
    }
    let hasMetadata = false

    for (const candidate of this.getMetadataFileCandidates(name, folderPath)) {
      if (!existsSync(candidate)) continue
      try {
        const parsedJson = JSON.parse(readFileSync(candidate, 'utf-8')) as unknown
        // *.constants.json 是裸常量数组（如 krnln.constants.json），包一层适配统一解析
        const raw = (Array.isArray(parsedJson)
          ? { constants: parsedJson }
          : parsedJson) as LibraryMetadataFile
        hasMetadata = true
        parsed.guid = this.mergeTextField(parsed.guid, raw.guid)
        parsed.description = this.mergeTextField(parsed.description, raw.description)
        parsed.author = this.mergeTextField(parsed.author, raw.author)
        parsed.qq = this.mergeTextField(parsed.qq, raw.qq)
        parsed.email = this.mergeTextField(parsed.email, raw.email)
        parsed.homePage = this.mergeTextField(parsed.homePage, raw.homePage)
        parsed.otherInfo = this.mergeTextField(parsed.otherInfo, raw.otherInfo)

        const dataTypes = this.parseLibraryDataTypes(raw.dataTypes)
        if (dataTypes.length > 0) parsed.dataTypes = dataTypes
        const constants = this.parseLibraryConstants(raw.constants)
        if (constants.length > 0) parsed.constants = constants
        const windowUnits = this.parseWindowUnits(raw.windowUnits, name)
        // 原生可视组件共享鼠标事件，已有同名事件（如列表框的无参双击）保留原签名。
        const mouseEvents = this.parseWindowUnitEvents(raw.commonMouseEvents)
        if (mouseEvents.length && this.isCore(name)) {
          for (const unit of windowUnits) {
            if (!unit.className || unit.nonVisual || unit.topLevel) continue
            const existing = new Set(unit.events.map(event => event.name))
            unit.events.push(...mouseEvents.filter(event => !existing.has(event.name)))
          }
        }
        const protocolWindowUnits = this.parseWindowUnitsFromProtocol(raw, name)
        const mergedWindowUnits = this.mergeWindowUnits(windowUnits, protocolWindowUnits)
        if (mergedWindowUnits.length > 0) {
          parsed.windowUnits = this.mergeWindowUnits(parsed.windowUnits, mergedWindowUnits)
        }
      } catch (error) {
        console.warn(`[libraryManager] 支持库元数据无效：${candidate}`, error)
      }
    }

    if (parsed.windowUnits.length > 0) {
      const iconIndex = this.readWindowUnitIconIndex(name, folderPath)
      parsed.windowUnits = this.applyWindowUnitIconIndex(parsed.windowUnits, iconIndex)
    }

    this.metadataCache.set(name, hasMetadata ? parsed : null)
    return hasMetadata ? parsed : null
  }

  isCore(name: string): boolean {
    return normalizeLibraryId(name) === CORE_LIBRARY_FILE_NAME
  }

  validateCoreLibraryIntegrity(): { ok: boolean; errors: string[] } {
    if (!this.shouldEnforceCoreLibraryIntegrity()) {
      return { ok: true, errors: [] }
    }
    return this.checkCoreLibraryIntegrity()
  }

  /** 逐项检查核心支持库（不论是否稳定版；稳定版启动时经 validateCoreLibraryIntegrity 调用） */
  checkCoreLibraryIntegrity(): { ok: boolean; errors: string[] } {
    const errors: string[] = []
    const libRoot = this.getLibFolder()
    const coreFolder = join(libRoot, CORE_LIBRARY_FILE_NAME)
    if (!existsSync(coreFolder)) {
      errors.push(`核心支持库目录不存在: ${coreFolder}`)
      return { ok: false, errors }
    }

    const registry = scanYcmdRegistry(libRoot)
    const core = registry.libraries.find(lib => lib.name === CORE_LIBRARY_FILE_NAME)
    if (!core) {
      errors.push('核心支持库清单不存在或未包含任何 *.ycmd.json 文件')
    } else {
      for (const manifest of core.manifests) {
        if (manifest.valid) continue
        const detail = manifest.errors.join('；') || '清单无效'
        errors.push(`${manifest.filePath}: ${detail}`)
      }
    }

    for (const [relativePath, expectedHash] of Object.entries(CORE_LIBRARY_EXPECTED_SHA256)) {
      const filePath = join(coreFolder, relativePath)
      if (!existsSync(filePath)) {
        errors.push(`核心支持库文件缺失: ${relativePath}`)
        continue
      }
      const actualHash = normalizedTextSha256(readFileSync(filePath))
      if (actualHash !== expectedHash) {
        errors.push(`核心支持库文件被修改: ${relativePath}`)
      }
    }

    const metadata = this.getLibraryMetadata(CORE_LIBRARY_FILE_NAME)
    if (!metadata || metadata.guid !== CORE_LIBRARY_GUID) {
      errors.push('核心支持库标识文件无效或数字签名不匹配')
    }

    return { ok: errors.length === 0, errors }
  }

  getLibFolder(): string {
    const { isPackaged, appPath } = getRuntimeEnv()
    const isDev = !isPackaged
    if (isDev) {
      return join(appPath, 'lib')
    }
    return join(dirname(process.execPath), 'lib')
  }

  private controlTraitsCache: ControlTraits | null = null

  /**
   * 控件特征：各支持库目录下 control-traits.json 的合并结果（编译器据此判断组件该用哪种内置控件实现）。
   * 取所有已安装且未停用的支持库（与是否勾选加载无关，保持改造前「按组件名判断」的行为）。
   */
  getControlTraits(): ControlTraits {
    if (this.controlTraitsCache) return this.controlTraitsCache
    if (this.libraries.length === 0) this.scan()
    const merged: ControlTraits = { traits: {}, traitNames: {}, win32ClassNames: {}, win32Styles: {} }
    for (const lib of this.libraries) {
      if (lib.loadError || lib.sdkFingerprint) continue
      const file = join(lib.filePath, 'control-traits.json')
      if (!existsSync(file)) continue
      try {
        const data = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, '')) as {
          traits?: Record<string, unknown>
          win32ClassNames?: Record<string, unknown>
          win32Styles?: Record<string, unknown>
        }
        for (const [trait, names] of Object.entries(data.traits ?? {})) {
          if (!Array.isArray(names)) continue
          const list = merged.traitNames[trait] ?? (merged.traitNames[trait] = [])
          const set = merged.traits[trait] ?? (merged.traits[trait] = new Set())
          for (const name of names) {
            if (typeof name !== 'string' || set.has(name)) continue
            set.add(name)
            list.push(name)
          }
        }
        for (const [name, value] of Object.entries(data.win32ClassNames ?? {})) {
          if (typeof value === 'string' && !(name in merged.win32ClassNames)) merged.win32ClassNames[name] = value
        }
        for (const [name, value] of Object.entries(data.win32Styles ?? {})) {
          if (typeof value === 'string' && !(name in merged.win32Styles)) merged.win32Styles[name] = value
        }
      } catch {
        // 文件损坏：忽略该库的特征声明（其组件按普通组件处理）
      }
    }
    this.controlTraitsCache = merged
    return merged
  }

  private controlCodegenCache: Record<string, ControlCodegenFunction> | null = null

  /**
   * 组件代码生成函数：各支持库目录下 codegen/*.cjs 导出的 controlCodegen 合并结果（先到先得）。
   * 脚本在编译器进程里执行，所以只加载随安装包发布的内置支持库目录（lib/）里的脚本；
   * 用户安装的支持库只能提供数据（命令清单、特征、实现源码），不能提供代码生成脚本。
   */
  getControlCodegen(): Record<string, ControlCodegenFunction> {
    if (this.controlCodegenCache) return this.controlCodegenCache
    if (this.libraries.length === 0) this.scan()
    const merged: Record<string, ControlCodegenFunction> = {}
    const trustedRoot = resolve(this.getLibFolder())
    for (const lib of this.libraries) {
      if (lib.loadError || lib.sdkFingerprint) continue
      const dir = join(lib.filePath, 'codegen')
      if (!resolve(lib.filePath).startsWith(trustedRoot + sep) || !existsSync(dir)) continue
      for (const name of readdirSync(dir).filter(f => f.endsWith('.cjs')).sort()) {
        try {
          const mod = nodeRequire(join(dir, name)) as { controlCodegen?: Record<string, unknown> }
          for (const [key, fn] of Object.entries(mod.controlCodegen ?? {})) {
            if (typeof fn === 'function' && !(key in merged)) merged[key] = fn as ControlCodegenFunction
          }
        } catch (err) {
          console.error(`[libraryManager] 加载代码生成脚本失败：${join(dir, name)}`, err)
        }
      }
    }
    this.controlCodegenCache = merged
    return merged
  }

  /** 插件被停用（或因依赖不可用）的支持库名：扫描时排除，相当于未安装（设计稿 §6.6） */
  private disabledLibraries = new Set<string>()

  /** 设置被停用的支持库；集合有变化时重扫并返回 true */
  setDisabledLibraries(names: Iterable<string>): boolean {
    const next = new Set(names)
    if (next.size === this.disabledLibraries.size && [...next].every(n => this.disabledLibraries.has(n))) return false
    this.disabledLibraries = next
    this.scan()
    return true
  }

  getDisabledLibraries(): string[] {
    return [...this.disabledLibraries]
  }

  /** 用户安装的支持库目录（插件服务也扫描这里，带 plugin.json 的支持库包按插件管理） */
  getInstalledLibrariesRoot(): string {
    return this.getInstalledRootPath()
  }

  private bundled(item: LibraryItem): boolean {
    return isBundledId(item.name) && item.name === item.name.toLowerCase() &&
      resolve(item.filePath) === resolve(this.getLibFolder(), item.name) && lstatSync(item.filePath).isDirectory()
  }

  private validateForLoad(item: LibraryItem): string | undefined {
    try {
      if (this.bundled(item)) return
      const { fingerprint } = readSdkPackage(item.filePath, item.name)
      if (item.loadError && !item.sdkFingerprint) throw new Error('文件已修复，请刷新支持库清单后再加载')
      if (item.sdkFingerprint && item.sdkFingerprint !== fingerprint) throw new Error('清单已改变，请刷新后重新加载')
      item.sdkFingerprint = fingerprint
      item.loadError = undefined
    } catch (error) {
      item.loaded = false
      item.loadError = error instanceof Error ? error.message : String(error)
      this.allCommandsCache.clear()
      this.metadataCache.delete(item.name)
      return item.loadError
    }
  }

  getNativeLibraries(): SdkReference[] {
    return this.getCachedList().filter(l => l.loaded && l.sdkFingerprint && !l.loadError)
      .map(l => ({ directory: l.filePath, fingerprint: l.sdkFingerprint }))
  }

  // 编译器不能仅从 SDK 路径推断加载状态，随包的支持库（例如 spec）没有 SDK 指纹。
  getNativeBuildLibraries() {
    return {
      sdkLibraries: this.getNativeLibraries(),
      loadedLibraries: this.getLoadedLibrariesForTarget('windows').filter(lib => !lib.loadError).map(lib => lib.name),
    }
  }

  getLoadErrors(): string[] {
    return this.libraries.flatMap(l => l.loadError ? [l.loadError] : [])
  }

  scan(customFolder?: string): LibraryItem[] {
    const roots = customFolder ? [customFolder] : [this.getLibFolder(), this.getInstalledRootPath()]
    const previousLoaded = new Map(this.libraries.map(l => [l.name, l.loaded]))
    const savedLoaded = this.getSavedLoadedNames()
    const savedSet = savedLoaded ? new Set(savedLoaded) : null
    const libraryMap = new Map<string, LibraryItem>()

    this.metadataCache.clear()
    this.allCommandsCache.clear()
    this.controlTraitsCache = null
    this.controlCodegenCache = null
    // 库集合发生重扫时，强制刷新 ycmd 注册表缓存，确保新增/移除/更新立即生效。
    invalidateYcmdRegistryCache()

    for (const root of roots) {
      if (!existsSync(root) || !statSync(root).isDirectory()) continue
      const result = scanYcmdRegistry(root)
      const metaMap = this.getLibraryDisplayMeta(root)
      const source: LibraryInstallSource = root === this.getInstalledRootPath() ? 'installed' : 'bundled'
      const candidates = [...result.libraries]
      for (const dir of readdirSync(root, { withFileTypes: true })) {
        if (!dir.isDirectory() || dir.name.startsWith('.') || ['x64','x86'].includes(dir.name) ||
            candidates.some(c => c.name === dir.name)) continue
        if (source === 'installed' || customFolder || readdirSync(join(root, dir.name)).some(f => f.endsWith('.dll'))) {
          candidates.push({ name: dir.name, folderPath: join(root, dir.name), manifests: [] })
        }
      }
      for (const lib of candidates) {
        if (libraryMap.has(lib.name) && isBundledId(lib.name)) {
          console.error('第三方支持库不可覆盖内置库 ' + lib.name)
          continue
        }
        if (this.disabledLibraries.has(lib.name)) continue
        const interfaceOnly = lib.manifests.every(item => item.manifest?.interfaceOnly === true)
        const loadByDefault = !interfaceOnly && lib.manifests.some(item => item.manifest?.loadByDefault !== false)
        const item: LibraryItem = {
          name: lib.name,
          interfaceOnly,
          filePath: lib.folderPath,
          loaded: this.isCore(lib.name)
            ? true
            : (savedSet
                ? savedSet.has(lib.name)
                : (previousLoaded.get(lib.name) ?? loadByDefault)),
          isCore: this.isCore(lib.name),
          source,
          libName: metaMap.get(lib.name)?.libName || lib.name,
          version: metaMap.get(lib.name)?.version || '-',
          cmdCount: metaMap.get(lib.name)?.cmdCount ?? lib.manifests.filter(item => item.valid).length,
          dtCount: 0,
        }
        this.validateForLoad(item)
        libraryMap.set(lib.name, item)
      }
    }

    this.libraries = Array.from(libraryMap.values()).sort((a, b) => {
      if (a.isCore !== b.isCore) return a.isCore ? -1 : 1
      return (a.libName || a.name).localeCompare(b.libName || b.name, 'zh-CN')
    })
    this.libraries = this.libraries.map(lib => ({
      ...lib,
      dtCount: lib.loadError ? 0 : this.getLibraryMetadata(lib.name)?.dataTypes.length ?? 0,
    }))

    return this.libraries
  }

  scanAndAutoLoad(): void {
    this.scan()
  }

  load(name: string): LoadResult {
    if (this.libraries.length === 0) this.scan()
    const item = this.libraries.find(l => l.name === name)
    if (!item) return { success: false, info: null, error: `未找到支持库 ${name}` }
    const error = this.validateForLoad(item)
    if (error) return { success: false, info: null, error }
    if (!item.loaded) {
      item.loaded = true
      this.saveLoadedState()
    }
    const info = this.getLibInfo(name)
    if (!info) return { success: false, info: null, error: `未找到支持库 ${name}` }
    return { success: true, info }
  }

  unload(name: string): { success: boolean; error?: string } {
    if (this.isCore(name)) {
      return { success: false, error: '核心支持库不可卸载' }
    }
    if (this.libraries.length === 0) this.scan()
    const item = this.libraries.find(l => l.name === name)
    if (!item) return { success: false, error: `未找到支持库 ${name}` }
    if (!item.loaded) return { success: true }
    item.loaded = false
    this.saveLoadedState()
    return { success: true }
  }

  applySelection(selectedNames: string[]): { loadedCount: number; unloadedCount: number; failed: Array<{ name: string; error: string }> } {
    if (this.libraries.length === 0) this.scan()

    const failed: Array<{ name: string; error: string }> = []
    const selected = new Set(selectedNames)
    selected.add(CORE_LIBRARY_FILE_NAME)

    let loadedCount = 0
    let unloadedCount = 0

    for (const item of this.libraries) {
      const targetLoaded = this.isCore(item.name) ? true : selected.has(item.name)
      const error = targetLoaded && this.validateForLoad(item)
      if (error) {
        failed.push({ name: item.name, error })
        continue
      }
      if (item.loaded === targetLoaded) continue

      if (!targetLoaded && this.isCore(item.name)) {
        failed.push({ name: item.name, error: '核心支持库不可卸载' })
        continue
      }

      if (targetLoaded) {
        item.loaded = true
        loadedCount++
      } else {
        item.loaded = false
        unloadedCount++
      }
    }

    this.saveLoadedState()
    return { loadedCount, unloadedCount, failed }
  }

  loadAll(): number {
    if (this.libraries.length === 0) this.scan()
    let changed = 0
    for (const item of this.libraries) {
      if (this.validateForLoad(item)) continue
      if (!item.loaded) {
        item.loaded = true
        changed++
      }
    }
    if (changed > 0) this.saveLoadedState()
    return changed
  }

  getList(): LibraryItem[] {
    return this.scan()
  }

  // 返回当前已扫描的支持库列表，不触发重扫。编译热路径专用：
  // getList() 每次都会 scan()（全量扫盘 + 清空 metadataCache/allCommandsCache + invalidateYcmdRegistryCache），
  // 而一次编译里 loadCompileProtocols / collectUsedLibraryFileNames / 组装入口都会调它，
  // 等于反复全量扫盘并把所有缓存炸掉。编译期库集合不会变（增删改都另走 scan()），用缓存列表即可。
  getCachedList(): LibraryItem[] {
    if (this.libraries.length === 0) this.scan()
    return this.libraries
  }

  private librarySupportsTargetPlatform(lib: LibraryItem, targetPlatform?: string): boolean {
    const platform = normalizeTargetPlatform(targetPlatform)
    if (!platform || lib.isCore) return true
    const registry = scanYcmdRegistry(dirname(lib.filePath))
    const scanned = registry.libraries.find(item => item.name === lib.name)
    if (!scanned) return false
    return scanned.manifests.some(item => item.valid && item.manifest && manifestSupportsTargetPlatform(item.manifest, platform))
  }

  private getLoadedLibrariesForTarget(targetPlatform?: string): LibraryItem[] {
    if (this.libraries.length === 0) this.scan()
    return this.libraries.filter(lib => lib.loaded && this.librarySupportsTargetPlatform(lib, targetPlatform))
  }

  async getStoreCards(indexUrl?: string): Promise<StoreLibraryCard[]> {
    const libraries = this.scan()
    const supportedPlatformsById = new Map<string, Platform[]>()
    const downloadedById = new Map<string, boolean>()
    const installState = this.readInstallState()
    const remoteIndex = indexUrl ? await this.getRemoteIndex(indexUrl) : null
    const remoteById = new Map<string, LibraryPackageEntry>()

    if (remoteIndex?.ok) {
      // 统一索引里的插件、主题条目不在支持库窗口里显示
      for (const item of remoteIndex.index.libraries) if ((item.kind ?? 'library') === 'library') remoteById.set(item.id, item)
    }

    for (const root of [this.getLibFolder(), this.getInstalledRootPath()]) {
      if (!existsSync(root)) continue
      const registry = scanYcmdRegistry(root)
      for (const lib of registry.libraries) {
        const platforms = new Set<Platform>(supportedPlatformsById.get(lib.name) || [])
        let hasValidManifest = downloadedById.get(lib.name) || false
        for (const item of lib.manifests) {
          if (!item.valid || !item.manifest) continue
          hasValidManifest = true
          const implementations = item.manifest.implementations
          if (!implementations || typeof implementations !== 'object') continue
          for (const platform of STORE_PLATFORM_ORDER) {
            if (manifestSupportsTargetPlatform(item.manifest, platform)) {
              platforms.add(platform)
            }
          }
        }
        supportedPlatformsById.set(lib.name, STORE_PLATFORM_ORDER.filter(platform => platforms.has(platform)))
        downloadedById.set(lib.name, hasValidManifest)
      }
    }

    const cards = libraries.map(lib => {
      const installInfo = installState.libraries[lib.name]
      const remoteInfo = remoteById.get(lib.name)
      return {
      id: lib.name,
      displayName: lib.libName || lib.name,
      version: installInfo?.version || lib.version || '-',
      supportedPlatforms: remoteInfo?.supportedPlatforms || supportedPlatformsById.get(lib.name) || [],
      isDownloaded: installInfo?.downloaded || downloadedById.get(lib.name) || false,
      isInstalled: installInfo?.installed || lib.source === 'installed' || lib.source === 'bundled',
      isLoaded: lib.loaded,
      isCore: lib.isCore,
      source: lib.source,
      updateAvailable: !!remoteInfo && !!installInfo?.version && remoteInfo.version !== installInfo.version,
      lastError: lib.loadError || installInfo?.lastError || '',
      packageFileName: remoteInfo?.packageFileName,
      packageUrl: remoteInfo?.packageUrl,
      packageSha256: remoteInfo?.packageSha256,
      remoteVersion: remoteInfo?.version,
      } satisfies StoreLibraryCard
    })

    for (const remote of remoteById.values()) {
      if (cards.some(card => card.id === remote.id)) continue
      const installInfo = installState.libraries[remote.id]
      cards.push({
        id: remote.id,
        displayName: remote.displayName,
        version: installInfo?.version || remote.version || '-',
        supportedPlatforms: remote.supportedPlatforms,
        isDownloaded: installInfo?.downloaded || false,
        isInstalled: installInfo?.installed || false,
        isLoaded: installInfo?.loaded || false,
        isCore: this.isCore(remote.id),
        source: installInfo?.source || 'installed',
        updateAvailable: !!installInfo?.version && installInfo.version !== remote.version,
        lastError: installInfo?.lastError || '',
        packageFileName: remote.packageFileName,
        packageUrl: remote.packageUrl,
        packageSha256: remote.packageSha256,
        remoteVersion: remote.version,
      })
    }

    return cards
  }

  private mapYcmdCommand(cmd: YcmdResolvedCommand): LibraryCommand {
    return {
      ...cmd,
      supportedPlatforms: Array.isArray(cmd.supportedPlatforms) ? [...cmd.supportedPlatforms] : [],
      params: (cmd.params || []).map(p => ({
        name: p.name,
        type: p.type,
        description: p.description,
        optional: !!p.optional,
        repeatable: !!p.repeatable,
        isVariable: !!p.isVariable,
        isArray: !!p.isArray,
      })),
    }
  }

  getAllCommands(targetPlatform?: string): LibraryCommand[] {
    const platform = normalizeTargetPlatform(targetPlatform)
    const cacheKey = platform || ''
    const cached = this.allCommandsCache.get(cacheKey)
    if (cached) return cached

    const loadedLibraries = this.getLoadedLibrariesForTarget(platform)
    const loadedYcmdCommands = loadedLibraries
      .flatMap(lib => getYcmdCommands(dirname(lib.filePath), platform).filter(cmd => cmd.libraryFileName === lib.name))
    const commands: LibraryCommand[] = loadedYcmdCommands.map(cmd => this.mapYcmdCommand(cmd))

    const deduped = new Map<string, LibraryCommand>()
    for (const command of commands) {
      if (command.isHidden) continue
      const key = command.isMember ? command.ownerTypeName + '.' + command.name : command.name
      const previous = deduped.get(key)
      if (!previous || (previous.interfaceOnly && !command.interfaceOnly)
          || (previous.libraryFileName === 'eapi' && command.libraryFileName === 'krnln' && ['取图片宽度', '取图片高度'].includes(key))) deduped.set(key, command)
      for (const alias of command.aliases || []) {
        const aliasKey = command.isMember ? command.ownerTypeName + '.' + alias : alias
        if (!deduped.has(aliasKey)) deduped.set(aliasKey, { ...command, name: alias })
      }
    }
    const result = Array.from(deduped.values())
    this.allCommandsCache.set(cacheKey, result)
    return result
  }

  getAllDataTypes(targetPlatform?: string): LibraryDataType[] {
    return this.getLoadedLibrariesForTarget(targetPlatform)
      .flatMap(lib => this.getLibraryMetadata(lib.name)?.dataTypes || [])
  }

  getLibInfo(name: string): LibraryInfo | null {
    if (this.libraries.length === 0) this.scan()
    const isCoreLibrary = this.isCore(name) || name === CORE_LIBRARY_NAME
    const item = this.libraries.find(lib => lib.name === name || lib.libName === name)
    if (item?.loadError) return null
    const libraryId = item?.name || name
    const commands = (item ? getYcmdCommands(dirname(item.filePath)) : [])
      .filter(cmd => cmd.libraryFileName === libraryId)
      .map(cmd => this.mapYcmdCommand(cmd))
    const metadata = this.getLibraryMetadata(libraryId)

    if (commands.length === 0 && !metadata) return null

    const displayMeta = item ? { libName: item.libName || item.name, version: item.version || '-', cmdCount: item.cmdCount || 0 } : this.getLibraryDisplayMeta().get(libraryId)
    return {
      name: isCoreLibrary ? CORE_LIBRARY_NAME : (displayMeta?.libName || name),
      guid: metadata?.guid || '-',
      version: displayMeta?.version || '-',
      description: metadata?.description || (isCoreLibrary ? '系统核心支持库命令与元数据由支持库清单提供。' : '由 ycmd 清单生成'),
      author: metadata?.author || '-',
      zipCode: '-',
      address: '-',
      phone: '-',
      qq: metadata?.qq || '-',
      email: metadata?.email || '-',
      homePage: metadata?.homePage || '-',
      otherInfo: metadata?.otherInfo || '-',
      fileName: libraryId,
      commands,
      dataTypes: metadata?.dataTypes || [],
      constants: metadata?.constants || [],
      windowUnits: metadata?.windowUnits || [],
    }
  }

  getAllWindowUnits(targetPlatform?: string, controlLibraries: string[] = []): LibraryWindowUnit[] {
    // 导入工程只补充本次查询的控件元数据，不修改用户加载列表或其他工程的可见控件。
    const libraries = this.getLoadedLibrariesForTarget(targetPlatform)
    const wanted = new Set(controlLibraries.map(normalizeControlLibraryId).filter(Boolean))
    if (wanted.size) {
      for (const lib of this.libraries) {
        if (lib.loaded || lib.interfaceOnly || lib.loadError || !wanted.has(normalizeControlLibraryId(lib.name))) continue
        if (this.librarySupportsTargetPlatform(lib, targetPlatform) && !this.validateForLoad(lib)) libraries.push(lib)
      }
    }
    return libraries.filter(lib => !lib.interfaceOnly)
      .flatMap(lib => this.getLibraryMetadata(lib.name)?.windowUnits || [])
  }

  findStaticLib(_name: string, _arch: string): string | null {
    return null
  }

  /** 已加载支持库在目标平台上的实现语言（编译器据此判断能否编译这些库，设计稿 §6.5） */
  getLoadedImplementationLanguages(targetPlatform?: string): Array<{ library: string; languages: string[] }> {
    const platform = normalizeTargetPlatform(targetPlatform)
    if (this.libraries.length === 0) this.scan()
    const result: Array<{ library: string; languages: string[] }> = []
    for (const lib of this.getLoadedLibrariesForTarget(platform)) {
      if (lib.interfaceOnly) continue
      const registry = scanYcmdRegistry(dirname(lib.filePath))
      const scanned = registry.libraries.find(item => item.name === lib.name)
      if (!scanned) continue
      const languages = new Set<string>()
      for (const item of scanned.manifests) {
        if (!item.valid || !item.manifest) continue
        const impls = [item.manifest.implementations, ...((item.manifest.commands ?? []) as Array<{ implementations?: typeof item.manifest.implementations }>).map(c => c.implementations)]
        for (const impl of impls) {
          const target = platform ? impl?.[platform] : (impl?.windows ?? impl?.linux ?? impl?.macos)
          if (target?.entry) languages.add(languageOfImplementation(target.entry, target.language))
        }
      }
      result.push({ library: lib.name, languages: [...languages] })
    }
    return result
  }

  getLoadedLibraryFiles(targetPlatform?: string): Array<{ name: string; libraryPath: string; libName: string }> {
    const platform = normalizeTargetPlatform(targetPlatform)
    if (this.libraries.length === 0) this.scan()

    const result: Array<{ name: string; libraryPath: string; libName: string }> = []
    const seen = new Set<string>()

    for (const lib of this.getLoadedLibrariesForTarget(platform)) {
      if (lib.interfaceOnly || lib.sdkFingerprint) continue
      const registry = scanYcmdRegistry(dirname(lib.filePath))
      const scanned = registry.libraries.find(item => item.name === lib.name)
      if (!scanned) continue

      for (const item of scanned.manifests) {
        if (!item.valid || !item.manifest) continue
        const entries: string[] = []
        const pickEntry = (implementations: typeof item.manifest.implementations | undefined): string | undefined => {
          if (platform) return implementations?.[platform]?.entry
          return implementations?.windows?.entry
            || implementations?.linux?.entry
            || implementations?.macos?.entry
            || implementations?.android?.entry
            || implementations?.ios?.entry
            || implementations?.harmony?.entry
        }

        const manifestEntry = pickEntry(item.manifest.implementations)
        if (manifestEntry) entries.push(manifestEntry)

        if (Array.isArray(item.manifest.commands)) {
          for (const command of item.manifest.commands) {
            if (!command || typeof command !== 'object' || '__section' in command) continue
            const commandEntry = pickEntry(command.implementations || item.manifest.implementations)
            if (commandEntry) entries.push(commandEntry)
          }
        }

        for (const entry of entries) {
          const implementationPath = resolve(dirname(item.filePath), entry)
          if (seen.has(implementationPath)) continue
          try {
            if (!existsSync(implementationPath) || !statSync(implementationPath).isFile()) continue
          } catch {
            continue
          }

          seen.add(implementationPath)
          result.push({
            name: lib.name,
            libraryPath: implementationPath,
            libName: lib.libName || lib.name,
          })
        }
      }
    }

    return result
  }
}

export const libraryManager = new LibraryManager()
import { parseWindowUiPreviewTheme, type WindowControlAdapter, type WindowUiPreviewTheme } from '../shared/plugin/windowUiProviders'
