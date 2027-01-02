import { ActivityIcon } from './workbench/skins/WorkbenchIcon'
import { projectDocuments } from './workbench/skins/projectNavigation'
import type { WorkspaceIndex } from './languages/eyc/workspaceIndex'
import { tableLineMap } from './components/Editor/editorBlocksModelShared'
import { querySymbol } from './languages/eyc/symbolIndex'
import { sourcePathKey } from './languages/eyc/projectCallables'
import { queryLibrary } from './workbench/agentLibrary'
import { appendEvent, changeForm, readProperty, resolveUnit } from './workbench/agentDesigner'
import type { OpenCodeToolResult } from '../../shared/openCode'
import { eycToInternalFormat, eycToYiFormat } from './components/Editor/eycFormat'
import { GitPanel } from './components/Git/GitPanel'
import type { GitOutcome } from '../../shared/git'
import { PluginBrowser } from './components/PluginManagerDialog/PluginManagerDialog'
import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { findWindowControlUnit, windowUnitKey } from '../../shared/plugin/windowControls'
import { createPortal } from 'react-dom'
import TitleBar from './components/TitleBar/TitleBar'
import Toolbar from './components/Toolbar/Toolbar'
import type { TreeNode, ProjectNodeAction } from './components/Sidebar/Sidebar'
import { computeUnusedSubNames } from './components/Sidebar/unusedSubUtils'
import Icon, { IconStyleContext } from './components/Icon/Icon'
import Editor, { type EditorTab, type EditorHandle } from './components/Editor/Editor'
import { addSnapshotValue, evaluateWatch } from '../../shared/debugExpression'
import OutputPanel, { type OutputMessage, type CommandDetail, type FileProblem, type DebugPauseState } from './components/OutputPanel/OutputPanel'
import StatusBar from './components/StatusBar/StatusBar'
import { LibraryBrowser } from './components/LibraryDialog/LibraryDialog'
import { LibraryViewer } from './components/LibraryDialog/LibraryViewer'
import NewProjectDialog from './components/NewProjectDialog/NewProjectDialog'
import EProjectImportDialog, { type EProjectImportDialogSubmit } from './components/EProjectImportDialog/EProjectImportDialog'
import ThemeSettingsDialog from './components/ThemeSettingsDialog/ThemeSettingsDialog'
import ThemeManager from './components/ThemeManager/ThemeManager'
import SettingsDialog from './components/SettingsDialog/SettingsDialog'
import AboutDialog from './components/AboutDialog/AboutDialog'
import CommunityAccount from './components/CommunityAccount/CommunityAccount'
import { agentProjectInfo, createProjectTool } from '../../shared/agentProject'
import AIAssistantPanel from './components/AIAssistantPanel/AIAssistantPanel'
import { applyDesign, createFormTab, documentText, formSnapshot } from './languages/eyc/formDocument'
import type { SelectionTarget, DesignForm, LibWindowUnit } from './components/Editor/VisualDesigner'
import { parseLines, splitCSV, unquote } from './components/Editor/eycBlocks'
import { mediaSymbol } from './components/Sidebar/ProjectTreeIcon'
import { resolveControlMethodDetail } from './components/Editor/editorCoreUtils'
import { type RuntimePlatform } from './utils/shortcuts'
import { documentVersion, DOCUMENT_VERSION_STALE } from '../../shared/plugin/documentVersion'
import { isBuildOutput, type BuildTarget } from '../../shared/buildTargets'
import { availableWorkbenchCommands, useCommandHandlers, executeCommand, executeLocalCommand, executeLegacyAction, dispatchKeybinding, onPluginMessage, getEnabledManifests, useEnabledManifests, usePluginModel } from './workbench/commands'
import { runAgentTask, createProjectPathHelpers, collectEditableFiles, type AgentTaskResult, type AgentToolTrace, type AgentToolContext } from './workbench/aiAgent'
import { collectAITools } from '../../shared/plugin/aiContributions'
import { mountIdeActionLogger } from './utils/ideActionLogger'
import {
  BUILTIN_DARK_THEME_ID,
  createDefaultThemeTokenPayload,
  resolveThemeTokenPayload,
  validateCustomThemeName,
  type SaveAsCustomThemeResult,
  type ThemeDefinition,
  type ThemeImportConflictDecision,
  type ThemeImportValidationDiagnostic,
  type ThemeConfigV2,
  type ThemeTokenPayload
} from '../../shared/theme'
import { createThemeDraftSession, type ThemeDraftSession } from '../../shared/theme-draft'
import { THEME_TOKEN_GROUPS, DEFAULT_THEME_GROUP_GRADIENT, buildThemeGradientCss, type FlowLineMode, type FlowLineMultiConfig, type ThemeGradientsConfig, type ThemeGradientType, type ThemeTokenGroupId } from '../../shared/theme-tokens'
import { DEFAULT_IDE_SETTINGS, resolveIDESettings, type IDESettings } from '../../shared/settings'
import { collectCompilers } from '../../shared/plugin/compilerContributions'
import { DockArea } from './workbench/layout/DockArea'
import { debugFileKey } from './components/Editor/documentView'
import { showAccount } from './components/CommunityAccount/Quota'
import { watchAppearance } from './workbench/skins/appearance'
import { SkinWelcome } from './workbench/skins/Welcome'
import { SkinToolbar } from './workbench/skins/SkinToolbar'
import { SkinManager } from './workbench/skins/SkinManager'
import { useSkins, followCurrentTheme, usesSkinColors } from './workbench/skins/useSkins'
import type { SkinPalette } from '../../shared/skin'
import { LayoutDialog } from './workbench/layout/LayoutDialog'
import { commandState, recallWindows, resetLayout } from './workbench/layout/controls'
import { visible } from './workbench/layout/profiles'
import { useUiLayoutStore, type SidebarTab } from './stores/uiLayoutStore'
import { useSettingsStore } from './stores/settingsStore'
import { setCursorPos } from './stores/cursorPosStore'
import type { AIPermission, AIChatMessage, AIChatTool, AIChatWithToolsResult, AIEditResult, AISupportedModel } from '../../shared/ai'
import type { EProjectImportConflictAction } from '../../shared/eprojectImport'
import './App.css'

type ProjectSessionState = {
  openTabs: string[]
  activeTabPath?: string
}

type RecentOpenedItem = {
  type: 'project' | 'file'
  path: string
  label: string
}

type DebugBreakAccumulator = {
  native?: boolean
  frame?: number
  binding?: import('../../shared/debugExpression').DebugSlot
  frames: NonNullable<DebugPauseState['frames']>
  file: string
  line: number
  variables: DebugPauseState['variables']
}

type ThemeDraftCloseIntent = 'close-button' | 'overlay' | 'escape' | 'app-exit'
type ThemeDraftCloseDecision = 'save' | 'discard' | 'continue'
type ThemeLifecycleSyncPayload = {
  config: ThemeConfigV2
  themes: string[]
  currentTheme: string
}
type ThemeManagerImportPrepareResult =
  | { status: 'canceled' }
  | { status: 'invalid'; diagnostics: ThemeImportValidationDiagnostic[] }
  | { status: 'conflict'; importedTheme: ThemeDefinition; existingThemeId: string; allowedDecisions: ThemeImportConflictDecision['decision'][] }
  | { status: 'ready'; importedTheme: ThemeDefinition; targetThemeId: string }

type EProjectImportDialogState = {
  eFilePath: string
  projectName: string
  targetDir: string
  targetExists: boolean
  needsPassword: boolean
  passwordInvalid: boolean
  passwordHint?: string
  conflictAction?: EProjectImportConflictAction
  busy: boolean
  error?: string
}

const RECENT_OPENED_KEY = 'ycide.recentOpened.v1'
// 活动栏方向 / AI 面板开关的持久化 key 已随状态迁入 stores/uiLayoutStore.ts
const LAST_FOLDER_KEY = 'ycide.lastFolder.v1'
const LAST_PROJECT_EPP_KEY = 'ycide.lastProject.epp.v1'
const MAX_RECENT_OPENED = 10
const DEFAULT_FILE_ENCODING = 'UTF-8'
const FILE_ENCODING_OPTIONS = [
  'UTF-8',
  'UTF-8 BOM',
  'GB18030',
  'GBK',
  'Big5',
  'Shift_JIS',
  'UTF-16LE',
  'UTF-16BE',
  'Windows-1252',
]
const REQUIRED_THEME_COLOR_KEYS = [
  '--bg-primary',
  '--bg-secondary',
  '--bg-tertiary',
  '--bg-input',
  '--border-color',
  '--text-primary',
  '--text-secondary',
  '--accent',
  '--titlebar-bg',
  '--statusbar-bg',
]

const BUILTIN_LIGHT_THEME_ID = '默认浅色'

function isBuiltinThemeId(themeId: string): boolean {
  return themeId === BUILTIN_LIGHT_THEME_ID || themeId === BUILTIN_DARK_THEME_ID
}

const DEFAULT_THEME_TOKEN_PAYLOAD = createDefaultThemeTokenPayload()
const FLOW_LINE_TOKEN_KEYS = (THEME_TOKEN_GROUPS.find(group => group.id === 'flow-line')?.items || []).map(item => item.tokenKey)

type TargetPlatform = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'harmony'
type TargetArch = 'x64' | 'x86' | 'arm64'
type ActivityBarSide = 'left' | 'right'

const SIDEBAR_ACTIVITIES = [
  { id: 'project', label: '项目管理器', icon: 'resource-view' },
  { id: 'library', label: '支持库', icon: 'library' },
  { id: 'property', label: '属性', icon: 'property' },
] as const satisfies ReadonlyArray<{ id: SidebarTab; label: string; icon: string }>

function normalizeTargetPlatform(value?: string | null): TargetPlatform {
  const normalized = (value || '').trim().toLowerCase()
  if (normalized === 'macos' || normalized === 'darwin' || normalized === 'mac' || normalized === 'osx') return 'macos'
  if (normalized === 'linux') return 'linux'
  if (normalized === 'android') return 'android'
  if (normalized === 'ios' || normalized === 'iphone' || normalized === 'ipad') return 'ios'
  if (normalized === 'harmony' || normalized === 'harmonyos' || normalized === 'openharmony') return 'harmony'
  if (normalized === 'windows' || normalized === 'win32') return 'windows'
  if (normalized === 'x64' || normalized === 'x86' || normalized === 'arm64') return 'windows'
  return 'windows'
}

function tryParseJsonBlockText(text: string): unknown {
  const trimmed = (text || '').trim()
  if (!trimmed) return null

  if (trimmed.startsWith('```')) {
    const firstBreak = trimmed.indexOf('\n')
    const lastFence = trimmed.lastIndexOf('```')
    if (firstBreak >= 0 && lastFence > firstBreak) {
      const body = trimmed.slice(firstBreak + 1, lastFence).trim()
      try {
        return JSON.parse(body)
      } catch {
        return null
      }
    }
  }

  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

function normalizeTargetArch(value?: string | null): TargetArch {
  const normalized = (value || '').trim().toLowerCase()
  if (normalized === 'x86') return 'x86'
  if (normalized === 'arm64') return 'arm64'
  return 'x64'
}

function coerceArchByPlatform(platform: TargetPlatform, arch: TargetArch): TargetArch {
  if (platform === 'macos' || platform === 'android' || platform === 'ios' || platform === 'harmony') return 'arm64'
  return arch
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function inferAIEditableLanguage(filePath: string): EditorTab['language'] | null {
  const ext = (filePath.split('.').pop() || '').toLowerCase()
  if (ext === 'ecc') return 'eyc'
  if (ext === 'eyc' || ext === 'egv' || ext === 'ecs' || ext === 'edt' || ext === 'ell' || ext === 'erc') return ext
  return null
}
function inferStandaloneTextLanguage(filePath: string): string {
  const ext = (filePath.split('.').pop() || '').toLowerCase()
  if (!ext) return 'plaintext'
  const map: Record<string, string> = {
    txt: 'plaintext',
    md: 'markdown',
    json: 'json',
    js: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    less: 'less',
    xml: 'xml',
    yml: 'yaml',
    yaml: 'yaml',
    ini: 'ini',
    toml: 'ini',
    c: 'c',
    h: 'cpp',
    cpp: 'cpp',
    cxx: 'cpp',
    cc: 'cpp',
    hpp: 'cpp',
    hxx: 'cpp',
    cs: 'csharp',
    java: 'java',
    kt: 'kotlin',
    go: 'go',
    rs: 'rust',
    py: 'python',
    php: 'php',
    rb: 'ruby',
    sh: 'shell',
    bash: 'shell',
    ps1: 'powershell',
    bat: 'bat',
    cmd: 'bat',
    sql: 'sql',
  }
  return map[ext] || 'plaintext'
}

function isAIEditableFile(filePath: string): boolean {
  return inferAIEditableLanguage(filePath) !== null
}

function toFileEncodingMapKey(filePath: string): string {
  return (filePath || '').replace(/\\/g, '/').toLowerCase()
}

function computeTitlebarHeight(menuFontSize: number): number {
  const lineHeight = Math.ceil(menuFontSize * 1.35)
  return Math.round(clampNumber(lineHeight + 14, 30, 64))
}

function computeToolbarHeight(iconSize: number): number {
  return Math.round(clampNumber(iconSize * 1.5 + 12, 30, 68))
}

function normalizeResourceTableContent(raw: string): string {
  const nonEmptyLines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(line => line.trim() !== '')
    .map(line => line.replace(/^(\s*)\.常量\b/, '$1.资源'))

  if (nonEmptyLines.length === 0) return '.版本 2\n'

  return `${nonEmptyLines.join('\n')}\n`
}

function extractAssemblyLabel(content: string): string | null {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
  for (const line of lines) {
    const m = /^\s*\.程序集\s+([^,\s，]+)/.exec(line)
    if (!m) continue
    const name = (m[1] || '').trim()
    if (name) return name
  }
  return null
}

function stripFileExtension(fileName: string): string {
  const name = (fileName || '').trim()
  if (!name) return name
  const idx = name.lastIndexOf('.')
  if (idx <= 0) return name
  return name.slice(0, idx)
}

function buildProjectRootId(projectDir: string): string {
  return `root:${(projectDir || '').replace(/\\/g, '/').toLowerCase()}`
}

function isFilePathInProject(filePath: string | undefined, projectDir: string): boolean {
  if (!filePath || !projectDir) return false
  const normalize = (text: string) => text.replace(/\//g, '\\').replace(/[\\]+$/, '').toLowerCase()
  const normalizedPath = normalize(filePath)
  const normalizedDir = normalize(projectDir)
  return normalizedPath === normalizedDir || normalizedPath.startsWith(`${normalizedDir}\\`)
}

function isEditorTabModifiedSnapshot(tab: EditorTab): boolean {
  return documentText(tab) !== tab.savedValue
}

function normalizeProjectPathForCompare(path: string): string {
  return (path || '').replace(/\//g, '\\').replace(/[\\]+$/, '').toLowerCase()
}

const DLL_DECL_PREFIX = '.DLL\u547D\u4EE4 '
const PTRCMD_DECL_PREFIX = '.\u6307\u9488\u547D\u4EE4 '
const PARAM_DECL_PREFIX = '.\u53C2\u6570 '
const FLAG_OPTIONAL = '\u53EF\u7A7A'
const FLAG_BYREF = '\u4F20\u5740'
const FLAG_ARRAY = '\u6570\u7EC4'
const CATEGORY_DLL = 'DLL\u547D\u4EE4'
const LIB_CURRENT_PROJECT = '\u5F53\u524D\u9879\u76EE'
const DLL_DESC_BASE = 'DLL\u547D\u4EE4'
const NOT_FOUND_DESC = '\u672A\u5728\u5DF2\u52A0\u8F7D\u7684\u652F\u6301\u5E93\u4E2D\u627E\u5230\u6B64\u547D\u4EE4'

type ProjectDllCommandHint = {
  name: string
  returnType: string
  description: string
  params: CommandDetail['params']
  // .指针命令：通过函数地址间接调用
  isIndirect?: boolean
}

const PTRCMD_CATEGORY = '指针命令'

function ptrCmdImplicitHintParam(): CommandDetail['params'][number] {
  return {
    name: '函数地址',
    type: '长整数型',
    description: '要调用的函数指针地址（如 指针到长整数 从函数表中读出的值）',
    optional: false,
    isVariable: false,
    isArray: false,
  }
}

function splitDeclCsv(text: string): string[] {
  const result: string[] = []
  let cur = ''
  let inQuote = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuote) {
      cur += ch
      if (ch === '"' || ch === '\u201d') inQuote = false
      continue
    }
    if (ch === '"' || ch === '\u201c') {
      inQuote = true
      cur += ch
      continue
    }
    if (ch === ',' || ch === '\uFF0C') {
      result.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  result.push(cur.trim())
  return result
}

function unquoteDeclField(value: string): string {
  const trimmed = (value || '').trim()
  if (!trimmed) return ''
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith('\u201c') && trimmed.endsWith('\u201d'))) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function normalizeLookupCommandName(raw: string): string {
  let name = (raw || '').replace(/[\u200B\u200C\u200D\u2060]/g, '').trim()
  if (!name) return ''
  const fullParen = name.indexOf('\uFF08')
  if (fullParen >= 0) name = name.slice(0, fullParen).trim()
  const asciiParen = name.indexOf('(')
  if (asciiParen >= 0) name = name.slice(0, asciiParen).trim()
  if (name.includes('\u3002')) name = name.split('\u3002').pop() || name
  if (name.includes('.')) name = name.split('.').pop() || name
  return name.trim()
}

function parseProjectDllCommands(content: string, out: Map<string, ProjectDllCommandHint>, overwrite: boolean): void {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
  let currentName = ''

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, '').trim()
    if (!line || line.startsWith("'") || line.startsWith('//')) continue

    if (line.startsWith(DLL_DECL_PREFIX)) {
      const fields = splitDeclCsv(line.slice(DLL_DECL_PREFIX.length))
      const name = normalizeLookupCommandName(fields[0] || '')
      if (!name) {
        currentName = ''
        continue
      }

      if (!out.has(name) || overwrite) {
        out.set(name, {
          name,
          returnType: (fields[1] || '').trim(),
          description: unquoteDeclField(fields.length > 5 ? fields.slice(5).join(',').trim() : ''),
          params: [],
        })
      }
      currentName = name
      continue
    }

    if (line.startsWith(PTRCMD_DECL_PREFIX)) {
      const fields = splitDeclCsv(line.slice(PTRCMD_DECL_PREFIX.length))
      const name = normalizeLookupCommandName(fields[0] || '')
      if (!name) {
        currentName = ''
        continue
      }

      if (!out.has(name) || overwrite) {
        out.set(name, {
          name,
          returnType: (fields[1] || '').trim(),
          description: unquoteDeclField(fields.length > 3 ? fields.slice(3).join(',').trim() : ''),
          params: [ptrCmdImplicitHintParam()],
          isIndirect: true,
        })
      }
      currentName = name
      continue
    }

    if (line.startsWith(PARAM_DECL_PREFIX)) {
      if (!currentName) continue
      const target = out.get(currentName)
      if (!target) continue

      const fields = splitDeclCsv(line.slice(PARAM_DECL_PREFIX.length))
      const paramName = (fields[0] || '').trim()
      if (!paramName) continue

      const flags = (fields[2] || '').trim()
      target.params.push({
        name: paramName,
        type: (fields[1] || '').trim(),
        description: unquoteDeclField(fields.length > 3 ? fields.slice(3).join(',').trim() : ''),
        optional: flags.includes(FLAG_OPTIONAL),
        isVariable: flags.includes(FLAG_BYREF),
        isArray: flags.includes(FLAG_ARRAY),
      })
      continue
    }

    // 允许 DLL 声明与参数之间插入“.版本 2”分隔行
    if (line.startsWith('.\u7248\u672C ')) continue
    if (line.startsWith('.')) currentName = ''
  }
}

function parseProjectDllCommandsByParsedLines(content: string, out: Map<string, ProjectDllCommandHint>, overwrite: boolean): void {
  const parsed = parseLines(content || '')
  let currentName = ''

  for (const ln of parsed) {
    if (ln.type === 'dll') {
      const name = normalizeLookupCommandName((ln.fields[0] || '').trim())
      if (!name) {
        currentName = ''
        continue
      }

      if (!out.has(name) || overwrite) {
        out.set(name, {
          name,
          returnType: (ln.fields[1] || '').trim(),
          description: unquoteDeclField(ln.fields.length > 5 ? ln.fields.slice(5).join(',').trim() : ''),
          params: [],
        })
      }
      currentName = name
      continue
    }

    if (ln.type === 'ptrCmd') {
      const name = normalizeLookupCommandName((ln.fields[0] || '').trim())
      if (!name) {
        currentName = ''
        continue
      }

      if (!out.has(name) || overwrite) {
        out.set(name, {
          name,
          returnType: (ln.fields[1] || '').trim(),
          description: unquoteDeclField(ln.fields.length > 3 ? ln.fields.slice(3).join(',').trim() : ''),
          params: [ptrCmdImplicitHintParam()],
          isIndirect: true,
        })
      }
      currentName = name
      continue
    }

    if (ln.type === 'subParam') {
      if (!currentName) continue
      const target = out.get(currentName)
      if (!target) continue

      const paramName = (ln.fields[0] || '').trim()
      if (!paramName) continue
      const flags = (ln.fields[2] || '').trim()
      target.params.push({
        name: paramName,
        type: (ln.fields[1] || '').trim(),
        description: unquoteDeclField(ln.fields.length > 3 ? ln.fields.slice(3).join(',').trim() : ''),
        optional: flags.includes(FLAG_OPTIONAL),
        isVariable: flags.includes(FLAG_BYREF),
        isArray: flags.includes(FLAG_ARRAY),
      })
      continue
    }

    if (ln.type === 'version' || ln.type === 'supportLib') continue
    if (ln.type !== 'blank' && ln.type !== 'comment' && ln.type !== 'code') currentName = ''
  }
}

const hintCache = new WeakMap<{ text: string }, CommandDetail[]>()
function sourceHints(source: { text: string }): CommandDetail[] {
  const cached = hintCache.get(source)
  if (cached) return cached
  const parsed = parseLines(source.text)
  const candidates: CommandDetail[] = []
  let assembly = ''
  for (let i = 0; i < parsed.length; i++) {
    const ln = parsed[i]
    if (ln.type === 'assembly') { assembly = (ln.fields[0] || '').trim(); continue }
    if (ln.type !== 'sub') continue
    const f = ln.fields
    const name = (f[0] || '').trim()
    if (!name) continue
    const params: CommandDetail['params'] = []
    for (let j = i + 1; j < parsed.length; j++) {
      const next = parsed[j]
      if (next.type === 'blank' || next.type === 'comment') continue
      if (next.type !== 'subParam') break
      const pf = next.fields
      const pName = (pf[0] || '').trim()
      if (!pName) continue
      const flags = (pf[2] || '').trim()
      params.push({
        name: pName,
        type: (pf[1] || '').trim() || '整数型',
        description: pf.slice(3).map(part => part.trim()).filter(Boolean).join(', '),
        optional: flags.includes('可空'),
        isVariable: flags.includes('传址') || flags.includes('参考'),
        isArray: flags.includes('数组'),
      })
    }
    const remark = f.slice(3).map(part => part.trim()).filter(Boolean).join(', ')
    candidates.push({
      name,
      englishName: '',
      description: remark || '用户子程序',
      returnType: (f[1] || '').trim(),
      category: '子程序',
      libraryName: '当前源码',
      assemblyName: assembly || undefined,
      isEventSubroutine: false,
      eventDescription: '',
      params,
    })
  }
  hintCache.set(source, candidates)
  return candidates
}

async function findProjectDllDetail(
  lookupName: string,
  projectDir: string,
  tabs: EditorTab[],
  joinPath: (dir: string, fileName: string) => string,
): Promise<CommandDetail | null> {
  const dllMap = new Map<string, ProjectDllCommandHint>()

  for (const tab of tabs) {
    if (!tab?.value) continue
    if (tab.language === 'ell' || tab.language === 'eyc' || tab.language === 'egv' || tab.language === 'ecs' || tab.language === 'edt' || tab.language === 'erc') {
      parseProjectDllCommandsByParsedLines(tab.value, dllMap, true)
      parseProjectDllCommands(tab.value, dllMap, true)
    }
  }

  if (projectDir) {
    const openedPaths = new Set(
      tabs
        .filter(t => !!t.filePath)
        .map(t => (t.filePath || '').replace(/\//g, '\\').toLowerCase()),
    )

    const files = await window.api?.file?.readDir(projectDir) as string[] | undefined
    if (files) {
      for (const f of files) {
        if (!f.toLowerCase().endsWith('.ell')) continue
        const fp = joinPath(projectDir, f)
        if (openedPaths.has(fp.replace(/\//g, '\\').toLowerCase())) continue
        const content = await window.api?.project?.readFile(fp)
        if (!content) continue
        parseProjectDllCommandsByParsedLines(content, dllMap, false)
        parseProjectDllCommands(content, dllMap, false)
      }
    }
  }

  const dll = dllMap.get(lookupName)
  if (!dll) return null

  const descBase = dll.isIndirect ? PTRCMD_CATEGORY : DLL_DESC_BASE
  return {
    name: dll.name,
    englishName: '',
    description: dll.description || (dll.returnType ? `${descBase}\uFF08\u8FD4\u56DE\uFF1A${dll.returnType}\uFF09` : descBase),
    returnType: dll.returnType || '',
    category: dll.isIndirect ? PTRCMD_CATEGORY : CATEGORY_DLL,
    libraryName: LIB_CURRENT_PROJECT,
    params: dll.params,
  }
}

// 纯路径工具：放在模块级以保持引用稳定（组件内定义会让依赖它们的 useCallback 每次渲染都失效）
function getBaseName(filePath: string): string {
  const parts = (filePath || '').split(/[\\/]/)
  return parts[parts.length - 1] || filePath
}

function getDirName(filePath: string): string {
  const normalized = (filePath || '').replace(/[\\/]+$/, '')
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'))
  return idx >= 0 ? normalized.slice(0, idx) : ''
}

// 文件主名（去目录去扩展名）。用于「活动文件是否就是报错文件」的判定：窗口的代码(.eyc)与
// 窗体(.efw)同主名同源，活动标签可能是任一扩展名，按主名比较才不会漏配。
function getFileStem(filePath: string): string {
  return getBaseName(filePath).replace(/\.[^.]+$/, '')
}

// 从编译报错文本里解析「文件:行号」定位（如「错误: 选题窗口.eyc:103 命令…」）。
// 扩展名限定为源码类型（eyc/egv/ecs/edt/ell），避免把无关的“冒号+数字”误判成定位。
// 行号是文本模式行号，交给 openFileByPath→navigateToLine 定位到对应表格行。
const BUILD_ERROR_LOC_RE = /([^\s:：]+\.(?:eyc|egv|ecs|edt|ell)):(\d+)/i
// zig 编译错误回溯成的中文格式（无冒号）：「选题窗口.eyc 第 253 行」——与签名错误的「文件:行号」并列支持，
// 否则这类 C++ 编译错报出来点不动、也不显示表格行号。
const BUILD_ERROR_LOC_CN_RE = /([^\s:：]+\.(?:eyc|egv|ecs|edt|ell))\s*第\s*(\d+)\s*行/
function parseBuildErrorLocation(text: string): { file: string; line: number; raw: string } | null {
  const match = BUILD_ERROR_LOC_RE.exec(text || '') || BUILD_ERROR_LOC_CN_RE.exec(text || '')
  if (!match) return null
  const line = Number.parseInt(match[2], 10)
  if (!Number.isFinite(line) || line <= 0) return null
  return { file: match[1], line, raw: match[0] }
}

function App(): React.JSX.Element {
  const runtimePlatform = (window.api?.system?.getRuntimePlatform?.() ?? 'windows') as RuntimePlatform
  const pathSeparator = runtimePlatform === 'windows' ? '\\' : '/'
  const joinPath = useCallback((dir: string, fileName: string): string => {
    const normalizedDir = (dir || '').replace(/[\\/]+$/, '')
    const normalizedFileName = (fileName || '').replace(/^[\\/]+/, '')
    return `${normalizedDir}${pathSeparator}${normalizedFileName}`
  }, [pathSeparator])
  // 布局/弹窗状态已迁入 uiLayoutStore（Zustand），变量名保持不变以兼容下方代码
  const sidebarWidth = useUiLayoutStore(s => s.sidebarWidth)
  const layout = useUiLayoutStore(s => s.layout)
  const reveal = useUiLayoutStore(s => s.reveal)
  const setShowOutput = useUiLayoutStore(s => s.setShowOutput)
  const showNewProject = useUiLayoutStore(s => s.showNewProject)
  const setShowNewProject = useUiLayoutStore(s => s.setShowNewProject)
  const [showThemeSettings, setShowThemeSettings] = useState(false)
  const showThemeManager = useUiLayoutStore(s => s.showThemeManager)
  const setShowThemeManager = useUiLayoutStore(s => s.setShowThemeManager)
  const showSettings = useUiLayoutStore(s => s.showSettings)
  const setShowSettings = useUiLayoutStore(s => s.setShowSettings)
  const [libraryDraft,setLibraryDraft]=useState('')
  const showAIPanel = useUiLayoutStore(s => s.showAIPanel)
  const toggleAIPanel = useUiLayoutStore(s => s.toggleAIPanel)
  const hasOpenedAI = useRef(false)
  if (showAIPanel) hasOpenedAI.current = true
  const ideSettings = useSettingsStore(s => s.ideSettings)
  // 插件命令处理函数里读最新设置用
  const ideSettingsRef = useRef(ideSettings)
  ideSettingsRef.current = ideSettings
  const setIdeSettings = useSettingsStore(s => s.setIdeSettings)
  const plugins = usePluginModel()
  const manifests = useEnabledManifests()
  const gitEnabled = manifests.some(m => m.id === 'ycide.git' && m.builtin) && !!window.api?.git
  const [gitRoot, setGitRoot] = useState<HTMLDivElement | null>(null)
  const [themeListRoot, setThemeListRoot] = useState<HTMLDivElement | null>(null)
  const [themeManagerPortalRoot, setThemeManagerPortalRoot] = useState<HTMLElement | null>(null)
  const settingsWindowRef = useRef<Window | null>(null)
  const [settingsPortalRoot, setSettingsPortalRoot] = useState<HTMLElement | null>(null)
  const settingsBaselineRef = useRef<IDESettings>(DEFAULT_IDE_SETTINGS)
  const [themeRepairMessage, setThemeRepairMessage] = useState<string | null>(null)
  const sidebarCollapsed = useUiLayoutStore(s => s.sidebarCollapsed)
  const setSidebarCollapsed = useUiLayoutStore(s => s.setSidebarCollapsed)
  const [selection, setSelection] = useState<SelectionTarget>(null)
  const setSidebarTab = useUiLayoutStore(s => s.setSidebarTab)
  const [fileEncodingByPath, setFileEncodingByPath] = useState<Record<string, string>>({})

  const [openProjectFiles, setOpenProjectFiles] = useState<EditorTab[]>()
  // 新建资源(insert:resource)的串行队列:该动作是"读→改→await 写盘→upsertFile"异步链,
  // 快速连点时后一次会在前一次落盘前开跑(旧基线→重号/漏号),晚到的 upsertFile 还会用旧内容
  // 覆盖 tab.value(用户实测:表格"没变化/要点两次/先出资源6后出资源5/放慢就好")。排队后每次
  // 都基于前一次的产物,一次即成。
  const insertResourceChainRef = useRef<Promise<void>>(Promise.resolve())
  const [sourceIndex,setSourceIndex]=useState<WorkspaceIndex>()
  const [openEditorTabs, setOpenEditorTabs] = useState<EditorTab[]>([])
  const [projectTree, setProjectTree] = useState<TreeNode[]>([])
  useEffect(()=>{ window.dispatchEvent(new Event('ycide:project-index-change')) },[projectTree])
  const [currentProjectDir, setCurrentProjectDir] = useState<string>('')
  const [isProjectWorkspace, setIsProjectWorkspace] = useState<boolean>(false)
  const [eProjectImportDialog, setEProjectImportDialog] = useState<EProjectImportDialogState | null>(null)
  const projectSession = useRef(crypto.randomUUID())
  const currentProjectDirRef = useRef('')
  const editorRef = useRef<EditorHandle>(null)
  const [themeList, setThemeList] = useState<string[]>([])
  // 主题来源（内置 / 插件 / 自定义）：插件提供的主题与内置主题一样只读，修改时自动复制
  const [themeSources, setThemeSources] = useState<Record<string, 'builtin' | 'plugin' | 'custom'>>({})
  const themeSourcesRef = useRef(themeSources)
  const isReadonlyTheme = useCallback((themeId: string): boolean =>
    isBuiltinThemeId(themeId) || themeSourcesRef.current[themeId] === 'plugin', [])
  const [currentTheme, setCurrentTheme] = useState<string>('')
  const [themeManagerCommittedThemeId, setThemeManagerCommittedThemeId] = useState<string | null>(null)
  const [themeTokenValues, setThemeTokenValues] = useState<Record<string, string>>({ ...DEFAULT_THEME_TOKEN_PAYLOAD.tokenValues })
  const [themeFlowLine, setThemeFlowLine] = useState<ThemeTokenPayload['flowLine']>({ ...DEFAULT_THEME_TOKEN_PAYLOAD.flowLine })
  const [themeIconConfig, setThemeIconConfig] = useState<ThemeTokenPayload['icon']>({ ...DEFAULT_THEME_TOKEN_PAYLOAD.icon })
  const [themeGradients, setThemeGradients] = useState<ThemeGradientsConfig>({})
  // 上次主题写入根节点的颜色键集：切换到键更少的主题时清掉多余键，避免残留上一主题的值
  const appliedThemeColorKeysRef = useRef<Set<string>>(new Set())
  const [themeDraftSession, setThemeDraftSession] = useState<ThemeDraftSession | null>(null)
  const [themeSaveFeedback, setThemeSaveFeedback] = useState<string | null>(null)
  const [activeFileId, setActiveFileId] = useState<string | null>(null)
  const [outputMessages, setOutputMessages] = useState<OutputMessage[]>([])
  // 编译报错的「文本行→表格行」解析缓存：basename → { 文本行号: 表格行号 }。
  // 文本→表格映射只有“当前打开(活动)的那个文件”能拿到（getVisibleLineForSourceLine），
  // 所以每打开/跳转到一个报错文件就把它的报错行解析进来并累积保留（切走也不丢），
  // 输出面板据此把已打开文件的报错就地改写成「表格行(文本行)」，未打开的仍显示文本行。
  const [errorTableLines, setErrorTableLines] = useState<Record<string, Record<number, number>>>({})
  // 终端输出不再在 App 层累积（避免每块输出触发全量重渲染）；xterm 由 OutputPanel 直连 PTY。
  const [terminalCommands, setTerminalCommands] = useState<string[]>([])
  const [terminalRunning, setTerminalRunning] = useState(false)
  const aiActiveChatRequestIdsRef = useRef<Set<string>>(new Set())
  const aiCanceledChatRequestIdsRef = useRef<Set<string>>(new Set())
  const aiActiveEditRequestIdsRef = useRef<Set<string>>(new Set())
  const aiCanceledEditRequestIdsRef = useRef<Set<string>>(new Set())
  const [debugPause, setDebugPause] = useState<DebugPauseState | null>(null)
  const [debugDisplayLine, setDebugDisplayLine] = useState<number | null>(null)
  const [debugResumePending, setDebugResumePending] = useState(false)
  const [commandDetail, setCommandDetail] = useState<CommandDetail | null>(null)
  const commandCacheRef = useRef<Map<string, CommandDetail | null>>(new Map())
  const commandHintVersion = useRef(0)
  const [fileProblems, setFileProblems] = useState<FileProblem[]>([])
  const fileProblemsRef = useRef(fileProblems)
  fileProblemsRef.current = fileProblems
  const [designProblems, setDesignProblems] = useState<FileProblem[]>([])
  const openTabsRef = useRef<EditorTab[]>([])
  const activeFileIdRef = useRef<string | null>(null)
  // 全项目源码内容缓存（fileName → 内容），供"未调用子程序"标记在编辑时增量重算。
  // buildProjectTreeFromEpp 读盘时填充；handleOpenTabsChange 用标签页内存内容覆盖。
  const projectSourceContentsRef = useRef<Map<string, string>>(new Map())
  // 光标位置改用 ref + 独立 store（cursorPosStore），避免每次点击/按键都重渲染整个 App。
  // ref 供键盘快捷键（断点/运行到光标）同步读取；状态栏 Ln/Col 通过 store 订阅。
  const cursorRef = useRef<{ line?: number; sourceLine?: number; column?: number }>({})
  const [docType, setDocType] = useState('')
  const [isCompiling, setIsCompiling] = useState(false)
  // 编译环境预热状态：未就绪时禁用运行/编译按钮（首次使用需构建 zig 缓存，详见 compilerWarmup.ts）
  const [warmupState, setWarmupState] = useState<{ phase: string; message: string; elapsedMs?: number }>({ phase: 'idle', message: '' })
  const [showAbout, setShowAbout] = useState(false)
  const isCompilingRef = useRef(false)
  useEffect(() => { isCompilingRef.current = isCompiling }, [isCompiling])
  // 订阅编译环境预热状态（主进程启动即在后台检查/预热）
  useEffect(() => {
    type WarmState = { phase: string; message: string; elapsedMs?: number }
    let request = 0
    const refresh = (): void => {
      const id = ++request
      void window.api?.compilerEnv?.getWarmupState?.(currentProjectDir || undefined)
        .then((state: WarmState) => { if (state && id === request) setWarmupState(state) }).catch(() => {})
    }
    refresh()
    const unsubscribe = window.api?.compilerEnv?.onWarmupState?.(state => {
      if (currentProjectDir) refresh()
      else {
        request++
        setWarmupState(state)
      }
    })
    return () => {
      request++
      unsubscribe?.()
    }
  }, [currentProjectDir])
  const [isRunning, setIsRunning] = useState(false)
  useEffect(() => window.api?.onGitContext?.(() => ({
    dir: currentProjectDirRef.current,
    session: projectSession.current,
    dirty: openTabsRef.current.filter(isEditorTabModifiedSnapshot).flatMap(t => t.filePath ? [t.filePath] : []),
    busy: isCompilingRef.current || isRunning || !!debugPause,
  })), [isRunning, debugPause])
  const [forceOutputTab, setForceOutputTab] = useState<'compile' | 'hint' | 'problems' | 'debug' | null>(null)
  const [breakpointsByFile, setBreakpointsByFile] = useState<Record<string, number[]>>({})
  const [conditions, setConditions] = useState<Record<string, string>>({})
  const conditionsRef = useRef(conditions)
  conditionsRef.current = conditions
  const bypassCondition = useRef(false)
  const debugBreakAccumRef = useRef<DebugBreakAccumulator | null>(null)
  const openFileByPathRef = useRef<(filePath: string, targetLine?: number) => Promise<boolean>>(async () => false)
    const untitledFileSeqRef = useRef(1)
  const themeNoticeKeysRef = useRef<Set<string>>(new Set())
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('windows')
  const [targetArch, setTargetArch] = useState<TargetArch>('x64')
  const welcomeRequested = useUiLayoutStore(s => s.welcome)
  const [recentOpened, setRecentOpened] = useState<RecentOpenedItem[]>([])
  const activityBarSide = useUiLayoutStore(s => s.activityBarSide)
  const setActivityBarSide = useUiLayoutStore(s => s.setActivityBarSide)
  const activityBarContextMenu = useUiLayoutStore(s => s.activityBarContextMenu)
  const setActivityBarContextMenu = useUiLayoutStore(s => s.setActivityBarContextMenu)
  const isWorkspaceEmpty = !currentProjectDir && (openProjectFiles?.length ?? 0) === 0

  useEffect(() => {
    const unmount = mountIdeActionLogger()
    return () => {
      unmount()
    }
  }, [])

  const forgetProject = useCallback((path?:string) => {
    setRecentOpened(prev => {
      const next = prev.filter(item => item.type !== 'project' || (path && item.path !== path))
      try {
        localStorage.setItem(RECENT_OPENED_KEY, JSON.stringify(next))
        // 打开的工程仍需要它自己的清单路径。清除记录不会关闭工程，也不会删除文件。
        if (!currentProjectDir) for (const key of [LAST_PROJECT_EPP_KEY, LAST_FOLDER_KEY]) {
          if (!path || localStorage.getItem(key) === path) localStorage.removeItem(key)
        }
      } catch { useUiLayoutStore.getState().notifyLayout('最近工程列表未能保存。') }
      return next
    })
  }, [currentProjectDir])

  const pushRecentOpened = useCallback((item: RecentOpenedItem) => {
    if (item.type === 'project') {
      const folder = !/\.epp$/i.test(item.path)
      try {
        localStorage.removeItem(folder ? LAST_PROJECT_EPP_KEY : LAST_FOLDER_KEY)
        localStorage.setItem(folder ? LAST_FOLDER_KEY : LAST_PROJECT_EPP_KEY, item.path)
      } catch { /* 最近记录不可用时仍允许打开 */ }
    }
    setRecentOpened(prev => {
      const lowerPath = item.path.toLowerCase()
      const next = [
        item,
        ...prev.filter(p => !(p.type === item.type && p.path.toLowerCase() === lowerPath)),
      ].slice(0, MAX_RECENT_OPENED)
      try {
        localStorage.setItem(RECENT_OPENED_KEY, JSON.stringify(next))
      } catch {
        // 忽略持久化异常
      }
      return next
    })
  }, [])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_OPENED_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) return
      const normalized = parsed
        .filter((x): x is RecentOpenedItem => !!x && typeof x === 'object'
          && (x as RecentOpenedItem).type !== undefined
          && ((x as RecentOpenedItem).type === 'project' || (x as RecentOpenedItem).type === 'file')
          && typeof (x as RecentOpenedItem).path === 'string'
          && typeof (x as RecentOpenedItem).label === 'string')
        .slice(0, MAX_RECENT_OPENED)
      setRecentOpened(normalized)
    } catch {
      // 忽略无效缓存
    }
  }, [])

  // activityBarSide 的 localStorage 持久化已收敛到 uiLayoutStore 的 setter 内

  useEffect(() => {
    if (!activityBarContextMenu) return
    const close = (): void => setActivityBarContextMenu(null)
    document.documentElement.style.setProperty('--activity-context-menu-x', `${activityBarContextMenu.x}px`)
    document.documentElement.style.setProperty('--activity-context-menu-y', `${activityBarContextMenu.y}px`)
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('contextmenu', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('contextmenu', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [activityBarContextMenu])

  const [settingsReady, setSettingsReady] = useState(false)
  // 加载系统设置
  useEffect(() => {
    void (async () => {
      try {
        const saved = await window.api?.settings?.get()
        if (saved) setIdeSettings(resolveIDESettings(saved))
      } catch { /* 使用默认设置 */ }
      finally { setSettingsReady(true) }
    })()
  }, [])

  // 应用系统设置到 CSS 变量
  useEffect(() => {
    const root = document.documentElement
    const uiScale = clampNumber(ideSettings.fontSize / 13, 0.75, 2)
    const fontSizeSmall = Math.round(clampNumber(ideSettings.fontSize * 0.88, 10, 22))
    const spacingXs = Math.max(1, Math.round(2 * uiScale))
    const spacingSm = Math.max(2, Math.round(4 * uiScale))
    const spacingMd = Math.max(4, Math.round(8 * uiScale))
    const spacingLg = Math.max(6, Math.round(12 * uiScale))
    const spacingXl = Math.max(8, Math.round(16 * uiScale))
    const statusbarHeight = Math.round(clampNumber(fontSizeSmall + 12, 22, 40))
    const sidebarHeaderHeight = Math.round(clampNumber(fontSizeSmall + 16, 26, 44))
    const treeRowHeight = Math.round(clampNumber(ideSettings.fontSize + 10, 22, 42))
    const panelControlHeight = Math.round(clampNumber(ideSettings.fontSize + 10, 22, 40))
    const outputHeaderHeight = Math.round(clampNumber(fontSizeSmall + 16, 26, 42))
    const outputIconButtonSize = Math.round(clampNumber(fontSizeSmall + 10, 20, 36))
    const treeIndentBase = spacingMd
    const treeIndentStep = Math.round(clampNumber(16 * uiScale, 12, 28))
    const activityIconSize = ideSettings.toolbarIconSize
    const activityButtonSize = Math.round(clampNumber(activityIconSize + 14, 28, 54))
    const activityBarWidth = Math.round(activityButtonSize + 10)

    const titlebarHeight = computeTitlebarHeight(ideSettings.titlebarMenuFontSize)
    const toolbarHeight = computeToolbarHeight(ideSettings.toolbarIconSize)
    const toolbarButtonSize = Math.round(Math.max(24, toolbarHeight - 8))
    const toolbarSelectHeight = Math.round(Math.max(22, toolbarHeight - 14))
    const editorLineHeight = Math.max(ideSettings.editorLineHeight, ideSettings.editorFontSize + 2)

    root.style.setProperty('--titlebar-height', `${titlebarHeight}px`)
    root.style.setProperty('--toolbar-height', `${toolbarHeight}px`)
    root.style.setProperty('--toolbar-button-size', `${toolbarButtonSize}px`)
    root.style.setProperty('--toolbar-select-height', `${toolbarSelectHeight}px`)
    root.style.setProperty('--toolbar-icon-size', `${ideSettings.toolbarIconSize}px`)
    root.style.setProperty('--titlebar-menu-font-family', ideSettings.titlebarMenuFontFamily)
    root.style.setProperty('--titlebar-menu-font-size', `${ideSettings.titlebarMenuFontSize}px`)
    root.style.setProperty('--font-family', ideSettings.fontFamily)
    root.style.setProperty('--font-size', `${ideSettings.fontSize}px`)
    root.style.setProperty('--font-size-small', `${fontSizeSmall}px`)
    root.style.setProperty('--spacing-xs', `${spacingXs}px`)
    root.style.setProperty('--spacing-sm', `${spacingSm}px`)
    root.style.setProperty('--spacing-md', `${spacingMd}px`)
    root.style.setProperty('--spacing-lg', `${spacingLg}px`)
    root.style.setProperty('--spacing-xl', `${spacingXl}px`)
    root.style.setProperty('--statusbar-height', `${statusbarHeight}px`)
    root.style.setProperty('--sidebar-header-height', `${sidebarHeaderHeight}px`)
    root.style.setProperty('--tree-row-height', `${treeRowHeight}px`)
    root.style.setProperty('--panel-control-height', `${panelControlHeight}px`)
    root.style.setProperty('--output-header-height', `${outputHeaderHeight}px`)
    root.style.setProperty('--output-icon-button-size', `${outputIconButtonSize}px`)
    root.style.setProperty('--tree-indent-base', `${treeIndentBase}px`)
    root.style.setProperty('--tree-indent-step', `${treeIndentStep}px`)
    root.style.setProperty('--activity-icon-size', `${activityIconSize}px`)
    root.style.setProperty('--activity-button-size', `${activityButtonSize}px`)
    root.style.setProperty('--activity-bar-width', `${activityBarWidth}px`)
    root.style.setProperty('--editor-font-family', ideSettings.editorFontFamily)
    root.style.setProperty('--editor-font-size', `${ideSettings.editorFontSize}px`)
    root.style.setProperty('--editor-line-height', `${editorLineHeight}px`)
  }, [ideSettings])

  // 背景图：主进程读成 data URL 后以半透明蒙层叠在界面之上（不拦截鼠标），前景不透明度越低图越明显
  const [backgroundImageUrl, setBackgroundImageUrl] = useState<string | null>(null)
  useEffect(() => {
    const filePath = ideSettings.backgroundImagePath
    if (!filePath) {
      setBackgroundImageUrl(null)
      return
    }
    let cancelled = false
    void window.api?.appearance?.loadBackgroundImage(filePath)
      .then(url => { if (!cancelled) setBackgroundImageUrl(url) })
      .catch(() => { if (!cancelled) setBackgroundImageUrl(null) })
    return () => { cancelled = true }
  }, [ideSettings.backgroundImagePath])

  useEffect(() => {
    window.api?.window?.setOpacity?.(ideSettings.windowOpacity / 100)
  }, [ideSettings.windowOpacity])

  useEffect(() => {
    if (runtimePlatform !== 'macos') return
    window.api?.system?.updateRecentOpened?.(recentOpened)
  }, [recentOpened, runtimePlatform])

  useEffect(() => {
    if (runtimePlatform !== 'macos') return
    window.api?.system?.updateThemes?.({ themes: themeList, currentTheme })
  }, [themeList, currentTheme, runtimePlatform])

  const toggleBreakpoint = useCallback((tabId?: string | null, line?: number) => {
    const fileId = tabId || activeFileIdRef.current
    if (!fileId || !line || line <= 0) return
    const fileKey = debugFileKey(currentProjectDirRef.current,fileId)
    const editorFiles = editorRef.current?.getEditorFiles?.(!!currentProjectDirRef.current) || {}
    const content = editorFiles[fileKey]
    const normalizedLine = (() => {
      if (!content) return line
      const lines = content.replace(/\r\n/g, '\n').split('\n')
      const normalizeLineText = (raw: string) => raw.replace(/[\u200B\u200C\u200D\u2060]/g, '').trim()
      const startIndex = Math.max(0, Math.min(lines.length - 1, line - 1))
      for (let i = startIndex; i < lines.length; i++) {
        if (normalizeLineText(lines[i]) !== '') return i + 1
      }
      for (let i = startIndex - 1; i >= 0; i--) {
        if (normalizeLineText(lines[i]) !== '') return i + 1
      }
      return line
    })()
    setConditions(prev => {
      const key = fileKey + ':' + normalizedLine
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
    setBreakpointsByFile(prev => {
      const current = prev[fileKey] || []
      const exists = current.includes(normalizedLine)
      const nextLines = exists ? current.filter(v => v !== normalizedLine) : [...current, normalizedLine].sort((a, b) => a - b)
      const next = { ...prev }
      if (nextLines.length > 0) next[fileKey] = nextLines
      else delete next[fileKey]
      return next
    })
  }, [])

  const continueDebugRun = useCallback(async (command: 'continue' | 'stepInto' | 'stepOver' | 'stepOut' = 'continue') => {
    if (!debugPause || debugResumePending) return
    // A fast child can already report the next stop before the IPC promise resolves.
    setDebugResumePending(true)
    bypassCondition.current = command !== 'continue'
    const ok = await window.api.debug.continue(command).catch(() => false)
    if (!ok) setDebugResumePending(false)
    else setShowOutput(true)
  }, [debugPause, debugResumePending, setShowOutput])

  useEffect(() => {
    if (!debugPause) return
    const onStep = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey || !['F10', 'F11'].includes(event.key)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) void executeCommand(event.key === 'F10' ? 'debug:stepOver' : event.shiftKey ? 'debug:stepOut' : 'debug:stepInto')
    }
    window.addEventListener('keydown', onStep, true)
    return () => window.removeEventListener('keydown', onStep, true)
  }, [debugPause, continueDebugRun])

  // 输出消息带上限 + rAF 批量刷新：用户程序循环打印上万行时，避免逐条触发整个 App 重渲染
  // 与 O(n²) 数组拷贝、内存无界增长。高频编译/运行输出走 appendOutputMessage。
  const OUTPUT_MSG_LIMIT = 5000
  const outputBufferRef = useRef<OutputMessage[]>([])
  const outputFlushRafRef = useRef<number | null>(null)
  // 「本次编译是否已自动跳转到首个报错」——每次编译开始（resetOutputMessages）复位，
  // 保证一次编译只跳一次，且只在编译阶段跳（运行期程序输出即便含 xxx.eyc:NN 也不跳）。
  const didJumpToBuildErrorRef = useRef(false)
  // 本次编译收集到的、带位置的报错行：basename → 文本行号集合。用于打开某文件后
  // 批量解析它的表格行号（不依赖 React 状态时序，setTimeout 里也能拿到最新集合）。
  const locatedErrorsRef = useRef<Record<string, Set<number>>>({})
  // 表格行号解析的延迟重试计时器（basename → 计时器 id 列表），用于合并重复调度。
  const resolveTimersRef = useRef<Record<string, number[]>>({})
  // 输出面板时间轴锚点：每条输出的「用时」= 到达时刻 - 锚点。编译/运行开始（resetOutputMessages）
  // 时重置；收到「程序已启动」后重锚为程序启动时刻，运行期调试输出的用时即“距程序启动”。
  const outputEpochRef = useRef(Date.now())
  const flushOutputBuffer = useCallback(() => {
    outputFlushRafRef.current = null
    const buffered = outputBufferRef.current
    if (buffered.length === 0) return
    outputBufferRef.current = []
    setOutputMessages(prev => {
      const merged = prev.length + buffered.length > OUTPUT_MSG_LIMIT
        ? [...prev, ...buffered].slice(-OUTPUT_MSG_LIMIT)
        : [...prev, ...buffered]
      return merged
    })
  }, [])
  const appendOutputMessage = useCallback((msg: OutputMessage) => {
    outputBufferRef.current.push(msg)
    if (outputFlushRafRef.current === null) {
      outputFlushRafRef.current = window.requestAnimationFrame(flushOutputBuffer)
    }
  }, [flushOutputBuffer])
  const resetOutputMessages = useCallback(() => {
    if (outputFlushRafRef.current !== null) { window.cancelAnimationFrame(outputFlushRafRef.current); outputFlushRafRef.current = null }
    outputBufferRef.current = []
    didJumpToBuildErrorRef.current = false
    locatedErrorsRef.current = {}
    setErrorTableLines({})
    outputEpochRef.current = Date.now()
    setOutputMessages([])
  }, [])

  // 活动编辑器文件的 basename（用于把“文本→表格”解析限定在真正活动的那个文件上）。
  const getActiveEditorFileBaseName = useCallback((): string => {
    const activeTab = openTabsRef.current.find(t => t.id === activeFileIdRef.current)
    return getBaseName(activeTab?.filePath || activeTab?.label || '')
  }, [])

  // 解析并缓存某文件已收集到的报错行的表格行号。只在该文件当前活动时解析——
  // getVisibleLineForSourceLine 读的是活动编辑器的映射；活动文件不是它就跳过（避免张冠李戴）。
  // 打开/跳转后布局需要几拍才稳，故多次延迟重试；结果累积合并、幂等。
  const scheduleResolveTableLines = useCallback((base: string) => {
    const run = (): void => {
      // 只在活动文件确实是该报错文件时解析（按主名比较，兼容 .eyc/.efw 同源标签）。
      if (!base || getFileStem(getActiveEditorFileBaseName()) !== getFileStem(base)) return
      const lines = locatedErrorsRef.current[base]
      if (!lines || lines.size === 0) return
      const updates: Record<number, number> = {}
      for (const ln of lines) {
        const table = editorRef.current?.getVisibleLineForSourceLine(ln)
        // 未映射时 getVisibleLineForSourceLine 原样返回入参（table===ln），视为未解析（文本模式亦然）。
        if (typeof table === 'number' && table > 0 && table !== ln) updates[ln] = table
      }
      if (Object.keys(updates).length === 0) return
      setErrorTableLines(prev => {
        const prevForFile = prev[base] || {}
        let changed = false
        const nextForFile: Record<number, number> = { ...prevForFile }
        for (const key of Object.keys(updates)) {
          const ln = Number(key)
          if (nextForFile[ln] !== updates[ln]) { nextForFile[ln] = updates[ln]; changed = true }
        }
        return changed ? { ...prev, [base]: nextForFile } : prev
      })
    }
    // 合并重复调度：编译期 outputMessages 会多次刷新触发本函数，取消旧的延迟重试再排，
    // 每个文件同时最多挂 3 个待跑计时器，避免堆积。
    const prevTimers = resolveTimersRef.current[base]
    if (prevTimers) prevTimers.forEach(id => window.clearTimeout(id))
    run()
    resolveTimersRef.current[base] = [
      window.setTimeout(run, 140),
      window.setTimeout(run, 360),
      window.setTimeout(run, 700),
    ]
  }, [getActiveEditorFileBaseName])

  // 打开并定位跳转到某报错位置（点击报错、自动跳首个报错共用）。跳转后活动文件变化，
  // 由下方 effect（依赖 activeFileId/outputMessages）负责解析该文件的表格行号。
  const openErrorLocation = useCallback((file: string, line: number) => {
    const projectDir = currentProjectDirRef.current
    if (projectDir) {
      void openFileByPathRef.current(joinPath(projectDir, file), line)
    } else {
      editorRef.current?.navigateToLine(line)
    }
  }, [joinPath])

  // 活动文件或输出消息变化时，解析当前活动文件已收集到的报错行的表格行号并累积缓存。
  // 覆盖三种情形：编译产出多条报错（outputMessages 变）、自动跳/点击打开某报错文件（activeFileId 变）、
  // 之后手动切到另一个报错文件（activeFileId 变）。未打开过的文件不解析、输出里保持文本行号。
  useEffect(() => {
    const activeTab = openTabsRef.current.find(t => t.id === activeFileId)
    const base = getBaseName(activeTab?.filePath || activeTab?.label || '')
    if (base) scheduleResolveTableLines(base)
  }, [outputMessages, activeFileId, scheduleResolveTableLines])

  const syncDebugDisplayLine = useCallback((sourceLine: number) => {
    if (!sourceLine || sourceLine <= 0) {
      setDebugDisplayLine(null)
      return
    }
    const update = () => {
      const visibleLine = editorRef.current?.getVisibleLineForSourceLine(sourceLine) ?? sourceLine
      setDebugDisplayLine(visibleLine)
    }
    update()
    window.setTimeout(update, 80)
    window.setTimeout(update, 180)
  }, [])

  // 监听编译器输出
  useEffect(() => {
    const handleOutput = (payload: unknown) => {
      const msg = payload as OutputMessage
      const text = msg.text || ''
      if (text.startsWith('__YCDBG_BREAK_BEGIN__|')) {
        const [, file = '', lineText = '0'] = text.split('|')
        setDebugResumePending(true)
        debugBreakAccumRef.current = {
          file, frames: [],
          line: Number.parseInt(lineText, 10) || 0,
          variables: [],
        }
        return
      }
      if (text === '__YCDBG_NATIVE__') {
        if (debugBreakAccumRef.current) debugBreakAccumRef.current.native = true
        return
      }
      if (text.startsWith('__YCDBG_VIEW__|')) {
        debugBreakAccumRef.current = { file: '', line: 0, frames: [], variables: [], frame: Number(text.split('|')[1]) }
        return
      }
      if (text.startsWith('__YCDBG_SLOT__|')) {
        const [, slot, offset, kind, resize, columns, depth, lazy] = text.split('|')
        if (debugBreakAccumRef.current) debugBreakAccumRef.current.binding = { slot: Number(slot), offset: Number(offset), kind, resizable: resize === '1', columns: Number(columns) || 0, depth: Number(depth) || 0, lazy: lazy === '1' }
        return
      }
      if (text.startsWith('__YCDBG_VIEW_END__|')) {
        const view = debugBreakAccumRef.current
        debugBreakAccumRef.current = null
        if (view && view.frame !== undefined) {
          setDebugPause(prev => prev?.native ? {
            ...prev, frame: view.frame, variables: view.variables,
            viewError: text.endsWith('|1') ? '' : '修改失败，请核对变量类型和下标。',
          } : prev)
        }
        return
      }
      if (text.startsWith('__YCDBG_FRAME__|')) {
        const [, name, file, line] = text.split('|')
        if (name && file && Number(line) > 0) debugBreakAccumRef.current?.frames.push({ name, file, line: Number(line) })
        return
      }
      if (text.startsWith('__YCDBG_VAR__|')) {
        const current = debugBreakAccumRef.current
        if (current) {
          addSnapshotValue(current.variables, text, current.binding)
        }
        return
      }
      if (text === '__YCDBG_BREAK_END__') {
        const current = debugBreakAccumRef.current
        if (current) {
          debugBreakAccumRef.current = null
          const condition = conditionsRef.current[current.file + ':' + current.line]?.trim()
          let conditionError = ''
          if (condition && !bypassCondition.current) {
            try {
              if (!evaluateWatch(condition, current.variables)) {
                void window.api.debug.continue().then(ok => {
                  if (!ok) { setDebugPause(current); setDebugResumePending(false) }
                })
                return
              }
            } catch (err) { conditionError = String(err) }
          }
          bypassCondition.current = false
          const pauseState: DebugPauseState = {
            frames: current.frames, conditionError, native: current.native, frame: 0,
            file: current.file,
            line: current.line,
            variables: current.variables,
          }
          setDebugResumePending(false)
          setDebugPause(pauseState)
          setShowOutput(true)
          const projectDir = currentProjectDirRef.current
          if (projectDir && current.file) {
            void openFileByPathRef.current(joinPath(projectDir, current.file), current.line)
          }
          syncDebugDisplayLine(current.line)
        }
        return
      }
      // 带「文件:行号」定位的编译报错：登记该行（供打开后解析表格行号）、给消息附上
      // location（供输出面板就地改写为「表格行(文本行)」并可点击跳转）；并在编译阶段自动
      // 跳转到首个报错——落到表格行后即可解析出它的表格行号。
      const loc = parseBuildErrorLocation(text)
      if (loc) {
        const base = getBaseName(loc.file)
        ;(locatedErrorsRef.current[base] ||= new Set()).add(loc.line)
        if (msg.type === 'error' && !didJumpToBuildErrorRef.current && isCompilingRef.current && currentProjectDirRef.current) {
          didJumpToBuildErrorRef.current = true
          openErrorLocation(loc.file, loc.line)
        }
      }
      // 时间轴打点：ts=IPC 到达时刻，用时按当前锚点折算；「程序已启动」自身仍按上一锚点
      // 计（显示编译+链接总耗时），随后把锚点重锚为程序启动时刻，其后的调试输出按“距程序启动”计。
      const arrivedAt = Date.now()
      const elapsedMs = Math.max(0, arrivedAt - outputEpochRef.current)
      if (text.startsWith('程序已启动')) outputEpochRef.current = arrivedAt
      const stamped: OutputMessage = { ...msg, ts: arrivedAt, elapsedMs }
      appendOutputMessage(loc ? { ...stamped, location: loc } : stamped)
    }
    const dispose = window.api.on('compiler:output', handleOutput)
    return () => { dispose() }
  }, [joinPath, syncDebugDisplayLine, appendOutputMessage, openErrorLocation])

  // 监听程序退出
  useEffect(() => {
    const handleExit = () => {
      bypassCondition.current = false
      setIsRunning(false)
      setDebugDisplayLine(null)
      setDebugResumePending(false)
      setDebugPause(null)
      debugBreakAccumRef.current = null
    }
    window.api.on('compiler:processExit', handleExit)
    return () => { window.api.off('compiler:processExit') }
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const snapshot = await window.api?.terminal?.getSnapshot()
        if (!snapshot) return
        setTerminalRunning(!!snapshot.running)
        setTerminalCommands(Array.isArray(snapshot.commands) ? snapshot.commands : [])
      } catch {
        // ignore terminal snapshot failure
      }
    })()

    // 实时输出由 OutputPanel 的 xterm 直接订阅 terminal:output；App 只跟踪状态栏用的命令历史与运行态。
    const handleTerminalCommand = (command: unknown): void => {
      if (typeof command !== 'string' || !command.trim()) return
      setTerminalRunning(true)
      setTerminalCommands(prev => {
        const next = [...prev, command.trim()]
        if (next.length > 500) return next.slice(next.length - 500)
        return next
      })
    }
    const handleTerminalExit = (): void => {
      setTerminalRunning(false)
    }

    window.api.on('terminal:command', handleTerminalCommand)
    window.api.on('terminal:exit', handleTerminalExit)
    return () => {
      window.api.off('terminal:command')
      window.api.off('terminal:exit')
    }
  }, [])

  const handleTerminalSend = useCallback(async (command: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const result = await window.api?.terminal?.send(command)
      if (!result) {
        return { ok: false, error: '终端服务暂不可用。' }
      }
      return result
    } catch {
      return { ok: false, error: '终端服务调用失败。' }
    }
  }, [])

  const handleTerminalInterrupt = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const result = await window.api?.terminal?.interrupt()
      if (!result) {
        return { ok: false, error: '终端服务暂不可用。' }
      }
      return result
    } catch {
      return { ok: false, error: '终端服务调用失败。' }
    }
  }, [])

  const handleTerminalActivate = useCallback(async (): Promise<void> => {
    try {
      const snapshot = await window.api?.terminal?.start()
      if (!snapshot) return
      setTerminalRunning(!!snapshot.running)
      setTerminalCommands(Array.isArray(snapshot.commands) ? snapshot.commands : [])
    } catch {
      // ignore terminal activation failure
    }
  }, [])

  useEffect(() => {
    if (!debugPause || !activeFileId) return
    if (debugFileKey(currentProjectDirRef.current,activeFileId).toLowerCase() !== debugPause.file.replace(/\\/g,'/').toLowerCase()) return
    syncDebugDisplayLine(debugPause.line)
  }, [activeFileId, debugPause, syncDebugDisplayLine])

  // 检查设计时诊断：扫描所有 efw 标签页中的控件类型，找出依赖库未加载的
  const designCheckVersion = useRef(0)
  const checkDesignProblems = useCallback(async (tabs: EditorTab[]) => {
    const version = ++designCheckVersion.current
    try {
      const units = await window.api.library.getWindowUnits(targetPlatform, currentProjectDir || undefined) as Array<{ name: string; englishName?: string }>
      const knownTypes = new Set<string>(
        units.flatMap(u => [u.name, u.englishName].filter((n): n is string => !!n))
      )
      const problems: FileProblem[] = []
      for (const tab of tabs) {
        if (tab.formDraft) {
          const lines = tab.formDraft.text.slice(0,tab.formDraft.offset).split('\n')
          problems.push({file:getBaseName(tab.filePath || tab.label), line:lines.length, column:lines[lines.length-1].length+1,
            severity:'error', message:tab.formDraft.message})
          continue
        }
        if (tab.language !== 'efw' || !tab.formData) continue
        for (const ctrl of tab.formData.controls) {
          if (!knownTypes.has(ctrl.type)) {
            problems.push({
              line: 0,
              column: 0,
              severity: 'error',
              file: tab.label,
              message: `窗口“${tab.formData.name}”中的控件“${ctrl.name}”(${ctrl.type})所依赖的支持库未加载`,
            })
          }
        }
      }
      if (version === designCheckVersion.current) setDesignProblems(problems)
      return problems
    } catch {
      // 无法获取窗口单元列表时忽略
    }
  }, [targetPlatform, currentProjectDir])

  // 硬件加载或卸载时重新检查
  const handleLibraryChange = useCallback(() => {
    commandHintVersion.current++
    commandCacheRef.current.clear()
    checkDesignProblems(openTabsRef.current)
  }, [checkDesignProblems])

  useEffect(() => {
    commandHintVersion.current++
    commandCacheRef.current.clear()
    checkDesignProblems(openTabsRef.current)
  }, [checkDesignProblems, targetPlatform])

  const pendingWindow = useCallback(() => openTabsRef.current.find(t=>t.formDraft && isFilePathInProject(t.filePath,currentProjectDirRef.current)),[])
  const checkWindowDrafts = useCallback(() => {
    const tab = pendingWindow()
    if (!tab?.formDraft) return false
    setShowOutput(true)
    setForceOutputTab('compile')
    appendOutputMessage({type:'error',text:tab.label+' 的窗口源码尚未通过检查。'+tab.formDraft.message})
    return true
  },[pendingWindow,setShowOutput,appendOutputMessage])

  // 编译前全项目诊断扫描：未打开的文件也检查（问题面板只覆盖当前打开文件），
  // 有错误则拦截编译，并在输出面板按文件列出错误明细。
  const sweepAndReportProjectErrors = useCallback(async (): Promise<boolean> => {
    const sweep = (await editorRef.current?.sweepProjectDiagnostics?.()) || []
    if (!sweep.length) return false
    const total = sweep.reduce((s, f) => s + f.problems.length, 0)
    resetOutputMessages()
    setShowOutput(true)
    setForceOutputTab('compile')
    setTimeout(() => setForceOutputTab(null), 100)
    appendOutputMessage({ type: 'error', text: `编译已取消：${sweep.length} 个文件存在 ${total} 个错误` })
    // 预检阶段即有报错：自动跳到首个报错位置（打开后 openErrorLocation 会解析该文件表格行号）。
    {
      const firstFile = sweep[0]?.file
      const firstLine = sweep[0]?.problems?.[0]?.line
      if (firstFile && typeof firstLine === 'number' && firstLine > 0) {
        didJumpToBuildErrorRef.current = true
        openErrorLocation(firstFile, firstLine)
      }
    }
    let emitted = 0
    for (const f of sweep) {
      appendOutputMessage({ type: 'error', text: `${f.file}（${f.problems.length} 个错误）:` })
      const base = getBaseName(f.file)
      for (const p of f.problems) {
        if (emitted >= 50) break
        // 附 location：raw=「第 N 行」，输出面板会把其中的行号就地改写为「表格行(文本行)」并可点击跳转。
        ;(locatedErrorsRef.current[base] ||= new Set()).add(p.line)
        appendOutputMessage({ type: 'error', text: `    第 ${p.line} 行第 ${p.column} 列，${p.message}`, location: { file: f.file, line: p.line, raw: `第 ${p.line} 行` } })
        emitted++
      }
      if (emitted >= 50) break
    }
    if (total > emitted) appendOutputMessage({ type: 'error', text: `    …其余 ${total - emitted} 个错误未列出（打开对应文件可在问题面板查看）` })
    return true
  }, [resetOutputMessages, appendOutputMessage, openErrorLocation])

  // 编译运行
  const handleCompileRun = useCallback(async () => {
    if (!isProjectWorkspace || !currentProjectDir || isCompiling) return
    const activeTab = openTabsRef.current.find(tab => tab.id === activeFileIdRef.current) || null
    const canRunCurrentTab = !!isProjectWorkspace && !!currentProjectDir && !!activeTab?.filePath && isFilePathInProject(activeTab.filePath, currentProjectDir)
    if (!canRunCurrentTab || isCompiling) return
    if (debugPause) {
      await continueDebugRun()
      return
    }
    if (checkWindowDrafts()) return
    // 有无效命令时阻断运行，切换到问题面板
    if (fileProblems.length > 0 || designProblems.length > 0) {
      setShowOutput(true)
      setForceOutputTab('problems')
      setTimeout(() => setForceOutputTab(null), 100)
      return
    }
    setIsCompiling(true)
    editorRef.current?.save()
    const editorFiles = editorRef.current?.getEditorFiles(true)
    if (await sweepAndReportProjectErrors()) {
      setIsCompiling(false)
      return
    }
    resetOutputMessages()
    setShowOutput(true)
    setForceOutputTab('compile')
    setDebugResumePending(false)
    setDebugDisplayLine(null)
    setDebugPause(null)
    debugBreakAccumRef.current = null
    const result = await window.api.compiler.run(currentProjectDir, editorFiles, targetArch, { breakpoints: breakpointsByFile })
    setIsCompiling(false)
    setForceOutputTab(null)
    if (result?.success && targetPlatform !== 'android') setIsRunning(true)
  }, [isProjectWorkspace, currentProjectDir, isCompiling, targetArch, targetPlatform, fileProblems, designProblems, debugPause, continueDebugRun, breakpointsByFile, sweepAndReportProjectErrors, checkWindowDrafts, resetOutputMessages, setShowOutput])

  // 普通编译
  const handleCompile = useCallback(async (target?: BuildTarget) => {
    if (!isProjectWorkspace || !currentProjectDir || isCompiling || checkWindowDrafts()) return
    if (fileProblems.length > 0 || designProblems.length > 0) {
      setShowOutput(true)
      setForceOutputTab('problems')
      setTimeout(() => setForceOutputTab(null), 100)
      return
    }
    setIsCompiling(true)
    try {
      editorRef.current?.save()
      const editorFiles = editorRef.current?.getEditorFiles(true)
      if (await sweepAndReportProjectErrors()) return
      resetOutputMessages()
      setShowOutput(true)
      setForceOutputTab('compile')
      await window.api.compiler.compile(currentProjectDir, editorFiles, targetArch, target)
    } catch (error) {
      setShowOutput(true)
      appendOutputMessage({ type: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setIsCompiling(false)
      setForceOutputTab(null)
    }
  }, [isProjectWorkspace, currentProjectDir, isCompiling, targetArch, fileProblems, designProblems, sweepAndReportProjectErrors, resetOutputMessages, appendOutputMessage, checkWindowDrafts, setShowOutput])

  // 窗口预览：编译运行【当前窗体】作为启动窗口，但跳过所有源代码转译（只出纯 UI 窗口，
  // 事件走 WEAK 空实现）。因不编译源代码，故不受问题面板(代码/设计错误)阻断。
  const handlePreviewWindow = useCallback(async (efwFileName: string) => {
    if (!isProjectWorkspace || !currentProjectDir || isCompiling || checkWindowDrafts()) return
    setIsCompiling(true)
    editorRef.current?.save()
    resetOutputMessages()
    setShowOutput(true)
    setForceOutputTab('compile')
    const editorFiles = editorRef.current?.getEditorFiles()
    const result = await window.api.compiler.run(currentProjectDir, editorFiles, targetArch, { previewWindow: efwFileName })
    setIsCompiling(false)
    setForceOutputTab(null)
    if (result?.success && targetPlatform !== 'android') setIsRunning(true)
  }, [isProjectWorkspace, currentProjectDir, isCompiling, targetArch, targetPlatform, checkWindowDrafts, resetOutputMessages, setShowOutput])

  // 停止运行
  const handleStop = useCallback(() => {
    bypassCondition.current = false
    window.api.compiler.stop()
    setIsRunning(false)
    setDebugResumePending(false)
    setDebugDisplayLine(null)
    setDebugPause(null)
    debugBreakAccumRef.current = null
  }, [])

  // 命令点击：查找命令详情
  const [highlightParamIndex, setHighlightParamIndex] = useState<number | undefined>(undefined)

  const handleCommandClick = useCallback(async (commandName: string, paramIndex?: number) => {
    // 成员、事件和命令查询可能乱序返回，只显示最后一次点击的结果。
    const version = ++commandHintVersion.current
    const builtinTypeDescriptions: Record<string, string> = {
      '字节型': '可容纳 0 到 255 之间的数值。',
      '短整数型': '可容纳 -32768 到 32767 之间的数值。',
      '整数型': '可容纳 -2147483648 到 2147483647 之间的数值。',
      '长整数型': '可容纳更大范围的整数值（64位）。',
      '小数型': '单精度浮点数。',
      '双精度小数型': '双精度浮点数。',
      '逻辑型': '布尔值，仅可为真或假。',
      '文本型': '文本字符串类型。',
      '日期时间型': '日期与时间类型。',
      '字节集': '可变长二进制字节数据。',
      '子程序指针': '可指向子程序以便间接调用。',
      '通用型': '可承载多种类型的值。',
    }

    const resolveSubprogramDetail = (subName: string, preferredAssembly: string): CommandDetail | null => {
      let fallback: CommandDetail | null = null
      for (const source of editorRef.current?.getHintSources() ?? []) {
        if (!/\.(eyc|ecc)$/i.test(source.filePath)) continue
        for (const hit of sourceHints(source)) {
          if (hit.name !== subName) continue
          if (preferredAssembly && hit.assemblyName === preferredAssembly) return hit
          if (!/\.ecc$/i.test(source.filePath)) fallback ??= hit
        }
      }
      return fallback
    }

    if (commandName.startsWith('__TYPE__:')) {
      const typeName = commandName.slice('__TYPE__:'.length).trim()
      if (!typeName) return
      setHighlightParamIndex(undefined)
      setCommandDetail({
        name: typeName,
        englishName: '',
        description: builtinTypeDescriptions[typeName] || `数据类型“${typeName}”`,
        returnType: '',
        category: '数据类型',
        libraryName: '项目/基础类型',
        params: [],
      })
      setShowOutput(true)
      return
    }

    if (commandName.startsWith('__PARAM__:')) {
      const payload = commandName.slice('__PARAM__:'.length)
      const [paramName = '', paramType = '', ownerSub = ''] = payload.split(':')
      if (!paramName) return
      setHighlightParamIndex(undefined)
      const desc = ownerSub
        ? `参数“${paramName}”的数据类型为“${paramType || '通用型'}”，所属子程序“${ownerSub}”。`
        : `参数“${paramName}”的数据类型为“${paramType || '通用型'}”。`
      setCommandDetail({
        name: paramName,
        englishName: '',
        description: desc,
        returnType: paramType || '',
        category: '参数',
        libraryName: '当前源码',
        params: [],
      })
      setShowOutput(true)
      return
    }

    if (commandName.startsWith('__SUBDECL__:')) {
      const payload = commandName.slice('__SUBDECL__:'.length)
      const sep = payload.indexOf(':')
      const subName = (sep >= 0 ? payload.slice(0, sep) : payload).trim()
      const assemblyName = (sep >= 0 ? payload.slice(sep + 1) : '').trim()
      if (!subName) return

      const parseEventSub = (name: string): { targetName: string; eventName: string } | null => {
        if (!name.startsWith('_')) return null
        const last = name.lastIndexOf('_')
        if (last <= 1 || last >= name.length - 1) return null
        return {
          targetName: name.slice(1, last).trim(),
          eventName: name.slice(last + 1).trim(),
        }
      }

      const normalize = (v: string): string => (v || '').replace(/^_+/, '').trim()
      const parsedEvent = parseEventSub(subName)
      let eventDescription = ''
      if (parsedEvent) {
        const tabs = openTabsRef.current || []
        const efwTabs = tabs.filter(t => t.language === 'efw' && t.formData)
        const formTab = efwTabs.find(t => {
          const formName = t.formData?.name || ''
          if (!assemblyName) return normalize(formName) === normalize(parsedEvent.targetName)
          return assemblyName.includes(formName) || assemblyName.includes(normalize(formName))
        })
        const formData = formTab?.formData
        if (formData) {
          const control = formData.controls.find(c => normalize(c.name) === normalize(parsedEvent.targetName))
          try {
            const windowUnits = await window.api.library.getWindowUnits(targetPlatform, currentProjectDir || undefined) as Array<{
              name: string
              englishName: string
              libraryName: string
              topLevel?: boolean
              events?: Array<{ name: string; description?: string }>
            }>
            const unit = control ? findWindowControlUnit(windowUnits, control) : windowUnits.find(unit => unit.topLevel || unit.name === '窗口')
            const ev = unit?.events?.find((e) => e.name === parsedEvent.eventName)
            eventDescription = ev?.description || ''
          } catch {
            // 忽略描述解析失败，回退到通用提示
          }
        }
      }

      const resolved = resolveSubprogramDetail(subName, assemblyName)
      if (version !== commandHintVersion.current) return
      setHighlightParamIndex(paramIndex)
      setCommandDetail({
        name: subName,
        englishName: '',
        description: resolved?.description || '',
        returnType: resolved?.returnType || '',
        category: '子程序',
        libraryName: '当前源码',
        assemblyName: assemblyName || resolved?.assemblyName || '',
        isEventSubroutine: !!eventDescription,
        eventDescription,
        params: resolved?.params || [],
      })
      setShowOutput(true)
      return
    }

    if (commandName.startsWith('__MEMBER__:')) {
      // 成员属性提示（`窗口名.底图` / `编辑框.内容` 点击）：查窗口单元协议的属性定义，
      // 按易语言样式显示「成员属性 … 所在数据类型为 …」。未命中（如方法调用误入）静默返回。
      const payload = commandName.slice('__MEMBER__:'.length)
      const sep = payload.indexOf(':')
      const unitType = (sep >= 0 ? payload.slice(0, sep) : '').trim()
      const member = (sep >= 0 ? payload.slice(sep + 1) : '').trim()
      if (!unitType || !member) return
      setHighlightParamIndex(undefined)
      try {
        const units = await window.api.library.getWindowUnits(targetPlatform, currentProjectDir || undefined) as Array<{
          name: string
          englishName: string
          libraryName: string
          properties?: Array<{ name: string; englishName?: string; typeName?: string; description?: string; pickOptions?: string[] }>
        }>
        if (version !== commandHintVersion.current) return
        const unit = units.find(u => windowUnitKey(u) === unitType) || units.find(u => u.name === unitType)
        const prop = unit?.properties?.find(p => p.name === member || (p.englishName || '') === member)
        if (unit && prop) {
          const lines = [
            `所在数据类型为“${unit.name}”，英文名称为“${prop.englishName || '—'}”，类型为“${prop.typeName || '—'}”。`,
          ]
          if (prop.description) lines.push(prop.description)
          // 选择整数型属性：逐行列出可选值（易语言风格，如 0.图片平铺 / 1.图片居左上 …）
          for (const option of prop.pickOptions || []) {
            const text = (option || '').trim()
            if (text) lines.push(text)
          }
          setCommandDetail({
            name: prop.name,
            englishName: prop.englishName || '',
            description: prop.description || '',
            returnType: prop.typeName || '',
            category: '成员属性',
            libraryName: unit.name,
            customTitle: `成员属性“${prop.name}”`,
            customLines: lines,
            params: [],
          })
          setShowOutput(true)
        }
      } catch {
        // 协议查询失败静默——不覆盖既有提示内容
      }
      return
    }

    if (commandName.startsWith('__SUB__:')) {
      const payload = commandName.slice('__SUB__:'.length)
      const sep = payload.indexOf(':')
      const subName = (sep >= 0 ? payload.slice(0, sep) : payload).trim()
      const assemblyName = (sep >= 0 ? payload.slice(sep + 1) : '').trim()
      if (!subName) return
      const resolved = resolveSubprogramDetail(subName, assemblyName)
      if (version !== commandHintVersion.current) return
      setHighlightParamIndex(paramIndex)
      setCommandDetail(resolved ? {
        ...resolved,
        assemblyName: resolved.assemblyName || assemblyName,
      } : {
        name: subName,
        englishName: '',
        description: '',
        returnType: '',
        category: '子程序',
        libraryName: '当前源码',
        assemblyName,
        isEventSubroutine: false,
        eventDescription: '',
        params: [],
      })
      setShowOutput(true)
      return
    }

    // 对象.方法 形式，取方法名
    const name = normalizeLookupCommandName(commandName)
    if (!name) return
    setHighlightParamIndex(paramIndex)

    // 先查缓存
    if (commandCacheRef.current.has(name)) {
      const cached = commandCacheRef.current.get(name)!
      setCommandDetail(cached)
      setShowOutput(true)
      return
    }

    // 从支持库加载全部命令并查找
    const allCommands = await window.api.library.getAllCommands(targetPlatform)
    if (version !== commandHintVersion.current) return
    const cmd = allCommands.find((c: CommandDetail) => c.name === name || (c.englishName || '').trim() === name)
    if (cmd) {
      const detail: CommandDetail = {
        name: cmd.name,
        englishName: cmd.englishName,
        description: cmd.description,
        returnType: cmd.returnType,
        category: cmd.category,
        libraryName: cmd.libraryName || '',
        params: cmd.params,
      }
      commandCacheRef.current.set(name, detail)
      setCommandDetail(detail)
    } else {
      // 控件方法（编辑框.加入文本 等）：库命令目录里没有，查编辑器补全真源 CONTROL_TYPE_METHODS 补出签名
      const ctrlMethodDetail = resolveControlMethodDetail(name)
      if (ctrlMethodDetail) {
        commandCacheRef.current.set(name, ctrlMethodDetail)
        setCommandDetail(ctrlMethodDetail)
      } else {
        const projectDllDetail = await findProjectDllDetail(name, currentProjectDir, openTabsRef.current || [], joinPath)
        if (version !== commandHintVersion.current) return
        if (projectDllDetail) {
          setCommandDetail(projectDllDetail)
        } else {
          // 库命令/控件方法/DLL 均未命中：尝试按用户子程序（含 .ecc 类方法，对象.方法 已归一化为方法名）解析真实签名
          const userSubDetail = resolveSubprogramDetail(name, '')
          if (version !== commandHintVersion.current) return
          if (userSubDetail) {
            setCommandDetail(userSubDetail)
          } else {
            setCommandDetail({ name, englishName: '', description: NOT_FOUND_DESC, returnType: '', category: '', libraryName: '', params: [] })
          }
        }
      }
    }
    setShowOutput(true)
  }, [targetPlatform, currentProjectDir, joinPath, setShowOutput])

  const handleCommandClear = useCallback(() => {
    commandHintVersion.current++
    setCommandDetail(null)
  }, [])

  // 必须保持引用稳定：EycTableEditor 已 memo，内联箭头会让其在 App 每次重渲染时被连带重渲染。
  // 只更新 ref（供快捷键读取）+ 发布到 store（只让状态栏 Ln/Col 重渲染），不触发 App 重渲染。
  const handleEditorCursorChange = useCallback((line: number, col: number, sourceLine?: number) => {
    cursorRef.current = { line, column: col, sourceLine }
    setCursorPos(line, col, sourceLine)
  }, [])

  const handleLibraryHint = useCallback((hint: { title: string; lines: string[] }) => {
    commandHintVersion.current++
    setHighlightParamIndex(undefined)
    setCommandDetail({
      name: hint.title,
      englishName: '',
      description: hint.lines.join('\n'),
      returnType: '',
      category: '',
      libraryName: '',
      customTitle: hint.title,
      customLines: hint.lines,
      params: [],
    })
    setShowOutput(true)
    setForceOutputTab('hint')
    window.setTimeout(() => setForceOutputTab(null), 100)
  }, [])

  const pushThemeNotice = useCallback((key: string, text: string, type: OutputMessage['type'] = 'warning', once = true) => {
    if (once && themeNoticeKeysRef.current.has(key)) return
    if (once) themeNoticeKeysRef.current.add(key)
    setOutputMessages(prev => [...prev, { type, text }])
    setShowOutput(true)
  }, [])

  const handleThemeWarning = useCallback((warning: { code: string; message: string }) => {
    pushThemeNotice(`theme-warning:${warning.code}`, `[主题] ${warning.message}`, warning.code === 'legacy_migrated' ? 'info' : 'warning')
    if (warning.code === 'repair_required') {
      setThemeDraftSession(null)
      setThemeSaveFeedback(null)
      setThemeRepairMessage(warning.message)
      setSidebarCollapsed(false)
      setSidebarTab('themes')
      setShowThemeManager(true)
    }
  }, [pushThemeNotice])

  const renameThemeInDraftSession = useCallback((oldThemeId: string, newThemeId: string) => {
    setThemeDraftSession(prev => {
      if (!prev) return prev
      const matchWorking = prev.workingThemeId === oldThemeId
      const matchEntry = prev.entrySnapshot.themeId === oldThemeId
      const hasHistoryMatch = prev.history.some(item => item.themeId === oldThemeId)
      if (!matchWorking && !matchEntry && !hasHistoryMatch) return prev
      return {
        ...prev,
        workingThemeId: matchWorking ? newThemeId : prev.workingThemeId,
        entrySnapshot: matchEntry
          ? { ...prev.entrySnapshot, themeId: newThemeId }
          : prev.entrySnapshot,
        history: prev.history.map(item => (
          item.themeId === oldThemeId
            ? { ...item, themeId: newThemeId }
            : item
        )),
      }
    })
  }, [])

  const persistCurrentThemePayload = useCallback(async (themeId: string, payload: ThemeTokenPayload) => {
    try {
      await window.api?.theme?.saveCurrent(themeId, payload)
    } catch {
      pushThemeNotice('theme-persist-failed', '[主题] 当前主题配置未能写入，建议重启应用后重试。')
    }
  }, [pushThemeNotice])

  const getDefaultThemePayload = useCallback(async (themeId: string): Promise<ThemeTokenPayload> => {
    const loaded = await window.api?.theme?.load(themeId)
    return createDefaultThemeTokenPayload(loaded?.colors || themeTokenValues)
  }, [themeTokenValues])

  const applyThemeTokenValuesToRoot = useCallback((tokenValues: Record<string, string>) => {
    const root = document.documentElement
    for (const [key, value] of Object.entries(tokenValues)) {
      try {
        root.style.setProperty(key, value)
      } catch {
        // 保持部分应用，后续给出提示
      }
    }
  }, [])

  // 分组渐变应用：为每个 token 生成 `<token>-gradient`（背景/文字消费点回落纯色）与
  // `<token>-fill`（文字渐变经 background-clip:text 时置 transparent）；关闭时移除即回落纯色。
  const applyThemeGradientsToRoot = useCallback((gradients: ThemeGradientsConfig, tokenValues: Record<string, string>) => {
    const root = document.documentElement
    for (const group of THEME_TOKEN_GROUPS) {
      const cfg = gradients[group.id]
      for (const item of group.items) {
        const gradientKey = `${item.tokenKey}-gradient`
        const fillKey = `${item.tokenKey}-fill`
        if (cfg?.enabled) {
          const main = tokenValues[item.tokenKey] || '#000000'
          const second = cfg.secondColors[item.tokenKey] || main
          root.style.setProperty(gradientKey, buildThemeGradientCss(cfg.type, second, main))
          root.style.setProperty(fillKey, 'transparent')
        } else {
          root.style.removeProperty(gradientKey)
          root.style.removeProperty(fillKey)
        }
      }
    }
  }, [])

  const applyFlowLineConfigToRoot = useCallback((flowLine: ThemeTokenPayload['flowLine']) => {
    const root = document.documentElement
    const mode = flowLine.mode === 'multi' ? 'multi' : 'single'
    const activeMainColor = mode === 'multi' ? flowLine.multi.mainColor : flowLine.single.mainColor
    root.style.setProperty('--flow-line-mode', mode)
    root.style.setProperty('--flow-line-main', activeMainColor)
    root.style.setProperty('--flow-line-depth-hue-step', String(flowLine.multi.depthHueStep))
    root.style.setProperty('--flow-line-depth-saturation-step', String(flowLine.multi.depthSaturationStep))
    root.style.setProperty('--flow-line-depth-lightness-step', String(flowLine.multi.depthLightnessStep))
  }, [])

  // 加载主题列表和当前主题
  const skinColors = useRef<SkinPalette | undefined>(undefined)
  const applyTheme = useCallback(async (name: string, persist = true, incomingPayload?: ThemeTokenPayload | null, layer?: SkinPalette): Promise<ThemeTokenPayload | null> => {
    if (persist && useUiLayoutStore.getState().skinPreview) {
      useUiLayoutStore.getState().notifyLayout('请先保留或还原皮肤预览，再更改当前主题。')
      return null
    }
    const raw = await window.api?.theme?.load(name)
    const theme = layer && raw ? { ...raw, colors: { ...raw.colors, ...layer.colors } } : raw
    if (!theme?.colors) {
      pushThemeNotice('theme-apply-load-failed', '[主题] 主题未能完整加载，当前状态可能不完整。建议重启应用后重试。')
      return null
    }

    let payload = resolveThemeTokenPayload(incomingPayload, theme.colors)
    if (persist) {
      try {
        await window.api?.theme?.setCurrent(name)
        const current = await window.api?.theme?.getCurrent()
        if (current?.effectiveThemeId === name && !isReadonlyTheme(name)) {
          payload = resolveThemeTokenPayload(current.themePayload, theme.colors)
        }
      } catch {
        pushThemeNotice('theme-persist-failed', '[主题] 当前主题未能写入配置，建议重启应用后重试。')
      }
    } else if (!incomingPayload) {
      // 预览模式下也需要从已持久化的 payload 中读取 icon 等配置
      try {
        const current = await window.api?.theme?.getCurrent()
        const savedPayload = current?.config?.themePayloads?.[name]
        if (savedPayload) {
          payload = resolveThemeTokenPayload(savedPayload, theme.colors)
        }
      } catch { /* ignore */ }
    }

    // 内置主题与插件主题始终以主题文件色值为准，避免历史 payload 覆盖标题栏等关键令牌。
    if (isReadonlyTheme(name)) {
      payload = resolveThemeTokenPayload({ tokenValues: theme.colors, flowLine: payload.flowLine, icon: payload.icon, gradients: payload.gradients }, theme.colors)
    }

    // 主题文件自带渐变：该主题尚无用户渐变配置时作为初始值（用户改过则以其为准）
    if ((!payload.gradients || Object.keys(payload.gradients).length === 0) && theme.gradients) {
      payload = resolveThemeTokenPayload({ ...payload, gradients: theme.gradients }, theme.colors)
    }

    if (layer) {
      const mainColor = layer.colors?.['--flow-line-main']
      const flowLine = layer.flowLine ?? (mainColor ? {
        ...payload.flowLine,
        single: { ...payload.flowLine.single, mainColor },
        multi: { ...payload.flowLine.multi, mainColor }
      } : payload.flowLine)
      payload = resolveThemeTokenPayload({
        ...payload, tokenValues: { ...payload.tokenValues, ...layer.colors },
        flowLine, gradients: { ...payload.gradients, ...layer.gradients }
      }, theme.colors)
    }
    const root = document.documentElement
    // 键集不同的主题切换（如 59 键 → 31 键）会把上一主题多出的界面变量留在根上，
    // 表现为切主题后局部残留旧配色、重启才恢复——先清掉新主题没有的旧键。
    const nextColorKeys = new Set(Object.keys(theme.colors))
    for (const staleKey of appliedThemeColorKeysRef.current) {
      if (!nextColorKeys.has(staleKey)) {
        try { root.style.removeProperty(staleKey) } catch { /* ignore */ }
      }
    }
    appliedThemeColorKeysRef.current = nextColorKeys
    let appliedCount = 0
    for (const [key, value] of Object.entries(theme.colors)) {
      try {
        root.style.setProperty(key, value as string)
        appliedCount++
      } catch {
        // 保持部分应用，后续给出重启建议
      }
    }
    applyThemeTokenValuesToRoot(payload.tokenValues)
    applyFlowLineConfigToRoot(payload.flowLine)
    applyThemeGradientsToRoot(payload.gradients || {}, payload.tokenValues)
    setThemeTokenValues(payload.tokenValues)
    setThemeFlowLine(payload.flowLine)
    setThemeIconConfig(payload.icon)
    setThemeGradients(payload.gradients || {})
    setCurrentTheme(name)

    const missingRequired = REQUIRED_THEME_COLOR_KEYS.filter(key => !(key in theme.colors))
    if (appliedCount === 0 || missingRequired.length > 0) {
      pushThemeNotice('theme-partial-apply', `[主题] 主题“${name}”仅部分生效，建议重启应用以完成应用。${missingRequired.length > 0 ? `缺失变量：${missingRequired.join(', ')}` : ''}`)
    }
    if (persist) {
      followCurrentTheme()
      await persistCurrentThemePayload(name, payload)
    }
    if (themeRepairMessage) setThemeRepairMessage(null)
    return payload
  }, [applyFlowLineConfigToRoot, applyThemeGradientsToRoot, applyThemeTokenValuesToRoot, isReadonlyTheme, persistCurrentThemePayload, pushThemeNotice, themeRepairMessage])

  const syncThemeLifecycleState = useCallback(async (
    payload: ThemeLifecycleSyncPayload,
    notice?: string | null
  ): Promise<ThemeTokenPayload | null> => {
    setThemeList(payload.themes || [])
    setThemeManagerCommittedThemeId(payload.currentTheme)
    // 列表增删或导入其他主题时，保留编辑器里正在预览的配色和草稿。
    if (showThemeManager && payload.themes.includes(currentTheme) && (themeDraftSession?.dirty || currentTheme !== themeManagerCommittedThemeId)) {
      return null
    }
    const nextPayload = payload.config?.themePayloads?.[payload.currentTheme]
    // 整理主题列表时，不应让删除无关主题打断皮肤的推荐配色。
    const palette = usesSkinColors() ? skinColors.current : undefined
    const useLayer = !showThemeManager && palette && payload.themes.includes(palette.base)
    const applied = useLayer ? await applyTheme(palette.base, false, null, palette)
      : await applyTheme(payload.currentTheme, false, nextPayload)
    if (notice) {
      pushThemeNotice(`theme-manager-notice:${payload.currentTheme}`, `[主题] ${notice}`, 'info', false)
    }
    return applied
  }, [applyTheme, currentTheme, pushThemeNotice, showThemeManager, themeDraftSession?.dirty, themeManagerCommittedThemeId])

  const applyThemeDraftChange = useCallback((nextThemePayload: ThemeTokenPayload, targetThemeId?: string) => {
    const workingThemeId = targetThemeId || currentTheme
    if (!workingThemeId) return
    const payload = resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues)
    if (!themeDraftSession) {
      setThemeDraftSession(createThemeDraftSession(workingThemeId, payload))
    }
    const nextPayload = resolveThemeTokenPayload(nextThemePayload, nextThemePayload.tokenValues)
    applyThemeTokenValuesToRoot(nextPayload.tokenValues)
    applyFlowLineConfigToRoot(nextPayload.flowLine)
    applyThemeGradientsToRoot(nextPayload.gradients || {}, nextPayload.tokenValues)
    setThemeTokenValues(nextPayload.tokenValues)
    setThemeFlowLine(nextPayload.flowLine)
    setThemeIconConfig(nextPayload.icon)
    setThemeGradients(nextPayload.gradients || {})
    setThemeDraftSession(prev => {
      const baseSession = prev ?? createThemeDraftSession(workingThemeId, payload)
      const nextHistory = baseSession.history
        .slice(0, baseSession.historyCursor + 1)
        .concat([{ themeId: workingThemeId, payload: nextPayload }])
      return {
        ...baseSession,
        workingThemeId,
        workingPayload: nextPayload,
        dirty: true,
        history: nextHistory,
        historyCursor: nextHistory.length - 1,
      }
    })
  }, [applyFlowLineConfigToRoot, applyThemeTokenValuesToRoot, currentTheme, themeDraftSession, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const buildAutoCopiedThemeName = useCallback((baseThemeId: string): string => {
    const normalizedBase = `${baseThemeId}-副本`
    const existing = new Set(themeList)
    if (!existing.has(normalizedBase)) return normalizedBase
    let suffix = 2
    while (existing.has(`${normalizedBase}-${suffix}`)) {
      suffix++
    }
    return `${normalizedBase}-${suffix}`
  }, [themeList])

  const ensureEditableThemeId = useCallback(async (): Promise<string | null> => {
    if (!currentTheme) return null
    if (!isReadonlyTheme(currentTheme)) return currentTheme

    const autoThemeName = buildAutoCopiedThemeName(currentTheme)
    const saveResult = await window.api?.theme?.saveAsCustom({
      name: autoThemeName,
      activate: false,
      sourceThemeId: currentTheme,
      themePayload: resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues),
    }) as SaveAsCustomThemeResult | undefined
    if (!saveResult) {
      setThemeSaveFeedback('创建内置主题副本失败，请稍后重试。')
      return null
    }
    if (!saveResult.success) {
      setThemeSaveFeedback(saveResult.message || '创建内置主题副本失败，请稍后重试。')
      return null
    }

    followCurrentTheme()
    const payload = await applyTheme(saveResult.themeId, false, saveResult.themePayload)
    if (!payload) {
      setThemeSaveFeedback(`主题“${saveResult.themeId}”创建成功，但激活失败，请重新选择该主题。`)
      return null
    }

    setThemeList(prev => prev.includes(saveResult.themeId) ? prev : [...prev, saveResult.themeId])
    setThemeDraftSession(createThemeDraftSession(saveResult.themeId, payload))
    setThemeSaveFeedback(`已自动基于“${currentTheme}”创建可编辑副本“${saveResult.themeId}”。`)
    return saveResult.themeId
  }, [applyTheme, buildAutoCopiedThemeName, currentTheme, isReadonlyTheme, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const canUndoThemeDraft = (themeDraftSession?.historyCursor ?? 0) > 0

  const handleThemeDraftUndo = useCallback(async () => {
    if (!themeDraftSession) return
    if (themeDraftSession.historyCursor <= 0) return
    const nextCursor = themeDraftSession.historyCursor - 1
    const snapshot = themeDraftSession.history[nextCursor]
    if (!snapshot) return
    const restoredPayload = await applyTheme(snapshot.themeId, false, snapshot.payload)
    if (!restoredPayload) return
    setThemeDraftSession(prev => {
      if (!prev) return prev
      return {
        ...prev,
        workingThemeId: snapshot.themeId,
        workingPayload: restoredPayload,
        dirty: nextCursor > 0,
        historyCursor: nextCursor,
      }
    })
  }, [applyTheme, themeDraftSession])

  const handleThemeDraftRestoreBaseline = useCallback(async () => {
    if (!themeDraftSession) return
    const baselineSnapshot = themeDraftSession.entrySnapshot
    const restoredPayload = await applyTheme(baselineSnapshot.themeId, false, baselineSnapshot.payload)
    if (!restoredPayload) return
    setThemeDraftSession(prev => {
      if (!prev) return prev
      return {
        ...prev,
        workingThemeId: baselineSnapshot.themeId,
        workingPayload: restoredPayload,
        dirty: false,
        historyCursor: 0,
      }
    })
  }, [applyTheme, themeDraftSession])

  const handleThemeTokenChange = useCallback((tokenKey: string, value: string) => {
    void (async () => {
      const editableThemeId = await ensureEditableThemeId()
      if (!editableThemeId) return
      const nextTokenValues = { ...themeTokenValues, [tokenKey]: value }
      const payload = resolveThemeTokenPayload({ tokenValues: nextTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, nextTokenValues)
      applyThemeDraftChange(payload, editableThemeId)
    })()
  }, [applyThemeDraftChange, ensureEditableThemeId, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeFlowLineModeChange = useCallback((mode: FlowLineMode) => {
    void (async () => {
      const editableThemeId = await ensureEditableThemeId()
      if (!editableThemeId) return
      const currentMainColor = themeFlowLine.mode === 'multi'
        ? themeFlowLine.multi.mainColor
        : themeFlowLine.single.mainColor
      const nextFlowLine = mode === 'multi'
        ? { ...themeFlowLine, mode, multi: { ...themeFlowLine.multi, mainColor: currentMainColor } }
        : { ...themeFlowLine, mode, single: { ...themeFlowLine.single, mainColor: currentMainColor } }
      const nextTokenValues = { ...themeTokenValues }
      for (const tokenKey of FLOW_LINE_TOKEN_KEYS) {
        nextTokenValues[tokenKey] = currentMainColor
      }
      const payload = resolveThemeTokenPayload({ tokenValues: nextTokenValues, flowLine: nextFlowLine, icon: themeIconConfig, gradients: themeGradients }, nextTokenValues)
      applyThemeDraftChange(payload, editableThemeId)
    })()
  }, [applyThemeDraftChange, ensureEditableThemeId, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeFlowLineMainColorChange = useCallback((value: string) => {
    void (async () => {
      const editableThemeId = await ensureEditableThemeId()
      if (!editableThemeId) return
      const nextFlowLine = themeFlowLine.mode === 'multi'
        ? { ...themeFlowLine, multi: { ...themeFlowLine.multi, mainColor: value } }
        : { ...themeFlowLine, single: { ...themeFlowLine.single, mainColor: value } }
      const nextTokenValues = { ...themeTokenValues }
      for (const tokenKey of FLOW_LINE_TOKEN_KEYS) {
        nextTokenValues[tokenKey] = value
      }
      const payload = resolveThemeTokenPayload({ tokenValues: nextTokenValues, flowLine: nextFlowLine, icon: themeIconConfig, gradients: themeGradients }, nextTokenValues)
      applyThemeDraftChange(payload, editableThemeId)
    })()
  }, [applyThemeDraftChange, ensureEditableThemeId, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeFlowLineDepthStepChange = useCallback((key: keyof FlowLineMultiConfig, value: number) => {
    if (!Number.isFinite(value)) return
    void (async () => {
      const editableThemeId = await ensureEditableThemeId()
      if (!editableThemeId) return
      const nextFlowLine = {
        ...themeFlowLine,
        multi: {
          ...themeFlowLine.multi,
          [key]: value,
        },
      }
      const payload = resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: nextFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues)
      applyThemeDraftChange(payload, editableThemeId)
    })()
  }, [applyThemeDraftChange, ensureEditableThemeId, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handlePreserveToolbarIconOriginalColorsChange = useCallback((value: boolean) => {
    void (async () => {
      const editableThemeId = await ensureEditableThemeId()
      if (!editableThemeId) return
      const payload = resolveThemeTokenPayload(
        {
          tokenValues: themeTokenValues,
          flowLine: themeFlowLine,
          icon: {
            ...themeIconConfig,
            preserveToolbarIconOriginalColors: value,
          },
        },
        themeTokenValues
      )
      applyThemeDraftChange(payload, editableThemeId)
    })()
  }, [applyThemeDraftChange, ensureEditableThemeId, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeTokenResetItem = useCallback(async (_groupId: ThemeTokenGroupId, tokenKey: string) => {
    const editableThemeId = await ensureEditableThemeId()
    if (!editableThemeId) return
    const defaults = await getDefaultThemePayload(editableThemeId)
    const resetValue = defaults.tokenValues[tokenKey] || themeTokenValues[tokenKey] || '#000000'
    const nextTokenValues = { ...themeTokenValues, [tokenKey]: resetValue }
    const payload = resolveThemeTokenPayload({ tokenValues: nextTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, nextTokenValues)
    applyThemeDraftChange(payload, editableThemeId)
  }, [applyThemeDraftChange, ensureEditableThemeId, getDefaultThemePayload, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  // 分组渐变配置变更（开关/类型/某行第二色），走草稿链路实时预览
  const handleThemeGradientChange = useCallback((groupId: ThemeTokenGroupId, patch: { enabled?: boolean; type?: ThemeGradientType; secondColor?: { tokenKey: string; value: string } }) => {
    void (async () => {
      const editableThemeId = await ensureEditableThemeId()
      if (!editableThemeId) return
      const prev = themeGradients[groupId] || DEFAULT_THEME_GROUP_GRADIENT
      const next = {
        enabled: patch.enabled ?? prev.enabled,
        type: patch.type ?? prev.type,
        secondColors: { ...prev.secondColors },
      }
      if (patch.secondColor) next.secondColors[patch.secondColor.tokenKey] = patch.secondColor.value
      const nextGradients = { ...themeGradients, [groupId]: next }
      const payload = resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: nextGradients }, themeTokenValues)
      applyThemeDraftChange(payload, editableThemeId)
    })()
  }, [applyThemeDraftChange, ensureEditableThemeId, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeTokenResetGroup = useCallback(async (groupId: ThemeTokenGroupId) => {
    if (!window.confirm('确定重置该分组令牌吗?')) return
    const editableThemeId = await ensureEditableThemeId()
    if (!editableThemeId) return

    const defaults = await getDefaultThemePayload(editableThemeId)
    const nextTokenValues = { ...themeTokenValues }
    let nextFlowLine = { ...themeFlowLine }

    if (groupId === 'flow-line') {
      if (themeFlowLine.mode === 'multi') {
        nextFlowLine = { ...themeFlowLine, multi: { ...defaults.flowLine.multi } }
      }
      if (themeFlowLine.mode === 'single') {
        nextFlowLine = { ...themeFlowLine, single: { ...defaults.flowLine.single } }
      }
      const flowLineMainColor = themeFlowLine.mode === 'multi'
        ? nextFlowLine.multi.mainColor
        : nextFlowLine.single.mainColor
      for (const tokenKey of FLOW_LINE_TOKEN_KEYS) {
        nextTokenValues[tokenKey] = flowLineMainColor
      }
    } else {
      const group = THEME_TOKEN_GROUPS.find(item => item.id === groupId)
      for (const item of group?.items || []) {
        nextTokenValues[item.tokenKey] = defaults.tokenValues[item.tokenKey]
      }
    }

    // 重置本组同时关闭该组渐变
    const nextGradients = { ...themeGradients }
    delete nextGradients[groupId]
    const payload = resolveThemeTokenPayload({ tokenValues: nextTokenValues, flowLine: nextFlowLine, icon: themeIconConfig, gradients: nextGradients }, nextTokenValues)
    applyThemeDraftChange(payload, editableThemeId)
  }, [applyThemeDraftChange, ensureEditableThemeId, getDefaultThemePayload, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeTokenResetAll = useCallback(async () => {
    if (!window.confirm('确定恢复全部主题令牌默认值吗?')) return
    const editableThemeId = await ensureEditableThemeId()
    if (!editableThemeId) return
    const defaults = await getDefaultThemePayload(editableThemeId)
    applyThemeDraftChange(defaults, editableThemeId)
  }, [applyThemeDraftChange, ensureEditableThemeId, getDefaultThemePayload])

  const handleThemeSelect = useCallback(async (themeId: string) => {
    const hadDraft = !!themeDraftSession
    if (hadDraft) {
      setThemeDraftSession(null)
    }
    const payload = await applyTheme(themeId)
    if (!payload || !hadDraft) return
    const nextDraft = createThemeDraftSession(themeId, payload)
    setThemeDraftSession(nextDraft)
  }, [applyTheme, themeDraftSession])

  const getCurrentThemePayloadForManager = useCallback(() => (
    resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues)
  ), [themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeManagerCreateFromCurrent = useCallback(async (name: string): Promise<{ success: boolean; message?: string }> => {
    const validation = validateCustomThemeName(name)
    if (!validation.valid) {
      return { success: false, message: validation.message || '主题名称无效。' }
    }
    const result = await window.api?.theme?.createFromCurrent({
      name: validation.normalizedName,
      themePayload: getCurrentThemePayloadForManager(),
    })
    if (!result) {
      return { success: false, message: '创建主题失败，请稍后重试。' }
    }
    if (!result.success) {
      return { success: false, message: result.message || '创建主题失败，请更换名称后重试。' }
    }

    followCurrentTheme()
    const payload = await syncThemeLifecycleState(result)
    if (payload) {
      setThemeDraftSession(createThemeDraftSession(result.themeId, payload))
    } else {
      setThemeDraftSession(null)
    }
    return { success: true, message: `主题“${result.themeId}”已创建并激活。` }
  }, [getCurrentThemePayloadForManager, syncThemeLifecycleState])

  const handleThemeManagerRename = useCallback(async (themeId: string, newName: string): Promise<{ success: boolean; message?: string }> => {
    if (!themeId) return { success: false, message: '请选择要重命名的主题。' }
    const result = await window.api?.theme?.rename({ themeId, newName })
    if (!result) {
      return { success: false, message: '重命名主题失败，请稍后重试。' }
    }
    if (!result.success) {
      return { success: false, message: result.message || '重命名失败。' }
    }

    setThemeList(result.themes)
    setThemeManagerCommittedThemeId(result.currentTheme)
    if (currentTheme === result.oldThemeId) setCurrentTheme(result.newThemeId)
    renameThemeInDraftSession(result.oldThemeId, result.newThemeId)
    return { success: true, message: `主题已重命名为“${result.newThemeId}”。` }
  }, [currentTheme, renameThemeInDraftSession])

  const handleThemeManagerDelete = useCallback(async (themeId: string, confirmThemeName: string): Promise<{ success: boolean; message?: string }> => {
    if (!themeId) return { success: false, message: '请选择要删除的主题。' }
    const result = await window.api?.theme?.delete({ themeId, confirmThemeName })
    if (!result) {
      return { success: false, message: '删除主题失败，请稍后重试。' }
    }
    if (!result.success) {
      return { success: false, message: result.message || '删除主题失败。' }
    }
    await syncThemeLifecycleState(result, result.notice)
    if (result.deletedThemeId === themeDraftSession?.workingThemeId) {
      setThemeDraftSession(null)
      setThemeSaveFeedback(null)
    }
    return { success: true, message: result.notice || `主题“${result.deletedThemeId}”已删除。` }
  }, [syncThemeLifecycleState, themeDraftSession?.workingThemeId])

  const handleSettingsSave = useCallback(async (next: IDESettings) => {
    try {
      const saved = await window.api?.settings?.save(next)
      if (saved) setIdeSettings(resolveIDESettings(saved))
      else setIdeSettings(resolveIDESettings(next))
    } catch {
      setIdeSettings(resolveIDESettings(next))
    }
  }, [])

  const handleThemeManagerExport = useCallback(async (themeId: string): Promise<{ success: boolean; message?: string }> => {
    if (!themeId) return { success: false, message: '请选择要导出的主题。' }
    const testExport = (window as Window & {
      __ycideTestThemeExport?: (theme: string) => Promise<
        | { success: true; filePath: string; fileName: string; themeId: string }
        | { success: false; canceled?: true; code?: string; message?: string }
      >
    }).__ycideTestThemeExport
    const result = testExport
      ? await testExport(themeId)
      : await window.api?.theme?.export({ themeId })
    if (!result) {
      return { success: false, message: '导出主题失败，请稍后重试。' }
    }
    if (!result.success) {
      if (result.canceled) {
        return { success: false, message: '已取消导出。' }
      }
      return { success: false, message: result.message || '导出主题失败。' }
    }
    return { success: true, message: `已导出：${result.fileName}` }
  }, [])

  const handleThemeManagerSaveTheme = useCallback(async (themeId: string): Promise<{ success: boolean; message?: string }> => {
    if (!themeId) return { success: false, message: '请选择要保存的主题。' }
    if (themeId === '默认深色' || themeId === '默认浅色') {
      return { success: false, message: '内置主题不支持直接保存，请使用“另存为”。' }
    }
    if (themeId !== currentTheme) {
      return { success: false, message: '请先将该主题设为当前，再进行保存。' }
    }
    const payload = resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues)
    const config = await window.api?.theme?.saveCurrent(themeId, payload)
    if (!config) {
      return { success: false, message: '保存主题失败，请稍后重试。' }
    }
    followCurrentTheme()
    setThemeManagerCommittedThemeId(themeId)
    setThemeDraftSession(createThemeDraftSession(themeId, payload))
    setThemeSaveFeedback(null)
    return { success: true, message: `主题“${themeId}”已保存。` }
  }, [currentTheme, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeManagerApplyTheme = useCallback(async (themeId: string) => {
    if (themeDraftSession?.dirty) {
      const result = await handleThemeManagerSaveTheme(themeId)
      setThemeSaveFeedback(result.message ?? null)
      return
    }
    if (await applyTheme(themeId)) setThemeManagerCommittedThemeId(themeId)
  }, [applyTheme, handleThemeManagerSaveTheme, themeDraftSession])

  const handleThemeManagerSaveAsTheme = useCallback(async (sourceThemeId: string, name: string): Promise<{ success: boolean; message?: string }> => {
    if (!sourceThemeId) return { success: false, message: '请选择要另存为的主题。' }
    if (sourceThemeId !== currentTheme) {
      return { success: false, message: '请先将该主题设为当前，再进行另存为。' }
    }
    const validation = validateCustomThemeName(name)
    if (!validation.valid) {
      const message = validation.message || '主题名称无效。'
      setThemeSaveFeedback(message)
      return { success: false, message }
    }

    const saveResult = await window.api?.theme?.saveAsCustom({
      name: validation.normalizedName,
      sourceThemeId,
      themePayload: resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues),
    }) as SaveAsCustomThemeResult | undefined
    if (!saveResult) {
      const message = '保存主题失败，请稍后重试。'
      setThemeSaveFeedback(message)
      return { success: false, message }
    }
    if (!saveResult.success) {
      const message = saveResult.message || '保存主题失败，请更换名称后重试。'
      setThemeSaveFeedback(message)
      return { success: false, message }
    }

    followCurrentTheme()
    const payload = await applyTheme(saveResult.themeId, false, saveResult.themePayload)
    if (!payload) {
      const message = `主题“${saveResult.themeId}”保存成功，但激活失败，请重新选择该主题。`
      setThemeSaveFeedback(message)
      return { success: false, message }
    }

    setThemeList(prev => prev.includes(saveResult.themeId) ? prev : [...prev, saveResult.themeId])
    setThemeManagerCommittedThemeId(saveResult.themeId)
    setThemeDraftSession(createThemeDraftSession(saveResult.themeId, payload))
    setThemeSaveFeedback(null)
    return { success: true, message: `已另存为“${saveResult.themeId}”。` }
  }, [applyTheme, currentTheme, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeManagerImportPrepare = useCallback(async (): Promise<ThemeManagerImportPrepareResult> => {
    const testImportPrepare = (window as Window & {
      __ycideTestThemeImportPrepare?: () => Promise<ThemeManagerImportPrepareResult>
    }).__ycideTestThemeImportPrepare
    const result = testImportPrepare
      ? await testImportPrepare()
      : await window.api?.theme?.import()
    if (!result) {
      return {
        status: 'invalid',
        diagnostics: [{ path: '$', code: 'invalid_value', message: '导入失败，请稍后重试。' }],
      }
    }
    if (result.status === 'invalid') {
      return {
        status: 'invalid',
        diagnostics: result.diagnostics || [],
      }
    }
    if (result.status === 'conflict') {
      return {
        status: 'conflict',
        importedTheme: result.importedTheme,
        existingThemeId: result.existingThemeId,
        allowedDecisions: result.allowedDecisions,
      }
    }
    if (result.status === 'ready') {
      return {
        status: 'ready',
        importedTheme: result.importedTheme,
        targetThemeId: result.targetThemeId,
      }
    }
    return { status: 'canceled' }
  }, [])

  const handleThemeManagerImportCommit = useCallback(async (
    request: { importedTheme: ThemeDefinition; decision?: ThemeImportConflictDecision }
  ): Promise<{ success: boolean; importedThemeId?: string; message?: string }> => {
    // UI 测试注入的替身，签名与真实的 window.api.theme.importCommit 一致
    const testImportCommit = (window as Window & {
      __ycideTestThemeImportCommit?: Window['api']['theme']['importCommit']
    }).__ycideTestThemeImportCommit
    const result = testImportCommit
      ? await testImportCommit(request)
      : await window.api?.theme?.importCommit(request)
    if (!result) {
      return { success: false, message: '导入提交失败，请稍后重试。' }
    }
    if (!result.success) {
      if (result.code === 'conflict_decision_required') {
        return { success: false, message: '请先选择冲突处理策略。' }
      }
      if (result.code === 'invalid_conflict_decision') {
        return { success: false, message: '覆盖导入必须进行二次确认。' }
      }
      if (result.code === 'invalid_payload' && result.diagnostics?.length) {
        return { success: false, message: result.diagnostics.map((item: ThemeImportValidationDiagnostic) => `${item.path}: ${item.message}`).join('\n') }
      }
      return { success: false, message: result.message || '导入提交失败。' }
    }
    await syncThemeLifecycleState(result)
    return { success: true, importedThemeId: result.importedThemeId, message: `已导入：${result.importedThemeId}` }
  }, [syncThemeLifecycleState])

  const handleSaveAsCustomTheme = useCallback(async (name: string): Promise<{ success: boolean; message?: string }> => {
    if (!currentTheme) {
      return { success: false, message: '当前主题不可用，请重新打开设置后重试。' }
    }
    const validation = validateCustomThemeName(name)
    if (!validation.valid) {
      const message = validation.message || '主题名称无效。'
      setThemeSaveFeedback(message)
      return { success: false, message }
    }

    const saveResult = await window.api?.theme?.saveAsCustom({
      name: validation.normalizedName,
      sourceThemeId: currentTheme,
      themePayload: resolveThemeTokenPayload({ tokenValues: themeTokenValues, flowLine: themeFlowLine, icon: themeIconConfig, gradients: themeGradients }, themeTokenValues),
    }) as SaveAsCustomThemeResult | undefined
    if (!saveResult) {
      const message = '保存主题失败，请稍后重试。'
      setThemeSaveFeedback(message)
      return { success: false, message }
    }
    if (!saveResult.success) {
      const message = saveResult.message || '保存主题失败，请更换名称后重试。'
      setThemeSaveFeedback(message)
      return { success: false, message }
    }

    followCurrentTheme()
    const payload = await applyTheme(saveResult.themeId, false, saveResult.themePayload)
    if (!payload) {
      const message = `主题“${saveResult.themeId}”保存成功，但激活失败，请重新选择该主题。`
      setThemeSaveFeedback(message)
      return { success: false, message }
    }

    setThemeList(prev => prev.includes(saveResult.themeId) ? prev : [...prev, saveResult.themeId])
    setThemeDraftSession(createThemeDraftSession(saveResult.themeId, payload))
    setThemeSaveFeedback(null)
    return { success: true }
  }, [applyTheme, currentTheme, themeFlowLine, themeGradients, themeIconConfig, themeTokenValues])

  const handleThemeSettingsClose = useCallback(() => {
    setThemeDraftSession(null)
    setThemeSaveFeedback(null)
    setShowThemeSettings(false)
  }, [])

  const handleThemeDraftCloseIntent = useCallback(async (intent: ThemeDraftCloseIntent): Promise<boolean> => {
    if (!themeDraftSession?.dirty) {
      if (intent !== 'app-exit') {
        handleThemeSettingsClose()
      }
      return true
    }
    const testCloseDecision = (window as Window & {
      __ycideTestThemeDraftCloseDecision?: ((closeIntent: ThemeDraftCloseIntent) => ThemeDraftCloseDecision | Promise<ThemeDraftCloseDecision>)
    }).__ycideTestThemeDraftCloseDecision
    const action = testCloseDecision
      ? await testCloseDecision(intent)
      : await window.api?.dialog?.confirmUnsavedThemeDraftClose(intent) as ThemeDraftCloseDecision | undefined
    if (action === 'continue') return false
    if (action === 'discard') {
      if (intent !== 'app-exit') {
        handleThemeSettingsClose()
      }
      return true
    }
    const draftThemeId = themeDraftSession?.workingThemeId
    if (!draftThemeId) {
      setShowThemeManager(true)
      setThemeSaveFeedback('未找到可保存的主题草稿，请重试。')
      return false
    }

    const saveResult = await handleThemeManagerSaveTheme(draftThemeId)
    if (!saveResult.success) {
      setShowThemeManager(true)
      setThemeSaveFeedback(saveResult.message || '保存主题失败，请重试。')
      return false
    }

    if (intent !== 'app-exit') {
      handleThemeSettingsClose()
    }
    return true
  }, [handleThemeManagerSaveTheme, handleThemeSettingsClose, themeDraftSession])

  const selectThemeForEditing = useCallback(async (themeId: string) => {
    if (!themeId) return
    if (themeId !== currentTheme) {
      if (themeDraftSession && !await handleThemeDraftCloseIntent('close-button')) return
      const loaded = await applyTheme(themeId, false)
      if (!loaded) return
    }
    if (!showThemeManager) setThemeManagerCommittedThemeId(currentTheme)
    setShowThemeManager(true)
    editorRef.current?.openThemeDetail()
  }, [applyTheme, currentTheme, handleThemeDraftCloseIntent, setShowThemeManager, showThemeManager, themeDraftSession])

  const closeThemeDetail = useCallback(async () => {
    if (!await handleThemeDraftCloseIntent('close-button')) return false
    const restore = (await window.api.theme.getCurrent()).effectiveThemeId || themeManagerCommittedThemeId
    const palette = usesSkinColors() ? skinColors.current : undefined
    if (palette && themeList.includes(palette.base)) await applyTheme(palette.base, false, null, palette)
    else if (restore && themeList.includes(restore)) await applyTheme(restore, false)
    setShowThemeManager(false)
    return true
  }, [applyTheme, handleThemeDraftCloseIntent, setShowThemeManager, themeList, themeManagerCommittedThemeId])

  const skins = useSkins({
    currentTheme,
    payload: getCurrentThemePayloadForManager,
    apply: async (name, persist, payload, palette) => {
      const applied = await applyTheme(name, persist, payload, palette)
      if (applied) skinColors.current = palette
      return applied
    },
    closeDraft: async () => showThemeManager || themeDraftSession ? closeThemeDetail() : true
  })
  const { startup: startSkinSession } = skins
  const bootAppearance = useRef(false)

  // 主题列表变化时同步主题来源；插件启停可能增减插件提供的主题，届时重新获取列表
  useEffect(() => {
    let cancelled = false
    void window.api?.theme?.getSources?.().then(sources => {
      if (cancelled || !sources) return
      themeSourcesRef.current = sources
      setThemeSources(sources)
    })
    return () => { cancelled = true }
  }, [themeList])

  useEffect(() => window.api?.on?.('plugins:changed', () => {
    void window.api?.theme?.getList().then(list => { if (list) setThemeList(list) })
  }), [])

  useEffect(() => {
    (async () => {
      if (bootAppearance.current) return
      bootAppearance.current = true
      try {
        const list = await window.api?.theme?.getList()
        if (list) setThemeList(list)
        const saved = await window.api?.theme?.getCurrent()
        if (!saved?.effectiveThemeId) return
        await applyTheme(saved.effectiveThemeId, false, saved.themePayload)
        if (saved.warning) handleThemeWarning(saved.warning)
      } finally {
        await startSkinSession()
      }
    })()
  }, [applyTheme, handleThemeWarning, startSkinSession])


  useEffect(() => {
    if (!showThemeManager) {
      if (themeManagerCommittedThemeId !== null) {
        setThemeManagerCommittedThemeId(null)
      }
      return
    }
    if (currentTheme && (!themeManagerCommittedThemeId || !themeList.includes(themeManagerCommittedThemeId))) {
      setThemeManagerCommittedThemeId(currentTheme)
    }
  }, [showThemeManager, themeManagerCommittedThemeId, currentTheme, themeList])

  // ── 系统设置独立窗口 ──
  useEffect(() => {
    if (!showSettings) {
      if (settingsWindowRef.current && !settingsWindowRef.current.closed) {
        settingsWindowRef.current.close()
      }
      settingsWindowRef.current = null
      setSettingsPortalRoot(null)
      return
    }

    settingsBaselineRef.current = { ...ideSettings }

    if (!settingsWindowRef.current || settingsWindowRef.current.closed) {
      const popup = window.open('about:blank', 'ycIDE-settings', 'popup=yes,width=520,height=620,left=200,top=120')
      if (!popup) {
        setShowSettings(false)
        return
      }
      popup.document.title = '系统设置 - ycIDE'
      popup.document.body.innerHTML = ''
      popup.document.body.style.margin = '0'
      popup.document.body.style.overflow = 'hidden'

      const root = popup.document.createElement('div')
      root.id = 'settings-root'
      root.style.width = '100%'
      root.style.height = '100%'
      popup.document.body.appendChild(root)

      popup.document.head.innerHTML = ''
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
        popup.document.head.appendChild(node.cloneNode(true))
      })
      watchAppearance(popup)

      const handlePopupClosed = (): void => {
        setIdeSettings(resolveIDESettings(settingsBaselineRef.current))
        settingsWindowRef.current = null
        setSettingsPortalRoot(null)
        setShowSettings(false)
      }
      popup.addEventListener('beforeunload', handlePopupClosed)

      settingsWindowRef.current = popup
      setSettingsPortalRoot(root)
    } else {
      const popup = settingsWindowRef.current
      popup.focus()
      const root = popup.document.getElementById('settings-root') as HTMLElement | null
      setSettingsPortalRoot(root)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettings])

  useEffect(() => () => {
    if (settingsWindowRef.current && !settingsWindowRef.current.closed) {
      settingsWindowRef.current.close()
    }
  }, [])

  const handleSettingsPreviewChange = useCallback((draft: IDESettings) => {
    setIdeSettings(resolveIDESettings(draft))
  }, [])

  const handleSettingsCancel = useCallback(() => {
    setIdeSettings(resolveIDESettings(settingsBaselineRef.current))
    setShowSettings(false)
  }, [])

  const handleSettingsSaveAndClose = useCallback(async (next: IDESettings) => {
    await handleSettingsSave(next)
    setShowSettings(false)
  }, [handleSettingsSave])

  const extractSubroutineNodes = useCallback((content: string, fileName: string, unusedSubNames?: Set<string>): TreeNode[] => {
    const nodes: TreeNode[] = []
    const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
    const re = /^\s*\.子程序\s+([^,\s]+)/
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i])
      if (!m) continue
      const subName = (m[1] || '').trim()
      if (!subName) continue
      nodes.push({
        id: `${fileName}::sub::${i}`,
        label: subName,
        type: 'sub',
        fileId: fileName,
        fileName,
        unused: unusedSubNames?.has(subName) || undefined,
      })
    }
    return nodes
  }, [])

  const extractGlobalVarNodes = useCallback((content: string, fileName: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
    const re = /^\s*\.全局变量\s+([^,\s]+)/
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i])
      if (!m) continue
      const name = (m[1] || '').trim()
      if (!name) continue
      nodes.push({
        id: `${fileName}::global::${i}`,
        label: name,
        type: 'field',
        fileId: fileName,
        fileName,
      })
    }
    return nodes
  }, [])

  const extractConstantNodes = useCallback((content: string, fileName: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
    const re = /^\s*\.(?:常量|长文本常量)\s+([^,\s]+)/
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i])
      if (!m) continue
      const name = (m[1] || '').trim()
      if (!name) continue
      nodes.push({
        id: `${fileName}::const::${i}`,
        label: name,
        type: 'constant',
        symbol: lines[i].trimStart().startsWith('.长文本常量') ? 'longConstant' : 'constant',
        fileId: fileName,
        fileName,
      })
    }
    return nodes
  }, [])

  const extractDataTypeNodes = useCallback((content: string, fileName: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
    const re = /^\s*\.数据类型\s+([^,\s]+)/
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i])
      if (!m) continue
      const name = (m[1] || '').trim()
      if (!name) continue
      nodes.push({
        id: `${fileName}::dtype::${i}`,
        label: name,
        type: 'class',
        fileId: fileName,
        fileName,
      })
    }
    return nodes
  }, [])

  const extractDllCommandNodes = useCallback((content: string, fileName: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
    const re = /^\s*\.(?:DLL命令|指针命令)\s+([^,\s]+)/
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i])
      if (!m) continue
      const name = (m[1] || '').trim()
      if (!name) continue
      nodes.push({
        id: `${fileName}::dll::${i}`,
        label: name,
        type: 'dll',
        symbol: lines[i].trimStart().startsWith('.指针命令') ? 'pointer' : 'dll',
        fileId: fileName,
        fileName,
      })
    }
    return nodes
  }, [])

  const extractResourceNodes = useCallback((content: string, tableFileName: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    for (const [i, line] of content.split(/\r?\n/).entries()) {
      const declaration = /^\s*\.(资源|常量|图片|声音)\s+(.+)/.exec(line)
      if (!declaration) continue
      const [resourceName, fileName = '', type] = splitCSV(declaration[2], true).map(field => unquote(field.trim()))
      const resourceType = declaration[1] === '资源' ? type : declaration[1] === '常量' ? undefined : declaration[1]
      nodes.push({
        id: `${tableFileName}::const::${i}`,
        label: resourceName || fileName || `资源${i + 1}`,
        type: 'resource',
        symbol: mediaSymbol(fileName, resourceType) ?? 'resource',
        fileId: tableFileName,
        fileName: tableFileName,
      })
    }
    return nodes
  }, [])

  // 从 epp 文件列表构建项目树，按类别分组
  const buildProjectTreeFromEpp = useCallback(async (projectName: string, files: Array<{ type: string; fileName: string; flag: number }>, projectDir: string): Promise<TreeNode[]> => {
    const windowFiles: TreeNode[] = []
    const sourceFiles: TreeNode[] = []
    const globalVarFiles: TreeNode[] = []
    const constantFiles: TreeNode[] = []
    const dataTypeFiles: TreeNode[] = []
    const dllCmdFiles: TreeNode[] = []
    const resourceFiles: TreeNode[] = []

    // 先读全部源码（.eyc/.ecc 同为 EYC 类型），做"未调用子程序"全项目判定；内容缓存供编辑时重算
    const sourceContents = new Map<string, string>()
    for (const f of files) {
      if (f.type !== 'EYC') continue
      const content = await window.api?.project?.readFile(joinPath(projectDir, f.fileName))
      sourceContents.set(f.fileName, content || '')
    }
    projectSourceContentsRef.current = sourceContents
    const unusedSubNames = computeUnusedSubNames(sourceContents.values())
    // 窗口可以关联不同名的源码，按窗口定义识别，旧项目按同名文件回退。
    const windowSources = new Set<string>()
    for (const form of files) {
      if (form.type !== 'EFW') continue
      let source = stripFileExtension(form.fileName) + '.eyc'
      try {
        const raw = await window.api.project.readFile(joinPath(projectDir, form.fileName))
        const data = JSON.parse((raw || '').replace(/^\uFEFF/, ''))
        if (typeof data?.sourceFile === 'string' && data.sourceFile.trim()) source = data.sourceFile.trim()
      } catch { /* 窗口缺失或损坏时仍允许浏览项目 */ }
      windowSources.add(source.replace(/\\/g, '/').toLowerCase())
    }

    for (const f of files) {
      if (f.type === 'EFW') {
        windowFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'window' })
      } else if (f.type === 'EYC') {
        const content = sourceContents.get(f.fileName) || ''
        const subNodes = extractSubroutineNodes(content, f.fileName, unusedSubNames)
        sourceFiles.push({
          id: f.fileName,
          symbol: windowSources.has(f.fileName.replace(/\\/g, '/').toLowerCase()) ? 'windowAssembly' : undefined,
          label: extractAssemblyLabel(content) || stripFileExtension(f.fileName),
          type: 'module', children: subNodes, expanded: false,
        })
      } else if (f.type === 'EGV') {
        const filePath = joinPath(projectDir, f.fileName)
        const content = await window.api?.project?.readFile(filePath)
        const varNodes = extractGlobalVarNodes(content || '', f.fileName)
        globalVarFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'module', children: varNodes, expanded: false })
      } else if (f.type === 'ECS') {
        const filePath = joinPath(projectDir, f.fileName)
        const content = await window.api?.project?.readFile(filePath)
        const constNodes = extractConstantNodes(content || '', f.fileName)
        constantFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'module', children: constNodes, expanded: false })
      } else if (f.type === 'EDT') {
        const filePath = joinPath(projectDir, f.fileName)
        const content = await window.api?.project?.readFile(filePath)
        const dtNodes = extractDataTypeNodes(content || '', f.fileName)
        dataTypeFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'module', children: dtNodes, expanded: false })
      } else if (f.type === 'ELL') {
        const filePath = joinPath(projectDir, f.fileName)
        const content = await window.api?.project?.readFile(filePath)
        const dllNodes = extractDllCommandNodes(content || '', f.fileName)
        dllCmdFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'module', children: dllNodes, expanded: false })
      } else if (f.type === 'ERC') {
        const filePath = joinPath(projectDir, f.fileName)
        const content = await window.api?.project?.readFile(filePath)
        const resNodes = extractResourceNodes(content || '', f.fileName)
        resourceFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'module', children: resNodes, expanded: false })
      } else {
        if (f.type === 'RES') continue
        resourceFiles.push({ id: f.fileName, label: stripFileExtension(f.fileName), type: 'resource' })
      }
    }

    const categories: TreeNode[] = []
    categories.push({ id: '_cat_windows', label: '窗口', type: 'folder', expanded: true, children: windowFiles })
    categories.push({ id: '_cat_sources', label: '程序集', type: 'folder', expanded: true, children: sourceFiles })
    categories.push({ id: '_cat_globals', label: '全局变量', type: 'folder', expanded: true, children: globalVarFiles })
    categories.push({ id: '_cat_constants', label: '常量表', type: 'folder', expanded: true, children: constantFiles })
    categories.push({ id: '_cat_datatypes', label: '自定义数据类型', type: 'folder', expanded: true, children: dataTypeFiles })
    categories.push({ id: '_cat_dllcmds', label: 'DLL命令', type: 'folder', expanded: true, children: dllCmdFiles })
    categories.push({ id: '_cat_resources', label: '资源', type: 'folder', expanded: false, children: resourceFiles })

    return [{ id: buildProjectRootId(projectDir), label: projectName, type: 'folder', expanded: true, children: categories, projectDir }]
  }, [extractSubroutineNodes, extractGlobalVarNodes, extractConstantNodes, extractDataTypeNodes, extractDllCommandNodes, extractResourceNodes, joinPath])

  // 标签页变化时保存到项目目录，并重新检查设计时诊断
  // 项目树/未调用标记/会话落盘的重活（O(总源码量) 分词 + 全树重建 + IPC）。
  // 从 handleOpenTabsChange 里剥离并防抖：连续输入时只在停顿后跑一次，读 openTabsRef 最新值。
  const syncProjectMetaFromTabs = useCallback(() => {
    const tabs = openTabsRef.current
    const dir = currentProjectDirRef.current
    if (dir) {
      const session: ProjectSessionState = {
        openTabs: tabs.filter(t => t.filePath).map(t => t.filePath!),
        activeTabPath: activeFileIdRef.current ?? undefined,
      }
      window.api?.project?.saveOpenTabs(dir, session)
    }

    // 用标签页内存内容即时回写项目树声明节点，避免“未保存编辑”下项目树信息滞后。
    // 同时以内存内容覆盖源码缓存后重算"未调用子程序"标记（分词判定，O(总源码量)）。
    // 全局变量 / 常量 / 自定义数据类型 / DLL 命令文件（标签页语言即扩展名）回写到各自分类的声明节点，
    // 不计入"未调用子程序"判定的源码缓存。
    const liveDeclContents = new Map<string, { content: string; catId: string; extract: (content: string, fileName: string) => TreeNode[] }>()
    const declExtractors: Record<string, { catId: string; extract: (content: string, fileName: string) => TreeNode[] }> = {
      egv: { catId: '_cat_globals', extract: extractGlobalVarNodes },
      ecs: { catId: '_cat_constants', extract: extractConstantNodes },
      edt: { catId: '_cat_datatypes', extract: extractDataTypeNodes },
      ell: { catId: '_cat_dllcmds', extract: extractDllCommandNodes },
      erc: { catId: '_cat_resources', extract: extractResourceNodes },
    }
    const liveContents = new Map<string, string>()
    for (const tab of tabs) {
      const decl = Object.prototype.hasOwnProperty.call(declExtractors, tab.language) ? declExtractors[tab.language] : undefined
      if (tab.language !== 'eyc' && !decl) continue
      const fileName = (tab.filePath || tab.id || '').replace(/^.*[\\/]/, '')
      if (!fileName) continue
      if (decl) {
        liveDeclContents.set(fileName, { ...decl, content: tab.value || '' })
        continue
      }
      liveContents.set(fileName, tab.value || '')
    }
    for (const [fileName, content] of liveContents) {
      projectSourceContentsRef.current.set(fileName, content)
    }
    const liveUnusedSubNames = projectSourceContentsRef.current.size > 0
      ? computeUnusedSubNames(projectSourceContentsRef.current.values())
      : undefined
    const liveSourceModules = new Map<string, { label: string; children: TreeNode[] }>()
    for (const [fileName, content] of liveContents) {
      liveSourceModules.set(fileName, {
        label: extractAssemblyLabel(content) || stripFileExtension(fileName),
        children: extractSubroutineNodes(content, fileName, liveUnusedSubNames),
      })
    }

    if (liveSourceModules.size > 0 || liveDeclContents.size > 0) {
      const currentRootId = buildProjectRootId(currentProjectDirRef.current)
      setProjectTree(prev => {
        if (!prev || prev.length === 0) return prev
        return prev.map(root => {
          if (root.id !== currentRootId) return root
          const cats = root.children || []
          return {
            ...root,
            children: cats.map(cat => {
              if (cat.id !== '_cat_sources') {
                if (!cat.children?.length) return cat
                let changed = false
                const nextModules = cat.children.map(mod => {
                  const live = liveDeclContents.get(mod.id)
                  if (!live || live.catId !== cat.id) return mod
                  const nextChildren = live.extract(live.content, mod.id)
                  const prevChildren = mod.children || []
                  if (nextChildren.length === prevChildren.length
                    && nextChildren.every((n, i) => {
                      const old = prevChildren[i]
                      return n.id === old.id && n.label === old.label && n.symbol === old.symbol
                    })) return mod
                  changed = true
                  return { ...mod, children: nextChildren }
                })
                return changed ? { ...cat, children: nextModules } : cat
              }
              const modules = cat.children || []
              return {
                ...cat,
                children: modules.map(mod => {
                  const live = liveSourceModules.get(mod.id)
                  if (!live) {
                    // 未打开的模块：调用关系可能因当前编辑而变化，仅同步子程序节点的"未调用"标记
                    if (!liveUnusedSubNames || !mod.children?.length) return mod
                    let changed = false
                    const nextChildren = mod.children.map(child => {
                      if (child.type !== 'sub') return child
                      const nextUnused = liveUnusedSubNames.has(child.label) || undefined
                      if (nextUnused === child.unused) return child
                      changed = true
                      return { ...child, unused: nextUnused }
                    })
                    return changed ? { ...mod, children: nextChildren } : mod
                  }
                  return {
                    ...mod,
                    label: live.label,
                    children: live.children,
                  }
                }),
              }
            }),
          }
        })
      })
    }
  }, [extractSubroutineNodes, extractGlobalVarNodes, extractConstantNodes, extractDataTypeNodes, extractDllCommandNodes, extractResourceNodes])

  const projectSyncTimerRef = useRef<number | null>(null)
  const handleOpenTabsChange = useCallback((tabs: EditorTab[]) => {
    // 每键只做轻量同步；重活（会话落盘/未调用扫描/项目树重建）防抖到停顿后一次。
    setOpenEditorTabs(tabs)
    openTabsRef.current = tabs
    commandCacheRef.current.clear()
    checkDesignProblems(tabs)
    if (projectSyncTimerRef.current !== null) window.clearTimeout(projectSyncTimerRef.current)
    projectSyncTimerRef.current = window.setTimeout(() => {
      projectSyncTimerRef.current = null
      syncProjectMetaFromTabs()
    }, 300)
  }, [checkDesignProblems, syncProjectMetaFromTabs])

  // 刷新项目树（窗口重命名后调用）
  const refreshProjectTree = useCallback(async () => {
    const dir = currentProjectDirRef.current
    if (!dir || !isProjectWorkspace) return
    const dirFiles = await window.api?.file?.readDir(dir) as string[] | undefined
    if (!dirFiles) return
    const eppFile = dirFiles.find(f => f.endsWith('.epp'))
    if (!eppFile) return
    const eppInfo = await window.api?.project?.parseEpp(joinPath(dir, eppFile))
    if (eppInfo) {
      const nextRoots = await buildProjectTreeFromEpp(eppInfo.projectName, eppInfo.files, dir)
      const nextRoot = nextRoots[0]
      if (!nextRoot) return
      setProjectTree(prev => {
        const idx = prev.findIndex(root => root.id === nextRoot.id)
        if (idx < 0) return [...prev, nextRoot]
        const cloned = [...prev]
        cloned[idx] = nextRoot
        return cloned
      })
    }
  }, [buildProjectTreeFromEpp, isProjectWorkspace, joinPath])

  // 同步 ref
  useEffect(() => {
    if(currentProjectDirRef.current!==currentProjectDir)projectSession.current=crypto.randomUUID()
    currentProjectDirRef.current = currentProjectDir
  }, [currentProjectDir])

  useEffect(() => {
    activeFileIdRef.current = activeFileId
  }, [activeFileId])

  // 切换活动标签时也同步会话，确保下次打开优先恢复到上次标签
  useEffect(() => {
    const dir = currentProjectDirRef.current
    if (!dir) return
    const session: ProjectSessionState = {
      openTabs: openTabsRef.current.filter(t => t.filePath).map(t => t.filePath!),
      activeTabPath: activeFileId ?? undefined,
    }
    window.api?.project?.saveOpenTabs(dir, session)
  }, [activeFileId])

  const handleAppClose = useCallback(async () => {
    const allowExit = await handleThemeDraftCloseIntent('app-exit')
    if (!allowExit) return
    const hasUnsaved = editorRef.current?.hasModifiedTabs?.() ?? false
    if (hasUnsaved) {
      const action = await window.api?.dialog?.confirmSaveBeforeClose('未保存文件')
      if (action === 'cancel') return
      if (action === 'save') {
        if (!await editorRef.current?.saveAll()) return
      }
    }
    window.api?.window.forceClose()
  }, [handleThemeDraftCloseIntent])

  const rememberFileEncoding = useCallback((filePath: string, encoding?: string | null) => {
    if (!filePath) return
    const nextEncoding = (encoding || '').trim() || DEFAULT_FILE_ENCODING
    const key = toFileEncodingMapKey(filePath)
    setFileEncodingByPath(prev => {
      if (prev[key] === nextEncoding) return prev
      return { ...prev, [key]: nextEncoding }
    })
  }, [])

  const readFileWithEncoding = useCallback(async (filePath: string, preferredEncoding?: string): Promise<{ content: string; encoding: string } | null> => {
    const encoded = await window.api?.project?.readFileWithEncoding?.(filePath, preferredEncoding)
    if (encoded && typeof encoded.content === 'string') {
      const nextEncoding = encoded.encoding || preferredEncoding || DEFAULT_FILE_ENCODING
      rememberFileEncoding(filePath, nextEncoding)
      return { content: encoded.content, encoding: nextEncoding }
    }
    const fallback = await window.api?.project?.readFile(filePath)
    if (typeof fallback === 'string') {
      const nextEncoding = preferredEncoding || DEFAULT_FILE_ENCODING
      rememberFileEncoding(filePath, nextEncoding)
      return { content: fallback, encoding: nextEncoding }
    }
    return null
  }, [rememberFileEncoding])

  const readFileForExternalCheck = useCallback(async (filePath: string): Promise<string | null> => {
    if (!filePath) return null
    const knownEncoding = fileEncodingByPath[toFileEncodingMapKey(filePath)]
    const encoded = await window.api?.project?.readFileWithEncoding?.(filePath, knownEncoding)
    if (encoded && typeof encoded.content === 'string') {
      rememberFileEncoding(filePath, encoded.encoding || knownEncoding || DEFAULT_FILE_ENCODING)
      return encoded.content
    }
    return await window.api?.project?.readFile(filePath)
  }, [fileEncodingByPath, rememberFileEncoding])

  const resolveFileEncoding = useCallback((filePath: string): string | undefined => {
    if (!filePath) return undefined
    return fileEncodingByPath[toFileEncodingMapKey(filePath)]
  }, [fileEncodingByPath])

  const buildTabFromPath = useCallback(async (fp: string, preferredEncoding?: string): Promise<EditorTab | null> => {
    const fileName = getBaseName(fp)
    const displayName = stripFileExtension(fileName)
    const ext = fileName.split('.').pop()?.toLowerCase()
    const readResult = await readFileWithEncoding(fp, preferredEncoding)
    if (!readResult) return null
    const content = readResult.content

    if (ext === 'efw') return createFormTab(fp, content)

    if (ext === 'eyc' || ext === 'ecc' || ext === 'egv' || ext === 'ecs' || ext === 'edt' || ext === 'ell' || ext === 'erc') {
      const normalized = ext === 'erc'
        ? normalizeResourceTableContent(content)
        : content
      const tabLabel = (ext === 'eyc' || ext === 'ecc')
        ? (extractAssemblyLabel(normalized) || displayName)
        : displayName
      return { id: fp, label: tabLabel, language: ext === 'ecc' ? 'eyc' : ext, value: normalized, savedValue: normalized, filePath: fp }
    }

    const plainLanguage = inferStandaloneTextLanguage(fp)
    return {
      id: fp,
      label: fileName,
      language: plainLanguage,
      value: content,
      savedValue: content,
      filePath: fp,
    }
  }, [readFileWithEncoding])

  const closeCurrentProject = useCallback(async (options: { confirmUnsaved?: boolean; clearLastProject?: boolean } = {}): Promise<boolean> => {
    const { confirmUnsaved = true, clearLastProject = false } = options
    const hasOpenedProject = !!currentProjectDirRef.current
      || (openTabsRef.current?.length ?? 0) > 0
      || (projectTree?.length ?? 0) > 0
    if (!hasOpenedProject) return true

    if (confirmUnsaved) {
      const hasUnsaved = editorRef.current?.hasModifiedTabs?.() ?? false
      if (hasUnsaved) {
        const action = await window.api?.dialog?.confirmSaveBeforeClose('未保存文件')
        if (action === 'cancel') return false
        if (action === 'save') {
          if (!await editorRef.current?.saveAll()) return false
        }
      }
    }

    editorRef.current?.clearAllTabs()
    setDebugPause(null)
    setDebugResumePending(false)
    setSourceIndex(undefined)
    setOpenProjectFiles([])
    setProjectTree([])
    setCurrentProjectDir('')
    setIsProjectWorkspace(false)
    setSelection(null)
    setSidebarTab('project')
    setConditions({})
    setBreakpointsByFile({})
    if (clearLastProject) {
      try { localStorage.removeItem(LAST_PROJECT_EPP_KEY); localStorage.removeItem(LAST_FOLDER_KEY) } catch {}
    }
    return true
  }, [projectTree])

  const openProjectByEppPath = useCallback(async (eppPath: string, options: { restoreSession?: boolean } = {}) => {
    const restoreSession = options.restoreSession !== false
    const eppInfo = await window.api?.project?.parseEpp(eppPath)
    if (!eppInfo) return false
    const dir = getDirName(eppPath)

    const currentDir = currentProjectDirRef.current
    const lastProject = localStorage.getItem(LAST_PROJECT_EPP_KEY)
    const isSwitchingProject = !!currentDir
      && (normalizeProjectPathForCompare(currentDir) !== normalizeProjectPathForCompare(dir)
        || (!!lastProject && normalizeProjectPathForCompare(lastProject) !== normalizeProjectPathForCompare(eppPath)))
    if (isSwitchingProject || (!currentDir && editorRef.current?.hasModifiedTabs?.())) {
      const closed = await closeCurrentProject({ confirmUnsaved: true, clearLastProject: false })
      if (!closed) return false
    }

    setCurrentProjectDir(dir)
    setIsProjectWorkspace(true)
    const normalizedPlatform = normalizeTargetPlatform(eppInfo.platform)
    setTargetPlatform(normalizedPlatform)
    setTargetArch(prev => coerceArchByPlatform(normalizedPlatform, normalizeTargetArch(eppInfo.platform) || prev))
    {
      const nextRoots = await buildProjectTreeFromEpp(eppInfo.projectName, eppInfo.files, dir)
      const nextRoot = nextRoots[0]
      if (nextRoot) {
        setProjectTree([nextRoot])
      } else {
        setProjectTree([])
      }
    }

    const session = restoreSession ? await window.api?.project?.loadOpenTabs(dir) : null
    const savedPaths = restoreSession ? (session?.openTabs || []) : []
    const restoredTabs: EditorTab[] = []
    if (savedPaths && savedPaths.length > 0) {
      for (const fp of savedPaths) {
        const tab = await buildTabFromPath(fp)
        if (tab) restoredTabs.push(tab)
      }
    }

    if (session?.activeTabPath && restoredTabs.length > 1) {
      const activeIndex = restoredTabs.findIndex(t => t.filePath?.toLowerCase() === session.activeTabPath?.toLowerCase())
      if (activeIndex > 0) {
        const [activeTab] = restoredTabs.splice(activeIndex, 1)
        restoredTabs.unshift(activeTab)
      }
    }

    if (restoredTabs.length === 0) {
      const mainFile = eppInfo.files.find((f: { type: string; fileName: string; flag: number }) => f.flag === 1)
        || eppInfo.files.find((f: { type: string; fileName: string; flag: number }) => f.type === 'EFW')
        || eppInfo.files[0]
      if (mainFile) {
        const mainTab = await buildTabFromPath(joinPath(dir, mainFile.fileName))
        if (mainTab) restoredTabs.push(mainTab)
      }
    }

    setOpenProjectFiles(restoredTabs)
    pushRecentOpened({
      type: 'project',
      path: eppPath,
      label: eppInfo.projectName || (getBaseName(eppPath) || eppPath),
    })
    return true
  }, [buildProjectTreeFromEpp, buildTabFromPath, closeCurrentProject, getBaseName, getDirName, joinPath, pushRecentOpened])

  const buildFolderWorkspaceTree = useCallback(async (folderPath: string): Promise<TreeNode[]> => {
    const maxDepth = 8
    const maxNodes = 4000
    let nodeCount = 0
    const skipDirs = new Set(['.git', 'node_modules', 'dist', 'out', 'test-results'])

    const walk = async (absDir: string, relDir: string, depth: number): Promise<TreeNode[]> => {
      if (depth > maxDepth || nodeCount >= maxNodes) return []
      const entries = await window.api?.file?.readDir(absDir) as string[] | null | undefined
      if (!entries || entries.length === 0) return []

      const dirNames: string[] = []
      const fileNames: string[] = []
      for (const name of entries) {
        if (!name) continue
        if (skipDirs.has(name.toLowerCase())) continue
        const fullPath = joinPath(absDir, name)
        const subEntries = await window.api?.file?.readDir(fullPath) as string[] | null | undefined
        if (Array.isArray(subEntries)) dirNames.push(name)
        else fileNames.push(name)
      }

      dirNames.sort((a, b) => a.localeCompare(b, 'zh-CN'))
      fileNames.sort((a, b) => a.localeCompare(b, 'zh-CN'))

      const children: TreeNode[] = []
      for (const dirName of dirNames) {
        if (nodeCount >= maxNodes) break
        const childRelPath = relDir ? `${relDir}/${dirName}` : dirName
        const childAbsPath = joinPath(absDir, dirName)
        const subChildren = await walk(childAbsPath, childRelPath, depth + 1)
        children.push({
          id: `ws:dir:${childRelPath.toLowerCase()}`,
          label: dirName,
          type: 'folder',
          expanded: depth < 1,
          children: subChildren,
        })
        nodeCount++
      }

      for (const fileName of fileNames) {
        if (nodeCount >= maxNodes) break
        const relPath = relDir ? `${relDir}/${fileName}` : fileName
        children.push({
          id: `ws:file:${relPath.toLowerCase()}`,
          label: fileName,
          type: 'module',
          fileName: relPath,
        })
        nodeCount++
      }

      return children
    }

    const rootChildren = await walk(folderPath, '', 0)
    return [{
      id: buildProjectRootId(folderPath),
      symbol: 'workspace',
      label: getBaseName(folderPath) || folderPath,
      type: 'folder',
      expanded: true,
      children: rootChildren,
      projectDir: folderPath,
    }]
  }, [getBaseName, joinPath])

  const openWorkspaceFolderByPath = useCallback(async (folderPath: string, options: { restoreSession?: boolean } = {}) => {
    const restoreSession = options.restoreSession !== false
    if (!folderPath) return false

    const currentDir = currentProjectDirRef.current
    const isSwitchingWorkspace = !!currentDir
      && normalizeProjectPathForCompare(currentDir) !== normalizeProjectPathForCompare(folderPath)
    if (isSwitchingWorkspace) {
      const closed = await closeCurrentProject({ confirmUnsaved: true, clearLastProject: false })
      if (!closed) return false
    }

    setCurrentProjectDir(folderPath)
    setIsProjectWorkspace(false)
    const roots = await buildFolderWorkspaceTree(folderPath)
    setProjectTree(roots)

    const session = restoreSession ? await window.api?.project?.loadOpenTabs(folderPath) : null
    const savedPaths = restoreSession ? (session?.openTabs || []) : []
    const restoredTabs: EditorTab[] = []
    if (savedPaths.length > 0) {
      for (const fp of savedPaths) {
        const tab = await buildTabFromPath(fp)
        if (tab) restoredTabs.push(tab)
      }
    }
    if (session?.activeTabPath && restoredTabs.length > 1) {
      const activeIndex = restoredTabs.findIndex(t => t.filePath?.toLowerCase() === session.activeTabPath?.toLowerCase())
      if (activeIndex > 0) {
        const [activeTab] = restoredTabs.splice(activeIndex, 1)
        restoredTabs.unshift(activeTab)
      }
    }
    setOpenProjectFiles(restoredTabs)

    pushRecentOpened({
      type: 'project',
      path: folderPath,
      label: getBaseName(folderPath) || folderPath,
    })
    return true
  }, [buildFolderWorkspaceTree, buildTabFromPath, closeCurrentProject, getBaseName, pushRecentOpened])

  const runEProjectImport = useCallback(async (
    baseState: Omit<EProjectImportDialogState, 'busy' | 'error' | 'needsPassword' | 'passwordInvalid'> & Partial<Pick<EProjectImportDialogState, 'needsPassword' | 'passwordInvalid' | 'error'>>,
    request: { password?: string; conflictAction?: EProjectImportConflictAction } = {},
  ) => {
    setEProjectImportDialog({
      ...baseState,
      needsPassword: baseState.needsPassword ?? false,
      passwordInvalid: baseState.passwordInvalid ?? false,
      busy: true,
      error: undefined,
    })
    const result = await window.api?.project?.importEFile?.({
      eFilePath: baseState.eFilePath,
      password: request.password,
      conflictAction: request.conflictAction,
    })
    if (!result) {
      setEProjectImportDialog(prev => prev ? { ...prev, busy: false, error: '导入接口不可用。' } : null)
      return false
    }

    if (result.status === 'success') {
      setEProjectImportDialog(null)
      if (result.warnings.length > 0) {
        const warningItems: Array<{ type: 'warning'; text: string }> = []
        for (const warningText of result.warnings as unknown[]) {
          if (typeof warningText !== 'string') continue
          warningItems.push({ type: 'warning', text: warningText })
        }
        setOutputMessages(prev => [
          ...prev,
          ...warningItems,
        ])
        setShowOutput(true)
        setForceOutputTab('compile')
        window.setTimeout(() => setForceOutputTab(null), 100)
      }
      return openProjectByEppPath(result.eppPath, { restoreSession: false })
    }

    if (result.status === 'passwordRequired' || result.status === 'passwordInvalid') {
      setEProjectImportDialog(prev => ({
        ...(prev || baseState),
        needsPassword: true,
        passwordInvalid: result.status === 'passwordInvalid',
        passwordHint: result.passwordHint,
        conflictAction: request.conflictAction,
        busy: false,
        error: undefined,
      }))
      return false
    }

    if (result.status === 'targetConflict') {
      setEProjectImportDialog(prev => ({
        ...(prev || baseState),
        targetExists: true,
        targetDir: result.targetDir,
        projectName: result.projectName,
        needsPassword: baseState.needsPassword ?? false,
        passwordInvalid: false,
        busy: false,
        error: undefined,
      }))
      return false
    }

    setEProjectImportDialog(prev => prev ? { ...prev, busy: false, error: result.message } : null)
    return false
  }, [openProjectByEppPath])

  const handleEProjectImportSubmit = useCallback((value: EProjectImportDialogSubmit) => {
    if (!eProjectImportDialog) return
    void runEProjectImport(eProjectImportDialog, {
      password: value.password,
      conflictAction: value.conflictAction || eProjectImportDialog.conflictAction,
    })
  }, [eProjectImportDialog, runEProjectImport])

  const openFileByPath = useCallback(async (filePath: string, targetLine?: number) => {
    const ext = filePath.split('.').pop()?.toLowerCase()
    // 原生 .e/.ec 工程走导入解包流程，不按纯文本打开；菜单「打开文件」与拖入文件共用此入口。
    if (ext === 'e' || ext === 'ec') {
      const fileName = filePath.split(/[\\/]/).pop() || filePath
      const projectName = fileName.replace(/\.[^.]+$/, '')
      const baseDir = filePath.slice(0, filePath.length - fileName.length).replace(/[\\/]+$/, '')
      return runEProjectImport({
        eFilePath: filePath,
        projectName,
        targetDir: joinPath(baseDir, projectName),
        targetExists: false,
        needsPassword: false,
        passwordInvalid: false,
      })
    }
    if (ext === 'epp') {
      return openProjectByEppPath(filePath)
    }

    const session=projectSession.current
    const pathKey = sourcePathKey(filePath)
    const opened = openTabsRef.current.find(t => t.filePath && sourcePathKey(t.filePath) === pathKey)
    const tab = opened ?? await buildTabFromPath(filePath)
    if (!tab || projectSession.current!==session) return false
    editorRef.current?.openFile(tab, targetLine)
    const label = getBaseName(filePath) || filePath
    pushRecentOpened({ type: 'file', path: filePath, label })
    return true
  }, [buildTabFromPath, getBaseName, joinPath, openProjectByEppPath, pushRecentOpened, runEProjectImport])

  const locateReview = useCallback(async (path: string, line: number) => {
    // 差异里的“定位”只打开当前文件，不导入工程，也不把预览内容写回磁盘。
    if (!path || /\.(epp|e|ec)$/i.test(path) || !await openFileByPath(path, line)) {
      throw Error('无法定位到当前文件，请确认文件仍在工作区。')
    }
  }, [openFileByPath])

  useEffect(() => {
    openFileByPathRef.current = openFileByPath
  }, [openFileByPath])

  // 启动参数优先于上次的工程。运行期间到达的路径继续按顺序打开。
  const startupRestoredRef = useRef(false)
  const externalOpenQueueRef = useRef(Promise.resolve())
  useEffect(() => {
    if (!settingsReady) return
    const consume = (): void => {
      externalOpenQueueRef.current = externalOpenQueueRef.current.then(async () => {
        const files = await window.api?.file?.takeExternalOpenFiles?.() ?? []
        if (!startupRestoredRef.current) {
          startupRestoredRef.current = true
          if (!files.length && ideSettingsRef.current.restoreLastProject && !currentProjectDirRef.current) {
            const lastEpp = localStorage.getItem(LAST_PROJECT_EPP_KEY)
            const folder = localStorage.getItem(LAST_FOLDER_KEY)
            if (lastEpp) await openFileByPathRef.current(lastEpp)
            else if (folder) await openWorkspaceFolderByPath(folder)
          }
        }
        for (const file of files) {
          try {
            const lastEpp = localStorage.getItem(LAST_PROJECT_EPP_KEY)
            if (currentProjectDirRef.current && lastEpp && /\.epp$/i.test(file)
                && normalizeProjectPathForCompare(lastEpp) === normalizeProjectPathForCompare(file)) continue
            await openFileByPathRef.current(file)
          } catch {
            setOutputMessages(prev => [...prev, { type: 'error', text: `无法打开文件：${file}` }])
          }
        }
      }).catch(() => {
        // 启动恢复失败后仍允许处理新到达的文件。
      })
    }
    const unsubscribe = window.api?.on('file:externalOpenPending', consume)
    consume()
    return () => unsubscribe?.()
  }, [settingsReady])

  // 命令处理函数。命令本身（标题、所在菜单、快捷键）由 plugins/*/plugin.json 声明，这里只负责实现；
  // 阶段 0 先集中留在 App.tsx，后续阶段再迁进各自的插件（见 docs/插件架构设计稿.md §11）。
  useCommandHandlers({
    'git:open': () => { if (gitEnabled) openSidebarPanel('git') },
    'file:openRecent': async (rawPayload: unknown) => {
      const payload = rawPayload as { type: 'project' | 'file'; path: string } | undefined
      if (!payload?.path) return
      try {
        if (payload.type === 'project') {
          const epp = /\.epp$/i.test(payload.path)
          const current = currentProjectDirRef.current
          const active = epp ? localStorage.getItem(LAST_PROJECT_EPP_KEY) : current
          // 在起始页重新选择当前工程时只返回编辑区，避免重新加载覆盖未保存文档。
          if (current && active && isProjectWorkspace === epp &&
              normalizeProjectPathForCompare(active) === normalizeProjectPathForCompare(payload.path)) {
            useUiLayoutStore.setState({ welcome: false })
            return true
          }
          return await (epp ? openProjectByEppPath(payload.path) : openWorkspaceFolderByPath(payload.path))
        }
        return await openFileByPath(payload.path)
      } catch {
        return false
      }
    },

    // 文件菜单
    'file:newFile': () => {
      const seq = untitledFileSeqRef.current++
      const label = `未命名${seq}.txt`
      const tabId = `untitled:${Date.now()}-${seq}`
      editorRef.current?.openFile({
        id: tabId,
        label,
        language: 'plaintext',
        value: '',
        savedValue: '',
      })
    },
    'file:openFile': async () => {
      const selectedFilePath = await window.api?.file?.openDialog?.()
      if (!selectedFilePath) return
      await openFileByPath(selectedFilePath)
    },
    'file:newProject': () => {
      setShowNewProject(true)
    },
    'file:openProject': async (mode?: unknown) => {
      const selection = await window.api?.project?.openEpp(mode === 'importE')
      if (!selection || selection.status === 'canceled') return
      if (selection.status === 'epp') {
        await openProjectByEppPath(selection.eppPath)
        return
      }
      const baseState: EProjectImportDialogState = {
        eFilePath: selection.eFilePath,
        projectName: selection.projectName,
        targetDir: selection.targetDir,
        targetExists: selection.targetExists,
        needsPassword: false,
        passwordInvalid: false,
        busy: false,
      }
      if (selection.targetExists) {
        setEProjectImportDialog(baseState)
        return
      }
      await runEProjectImport(baseState)
    },
    'file:openWorkspaceFolder': async () => {
      const selection = await window.api?.project?.openWorkspaceFolder?.()
      if (!selection || selection.status === 'canceled') return
      if (selection.status === 'epp') {
        await openProjectByEppPath(selection.eppPath)
        return
      }
      await openWorkspaceFolderByPath(selection.folderPath)
    },
    'view:skins': skins.open,
    'view:ai': () => openAIPanel(),
    'view:search': () => openSearchPanel(),
    'view:account': () => { window.dispatchEvent(new Event(showAccount)) },
    'view:project': () => useUiLayoutStore.getState().reveal('project'),
    'view:property': () => useUiLayoutStore.getState().reveal('property'),
    'window:welcome': () => useUiLayoutStore.setState({ welcome: true }),
    'window:layout': () => useUiLayoutStore.getState().setLayoutDialog(true),
    'window:reset': () => resetLayout(),
    'window:home': () => skins.reset(),
    'window:recall': recallWindows,
    'file:save': () => {
      if (actions['file:save']) editorRef.current?.save()
    },
    'file:saveAs': () => {
      editorRef.current?.saveAs()
    },
    'file:saveAll': () => {
      editorRef.current?.saveAll()
    },
    'file:closeFile': () => {
      editorRef.current?.closeActiveTab()
    },
    'file:closeProject': async () => {
      await closeCurrentProject({ confirmUnsaved: true, clearLastProject: true })
    },
    'file:exit': async () => {
      await handleAppClose()
    },

    // 编辑菜单
    'edit:undo': () => {
      editorRef.current?.editorAction('undo')
    },
    'edit:redo': () => {
      editorRef.current?.editorAction('redo')
    },
    'edit:cut': () => {
      editorRef.current?.editorAction('cut')
    },
    'edit:copy': () => {
      editorRef.current?.editorAction('copy')
    },
    'edit:paste': () => {
      editorRef.current?.editorAction('paste')
    },
    'edit:delete': () => {
      editorRef.current?.editorAction('delete')
    },
    'edit:selectAll': () => {
      editorRef.current?.editorAction('selectAll')
    },
    'edit:find': () => {
      editorRef.current?.editorAction('find')
    },
    'edit:replace': () => {
      editorRef.current?.editorAction('replace')
    },
    'nav:back': () => {
      editorRef.current?.editorAction('navBack')
    },
    'build:compile': () => {
      if (actions['build:compile']) return handleCompile()
    },
    'build:static': () => handleCompile({ outputType: 'Project', staticLink: true }),
    'build:as': (outputType: unknown) => {
      if (outputType === 'package-module') return handleCompile({outputType:'Module',staticLink:false,packageModule:true})
      if (outputType === 'yec' || outputType === 'ycm') return handleCompile({ outputType: 'Module', moduleFormat: outputType, staticLink: false })
      if (isBuildOutput(outputType)) return handleCompile({ outputType, staticLink: false })
    },
    'build:staticAs': (outputType: unknown) => {
      if (isBuildOutput(outputType)) return handleCompile({ outputType, staticLink: true })
    },
    'build:run': () => {
      handleCompileRun()
    },

    // 调试菜单
    'debug:run': () => {
      handleCompileRun()
    },
    'debug:stop': () => {
      handleStop()
    },
    'debug:toggleBreakpoint': () => {
      toggleBreakpoint(activeFileIdRef.current, cursorRef.current.sourceLine ?? cursorRef.current.line)
    },
    'debug:clearBreakpoints': () => {
      setConditions({})
      setBreakpointsByFile({})
    },
    'debug:runToCursor': async () => {
      if (checkWindowDrafts()) return
      if (!isProjectWorkspace || !currentProjectDir || !(cursorRef.current.sourceLine || cursorRef.current.line)) return
      {
        const fileId = activeFileIdRef.current
        if (!fileId) return
        const fileKey = debugFileKey(currentProjectDirRef.current,fileId)
        const requestedLine = (cursorRef.current.sourceLine ?? cursorRef.current.line)!
        const editorFiles = editorRef.current?.getEditorFiles?.(true) || {}
        const content = editorFiles[fileKey]
        const targetLine = (() => {
          if (!content) return requestedLine
          const lines = content.replace(/\r\n/g, '\n').split('\n')
          const normalizeLineText = (raw: string) => raw.replace(/[\u200B\u200C\u200D\u2060]/g, '').trim()
          const startIndex = Math.max(0, Math.min(lines.length - 1, requestedLine - 1))
          for (let i = startIndex; i < lines.length; i++) {
            if (normalizeLineText(lines[i]) !== '') return i + 1
          }
          for (let i = startIndex - 1; i >= 0; i--) {
            if (normalizeLineText(lines[i]) !== '') return i + 1
          }
          return requestedLine
        })()
        const mergedBreakpoints: Record<string, number[]> = { ...breakpointsByFile }
        const current = new Set(mergedBreakpoints[fileKey] || [])
        current.add(targetLine)
        mergedBreakpoints[fileKey] = Array.from(current).sort((a, b) => a - b)
        setIsCompiling(true)
        editorRef.current?.save()
        resetOutputMessages()
        setShowOutput(true)
        setForceOutputTab('compile')
        setDebugResumePending(false)
        setDebugDisplayLine(null)
        setDebugPause(null)
        debugBreakAccumRef.current = null
        const freshEditorFiles = editorRef.current?.getEditorFiles()
        const result = await window.api.compiler.run(currentProjectDir, freshEditorFiles, targetArch, { breakpoints: mergedBreakpoints })
        setIsCompiling(false)
        setForceOutputTab(null)
        if (result?.success) setIsRunning(true)
      }
    },
    'debug:stepOver': async () => {
      if (actions['debug:stepOver']) await continueDebugRun('stepOver')
    },
    'debug:stepInto': async () => {
      await continueDebugRun('stepInto')
    },
    'debug:stepOut': async () => {
      await continueDebugRun('stepOut')
    },

    // 查看/工具菜单
    'view:output': () => {
      setShowOutput(prev => !prev)
    },
    'view:library': () => {
      openSidebarPanel('libraries')
    },
    'tools:com': () => { void window.api.library.convertCom?.() },
    'tools:library': () => {
      openSidebarPanel('libraries')
    },
    'tools:settings': () => {
      setShowSettings(true)
    },
    'tools:themeManager': () => {
      openSidebarPanel('themes')
    },
    'help:topics': () => useUiLayoutStore.setState({ welcome: true }),
    'help:update': () => window.api?.about?.checkUpdate?.(),
    'help:about': () => {
      setShowAbout(true)
    },

    // 插入菜单
    'insert:sub': () => {
      editorRef.current?.insertDeclaration()
    },
    'insert:localVar': () => {
      editorRef.current?.insertLocalVariable()
    },
    'insert:module': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      // 生成不重复的文件名
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_sources')?.children?.map(c => c.id) || []
      let n = 1
      while (existingFiles.includes('程序集' + n + '.eyc')) n++
      const newFileName = '程序集' + n + '.eyc'
      const assemblyName = '程序集' + n
      const content = '.版本 2\n.程序集 ' + assemblyName + '\n\n.子程序 子程序1\n\n'
      await window.api?.project?.addFile(dir, newFileName, 'EYC', content)
      // 更新项目树：添加新文件到程序集分类
      setProjectTree(prev => prev.map(root => ({
        ...root,
        children: root.children?.map(cat =>
          cat.id === '_cat_sources'
            ? { ...cat, children: [...(cat.children || []), { id: newFileName, label: assemblyName, type: 'module' as const, children: extractSubroutineNodes(content, newFileName), expanded: false }] }
            : cat
        )
      })))
      // 打开新文件
      const filePath = joinPath(dir, newFileName)
      editorRef.current?.openFile({ id: filePath, label: assemblyName, language: 'eyc', value: content, savedValue: content, filePath })
    },
    'insert:classModule': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      // 生成不重复的文件名（放在程序集分类下）
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_sources')?.children?.map(c => c.id) || []
      let n = 1
      while (existingFiles.includes('类模块' + n + '.ecc')) n++
      const newFileName = '类模块' + n + '.ecc'
      const className = '类' + n
      const content =
        '.版本 2\n\n' +
        '.程序集 ' + className + ', , , \n\n' +
        '.子程序 _初始化, , , , 当基于本类的对象被创建后，此方法会被自动调用\n\n\n\n' +
        '.子程序 _销毁, , , , 当基于本类的对象被销毁前，此方法会被自动调用\n\n'
      await window.api?.project?.addFile(dir, newFileName, 'EYC', content)
      // 更新项目树：添加新文件到程序集分类
      setProjectTree(prev => prev.map(root => ({
        ...root,
        children: root.children?.map(cat =>
          cat.id === '_cat_sources'
            ? { ...cat, children: [...(cat.children || []), { id: newFileName, label: className, type: 'module' as const, children: extractSubroutineNodes(content, newFileName), expanded: false }] }
            : cat
        )
      })))
      // 打开新文件（使用 EYC 编辑体验）
      const filePath = joinPath(dir, newFileName)
      editorRef.current?.openFile({ id: filePath, label: className, language: 'eyc', value: content, savedValue: content, filePath })
    },
    'insert:globalVar': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_globals')?.children?.map(c => c.id) || []
      const globalFileName = '全局变量.egv'
      const filePath = joinPath(dir, globalFileName)

      // 优先使用编辑器中的最新内容（含未保存修改），再回退到磁盘内容
      const editorFiles = editorRef.current?.getEditorFiles()
      const fromEditor = editorFiles?.[globalFileName]
      const fromDisk = fromEditor === undefined ? await window.api?.project?.readFile(filePath) : undefined
      const baseContent = (fromEditor ?? fromDisk ?? '.版本 2\n\n').replace(/\r\n/g, '\n')

      let n = 1
      while (new RegExp('^\\.全局变量\\s+全局变量' + n + '(?:,|\\s|$)', 'm').test(baseContent)) n++
      const varName = '全局变量' + n
      const appendLine = '.全局变量 ' + varName + ', 整数型'
      const content = baseContent.trimEnd() + '\n' + appendLine + '\n\n'

      if (!existingFiles.includes(globalFileName)) {
        await window.api?.project?.addFile(dir, globalFileName, 'EGV', content)
        setProjectTree(prev => prev.map(root => ({
          ...root,
          children: root.children?.map(cat =>
            cat.id === '_cat_globals'
              ? { ...cat, children: [...(cat.children || []), { id: globalFileName, label: stripFileExtension(globalFileName), type: 'module' as const, children: extractGlobalVarNodes(content, globalFileName), expanded: false }] }
              : cat
          )
        })))
      } else {
        await window.api?.file?.save(filePath, content)
      }

      editorRef.current?.upsertFile({ id: filePath, label: stripFileExtension(globalFileName), language: 'egv', value: content, savedValue: content, filePath })
    },
    'insert:constant': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_constants')?.children?.map(c => c.id) || []
      const constantFileName = '常量.ecs'
      const filePath = joinPath(dir, constantFileName)

      // 优先使用编辑器中的最新内容（含未保存修改），再回退到磁盘内容
      const editorFiles = editorRef.current?.getEditorFiles()
      const fromEditor = editorFiles?.[constantFileName]
      const fromDisk = fromEditor === undefined ? await window.api?.project?.readFile(filePath) : undefined
      const baseContent = (fromEditor ?? fromDisk ?? '.版本 2\n\n').replace(/\r\n/g, '\n')

      let n = 1
      while (new RegExp('^\\.常量\\s+常量' + n + '(?:,|\\s|$)', 'm').test(baseContent)) n++
      const constName = '常量' + n
      const appendLine = '.常量 ' + constName + ', 0'
      const content = baseContent.trimEnd() + '\n' + appendLine + '\n\n'

      if (!existingFiles.includes(constantFileName)) {
        await window.api?.project?.addFile(dir, constantFileName, 'ECS', content)
        setProjectTree(prev => prev.map(root => ({
          ...root,
          children: root.children?.map(cat =>
            cat.id === '_cat_constants'
              ? { ...cat, children: [...(cat.children || []), { id: constantFileName, label: stripFileExtension(constantFileName), type: 'module' as const, children: extractConstantNodes(content, constantFileName), expanded: false }] }
              : cat
          )
        })))
      } else {
        await window.api?.file?.save(filePath, content)
      }

      editorRef.current?.upsertFile({ id: filePath, label: stripFileExtension(constantFileName), language: 'ecs', value: content, savedValue: content, filePath })
    },
    'insert:dataType': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_datatypes')?.children?.map(c => c.id) || []
      const dataTypeFileName = '自定义数据类型.edt'
      const filePath = joinPath(dir, dataTypeFileName)

      // 优先使用编辑器中的最新内容（含未保存修改），再回退到磁盘内容
      const editorFiles = editorRef.current?.getEditorFiles()
      const fromEditor = editorFiles?.[dataTypeFileName]
      const fromDisk = fromEditor === undefined ? await window.api?.project?.readFile(filePath) : undefined
      const baseContent = (fromEditor ?? fromDisk ?? '.版本 2\n\n').replace(/\r\n/g, '\n')

      let n = 1
      while (new RegExp('^\\.数据类型\\s+数据类型' + n + '(?:,|\\s|$)', 'm').test(baseContent)) n++
      const dataTypeName = '数据类型' + n
      const appendBlock = '.数据类型 ' + dataTypeName + '\n    .成员 成员1, 整数型'
      const content = baseContent.trimEnd() + '\n' + appendBlock + '\n\n'

      if (!existingFiles.includes(dataTypeFileName)) {
        await window.api?.project?.addFile(dir, dataTypeFileName, 'EDT', content)
        setProjectTree(prev => prev.map(root => ({
          ...root,
          children: root.children?.map(cat =>
            cat.id === '_cat_datatypes'
              ? { ...cat, children: [...(cat.children || []), { id: dataTypeFileName, label: stripFileExtension(dataTypeFileName), type: 'module' as const, children: extractDataTypeNodes(content, dataTypeFileName), expanded: false }] }
              : cat
          )
        })))
      } else {
        await window.api?.file?.save(filePath, content)
      }

      editorRef.current?.upsertFile({ id: filePath, label: stripFileExtension(dataTypeFileName), language: 'edt', value: content, savedValue: content, filePath })
    },
    'insert:dllCmd': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_dllcmds')?.children?.map(c => c.id) || []
      const dllFileName = 'DLL命令.ell'
      const filePath = joinPath(dir, dllFileName)

      // 优先使用编辑器中的最新内容（含未保存修改），再回退到磁盘内容
      const editorFiles = editorRef.current?.getEditorFiles()
      const fromEditor = editorFiles?.[dllFileName]
      const fromDisk = fromEditor === undefined ? await window.api?.project?.readFile(filePath) : undefined
      const baseContent = (fromEditor ?? fromDisk ?? '.版本 2\n\n').replace(/\r\n/g, '\n')

      let n = 1
      while (new RegExp('^\\.DLL命令\\s+DLL命令' + n + '(?:,|\\s|$)', 'm').test(baseContent)) n++
      const dllName = 'DLL命令' + n
      const appendLine = '.DLL命令 ' + dllName + ', , "", ""'
      const content = baseContent.trimEnd() + '\n' + appendLine + '\n\n'

      if (!existingFiles.includes(dllFileName)) {
        await window.api?.project?.addFile(dir, dllFileName, 'ELL', content)
        setProjectTree(prev => prev.map(root => ({
          ...root,
          children: root.children?.map(cat =>
            cat.id === '_cat_dllcmds'
              ? { ...cat, children: [...(cat.children || []), { id: dllFileName, label: stripFileExtension(dllFileName), type: 'module' as const, children: extractDllCommandNodes(content, dllFileName), expanded: false }] }
              : cat
          )
        })))
      } else {
        await window.api?.file?.save(filePath, content)
      }

      editorRef.current?.upsertFile({ id: filePath, label: stripFileExtension(dllFileName), language: 'ell', value: content, savedValue: content, filePath })
    },
    'insert:ptrCmd': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return
      const existingFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_dllcmds')?.children?.map(c => c.id) || []
      const dllFileName = 'DLL命令.ell'
      const filePath = joinPath(dir, dllFileName)

      // 优先使用编辑器中的最新内容（含未保存修改），再回退到磁盘内容
      const editorFiles = editorRef.current?.getEditorFiles()
      const fromEditor = editorFiles?.[dllFileName]
      const fromDisk = fromEditor === undefined ? await window.api?.project?.readFile(filePath) : undefined
      const baseContent = (fromEditor ?? fromDisk ?? '.版本 2\n\n').replace(/\r\n/g, '\n')

      let n = 1
      while (new RegExp('^\\.指针命令\\s+指针命令' + n + '(?:,|\\s|$)', 'm').test(baseContent)) n++
      const ptrName = '指针命令' + n
      const appendLine = '.指针命令 ' + ptrName
      const content = baseContent.trimEnd() + '\n' + appendLine + '\n\n'

      if (!existingFiles.includes(dllFileName)) {
        await window.api?.project?.addFile(dir, dllFileName, 'ELL', content)
        setProjectTree(prev => prev.map(root => ({
          ...root,
          children: root.children?.map(cat =>
            cat.id === '_cat_dllcmds'
              ? { ...cat, children: [...(cat.children || []), { id: dllFileName, label: stripFileExtension(dllFileName), type: 'module' as const, children: extractDllCommandNodes(content, dllFileName), expanded: false }] }
              : cat
          )
        })))
      } else {
        await window.api?.file?.save(filePath, content)
      }

      editorRef.current?.upsertFile({ id: filePath, label: stripFileExtension(dllFileName), language: 'ell', value: content, savedValue: content, filePath })
    },
    'insert:window': async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return

      const existingWindowFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_windows')?.children?.map(c => c.id) || []

      let n = 1
      while (existingWindowFiles.includes('窗口' + n + '.efw')) n++

      const windowName = '窗口' + n
      const efwFileName = windowName + '.efw'
      const eycFileName = windowName + '.eyc'

      const efwData = JSON.stringify({
        type: 'window',
        name: windowName,
        title: windowName,
        width: 592,
        height: 384,
        sourceFile: eycFileName,
        controls: [],
      }, null, 2)

      const eycContent = '.版本 2\n.程序集 窗口程序集_' + windowName + '\n\n'

      await window.api?.project?.addFile(dir, efwFileName, 'EFW', efwData)
      await window.api?.project?.addFile(dir, eycFileName, 'EYC', eycContent)

      setProjectTree(prev => prev.map(root => ({
        ...root,
        children: root.children?.map(cat => {
          if (cat.id === '_cat_windows') {
            return {
              ...cat,
              children: [...(cat.children || []), { id: efwFileName, label: windowName, type: 'window' as const }],
            }
          }
          if (cat.id === '_cat_sources') {
            return {
              ...cat,
              children: [...(cat.children || []), {
                id: eycFileName,
                label: extractAssemblyLabel(eycContent) || stripFileExtension(eycFileName),
                type: 'module' as const,
                symbol: 'windowAssembly' as const,
                children: extractSubroutineNodes(eycContent, eycFileName),
                expanded: false,
              }],
            }
          }
          return cat
        }),
      })))

      await openFileByPath(joinPath(dir, efwFileName))
    },
    'insert:resource': async () => {
      // 串行排队(见 insertResourceChainRef 注释):连点各自基于前一次产物,消除读改写竞态
      insertResourceChainRef.current = insertResourceChainRef.current.then(async () => {
      const dir = currentProjectDirRef.current
      if (!dir) return

      const resourceFileName = '资源表.erc'
      const resourceTablePath = joinPath(dir, resourceFileName)
      const editorFiles = editorRef.current?.getEditorFiles?.() || {}

      let content = ''
      let fileExists = false
      if (typeof editorFiles[resourceFileName] === 'string') {
        content = editorFiles[resourceFileName]
        fileExists = true
      } else {
        const diskContent = await window.api?.project?.readFile(resourceTablePath)
        if (typeof diskContent === 'string') {
          content = diskContent
          fileExists = true
        }
      }

      if (!fileExists) {
        content = '.版本 2\n'
      }

      content = normalizeResourceTableContent(content)

      const lines = content.replace(/\r\n/g, '\n').split('\n')
      let nextIndex = 1
      for (const line of lines) {
        const match = /^\s*\.(?:资源|常量)\s+资源(\d+)\b/.exec(line)
        if (!match) continue
        const n = Number(match[1])
        if (Number.isFinite(n) && n >= nextIndex) nextIndex = n + 1
      }

      const newRow = `.资源 资源${nextIndex}, "", 其它`
      let normalized = content.replace(/\r\n/g, '\n')
      if (normalized.length > 0 && !normalized.endsWith('\n')) {
        normalized += '\n'
      }
      const nextContent = `${normalized}${newRow}\n`

      // UI 先行:先更新编辑器让表格**立即**显示新行,写盘/树刷新跟在后面——否则"写盘→更新编辑器
      // →刷新项目树"串行下点击到出行有约 1 秒延迟,用户会以为没生效再点一次(实测录屏感知)。
      editorRef.current?.upsertFile({
        id: resourceTablePath,
        label: stripFileExtension(resourceFileName),
        language: 'erc',
        value: nextContent,
        savedValue: nextContent,
        filePath: resourceTablePath,
      })

      if (fileExists) {
        await window.api?.file?.save(resourceTablePath, nextContent)
      } else {
        const addResult = await window.api?.project?.addFile(dir, resourceFileName, 'ERC', nextContent)
        if (typeof addResult !== 'string' || addResult.length === 0) {
          setOutputMessages(prev => [...prev, { type: 'error', text: '创建资源表失败: addFile 返回无效结果' }])
          return
        }
      }

      setOutputMessages(prev => [...prev, { type: 'info', text: `已在 ${resourceFileName} 插入空资源: 资源${nextIndex}` }])
      await refreshProjectTree()
      setSidebarTab('project')
      })
      await insertResourceChainRef.current
    },

    // 主题切换（查看 → 主题 子菜单）
    'theme:apply': async (themeName: unknown) => {
      if (themeDraftSession && !await handleThemeDraftCloseIntent('close-button')) return
      const name = String(themeName)
      if (await applyTheme(name) && showThemeManager) setThemeManagerCommittedThemeId(name)
    },

    // 插件
    'plugins:openManager': () => {
      openSidebarPanel('plugins')
    },
    'plugins:reload': async () => {
      const state = await window.api?.plugins?.reload()
      if (!state) return
      const enabled = state.plugins.filter(p => p.status === 'enabled').length
      const problems = state.plugins.filter(p => p.status === 'error' || p.status === 'unavailable')
      setOutputMessages(prev => [
        ...prev,
        { type: 'info', text: `已重新加载插件：启用 ${enabled} 个` },
        ...problems.map(p => ({ type: 'warning' as const, text: `插件 ${p.id} 未启用：${p.reason ?? ''}` })),
      ])
    },
  })

  // 插件通过 window.showMessage 发来的消息显示在输出面板
  useEffect(() => onPluginMessage(({ pluginId, type, message }) => {
    setOutputMessages(prev => [...prev, { type, text: `[插件 ${pluginId}] ${message}` }])
    setShowOutput(true)
  }), [setShowOutput])

  // 兼容改造前的 action 字符串调用（项目树右键菜单、工具栏等），统一转成命令执行
  const handleMenuAction = useCallback((action: string) => executeLegacyAction(action), [])

  // 项目树节点右键操作：新建程序集/类模块/子程序、删除程序集或类模块
  // 窗口复制剪贴板：记录被复制窗口的 .efw 文件名（粘贴时按当前内容读取复制体）
  const [copiedWindowFile, setCopiedWindowFile] = useState<string | null>(null)

  const handleProjectNodeAction = useCallback(async (action: ProjectNodeAction, node: { id: string; label: string }) => {
    const dir = currentProjectDirRef.current
    if (!dir) return

    if (action === 'newAssembly') { void handleMenuAction('insert:module'); return }
    if (action === 'newClassModule') { void handleMenuAction('insert:classModule'); return }
    if (action === 'newWindow') { void handleMenuAction('insert:window'); return }
    if (action === 'newGlobalVar') { void handleMenuAction('insert:globalVar'); return }
    if (action === 'newConstant') { void handleMenuAction('insert:constant'); return }
    if (action === 'newDataType') { void handleMenuAction('insert:dataType'); return }
    if (action === 'newDllCmd') { void handleMenuAction('insert:dllCmd'); return }
    if (action === 'newPtrCmd') { void handleMenuAction('insert:ptrCmd'); return }
    if (action === 'newResource') { void handleMenuAction('insert:resource'); return }

    const fileName = node.id
    const filePath = joinPath(dir, fileName)
    const editorFiles = editorRef.current?.getEditorFiles()
    const readProjectFile = async (fn: string): Promise<string> => {
      const liveContent = editorFiles?.[fn]
      if (liveContent !== undefined) return liveContent
      return ((await window.api?.project?.readFile(joinPath(dir, fn))) || '')
    }

    if (action === 'copyWindow') {
      setCopiedWindowFile(fileName)
      return
    }

    if (action === 'pasteWindow') {
      const srcEfwFile = copiedWindowFile
      if (!srcEfwFile) return
      const srcEfwContent = await readProjectFile(srcEfwFile)
      if (!srcEfwContent) {
        window.alert('要粘贴的窗口源文件已不存在。')
        setCopiedWindowFile(null)
        return
      }
      let srcData: Record<string, unknown> & { name?: string; title?: string; sourceFile?: string }
      try { srcData = JSON.parse(srcEfwContent) } catch {
        window.alert('要粘贴的窗口文件内容无效。')
        return
      }
      const srcName = (srcData.name as string) || stripFileExtension(srcEfwFile)
      // 粘贴的窗口统一命名为 窗口N（取第一个未被占用的序号）
      const existingWindowFiles = projectTree[0]?.children
        ?.find(c => c.id === '_cat_windows')?.children?.map(c => c.id) || []
      let n = 1
      while (existingWindowFiles.includes(`窗口${n}.efw`)) n++
      const newName = `窗口${n}`
      const newEfwFileName = `${newName}.efw`
      const newEycFileName = `${newName}.eyc`

      const newEfwData = JSON.stringify({
        ...srcData,
        name: newName,
        title: srcData.title === srcName ? newName : (srcData.title || newName),
        sourceFile: newEycFileName,
      }, null, 2)

      // 复制关联源码，并把窗口相关引用改到新名。命名约定（与编译器/双击窗体生成一致）：
      // **程序集名**用剥前导下划线的核心名（_启动窗口 → 窗口程序集_启动窗口，前导下划线兼作分隔符，
      // 直接拼 srcName 会得到双下划线匹配不上）；**窗口事件名**用原始名（_启动窗口 的事件是
      // 「__启动窗口_创建完毕」，双下划线合法）；跨窗口成员引用（原名.）用原始名。
      const stripLeadingUnderscore = (s: string): string => s.replace(/^_+/, '')
      const srcCore = stripLeadingUnderscore(srcName)
      const newCore = stripLeadingUnderscore(newName)
      const srcEycFileName = (srcData.sourceFile as string) || `${srcName}.eyc`
      let newEycContent = (await readProjectFile(srcEycFileName)).replace(/\r\n/g, '\n')
      if (!newEycContent) newEycContent = `.版本 2\n.程序集 窗口程序集_${newCore}\n\n`
      else {
        newEycContent = newEycContent.split('窗口程序集_' + srcCore).join('窗口程序集_' + newCore)
        newEycContent = newEycContent.split('_' + srcName + '_').join('_' + newName + '_')
        newEycContent = newEycContent.split(srcName + '.').join(newName + '.')
      }

      await window.api?.project?.addFile(dir, newEfwFileName, 'EFW', newEfwData)
      await window.api?.project?.addFile(dir, newEycFileName, 'EYC', newEycContent)

      setProjectTree(prev => prev.map(root => ({
        ...root,
        children: root.children?.map(cat => {
          if (cat.id === '_cat_windows') {
            return { ...cat, children: [...(cat.children || []), { id: newEfwFileName, label: newName, type: 'window' as const }] }
          }
          if (cat.id === '_cat_sources') {
            return {
              ...cat,
              children: [...(cat.children || []), {
                id: newEycFileName,
                label: extractAssemblyLabel(newEycContent) || stripFileExtension(newEycFileName),
                type: 'module' as const,
                symbol: 'windowAssembly' as const,
                children: extractSubroutineNodes(newEycContent, newEycFileName),
                expanded: false,
              }],
            }
          }
          return cat
        }),
      })))

      await openFileByPath(joinPath(dir, newEfwFileName))
      return
    }

    if (action === 'deleteWindow') {
      const winName = stripFileExtension(fileName)
      if (winName === '_启动窗口') {
        window.alert('“_启动窗口”是程序的启动窗口，不能删除。')
        return
      }
      // 关联源码文件名以 .efw 里的 sourceFile 为准
      let eycFileName = `${winName}.eyc`
      try {
        const d = JSON.parse(await readProjectFile(fileName))
        if (d?.sourceFile) eycFileName = d.sourceFile
      } catch { /* 按同名 .eyc 兜底 */ }
      const ok = window.confirm(`确定要删除窗口“${winName}”吗？\n“${fileName}”与“${eycFileName}”将移入回收站。`)
      if (!ok) return
      await window.api?.project?.removeFile?.(dir, fileName)
      await window.api?.project?.removeFile?.(dir, eycFileName)
      editorRef.current?.closeFileTab(filePath)
      editorRef.current?.closeFileTab(joinPath(dir, eycFileName))
      setProjectTree(prev => prev.map(root => ({
        ...root,
        children: root.children?.map(cat => {
          if (cat.id === '_cat_windows') {
            return { ...cat, children: (cat.children || []).filter(c => c.id !== fileName) }
          }
          if (cat.id === '_cat_sources') {
            return { ...cat, children: (cat.children || []).filter(c => c.id !== eycFileName) }
          }
          return cat
        }),
      })))
      setCopiedWindowFile(prev => (prev === fileName ? null : prev))
      return
    }

    if (action === 'newSub') {
      // 打开（或激活）该源文件，再在其中插入子程序
      const content = (await readProjectFile(fileName)).replace(/\r\n/g, '\n')
      editorRef.current?.openFile({ id: filePath, label: node.label || stripFileExtension(fileName), language: 'eyc', value: content, savedValue: content, filePath })
      setTimeout(() => editorRef.current?.insertDeclaration(), 150)
      return
    }

    if (action === 'deleteModule') {
      const isClassModule = /\.ecc$/i.test(fileName)
      const kindLabel = isClassModule ? '类' : '程序集'

      // 窗口对应的源码程序集不允许从此入口删除（与窗口共生）
      const windowNames = (projectTree[0]?.children?.find(c => c.id === '_cat_windows')?.children || [])
        .map(w => stripFileExtension(w.id))
      if (windowNames.includes(stripFileExtension(fileName))) {
        window.alert(`“${node.label}”是窗口对应的程序集，不能单独删除。`)
        return
      }

      // 引用检查：程序集/类名与公开子程序名是否出现在其它源文件中
      const selfContent = await readProjectFile(fileName)
      const names = new Set<string>()
      if (node.label) names.add(node.label)
      const asmName = extractAssemblyLabel(selfContent)
      if (asmName) names.add(asmName)
      for (const m of selfContent.matchAll(/^\.子程序\s+([^,\s，]+)/gm)) {
        const subName = (m[1] || '').trim()
        if (subName && !subName.startsWith('_')) names.add(subName)
      }

      const checkedCategories = new Set(['_cat_sources', '_cat_globals', '_cat_datatypes', '_cat_dllcmds', '_cat_constants'])
      const otherFileIds = (projectTree[0]?.children || [])
        .filter(cat => checkedCategories.has(cat.id))
        .flatMap(cat => (cat.children || []).map(child => child.id))
        .filter(id => id !== fileName)

      const escapeReg = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      let referencedIn = ''
      outer: for (const otherId of otherFileIds) {
        const content = await readProjectFile(otherId)
        if (!content) continue
        for (const nm of names) {
          if (new RegExp(`(^|[^一-龥㐀-䶿가-힣぀-ヿA-Za-z0-9_])${escapeReg(nm)}($|[^一-龥㐀-䶿가-힣぀-ヿA-Za-z0-9_])`, 'm').test(content)) {
            referencedIn = otherId
            break outer
          }
        }
      }

      if (referencedIn) {
        const ok = window.confirm(`${kindLabel}“${node.label}”已被其它代码引用（${referencedIn}），确定要删除吗？\n删除后引用处可能编译报错，文件将移入回收站。`)
        if (!ok) return
      }

      await window.api?.project?.removeFile?.(dir, fileName)
      editorRef.current?.closeFileTab(filePath)
      setProjectTree(prev => prev.map(root => ({
        ...root,
        children: root.children?.map(cat =>
          cat.id === '_cat_sources'
            ? { ...cat, children: (cat.children || []).filter(c => c.id !== fileName) }
            : cat
        ),
      })))
    }
  }, [handleMenuAction, joinPath, projectTree, copiedWindowFile, extractSubroutineNodes, openFileByPath])

  useEffect(() => {
    // macOS 原生菜单：主进程发来 { command, args }
    const handleNativeMenuAction = (payload: unknown) => {
      if (typeof payload === 'string') {
        void handleMenuAction(payload)
        return
      }
      const { command, args } = (payload ?? {}) as { command?: unknown; args?: unknown }
      if (typeof command !== 'string') return
      void executeCommand(command, ...(Array.isArray(args) ? args : []))
    }

    return window.api.on('menu:action', handleNativeMenuAction)
  }, [handleMenuAction])

  useEffect(() => {
    const handleWindowCloseRequest = () => {
      void handleAppClose()
    }
    window.api.on('app:requestClose', handleWindowCloseRequest)
    return () => {
      window.api.off('app:requestClose')
    }
  }, [handleAppClose])

  // 双击资源管理器文件时打开
  const handleOpenFile = useCallback(async (fileId: string, fileName: string, targetLine?: number, targetType?: TreeNode['type'], targetLabel?: string) => {
    const dir = currentProjectDirRef.current
    if (!dir) return
    const filePath = joinPath(dir, fileName)

    // 子程序节点优先按名称实时定位，避免项目树缓存行号在编辑后漂移到错误位置。
    if (targetType === 'sub' && (targetLabel || '').trim()) {
      if (!await openFileByPath(filePath)) return
      const subName = (targetLabel || '').trim()
      // 传目标文件路径：标签提交可能晚于此次调用，Editor 会在目标文件成为活动标签后再执行跳转。
      editorRef.current?.navigateToSubprogram(subName, targetLine, filePath)
      return
    }

    await openFileByPath(filePath, targetLine)
  }, [joinPath, openFileByPath])

  const handleSaveSingleProject = useCallback((projectDir: string) => {
    if (!projectDir) return
    editorRef.current?.saveProject(projectDir)
  }, [])

  const handleCloseSingleProject = useCallback(async (projectDir: string) => {
    if (!projectDir) return

    const hasUnsavedInProject = openEditorTabs.some(tab =>
      isFilePathInProject(tab.filePath, projectDir) && isEditorTabModifiedSnapshot(tab)
    )

    if (hasUnsavedInProject) {
      const action = await window.api?.dialog?.confirmSaveBeforeClose('未保存文件')
      if (action === 'cancel') return
      if (action === 'save') {
        if (!await editorRef.current?.saveProject(projectDir)) return
      }
    }

    editorRef.current?.closeProjectTabs(projectDir)
    setProjectTree(prev => {
      const remaining = prev.filter(node => node.projectDir !== projectDir)
      const isClosingCurrent = currentProjectDirRef.current && currentProjectDirRef.current.toLowerCase() === projectDir.toLowerCase()
      if (isClosingCurrent) {
        const fallbackProjectDir = [...remaining].reverse().find(node => !!node.projectDir)?.projectDir || ''
        setCurrentProjectDir(fallbackProjectDir)
      }
      if (remaining.length === 0) {
        setSelection(null)
      }
      return remaining
    })
  }, [openEditorTabs])

  const handleNewProjectConfirm = useCallback(async (info: { name: string; path: string; type: string; platform: string; uiProvider?: string; module?: import('../../shared/modules').ModuleProjectOptions }) => {
    try {
      const target = await window.api?.project?.checkCreateTarget?.({ name: info.name, path: info.path })
      const overwrite = !!target?.exists
      if (target?.exists) {
        const action = await window.api?.dialog?.confirmProjectOverwrite?.(target.projectDir)
        if (action !== 'overwrite') return false
      }

      const closed = await closeCurrentProject({ confirmUnsaved: true, clearLastProject: false })
      if (!closed) return false

      let result = await window.api?.project?.create({ ...info, overwrite })
      if (!result) return false
      if (result.status === 'exists') {
        const action = await window.api?.dialog?.confirmProjectOverwrite?.(result.projectDir)
        if (action !== 'overwrite') return false
        const overwritten = await window.api?.project?.create({ ...info, overwrite: true })
        if (!overwritten || overwritten.status !== 'created') return false
        result = overwritten
      }

      // 只记住用户选择的父目录，自动创建的项目不改变偏好。
      if (info.path !== ideSettingsRef.current.defaultProjectPath) {
        try {
          const saved = await window.api.settings.save({ defaultProjectPath: info.path })
          if (saved) setIdeSettings(resolveIDESettings(saved))
        } catch {
          setOutputMessages(prev => [...prev, { type: 'error', text: '项目已创建，但未能保存默认项目目录。' }])
        }
      }
      setCurrentProjectDir(result.projectDir)
      setIsProjectWorkspace(true)
      const normalizedPlatform = normalizeTargetPlatform(info.platform)
      setTargetPlatform(normalizedPlatform)
      setTargetArch(coerceArchByPlatform(normalizedPlatform, normalizeTargetArch(info.platform)))

      // 通过解析 epp 文件获取所有关联文件并构建项目树
      const eppInfo = await window.api?.project?.parseEpp(result.eppPath)
      if (eppInfo) {
        const nextRoots = await buildProjectTreeFromEpp(eppInfo.projectName, eppInfo.files, result.projectDir)
        const nextRoot = nextRoots[0]
        if (nextRoot) {
          setProjectTree([nextRoot])
        } else {
          setProjectTree([])
        }
      }

      // 窗口程序：仅打开 efw 窗口文件
      if (info.type === 'windows-app' || info.type === 'mobile-app') {
        const efwPath = joinPath(result.projectDir, '_启动窗口.efw')
        const efwContent = await window.api?.project?.readFile(efwPath)
        if (typeof efwContent === 'string') setOpenProjectFiles([createFormTab(efwPath,efwContent)])
      }
      // 控制台/DLL：打开 eyc 文件
      else {
        const eycPath = joinPath(result.projectDir, info.type === 'module' ? '程序集1.eyc' : `${info.name}.eyc`)
        const eycContent = await window.api?.project?.readFile(eycPath)
        if (eycContent) {
          const tabLabel = extractAssemblyLabel(eycContent) || stripFileExtension(`${info.name}.eyc`)
          setOpenProjectFiles([{
            id: eycPath,
            label: tabLabel,
            language: 'eyc',
            value: eycContent,
            savedValue: eycContent,
            filePath: eycPath,
          }])
        }
      }
      pushRecentOpened({
        type: 'project',
        path: result.eppPath,
        label: info.name,
      })
      return true
    } catch (err) {
      console.error('创建项目失败:', err)
      setOutputMessages(prev => [...prev, { type: 'error', text: '创建项目失败：' + String(err) }])
      return false
    }
  }, [buildProjectTreeFromEpp, closeCurrentProject, joinPath, pushRecentOpened])

  // 全局快捷键：按键与命令的对应关系由插件清单的 keybindings 贡献点声明
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      // 已被子组件处理
      if (e.defaultPrevented) return
      // 弹窗打开时不处理快捷键
      if (showNewProject) return
      dispatchKeybinding(e)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [showNewProject])

  const openSidebarPanel = (panel: SidebarTab): void => {
    reveal(panel)
  }

  const reloadAfterGit = async (root: string, scope: NonNullable<GitOutcome['reload']>) => {
    const session = projectSession.current
    if (!currentProjectDir || currentProjectDirRef.current !== currentProjectDir) return
    const updates = new Map<EditorTab, EditorTab | null>()
    const affected = scope === 'all' ? '' : normalizeProjectPathForCompare(joinPath(root, scope.path))
    const failures: string[] = []
    for (const tab of openTabsRef.current) {
      const file = tab.filePath
      if (!file || !isFilePathInProject(file, root) || isEditorTabModifiedSnapshot(tab) ||
          (affected && normalizeProjectPathForCompare(file) !== affected)) continue
      try {
        const fresh = await buildTabFromPath(file, resolveFileEncoding(file))
        if (!fresh) {
          const names = await window.api.file.readDir(getDirName(file)) as string[] | undefined
          if (names?.includes(getBaseName(file))) { failures.push(file); continue }
        }
        updates.set(tab, fresh)
      } catch { failures.push(file) }
    }
    if (projectSession.current !== session) return
    editorRef.current?.refreshDiskTabs(updates)
    if (isProjectWorkspace) await refreshProjectTree()
    else {
      const tree = await buildFolderWorkspaceTree(currentProjectDir)
      if (projectSession.current === session) setProjectTree(tree)
    }
    if (failures.length) throw Error('请手动检查 ' + failures.join('、'))
  }

  const openSearchPanel = useCallback(() => {
    useUiLayoutStore.getState().reveal('project')
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.sidebar-tree-search-input[aria-label="搜索项目管理器"]')?.select())
  }, [])

  const aiPopupRef = useRef<Window | null>(null)
  const openAIPanel = useCallback(() => {
    if (aiPopupRef.current && !aiPopupRef.current.closed) {
      aiPopupRef.current.focus()
      return
    }
    toggleAIPanel()
  }, [toggleAIPanel])

  const getActiveEditorTab = useCallback((): EditorTab | null => {
    const activeId = activeFileIdRef.current
    if (!activeId) return null
    return openTabsRef.current.find(item => item.id === activeId) || null
  }, [])

  const getActiveTextTab = useCallback((): EditorTab | null => {
    const activeTab = getActiveEditorTab()
    if (!activeTab) return null
    if (activeTab.language === 'efw') return null
    return activeTab
  }, [getActiveEditorTab])

  const getTextTabByPath = useCallback((targetPath: string): EditorTab | null => {
    if (!targetPath) return null
    const normalized = normalizeProjectPathForCompare(targetPath)
    const tab = openTabsRef.current.find(item => {
      if (item.language === 'efw') return false
      const itemPath = normalizeProjectPathForCompare(item.filePath || item.label)
      return itemPath === normalized
    })
    return tab || null
  }, [])

  const activeAIFilePath = (() => {
    const activeTab = openTabsRef.current.find(item => item.id === activeFileId) || null
    if (!activeTab) return null
    const candidatePath = activeTab.filePath || activeTab.label
    if (!candidatePath || !isAIEditableFile(candidatePath)) return null
    return candidatePath
  })()

  const activeAIFileLabel = (() => {
    const activeTab = openTabsRef.current.find(item => item.id === activeFileId) || null
    if (!activeTab) return null
    return activeTab.filePath || activeTab.label
  })()
  const activeTabForEncoding = openEditorTabs.find(item => item.id === activeFileId) || null
  const activeFileEncodingLabel = (() => {
    const filePath = activeTabForEncoding?.filePath
    if (!filePath) return ''
    const key = toFileEncodingMapKey(filePath)
    return fileEncodingByPath[key] || DEFAULT_FILE_ENCODING
  })()
  const canCompileRunCurrentTab = (() => {
    if (!isProjectWorkspace || !currentProjectDir) return false
    const activeTab = openTabsRef.current.find(item => item.id === activeFileId) || null
    if (!activeTab?.filePath) return false
    return isFilePathInProject(activeTab.filePath, currentProjectDir)
  })()
  const workspaceModeLabel = (() => {
    if (!currentProjectDir) return ''
    const workspaceName = currentProjectDir.replace(/^.*[\\/]/, '') || currentProjectDir
    return isProjectWorkspace
      ? `项目模式: ${workspaceName}`
      : `文件夹工作区: ${workspaceName}`
  })()

  const handleReopenCurrentFileWithEncoding = useCallback(async (encoding: string) => {
    const targetEncoding = (encoding || '').trim()
    const activeTab = openTabsRef.current.find(item => item.id === activeFileIdRef.current) || null
    const filePath = activeTab?.filePath
    if (!filePath || !targetEncoding) return

    if (isEditorTabModifiedSnapshot(activeTab)) {
      const action = await window.api?.dialog?.confirmSaveBeforeClose(activeTab.label || getBaseName(filePath))
      if (action === 'cancel') return
      if (action === 'save') {
        editorRef.current?.save()
      }
    }

    const reloaded = await buildTabFromPath(filePath, targetEncoding)
    if (!reloaded) {
      setShowOutput(true)
      setOutputMessages(prev => [...prev, { type: 'error', text: `无法以 ${targetEncoding} 重新打开：${filePath}` }])
      return
    }

    editorRef.current?.upsertFile(reloaded)
    setShowOutput(true)
    setOutputMessages(prev => [...prev, { type: 'info', text: `已使用 ${targetEncoding} 重新打开：${filePath}` }])
  }, [buildTabFromPath, getBaseName])

  const aiIdeContext = useMemo(() => {
    const lines: string[] = [
      `IDE: ycIDE v${__APP_VERSION__}（易承语言集成开发环境）`,
      `运行平台: ${runtimePlatform}`,
      `编译目标: ${targetPlatform} / ${targetArch}`,
    ]
    if (currentProjectDir) {
      const projectName = currentProjectDir.replace(/^.*[\\/]/, '')
      lines.push(`当前项目: ${projectName}`)
      lines.push(`项目路径: ${currentProjectDir}`)
    }
    const tabs = openTabsRef.current
    if (tabs.length > 0) {
      lines.push(`已打开的文件: ${tabs.map(t => t.filePath?.replace(/^.*[\\/]/, '') || t.label).join(', ')}`)
    }
    if (activeAIFileLabel) {
      lines.push(`当前编辑文件: ${activeAIFileLabel}`)
    }
    const allProblems = [...fileProblems, ...designProblems]
    const errorCount = allProblems.filter(p => p.severity === 'error').length
    const warningCount = allProblems.filter(p => p.severity === 'warning').length
    if (errorCount > 0 || warningCount > 0) {
      lines.push(`问题面板: ${errorCount} 个错误, ${warningCount} 个警告`)
    }
    return lines.join('\n')
  }, [runtimePlatform, targetPlatform, targetArch, currentProjectDir, activeAIFileLabel, fileProblems, designProblems])

  const handleAIModelChange = useCallback(async (model: AISupportedModel, persist = true) => {
    const next = resolveIDESettings({ ...ideSettings, aiModel: model })
    setIdeSettings(next)
    if (!persist) return
    try {
      const saved = await window.api?.settings?.save({ aiModel: model })
      if (saved) setIdeSettings(resolveIDESettings(saved))
    } catch {
      // 保持本地变更
    }
  }, [ideSettings])

  const handleAISettingsSync = useCallback((partial: Partial<IDESettings>) => {
    setIdeSettings(prev => resolveIDESettings({ ...prev, ...partial }))
  }, [])

  const handleAIChat = useCallback(async (messages: AIChatMessage[]) => {
    try {
      const result = await window.api?.ai?.chat({ model: ideSettings.aiModel, messages })
      if (!result) {
        return { ok: false, message: '', error: 'AI 服务暂不可用。' }
      }
      return result
    } catch (error) {
      return { ok: false, message: '', error: 'AI 服务暂不可用。' }
    }
  }, [ideSettings.aiModel])

  const handleAIChatWithTools = useCallback(async (
    messages: AIChatMessage[],
    tools: AIChatTool[],
  ): Promise<AIChatWithToolsResult> => {
    try {
      const result = await window.api?.ai?.chatWithTools({
        model: ideSettings.aiModel,
        messages,
        tools,
        tool_choice: 'auto',
      })
      if (!result) {
        return { ok: false, message: '', error: 'AI 服务暂不可用。' }
      }
      return result
    } catch {
      return { ok: false, message: '', error: 'AI 服务暂不可用。' }
    }
  }, [ideSettings.aiModel])

  const handleAIChatStream = useCallback(async (
    messages: AIChatMessage[],
    onDelta: (delta: string) => void,
  ) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const channel = 'ai:chatStream:chunk'
    aiActiveChatRequestIdsRef.current.add(requestId)

    const handleChunk = (payload: unknown): void => {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { requestId?: string; delta?: string; done?: boolean }
      if (data.requestId !== requestId) return
      if (aiCanceledChatRequestIdsRef.current.has(requestId)) return
      if (typeof data.delta === 'string' && data.delta) {
        onDelta(data.delta)
      }
    }

    const dispose = window.api.on(channel, handleChunk)
    try {
      const result = await window.api?.ai?.chatStream({ model: ideSettings.aiModel, messages }, requestId)
      if (aiCanceledChatRequestIdsRef.current.has(requestId)) {
        return { ok: false, message: '', error: '已停止当前生成。' }
      }
      if (!result) {
        return { ok: false, message: '', error: 'AI 服务暂不可用。' }
      }
      return result
    } catch {
      return { ok: false, message: '', error: 'AI 服务暂不可用。' }
    } finally {
      aiActiveChatRequestIdsRef.current.delete(requestId)
      aiCanceledChatRequestIdsRef.current.delete(requestId)
      dispose()
    }
  }, [ideSettings.aiModel])

  const handleAIRequestEdit = useCallback(async (instruction: string, targetFilePath: string, images?: string[]): Promise<AIEditResult> => {
    const tab = getTextTabByPath(targetFilePath)
    const session = projectSession.current
    const language = inferAIEditableLanguage(targetFilePath)
    if (!language) {
      return {
        ok: false,
        filePath: targetFilePath,
        summary: '',
        diff: '',
        originalContent: '',
        proposedContent: '',
        error: '请选择一个可编辑的源码文件。',
      }
    }

    let currentContent = ''
    if (tab) {
      currentContent = eycToYiFormat(tab.value)
    } else {
      const fromDisk = await window.api?.project?.readFile(targetFilePath)
      if (typeof fromDisk !== 'string') {
        return {
          ok: false,
          filePath: targetFilePath,
          summary: '',
          diff: '',
          originalContent: '',
          proposedContent: '',
          error: '无法读取目标文件，请确认文件存在且可访问。',
        }
      }
      currentContent = fromDisk
    }

    const filePath = targetFilePath
    const result = await window.api?.ai?.proposeEdit({
      model: ideSettings.aiModel,
      instruction,
      images,
      filePath,
      fileContent: currentContent,
      problems: [...fileProblems, ...designProblems].map(p => ({
        line: p.line,
        column: p.column,
        message: p.message,
        severity: p.severity,
        file: p.file,
      })),
      ideContext: aiIdeContext,
    })

    if (!result) {
      return {
        ok: false,
        filePath,
        summary: '',
        diff: '',
        originalContent: currentContent,
        proposedContent: '',
        error: 'AI 编辑服务暂不可用。',
      }
    }

    if (session !== projectSession.current || result.filePath !== targetFilePath) {
      return { ...result, ok: false, error: '编辑目标已变化，请重新发起编辑。' }
    }
    return result
  }, [getTextTabByPath, ideSettings.aiModel, fileProblems, designProblems, aiIdeContext])

  const handleAIRequestEditStream = useCallback(async (
    instruction: string,
    targetFilePath: string,
    onDelta: (delta: string) => void,
    onReasoning?: (delta: string) => void,
    images?: string[],
  ): Promise<AIEditResult> => {
    const session = projectSession.current
    const tab = getTextTabByPath(targetFilePath)
    const language = inferAIEditableLanguage(targetFilePath)
    if (!language) {
      return {
        ok: false,
        filePath: targetFilePath,
        summary: '',
        diff: '',
        originalContent: '',
        proposedContent: '',
        error: '请选择一个可编辑的源码文件。',
      }
    }

    let currentContent = ''
    if (tab) {
      currentContent = eycToYiFormat(tab.value)
    } else {
      const fromDisk = await window.api?.project?.readFile(targetFilePath)
      if (typeof fromDisk !== 'string') {
        return {
          ok: false,
          filePath: targetFilePath,
          summary: '',
          diff: '',
          originalContent: '',
          proposedContent: '',
          error: '无法读取目标文件，请确认文件存在且可访问。',
        }
      }
      currentContent = fromDisk
    }

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const channel = 'ai:proposeEditStream:chunk'
    aiActiveEditRequestIdsRef.current.add(requestId)
    const handleChunk = (payload: unknown): void => {
      if (!payload || typeof payload !== 'object') return
      const data = payload as { requestId?: string; delta?: string; type?: string }
      if (data.requestId !== requestId) return
      if (aiCanceledEditRequestIdsRef.current.has(requestId)) return
      if (typeof data.delta === 'string' && data.delta) {
        if (data.type === 'reasoning' && onReasoning) {
          onReasoning(data.delta)
        } else {
          onDelta(data.delta)
        }
      }
    }

    const dispose = window.api.on(channel, handleChunk)
    try {
      const result = await window.api?.ai?.proposeEditStream({
        model: ideSettings.aiModel,
        instruction,
        images,
        filePath: targetFilePath,
        fileContent: currentContent,
        problems: [...fileProblems, ...designProblems].map(p => ({
          line: p.line,
          column: p.column,
          message: p.message,
          severity: p.severity,
          file: p.file,
        })),
        ideContext: aiIdeContext,
      }, requestId)

      if (aiCanceledEditRequestIdsRef.current.has(requestId)) {
        return {
          ok: false,
          filePath: targetFilePath,
          summary: '',
          diff: '',
          originalContent: currentContent,
          proposedContent: '',
          error: '已停止当前生成。',
        }
      }

      if (!result) {
        return {
          ok: false,
          filePath: targetFilePath,
          summary: '',
          diff: '',
          originalContent: currentContent,
          proposedContent: '',
          error: 'AI 编辑服务暂不可用。',
        }
      }
      if (session !== projectSession.current || result.filePath !== targetFilePath) {
        return { ...result, ok: false, error: '编辑目标已变化，请重新发起编辑。' }
      }
      return result
    } finally {
      aiActiveEditRequestIdsRef.current.delete(requestId)
      aiCanceledEditRequestIdsRef.current.delete(requestId)
      dispose()
    }
  }, [getTextTabByPath, ideSettings.aiModel, fileProblems, designProblems, aiIdeContext])

  const handleAICancelRunning = useCallback((): void => {
    for (const requestId of aiActiveChatRequestIdsRef.current) {
      aiCanceledChatRequestIdsRef.current.add(requestId)
    }
    for (const requestId of aiActiveEditRequestIdsRef.current) {
      aiCanceledEditRequestIdsRef.current.add(requestId)
    }
  }, [])

  const handleAIApplyEdit = useCallback(async (result: AIEditResult, overrideContent?: string): Promise<boolean> => {
    const nextContent = typeof overrideContent === 'string' ? overrideContent : result.proposedContent
    if (!result.ok || typeof nextContent !== 'string') return false
    const expected = overrideContent === undefined ? result.originalContent : result.proposedContent
    const language = inferAIEditableLanguage(result.filePath)
    if (!language) return false

    const tab = getTextTabByPath(result.filePath)
    if (tab) {
      if (overrideContent !== undefined && !tab.aiModified) return false
      if (tab.value !== expected && eycToInternalFormat(expected) !== tab.value && eycToYiFormat(tab.value) !== expected) return false
      editorRef.current?.upsertFile({
        ...tab,
        value: nextContent,
        savedValue: tab.savedValue,
        aiModified: true,
      })
    } else {
      if (overrideContent !== undefined) return false
      const session = projectSession.current
      const diskContent = await window.api?.project?.readFile(result.filePath)
      if (session !== projectSession.current || diskContent !== expected || getTextTabByPath(result.filePath)) return false
      const fileName = getBaseName(result.filePath)
      const label = language === 'eyc'
        ? (extractAssemblyLabel(nextContent) || stripFileExtension(fileName))
        : stripFileExtension(fileName)
      editorRef.current?.upsertFile({
        id: result.filePath,
        label,
        language,
        value: nextContent,
        savedValue: diskContent,
        filePath: result.filePath,
        aiModified: true,
      })
    }

    setShowOutput(true)
    setOutputMessages(prev => [...prev, { type: 'info', text: `已应用 AI 编辑建议到 ${result.filePath}` }])
    return true
  }, [getTextTabByPath, getBaseName])

  const getAppliedAIEdit = useCallback((filePath: string): AIEditResult | null => {
    const tab = openTabsRef.current.find(t => t.filePath && normalizeProjectPathForCompare(t.filePath) === normalizeProjectPathForCompare(filePath))
    if (!tab?.aiModified || tab.formDraft || tab.aiDiffBase === undefined) return null
    const originalContent = tab.formData ? tab.aiDiffBase : eycToYiFormat(tab.aiDiffBase)
    const proposedContent = tab.formData ? tab.value : eycToYiFormat(tab.value)
    return originalContent === proposedContent ? null : { ok: true, filePath: tab.filePath!, summary: '', diff: '', originalContent, proposedContent }
  }, [])

  const handleAIUndoEdit = useCallback(async (result: AIEditResult): Promise<boolean> => {
    if (!result.ok || typeof result.originalContent !== 'string') return false
    if (/\.efw$/i.test(result.filePath)) {
      const tab = openTabsRef.current.find(t => t.filePath === result.filePath)
      if (!tab?.formData || !tab.aiModified || !tab.aiDiffBase || tab.aiDiffBase !== result.originalContent ||
          tab.formDraft || tab.value !== result.proposedContent) return false
      // Only restore our designer snapshot, never JSON generated by a model.
      editorRef.current?.upsertFile({ ...tab, ...formSnapshot(createFormTab(tab.id,tab.aiDiffBase)), aiModified: undefined })
      return true
    }
    const tab = getTextTabByPath(result.filePath)
    if (!tab?.aiModified || tab.value !== eycToInternalFormat(result.proposedContent)) return false
    editorRef.current?.upsertFile({
      ...tab, value: result.originalContent, savedValue: tab.savedValue, aiModified: undefined,
    })

    setOutputMessages(prev => [...prev, { type: 'info', text: `已撤销 AI 编辑：${result.filePath}` }])
    return true
  }, [getTextTabByPath])

  const handleAIKeepEdit = useCallback((filePath: string) => {
    editorRef.current?.clearDiffHighlight(filePath)
  }, [])

  const [agentResume, setAgentResume] = useState<{ dir: string; goal: string; engine: string; images: string[] } | null>(null)
  useEffect(() => {
    if (agentResume && currentProjectDir !== agentResume.dir) setAgentResume(null)
  }, [currentProjectDir, agentResume])
  const creatingAgentProject = useRef(false)
  const createAgentProject = useCallback(async (args: Record<string, unknown>, resume?: Omit<NonNullable<typeof agentResume>, 'dir'>) => {
    const info = agentProjectInfo(args)
    if (creatingAgentProject.current || currentProjectDirRef.current) throw new Error('请先关闭当前项目。')
    creatingAgentProject.current = true
    try {
      const path = typeof args.path==='string' ? args.path : await window.api.project.getDefaultPath()
      const result = await window.api.project.create({ ...info, path, overwrite: false })
      if (result.status !== 'created') throw new Error('项目已存在，请更换名称。')
      if (currentProjectDirRef.current || !await openProjectByEppPath(result.eppPath, { restoreSession: false })) {
        throw new Error('项目已创建但未打开：' + result.eppPath)
      }
      if (resume) setAgentResume({ ...resume, dir: result.projectDir })
      return { ok: true, data: result }
    } finally {
      creatingAgentProject.current = false
    }
  }, [openProjectByEppPath])

  const handleOpenCodeTool = async (dir: string, name: string, args: Record<string, string>, goal?: string, images: string[] = [], mcpId?:string): Promise<OpenCodeToolResult> => {
    if (dir !== currentProjectDirRef.current) throw new Error('当前项目已切换。')
    if (name === 'create_project') return createAgentProject(args, goal ? { goal, engine: 'opencode', images } : undefined)
    if(name==='query_library')return {ok:true,data:await queryLibrary(args,targetPlatform,dir)}
    if (!dir && name !== 'search_library') throw new Error('请先打开项目。')
    if (name === 'debug') return { ok: true, data: { isRunning, paused: debugPause && !debugResumePending ? { file: debugPause.file, line: debugPause.line } : null } }
    const diagnosticsForProject=async()=>{
      const [diagnostics,design]=await Promise.all([
        editorRef.current?.sweepProjectDiagnostics(),
        checkDesignProblems(openTabsRef.current.filter(t=>isFilePathInProject(t.filePath,dir))),
      ])
      if(currentProjectDirRef.current!==dir)throw new Error('当前项目已切换。')
      return [...(diagnostics??fileProblems),...(design??designProblems)]
    }
    if(name==='get_errors')return {ok:true,data:await diagnosticsForProject()}
    if (name === 'search_library') {
      const commands: CommandDetail[] = await window.api.library.getAllCommands(targetPlatform)
      return { ok: true, data: commands.filter(c => c.name.includes(args.keyword) || c.englishName?.includes(args.keyword)).slice(0, 30) }
    }
    if (name === 'compile' || name === 'run') {
      if (isCompilingRef.current || isRunning) throw new Error('项目正在编译或运行。')
      isCompilingRef.current = true
      setIsCompiling(true)
      setShowOutput(true)
      try {
        const editor=editorRef.current
        if(!editor)throw new Error('编辑器尚未就绪。')
        const packageModule = name==='compile' && String(args.packageModule)==='true'
        const staticLink = !packageModule && name==='compile' && (args.staticLink===undefined ? (await window.api.settings.get()).compilerDefaultStaticLink : args.staticLink==='true')
        if(dir!==currentProjectDirRef.current)throw new Error('当前项目已切换。')
        if (pendingWindow()) throw new Error('窗口源码尚未通过检查，暂时不能编译运行。')
        const files = editor.getEditorFiles(true)
        const diagnostics=await diagnosticsForProject()
        const result = name === 'compile'
          ? await window.api.compiler.compile(dir, files, targetArch,packageModule ? {outputType:'Module',staticLink:false,packageModule:true} : staticLink ? {outputType:'Project',staticLink:true} : undefined,mcpId)
          : await window.api.compiler.run(dir, files, targetArch, { breakpoints: breakpointsByFile })
        if (name === 'run' && result?.success && targetPlatform !== 'android') setIsRunning(true)
        return { ok: !!result?.success, data: { ...result,staticLink,arch:targetArch,diagnostics } }
      } finally {
        isCompilingRef.current = false
        setIsCompiling(false)
      }
    }
    const file = args.path
    if (!file || !isFilePathInProject(file, dir)) throw new Error('文件不属于当前项目。')
    const tab = openTabsRef.current.find(t => t.filePath && normalizeProjectPathForCompare(t.filePath) === normalizeProjectPathForCompare(file))
    if(name==='save_file'){
      if(!editorRef.current)throw new Error('编辑器尚未就绪。')
      const saved=await editorRef.current.saveAgentFile(file)
      return {ok:true,data:{saved,path:file}}
    }
    if (name === 'get_property' || name === 'add_control' || name === 'set_property') {
      const units: LibWindowUnit[] = await window.api.library.getWindowUnits(targetPlatform, dir)
      const existing = tab ?? await buildTabFromPath(file)
      if (existing?.formDraft) throw new Error('窗口源码尚未通过检查，请先修复或确认草稿。')
      if (!existing?.formData || dir !== currentProjectDirRef.current) throw new Error('无法读取窗口设计数据。')
      if(name==='get_property')return {ok:true,data:readProperty(existing.formData,args,units)}
      const current = openTabsRef.current.find(t => t.filePath && normalizeProjectPathForCompare(t.filePath) === normalizeProjectPathForCompare(file))
      if (current !== tab) throw new Error('窗口已变化，请重新读取。')
      const formData = changeForm(existing.formData, name, args, units)
      const updated = applyDesign(existing,formData)
      if (updated.formDraft) throw new Error(updated.formDraft.message)
      editorRef.current?.upsertFile({ ...updated, aiModified: true })
      return { ok: true, data: '已在窗口设计器更新，尚未保存。' }
    }
    const content: string | null = tab ? documentText(tab) : await window.api.project.readFile(file)
    if (typeof content !== 'string') throw new Error('文件读取失败。')
    if (name === 'read_source' || name === 'get_window') return { ok: true, data: content }
    if (name === 'query_symbol') {
      if (dir !== currentProjectDirRef.current) throw new Error('当前项目已切换。')
      const path = createProjectPathHelpers(dir, joinPath, pathSeparator).toRelative(file)
      return { ok: true, data: { path, ...querySymbol(content, args.name, args.line === undefined ? undefined : Number(args.line),tableLineMap(content,file)) } }
    }
    if (name === 'find_subroutine') {
      return { ok: true, data: content.split('\n').flatMap((line, i) =>
        line.includes('子程序') && line.includes(args.keyword) ? [{ line: i + 1, text: line }] : []) }
    }
    if (!['edit_source', 'add_event'].includes(name) || dir !== currentProjectDirRef.current) throw new Error('操作无效。')
    const index = content.indexOf(args.oldText)
    if (name === 'edit_source' && (!args.oldText || index < 0 || content.lastIndexOf(args.oldText) !== index)) throw new Error('原文不存在或不唯一，请重新读取。')
    let proposedContent:string
    if(name==='add_event'){
      const units:LibWindowUnit[]=await window.api.library.getWindowUnits(targetPlatform,dir)
      let linked:DesignForm|undefined
      const paths:string[]=JSON.parse(args.forms||'[]')
      for(const path of paths){
        const opened=openTabsRef.current.find(t=>t.filePath&&normalizeProjectPathForCompare(t.filePath)===normalizeProjectPathForCompare(path))
        const form=opened?.formData || (await buildTabFromPath(path).catch(()=>null))?.formData
        if(!form)continue
        const source=form.sourceFile?joinPath(getDirName(path),form.sourceFile):path.replace(/\.efw$/i,'.eyc')
        if(normalizeProjectPathForCompare(file)!==normalizeProjectPathForCompare(source))continue
        if(form.name!==args.target&&!form.controls.some(c=>c.name===args.target))continue
        if(linked)throw new Error('多个关联窗口包含同名目标。')
        linked=form
      }
      if(!linked)throw new Error('未找到关联窗口或控件。')
      const event=resolveUnit(linked,args.target,units)?.events.find(e=>e.name===args.event)
      if(!event)throw new Error('组件未声明该事件。')
      proposedContent=appendEvent(content,args,event,linked.name===args.target)
    }else proposedContent=content.slice(0,index)+args.newText+content.slice(index+args.oldText.length)
    if(dir!==currentProjectDirRef.current)throw new Error('当前项目已切换。')
    const ok = await handleAIApplyEdit({ ok: true, filePath: file, originalContent: content, proposedContent, diff: '', summary: 'OpenCode' })
    return { ok, data: ok ? '已更新编辑器，尚未保存。' : '无法应用修改。' }
  }

  const mcpHandler = useRef(handleOpenCodeTool)
  mcpHandler.current = handleOpenCodeTool
  useEffect(() => window.api.on('ai:mcpRequest', (id, name, args, dir, session) => {
    async function dispatch(): Promise<OpenCodeToolResult> {
      const projectDir = currentProjectDirRef.current
      if (name === 'get_state') return { ok: true, data: {
        projectDir, projectSession:projectSession.current, activeFile: openTabsRef.current.find(t => t.id === activeFileIdRef.current)?.filePath,
        compiling: isCompilingRef.current, running: isRunning,
      } }
      if (dir !== projectDir || (session && session!==projectSession.current)) throw new Error('当前项目已切换。')
      const commands = availableWorkbenchCommands()
      if (name === 'list_commands') return { ok: true, data: commands }
      if (name === 'reload_plugins') return { ok: true, data: (await window.api.plugins.reload()).plugins }
      if (name === 'execute_command') {
        const command = args as { id: string; args: unknown[] }
        if (!commands.some(c => c.id === command.id)) throw new Error('命令未注册。')
        return { ok: true, data: await executeCommand(command.id, ...command.args) ?? null }
      }
      return mcpHandler.current(projectDir, String(name), args as Record<string, string>,undefined,[],String(id))
    }
    void dispatch().then(result => window.api.ai.mcpResult(String(id), result))
      .catch(e => window.api.ai.mcpResult(String(id), { ok: false, data: String(e) }))
  }), [isRunning])

  // AI Agent：循环在 workbench/aiAgent.ts，工具来自插件的 aiTools 贡献点（内置工具见下方 aiTool:* 命令）
  const agentRunSeqRef = useRef(0)
  const agentFileCacheRef = useRef<{ runId: number; files: string[] } | null>(null)

  const handleAIAgentTask = useCallback(async (
    goal: string,
    permission: AIPermission,
    confirm: (title: string, detail: string) => Promise<boolean>,
    images: string[],
    signal: AbortSignal,
    onLog?: (line: string) => void,
    onToolTrace?: (trace: AgentToolTrace) => void,
  ): Promise<AgentTaskResult> => {
    const projectDir = currentProjectDirRef.current
    return runAgentTask(goal, {
      projectDir,
      runId: ++agentRunSeqRef.current,
      runtimePlatform,
      tools: projectDir ? collectAITools(getEnabledManifests()) : [{
        ...createProjectTool, parameters: createProjectTool.inputSchema, command: 'aiTool:createProject',
        pluginId: 'ycide.workbench', builtin: true, risk: 'write',
      }],
      chatWithTools: handleAIChatWithTools,
      executeCommand: projectDir ? executeCommand : async (_, args) =>
        createAgentProject(args as Record<string, unknown>, { goal, engine: 'native', images }),
      images,
      signal,
      permission,
      confirmTool: (tool, args) => confirm(
        tool.name === 'create_project' ? createProjectTool.approval : '允许插件 ' + tool.pluginId + ' 的工具「' + tool.name + '」' + (tool.risk === 'exec' ? '执行命令' : '修改文件') + '？',
        JSON.stringify(args, null, 2),
      ),
      onLog,
      onToolTrace,
    })
  }, [handleAIChatWithTools, runtimePlatform, createAgentProject])

  // 内置 AI 工具（声明见 plugins/ycide.workbench、plugins/ycide.terminal 的 aiTools）：
  // 以 (参数对象, 运行上下文) 调用，返回 AgentToolResult
  useCommandHandlers({
    'aiTool:listFiles': async (rawArgs: unknown, rawCtx: unknown) => {
      const args = (rawArgs ?? {}) as { pattern?: unknown; limit?: unknown; forPrompt?: unknown }
      const ctx = rawCtx as AgentToolContext
      const paths = createProjectPathHelpers(ctx.projectDir, joinPath, pathSeparator)
      let files = agentFileCacheRef.current?.runId === ctx.runId ? agentFileCacheRef.current.files : null
      if (!files) {
        const absolute = await collectEditableFiles(
          ctx.projectDir,
          async dir => await window.api?.file?.readDir(dir) as string[] | undefined,
          joinPath,
          name => !!inferAIEditableLanguage(name),
        )
        files = absolute.map(paths.toRelative)
        agentFileCacheRef.current = { runId: ctx.runId, files }
      }
      if (args.forPrompt) return { ok: true, data: { ok: true, files } }
      const pattern = (typeof args.pattern === 'string' ? args.pattern : '').trim().toLowerCase()
      const matched = pattern ? files.filter(item => item.toLowerCase().includes(pattern)) : files
      const maxLimit = Number.isFinite(args.limit) ? Math.max(1, Math.min(200, Number(args.limit))) : 30
      const preview = matched.slice(0, 30)
      const logs = [`工具 list_files：匹配 ${matched.length} 个文件${pattern ? `（pattern=${pattern}）` : ''}。`]
      if (preview.length > 0) logs.push(`文件预览：${preview.join('、')}${matched.length > preview.length ? ' ...' : ''}`)
      return { ok: true, logs, data: { ok: true, count: matched.length, files: matched.slice(0, maxLimit) } }
    },
    'aiTool:querySymbol': async (input: unknown, context: unknown) => {
      const dir = (context as AgentToolContext)?.projectDir
      if (!dir || dir !== currentProjectDirRef.current) throw Error('请在当前项目查询符号。')
      const args = await window.api.ai.validateSymbolQuery(dir, input)
      return handleOpenCodeTool(dir, 'query_symbol', args)
    },
    'aiTool:readFile': async (rawArgs: unknown, rawCtx: unknown) => {
      const args = (rawArgs ?? {}) as { path?: unknown }
      const paths = createProjectPathHelpers((rawCtx as AgentToolContext).projectDir, joinPath, pathSeparator)
      const rawPath = typeof args.path === 'string' ? args.path : ''
      const absolutePath = paths.resolveProjectPath(rawPath)
      if (!absolutePath) {
        return { ok: false, logs: [`工具 read_file 失败：路径无效 ${rawPath}`], data: { ok: false, error: `路径无效: ${rawPath}` } }
      }
      const content = await window.api?.project?.readFile(absolutePath)
      if (typeof content !== 'string') {
        return { ok: false, logs: [`工具 read_file 失败：无法读取 ${paths.toRelative(absolutePath)}`], data: { ok: false, error: `无法读取: ${paths.toRelative(absolutePath)}` } }
      }
      return {
        ok: true,
        logs: [`工具 read_file：已读取 ${paths.toRelative(absolutePath)}（${content.length} 字符）`],
        data: { ok: true, path: paths.toRelative(absolutePath), content },
        trace: { ok: true, path: paths.toRelative(absolutePath), contentLength: content.length },
      }
    },
    'aiTool:openFile': async (rawArgs: unknown, rawCtx: unknown) => {
      const args = (rawArgs ?? {}) as { path?: unknown }
      const paths = createProjectPathHelpers((rawCtx as AgentToolContext).projectDir, joinPath, pathSeparator)
      const rawPath = typeof args.path === 'string' ? args.path : ''
      const absolutePath = paths.resolveProjectPath(rawPath)
      if (!absolutePath) {
        return { ok: false, logs: [`工具 open_file 失败：路径无效 ${rawPath}`], data: { ok: false, error: `路径无效: ${rawPath}` } }
      }
      const opened = await openFileByPath(absolutePath)
      return {
        ok: opened,
        logs: [opened ? `工具 open_file：已打开 ${paths.toRelative(absolutePath)}` : `工具 open_file 失败：无法打开 ${paths.toRelative(absolutePath)}`],
        data: { ok: opened, path: paths.toRelative(absolutePath) },
      }
    },
    'aiTool:editFile': async (rawArgs: unknown, rawCtx: unknown) => {
      const args = (rawArgs ?? {}) as { path?: unknown; instruction?: unknown }
      const paths = createProjectPathHelpers((rawCtx as AgentToolContext).projectDir, joinPath, pathSeparator)
      const absolutePath = paths.resolveProjectPath(typeof args.path === 'string' ? args.path : '')
      const instruction = (typeof args.instruction === 'string' ? args.instruction : '').trim()
      if (!absolutePath || !instruction) {
        return { ok: false, logs: ['工具 edit_file 失败：缺少 path 或 instruction。'], data: { ok: false, error: '缺少 path 或 instruction。' } }
      }
      const rel = paths.toRelative(absolutePath)
      if (!inferAIEditableLanguage(absolutePath)) {
        return { ok: false, logs: [`工具 edit_file 跳过：文件类型不支持 ${rel}`], data: { ok: false, error: `文件类型不支持: ${rel}` } }
      }
      const logs = [`工具 edit_file：正在编辑 ${rel}…`]
      const editResult = await handleAIRequestEdit(instruction, absolutePath)
      if (!editResult.ok) {
        logs.push(`工具 edit_file 失败：${rel} - ${editResult.error || '未知错误'}`)
        return { ok: false, logs, data: { ok: false, error: editResult.error || '未知错误' } }
      }
      if (!(await handleAIApplyEdit(editResult))) {
        logs.push(`工具 edit_file 失败：${rel} 自动应用失败`)
        return { ok: false, logs, data: { ok: false, error: '自动应用失败。' } }
      }
      let addedLines = 0
      let deletedLines = 0
      for (const line of (editResult.diff || '').replace(/\r\n/g, '\n').split('\n')) {
        if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue
        if (line.startsWith('+')) addedLines++
        else if (line.startsWith('-')) deletedLines++
      }
      logs.push(`工具 edit_file：已修改 ${rel}（+${addedLines} / -${deletedLines}）`)
      return {
        ok: true,
        logs,
        data: { ok: true, path: rel, addedLines, deletedLines },
        edit: { filePath: absolutePath, addedLines, deletedLines },
      }
    },
    'aiTool:terminalSend': async (rawArgs: unknown) => {
      const args = (rawArgs ?? {}) as { command?: unknown; instruction?: unknown; pollAttempts?: unknown; pollIntervalMs?: unknown; outputLimit?: unknown }
      const command = (typeof args.command === 'string' ? args.command : typeof args.instruction === 'string' ? args.instruction : '').trim()
      if (!command) {
        return { ok: false, logs: ['工具 terminal_send 失败：缺少 command。'], data: { ok: false, error: '缺少 command。' } }
      }
      const pollAttempts = typeof args.pollAttempts === 'number' ? args.pollAttempts : 6
      const pollIntervalMs = typeof args.pollIntervalMs === 'number' ? args.pollIntervalMs : 250
      const outputLimit = typeof args.outputLimit === 'number' ? args.outputLimit : 1200
      const beforeSnapshot = await window.api?.terminal?.getSnapshot()
      const beforeCount = Array.isArray(beforeSnapshot?.output) ? beforeSnapshot!.output.length : 0
      const sent = await handleTerminalSend(command)
      if (!sent.ok) {
        return { ok: false, logs: [`工具 terminal_send 失败：${sent.error || '未知错误'}`], data: { ok: false, error: sent.error || '未知错误' } }
      }
      const logs = [`工具 terminal_send：已执行命令 ${command}`]
      let emittedCount = beforeCount
      let capturedOutput = ''
      for (let attempt = 0; attempt < pollAttempts; attempt++) {
        await new Promise(resolve => window.setTimeout(resolve, pollIntervalMs))
        const snapshot = await window.api?.terminal?.getSnapshot()
        const output = Array.isArray(snapshot?.output) ? snapshot!.output : []
        if (output.length <= emittedCount) continue
        const deltaText = output.slice(emittedCount).join('')
        emittedCount = output.length
        if (deltaText.trim()) capturedOutput += deltaText
      }
      const trimmed = capturedOutput.trim()
      if (!trimmed) {
        logs.push('工具 terminal_send 输出：暂未捕获到新输出。')
        return { ok: true, logs, data: { ok: true, command, output: '' } }
      }
      const clipped = trimmed.length > outputLimit ? trimmed.slice(-outputLimit) : trimmed
      logs.push(`工具 terminal_send 输出：\n${clipped}`)
      return { ok: true, logs, data: { ok: true, command, output: clipped } }
    },
    'aiTool:terminalRead': async (rawArgs: unknown) => {
      const args = (rawArgs ?? {}) as { limit?: unknown }
      const snapshot = await window.api?.terminal?.getSnapshot()
      const limit = Number.isFinite(args.limit) ? Math.max(1, Math.min(200, Number(args.limit))) : 40
      const lines = (snapshot?.output || []).slice(-limit)
      const logs = [`工具 terminal_read：读取最近 ${lines.length} 行终端输出。`]
      if (lines.length > 0) logs.push(lines.join(''))
      return { ok: true, logs, data: { ok: true, lines: lines.join('') } }
    },
    // 文档服务（设计稿 §5.1 的阶段 1 子集）：插件经 ycide.documents.* 读取、修改文档。
    // 修改走与 AI 编辑相同的路径：更新编辑器内容（未保存）并高亮差异，用户可在编辑器里撤销。
    'documents:getText': async (rawPath: unknown) => {
      const filePath = typeof rawPath === 'string' ? rawPath : ''
      if (!filePath) throw new Error('缺少文件路径')
      const tab = getTextTabByPath(filePath)
      if (tab) return tab.value
      const disk = await window.api?.project?.readFile(filePath)
      if (typeof disk !== 'string') throw new Error(`无法读取：${filePath}`)
      return disk
    },
    'documents:get': async (rawPath: unknown) => {
      const text = await executeLocalCommand('documents:getText', [rawPath]) as string
      return { text, version: documentVersion(text) }
    },
    'documents:applyEdit': async (rawRequest: unknown) => {
      const request = (rawRequest ?? {}) as { path?: unknown; text?: unknown; baseText?: unknown; version?: unknown }
      const filePath = typeof request.path === 'string' ? request.path : ''
      if (!filePath || typeof request.text !== 'string') throw new Error('需要 path 和 text')
      if (!inferAIEditableLanguage(filePath)) throw new Error(`文件类型不支持：${filePath}`)
      const tab = getTextTabByPath(filePath)
      const current = tab ? tab.value : await window.api?.project?.readFile(filePath)
      if (typeof current !== 'string') throw new Error(`无法读取：${filePath}`)
      // 乐观并发：调用方传了 baseText 而文档已被改动时拒绝，避免覆盖用户的修改（对应设计稿的版本过期错误）
      if ((typeof request.baseText === 'string' && request.baseText !== current)
        || (typeof request.version === 'string' && request.version !== documentVersion(current))) {
        throw Object.assign(new Error('文档已被修改（版本过期），请重新读取后再修改'), { code: DOCUMENT_VERSION_STALE })
      }
      const applied = await handleAIApplyEdit({
        ok: true,
        filePath,
        summary: '插件修改',
        diff: '',
        originalContent: current,
        proposedContent: request.text,
      })
      if (!applied) throw new Error(`修改失败：${filePath}`)
      return { ok: true }
    },
    'aiTool:terminalLastCommand': async () => {
      const last = await window.api?.terminal?.getLastCommand()
      return { ok: true, logs: [`工具 terminal_last_command：${last || '（空）'}`], data: { ok: true, lastCommand: last || '' } }
    },
  })

  // 插件 API（设计稿 §5）：项目文件、AI、终端。第三方插件调用时由插件服务检查权限
  // （workspace:read / workspace:write / ai:invoke / terminal），并把文档读写换成只能访问项目目录的版本。
  const resolveInProject = useCallback((rawPath: unknown): string => {
    const projectDir = currentProjectDirRef.current
    if (!projectDir) throw new Error('没有打开项目')
    const absolute = createProjectPathHelpers(projectDir, joinPath, pathSeparator).resolveProjectPath(typeof rawPath === 'string' ? rawPath : '')
    if (!absolute) throw new Error(`路径不在当前项目内：${String(rawPath)}`)
    return absolute
  }, [])
  useCommandHandlers({
    'workspace:getRoot': () => currentProjectDirRef.current || null,
    // 语言服务：当前文件的诊断（ycide.lang-eyc 声明的 eyc:getDiagnostics）
    'eyc:getDiagnostics': () => fileProblemsRef.current,
    'workspace:listFiles': async (rawPattern: unknown) => {
      const projectDir = currentProjectDirRef.current
      if (!projectDir) throw new Error('没有打开项目')
      const paths = createProjectPathHelpers(projectDir, joinPath, pathSeparator)
      const files = (await collectEditableFiles(projectDir, async dir => await window.api?.file?.readDir(dir) as string[] | undefined, joinPath, () => true))
        .map(paths.toRelative)
      const pattern = (typeof rawPattern === 'string' ? rawPattern : '').trim().toLowerCase()
      return pattern ? files.filter(f => f.toLowerCase().includes(pattern)) : files
    },
    'workspace:readFile': async (rawPath: unknown) => {
      const absolute = resolveInProject(rawPath)
      const content = await window.api?.project?.readFile(absolute)
      if (typeof content !== 'string') throw new Error(`无法读取：${String(rawPath)}`)
      return content
    },
    'workspace:writeFile': async (rawPath: unknown, rawContent: unknown) => {
      if (typeof rawContent !== 'string') throw new Error('文件内容必须是文本')
      const absolute = resolveInProject(rawPath)
      if (getTextTabByPath(absolute)) throw new Error(`文件已在编辑器中打开，请用 documents.applyEdit 修改：${String(rawPath)}`)
      await window.api?.file?.save(absolute, rawContent)
      return { ok: true }
    },
    'documents:getTextScoped': async (rawPath: unknown) => executeLocalCommand('documents:getText', [resolveInProject(rawPath)]),
    'documents:getScoped': async (rawPath: unknown) => executeLocalCommand('documents:get', [resolveInProject(rawPath)]),
    'documents:applyEditScoped': async (rawRequest: unknown) => {
      const request = (rawRequest ?? {}) as { path?: unknown }
      return executeLocalCommand('documents:applyEdit', [{ ...request, path: resolveInProject(request.path) }])
    },
    'ai:chat': async (rawMessages: unknown) => {
      if (!Array.isArray(rawMessages)) throw new Error('messages 必须是 [{ role, content }] 数组')
      const messages = rawMessages
        .filter((m): m is { role: string; content: string } => !!m && typeof m === 'object' && typeof (m as { content?: unknown }).content === 'string')
        .map(m => ({ role: m.role === 'system' || m.role === 'assistant' ? m.role : 'user', content: m.content } as const))
      const result = await window.api?.ai?.chat({ model: ideSettingsRef.current.aiModel, messages })
      if (!result?.ok) throw new Error(result?.error || 'AI 调用失败')
      return result.message
    },
    'terminal:send': async (rawCommand: unknown) => {
      const command = typeof rawCommand === 'string' ? rawCommand.trim() : ''
      if (!command) throw new Error('缺少命令')
      const sent = await handleTerminalSend(command)
      if (!sent.ok) throw new Error(sent.error || '发送失败')
      return { ok: true }
    },
    'terminal:read': async (rawLimit: unknown) => {
      const snapshot = await window.api?.terminal?.getSnapshot()
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Number(rawLimit))) : 40
      return (snapshot?.output || []).slice(-limit).join('')
    },
  })

  const toggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed(prev => !prev)
  }, [])

  const handleActivityBarContextMenu = useCallback((e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const menuWidth = 200
    const menuX = Math.min(e.clientX, window.innerWidth - menuWidth - 8)
    setActivityBarContextMenu({ x: Math.max(0, menuX), y: e.clientY })
  }, [])

  const toggleActivityBarSide = useCallback(() => {
    setActivityBarSide((prev) => (prev === 'left' ? 'right' : 'left'))
  }, [])

  const toggleActivityBarSideFromMenu = useCallback(() => {
    toggleActivityBarSide()
    setActivityBarContextMenu(null)
  }, [toggleActivityBarSide])

  // 以下回调保持引用稳定，供 memo 化的 TitleBar/Toolbar/StatusBar/OutputPanel 使用
  const handleWindowCloseClick = useCallback(() => { void handleAppClose() }, [handleAppClose])
  const handleDebugStepOver = useCallback(() => { void handleMenuAction('debug:stepOver') }, [handleMenuAction])
  const handleDebugStepInto = useCallback(() => { void handleMenuAction('debug:stepInto') }, [handleMenuAction])
  const handleDebugStepOut = useCallback(() => { void handleMenuAction('debug:stepOut') }, [handleMenuAction])
  const handleDebugRunToCursor = useCallback(() => { void handleMenuAction('debug:runToCursor') }, [handleMenuAction])
  const handleToolbarNew = useCallback(() => { void handleMenuAction('file:newFile') }, [handleMenuAction])
  const handleToolbarOpen = useCallback(() => { void handleMenuAction('file:openFile') }, [handleMenuAction])
  const handleToolbarCompile = useCallback(() => { void executeCommand('build:compile') }, [])
  const MainToolbar = skins.skin?.definition.toolbars ? SkinToolbar : Toolbar
  const hasFile = !!activeFileId && openEditorTabs.some(t=>t.id===activeFileId)
  const actions = useMemo(()=>commandState(plugins.commands,{
    hasFile, hasProject:!!currentProjectDir && isProjectWorkspace,
    paused:!!debugPause && !debugResumePending, compiler:collectCompilers(manifests).length>0,
    canBuild: !isCompiling && !isRunning && !['checking','warming','failed','no-compiler'].includes(warmupState.phase),
  }),[plugins,manifests,hasFile,currentProjectDir,isProjectWorkspace,debugPause,debugResumePending,isCompiling,isRunning,warmupState.phase])
  const handleToolbarSave = useCallback(() => { void handleMenuAction('file:save') }, [handleMenuAction])
  const handleToolbarUndo = useCallback(() => { void handleMenuAction('edit:undo') }, [handleMenuAction])
  const handleToolbarRedo = useCallback(() => { void handleMenuAction('edit:redo') }, [handleMenuAction])
  const handleToolbarPlatformChange = useCallback(async (platform: string) => {
    const normalizedPlatform = normalizeTargetPlatform(platform)
    try {
      if (isProjectWorkspace && currentProjectDir) await window.api.project.updatePlatform(currentProjectDir, normalizedPlatform)
    } catch (error) {
      appendOutputMessage({ type: 'error', text: `无法修改项目平台：${error instanceof Error ? error.message : String(error)}` })
      setShowOutput(true)
      return
    }
    setTargetPlatform(normalizedPlatform)
    setTargetArch(prev => coerceArchByPlatform(normalizedPlatform, prev))
  }, [isProjectWorkspace, currentProjectDir, appendOutputMessage])
  const handleToolbarArchChange = useCallback((arch: string) => {
    const normalizedArch = normalizeTargetArch(arch)
    setTargetArch(coerceArchByPlatform(targetPlatform, normalizedArch))
  }, [targetPlatform])
  const handleToggleOutput = useCallback(() => { setShowOutput(prev => !prev) }, [setShowOutput])
  const handleCloseOutput = useCallback(() => { setShowOutput(false) }, [setShowOutput])
  const allProblems = useMemo(() => [...fileProblems, ...designProblems], [fileProblems, designProblems])
  const problemErrorCount = useMemo(() => allProblems.filter(p => p.severity === 'error').length, [allProblems])
  const problemWarningCount = useMemo(() => allProblems.filter(p => p.severity === 'warning').length, [allProblems])
  const navigation = useMemo(()=>({
    openCount:openEditorTabs.length, projectDir:currentProjectDir || undefined, tabs:projectDocuments(openEditorTabs,sourceIndex), activeId:activeFileId,
    onNavigate:(tab:EditorTab,line:number)=>{
      useUiLayoutStore.setState({welcome:false})
      editorRef.current?.rememberNavigation()
      if (tab.id.startsWith('indexed:') && tab.filePath) void openFileByPath(tab.filePath,line)
      else editorRef.current?.openFile(tab,line)
    },
    read:readFileForExternalCheck,
    paste:(text:string)=>editorRef.current?.pasteHistory(text) ?? false
  }),[currentProjectDir,openEditorTabs,sourceIndex,activeFileId,openFileByPath,readFileForExternalCheck])
  const displayDebugPause = useMemo(
    () => (debugPause ? { ...debugPause, line: debugDisplayLine ?? debugPause.line } : null),
    [debugPause, debugDisplayLine],
  )
  const handleDebugContinueClick = useCallback(() => { void continueDebugRun() }, [continueDebugRun])
  const handleProblemClick = useCallback((p: FileProblem) => {
    if (p.file && currentProjectDirRef.current)openErrorLocation(p.file,p.line)
    else editorRef.current?.navigateToLine(p.line)
  }, [openErrorLocation])
  const handleReopenWithEncodingClick = useCallback((encoding: string) => {
    void handleReopenCurrentFileWithEncoding(encoding)
  }, [handleReopenCurrentFileWithEncoding])

  return (
    <IconStyleContext.Provider value={skins.skin?.definition.style?.iconStyle}>
    <div className={`app${isWorkspaceEmpty ? ' app-empty-workspace' : ''}`} data-icon-style={skins.skin?.definition.style?.iconStyle} data-ai-side={layout.aiSide} data-toolbar-align={skins.skin?.definition.style?.toolbarAlign} data-toolbar={layout.toolbar === 'dock' ? 'bottom' : layout.toolbar} data-dock={layout.toolbar === 'dock' || undefined} data-status={layout.status}>
      {backgroundImageUrl && ideSettings.backgroundForegroundOpacity < 100 && (
        <div
          className={`app-background-image app-background-image-${ideSettings.backgroundImageFit}${ideSettings.backgroundFrostedGlass ? ' app-background-image-frosted' : ''}`}
          aria-hidden="true"
          style={{
            backgroundImage: `url("${backgroundImageUrl}")`,
            opacity: 1 - ideSettings.backgroundForegroundOpacity / 100,
            '--frosted-blur': `${ideSettings.backgroundFrostedBlur}px`,
          } as React.CSSProperties}
        />
      )}
      <TitleBar
        projectName={projectTree[0]?.label || currentProjectDir?.split(/[\\/]/).filter(Boolean).pop()}
        documentName={activeTabForEncoding?.label || docType}
        modified={!!activeTabForEncoding && isEditorTabModifiedSnapshot(activeTabForEncoding)}
        onCommand={executeCommand} onWindowClose={handleWindowCloseClick} runtimePlatform={runtimePlatform} hasProject={!!currentProjectDir && isProjectWorkspace} hasWorkspace={!!currentProjectDir} hasOpenFile={hasFile} actions={actions} fileCount={openEditorTabs.length} themes={themeList} currentTheme={currentTheme} recentOpened={recentOpened} />
      <MainToolbar
        {...(skins.skin?.definition.toolbars ? {
          hasWorkspace: !!currentProjectDir, hasOpenFile: hasFile,
          navigation
        } : {})}
        hasProject={!!currentProjectDir && isProjectWorkspace}
        canCompileRun={canCompileRunCurrentTab}
        runtimePlatform={runtimePlatform}
        preserveOriginalIconColors={themeIconConfig.preserveToolbarIconOriginalColors}
        actions={actions}
        onCompile={handleToolbarCompile}
        onCompileRun={handleCompileRun}
        onStop={handleStop}
        onDebugPause={() => {
          bypassCondition.current = true
          void window.api.debug.pause().then(ok => { if (!ok) bypassCondition.current = false })
        }}
        onDebugStepOver={handleDebugStepOver}
        onDebugStepInto={handleDebugStepInto}
        onDebugStepOut={handleDebugStepOut}
        onDebugRunToCursor={handleDebugRunToCursor}
        isCompiling={isCompiling}
        compilerWarmup={warmupState}
        isRunning={isRunning}
        isDebugPaused={!!debugPause && !debugResumePending}
        platform={targetPlatform}
        arch={targetArch}
        onPlatformChange={handleToolbarPlatformChange}
        onArchChange={handleToolbarArchChange}
        onNew={handleToolbarNew}
        onOpen={handleToolbarOpen}
        onSave={handleToolbarSave}
        onUndo={handleToolbarUndo}
        onRedo={handleToolbarRedo}
      />
      <div className={`app-body${isWorkspaceEmpty ? ' app-body-empty-workspace' : ''}${activityBarSide === 'right' ? ' app-body-right' : ''}`}>
        <aside hidden={!layout.showActivity} className={`activity-bar${activityBarSide === 'right' ? ' activity-bar-right' : ''}`} role="navigation" aria-label="主活动栏" onContextMenu={handleActivityBarContextMenu}>
          <button
            type="button"
            className="activity-button"
            title={sidebarCollapsed ? '展开侧边栏' : '收缩侧边栏'}
            aria-label={sidebarCollapsed ? '展开侧边栏' : '收缩侧边栏'}
            onClick={toggleSidebarCollapse}
          >
            <ActivityIcon preserveOriginalColors className="activity-icon-original" name={sidebarCollapsed ? 'expand-right' : 'collapse-left'} size={ideSettings.toolbarIconSize} />
          </button>
          {SIDEBAR_ACTIVITIES.map(({ id, label, icon }) => {
            const active = visible(layout,id)
            return (
              <button
                key={id}
                type="button"
                className={`activity-button${active ? ' active' : ''}`}
                title={label}
                aria-label={label}
                aria-pressed={active}
                aria-controls={sidebarCollapsed ? undefined : 'workbench-side-panel'}
                onClick={() => openSidebarPanel(id)}
              >
                <ActivityIcon preserveOriginalColors className="activity-icon-original" name={icon} size={ideSettings.toolbarIconSize} />
              </button>
            )
          })}
          <button
            type="button"
            className="activity-button"
            title="搜索"
            aria-label="搜索"
            onClick={openSearchPanel}
          >
            <ActivityIcon preserveOriginalColors className="activity-icon-original" name="search" size={ideSettings.toolbarIconSize} />
          </button>
          {gitEnabled && <button
            type="button"
            className={`activity-button${visible(layout,'git') ? ' active' : ''}`}
            aria-pressed={visible(layout,'git')}
            aria-controls={sidebarCollapsed ? undefined : 'workbench-side-panel'}
            title="源代码管理"
            aria-label="源代码管理"
            onClick={() => void executeCommand('git:open')}
          >
            <ActivityIcon preserveOriginalColors className="activity-icon-original" name="source-control" size={ideSettings.toolbarIconSize} />
          </button>}
          <button
            type="button"
            className={`activity-button${visible(layout,'libraries') ? ' active' : ''}`}
            aria-pressed={visible(layout,'libraries')}
            aria-controls={sidebarCollapsed ? undefined : 'workbench-side-panel'}
            title="支持库管理"
            aria-label="支持库管理"
            onClick={() => void executeCommand('tools:library')}
          >
            <ActivityIcon preserveOriginalColors className="activity-icon-original" name="library-manager" size={ideSettings.toolbarIconSize} />
          </button>
          <button
            type="button"
            className={`activity-button${visible(layout,'plugins') ? ' active' : ''}`}
            aria-pressed={visible(layout,'plugins')}
            aria-controls={sidebarCollapsed ? undefined : 'workbench-side-panel'}
            title="插件"
            aria-label="插件"
            onClick={() => void executeCommand('plugins:openManager')}
          >
            <ActivityIcon preserveOriginalColors className="activity-icon-original" name="extension" size={ideSettings.toolbarIconSize} />
          </button>
          <button
            type="button"
            className={`activity-button${visible(layout,'themes') ? ' active' : ''}`}
            title="主题管理器"
            aria-label="主题管理器"
            aria-pressed={visible(layout,'themes')}
            aria-controls={sidebarCollapsed ? undefined : 'workbench-side-panel'}
            onClick={() => openSidebarPanel('themes')}
          >
            <ActivityIcon className="activity-icon-original" name="color-picker" size={ideSettings.toolbarIconSize} />
          </button>
          <button
            type="button"
            className={`activity-button ${showAIPanel ? 'active' : ''}`}
            title="AI 助手"
            aria-label="AI 助手"
            onClick={openAIPanel}
          >
            <ActivityIcon preserveOriginalColors className="activity-icon-original" name="spy" size={ideSettings.toolbarIconSize} />
          </button>
          {layout.showActivity && <CommunityAccount iconSize={ideSettings.toolbarIconSize} />}
        </aside>
        {!layout.showActivity && <div className="workbench-account"><CommunityAccount iconSize={ideSettings.toolbarIconSize} /></div>}
        {activityBarContextMenu && (
          <div
            className="activity-context-menu"
            role="menu"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button
              type="button"
              role="menuitem"
              className="activity-context-menu-item"
              onClick={toggleActivityBarSideFromMenu}
            >
              {activityBarSide === 'right' ? '将主活动栏切换到左侧' : '将主活动栏切换到右侧'}
            </button>
          </div>
        )}
        <div className="app-content" data-original-icon-colors={skins.skin?.definition.style?.iconStyle === 'original' || themeIconConfig.preserveToolbarIconOriginalColors}>
          <LibraryViewer platform={targetPlatform}
            insert={text=>editorRef.current?.insertLibraryCode(text) ?? false}
            locate={target=>{
              openSidebarPanel('library')
              sessionStorage.setItem('ycide.locateLibrary',JSON.stringify(target))
              window.dispatchEvent(new Event('ycide:locate-library'))
            }}
            manage={id=>{
              openSidebarPanel('libraries')
              window.dispatchEvent(new CustomEvent('ycide:manage-library',{detail:id}))
            }}
            explain={text=>{
              setLibraryDraft(text)
              if (!showAIPanel) toggleAIPanel()
              aiPopupRef.current?.focus()
            }} />
          {gitEnabled && <GitPanel key={currentProjectDir} target={gitRoot} dir={currentProjectDir}
            activeFile={openEditorTabs.find(tab => tab.id === activeFileId)?.filePath}
            dirty={gitRoot ? openEditorTabs.filter(isEditorTabModifiedSnapshot).flatMap(t => t.filePath ? [t.filePath] : []) : []}
            locate={locateReview} reload={reloadAfterGit} />}
          <LibraryBrowser visible={visible(layout,'libraries')} targetPlatform={targetPlatform}
            openDetail={name => editorRef.current?.openLibraryDetail(name)}>
          <PluginBrowser visible={visible(layout,'plugins')} storeIndexUrl={ideSettings.libraryStoreIndexUrl}
            openDetail={name => editorRef.current?.openPluginDetail(name)}>
          <DockArea gitEnabled={gitEnabled}
            sidebar={{
              gitPanelRef:setGitRoot, themeListRef:setThemeListRoot, selection, onSelectControl:setSelection,
              onPropertyChange:(kind,ctrlId,prop,val)=>editorRef.current?.updateFormProperty(kind,ctrlId,prop,val),
              projectTree, onOpenFile:handleOpenFile, activeFileId:activeFileId ? debugFileKey(currentProjectDir,activeFileId) : null,
              projectDir:currentProjectDir, openTabs:openEditorTabs,
              onEventNavigate:(sel,name,args,ret)=>editorRef.current?.navigateToEventSub(sel,name,args,ret),
              onSaveProject:handleSaveSingleProject, onCloseProject:dir=>{void handleCloseSingleProject(dir)},
              onLibraryChange:handleLibraryChange, onLibraryHint:handleLibraryHint,
              onProjectNodeAction:(action,node)=>{void handleProjectNodeAction(action,node)}, canPasteWindow:copiedWindowFile!=null
            }}
            output={
              <OutputPanel
                navigation={navigation}
                projectKey={currentProjectDir || ''}
                onClose={handleCloseOutput}
                messages={outputMessages}
                commandDetail={commandDetail}
                highlightParamIndex={highlightParamIndex}
                problems={allProblems}
                debugPause={displayDebugPause}
                isDebugPaused={!!debugPause && !debugResumePending}
                onDebugContinue={handleDebugContinueClick}
                breakpoints={breakpointsByFile}
                conditions={conditions}
                onCondition={(key, value) => setConditions(prev => ({ ...prev, [key]: value }))}
                forceTab={forceOutputTab}
                onProblemClick={handleProblemClick}
                onLocationClick={openErrorLocation}
                errorTableLines={errorTableLines}
                terminalRunning={terminalRunning}
                terminalLastCommand={terminalCommands.length > 0 ? terminalCommands[terminalCommands.length - 1] : ''}
                onTerminalSend={handleTerminalSend}
                onTerminalInterrupt={handleTerminalInterrupt}
                onTerminalActivate={handleTerminalActivate}
              />
            }>
            <Editor
              ref={editorRef}
              themeName={showThemeManager ? currentTheme : undefined}
              themeDirty={!!themeDraftSession?.dirty}
              themeDetailRef={setThemeManagerPortalRoot}
              onCloseTheme={closeThemeDetail}
              onSelectControl={setSelection}
              onSidebarTab={setSidebarTab}
              onPreviewWindow={handlePreviewWindow}
              selection={selection}
              openProjectFiles={openProjectFiles}
              onIndex={setSourceIndex}
              onOpenTabsChange={handleOpenTabsChange}
              onActiveTabChange={setActiveFileId}
              loadRenameTab={buildTabFromPath}
              renameManifest={isProjectWorkspace ? localStorage.getItem(LAST_PROJECT_EPP_KEY) || undefined : undefined}
              onOpenDefinition={openFileByPath}
              onCommandClick={handleCommandClick}
              onCommandClear={handleCommandClear}
              onProblemsChange={setFileProblems}
              onCursorChange={handleEditorCursorChange}
              onDocTypeChange={setDocType}
              projectDir={currentProjectDir}
              onProjectTreeRefresh={refreshProjectTree}
              breakpointsByFile={breakpointsByFile}
              debugLocation={debugPause && !debugResumePending ? { file: debugPause.file, line: debugPause.line } : null}
              debugVariables={debugResumePending ? [] : debugPause?.variables || []}
              currentTheme={currentTheme}
              themeTokenValues={themeTokenValues}
              editorFontFamily={ideSettings.editorFontFamily}
              editorFontSize={ideSettings.editorFontSize}
              editorLineHeight={ideSettings.editorLineHeight}
              editorFreezeSubTableHeader={ideSettings.editorFreezeSubTableHeader}
              welcomePage={!currentProjectDir || welcomeRequested ? (
                <SkinWelcome skin={skins.skin} explicit={welcomeRequested}
                  items={recentOpened.filter(item => item.type === 'project')} forget={forgetProject} />
              ) : undefined}
              designerCanvasMode={ideSettings.designerCanvasMode}
              editorShowMinimapPreview={layout.editorMinimap ?? skins.skin?.definition.editor?.minimap ?? ideSettings.editorShowMinimapPreview}
              editorShowVarSummaryPanel={layout.editorSummary ?? skins.skin?.definition.editor?.summary ?? ideSettings.editorShowVarSummaryPanel}
              tableRendererId={ideSettings.tableRendererId}
              targetPlatform={targetPlatform}
              targetArch={targetArch}
              readFileForExternalCheck={readFileForExternalCheck}
              resolveFileEncoding={resolveFileEncoding}
            />
          </DockArea>
          </PluginBrowser>
          </LibraryBrowser>
        </div>
        {hasOpenedAI.current && (
          <AIAssistantPanel
            libraryDraft={libraryDraft} consumeDraft={()=>setLibraryDraft('')}
            workbenchSidebarWidth={sidebarCollapsed ? 0 : sidebarWidth}
            popupRef={aiPopupRef}
            model={ideSettings.aiModel}
            customModels={ideSettings.aiCustomModels}
            activeFilePath={activeAIFilePath}
            activeFileLabel={activeAIFileLabel}
            problems={allProblems}
            placement={layout.aiSide}
            projectDir={currentProjectDir}
            ideContext={aiIdeContext}
            aiFontFamily={ideSettings.aiFontFamily}
            aiFontSize={ideSettings.aiFontSize}
            onModelChange={(model, persist) => { void handleAIModelChange(model, persist) }}
            onSettingsSync={handleAISettingsSync}
            onChat={handleAIChat}
            onChatStream={handleAIChatStream}
            onRequestEdit={handleAIRequestEdit}
            onRequestEditStream={handleAIRequestEditStream}
            getAppliedEdit={getAppliedAIEdit}
            onApplyEdit={handleAIApplyEdit}
            onUndoEdit={handleAIUndoEdit}
            onKeepEdit={handleAIKeepEdit}
            onLocateEdit={locateReview}
            onCancelRunning={handleAICancelRunning}
            resume={agentResume}
            onResumeConsumed={() => setAgentResume(null)}
            onOpenCodeTool={handleOpenCodeTool}
            onAgentTask={handleAIAgentTask}
          />
        )}
      </div>
      <StatusBar
        activity={debugPause && !debugResumePending ? 'debug' : isCompiling ? 'compiling' : isRunning ? 'running' : isWorkspaceEmpty ? 'idle' : 'ready'}
        onToggleOutput={handleToggleOutput}
        errorCount={problemErrorCount}
        warningCount={problemWarningCount}
        docType={docType}
        workspaceModeLabel={workspaceModeLabel}
        fileEncodingLabel={activeFileEncodingLabel}
        encodingOptions={FILE_ENCODING_OPTIONS}
        onReopenWithEncoding={handleReopenWithEncodingClick}
        compilerWarmup={warmupState}
      />
      <LayoutDialog gitEnabled={gitEnabled} />
      <SkinManager controller={skins} />
      <NewProjectDialog open={showNewProject} onClose={() => setShowNewProject(false)} onConfirm={handleNewProjectConfirm} />
      <AboutDialog open={showAbout} onClose={() => setShowAbout(false)} />
      <EProjectImportDialog
        open={!!eProjectImportDialog}
        projectName={eProjectImportDialog?.projectName || ''}
        targetDir={eProjectImportDialog?.targetDir || ''}
        targetExists={!!eProjectImportDialog?.targetExists}
        needsPassword={!!eProjectImportDialog?.needsPassword}
        passwordInvalid={!!eProjectImportDialog?.passwordInvalid}
        passwordHint={eProjectImportDialog?.passwordHint}
        busy={!!eProjectImportDialog?.busy}
        error={eProjectImportDialog?.error}
        onSubmit={handleEProjectImportSubmit}
        onCancel={() => setEProjectImportDialog(null)}
      />
      {showSettings && settingsPortalRoot && createPortal(
        <SettingsDialog
          settings={ideSettings}
          onClose={handleSettingsCancel}
          onSave={(s) => { void handleSettingsSaveAndClose(s) }}
          onChange={handleSettingsPreviewChange}
        />,
        settingsPortalRoot,
      )}
      <ThemeSettingsDialog
        open={showThemeSettings}
        onClose={(intent) => { void handleThemeDraftCloseIntent(intent) }}
        themes={themeList}
        currentTheme={currentTheme}
        onSelectTheme={(themeId) => { void handleThemeSelect(themeId) }}
        tokenValues={themeTokenValues}
        onTokenChange={handleThemeTokenChange}
        flowLineConfig={themeFlowLine}
        onFlowLineModeChange={handleThemeFlowLineModeChange}
        onFlowLineMainColorChange={handleThemeFlowLineMainColorChange}
        onFlowLineDepthStepChange={handleThemeFlowLineDepthStepChange}
        onResetToken={handleThemeTokenResetItem}
        onResetGroup={handleThemeTokenResetGroup}
        onResetAll={handleThemeTokenResetAll}
        onSaveAsCustom={handleSaveAsCustomTheme}
        saveFeedback={themeSaveFeedback}
        canUndo={canUndoThemeDraft}
        onUndo={() => { void handleThemeDraftUndo() }}
        onRestoreBaseline={() => { void handleThemeDraftRestoreBaseline() }}
        onOpenThemeManager={() => openSidebarPanel('themes')}
        repairMessage={themeRepairMessage}
      />
      {skins.preview && themeListRoot && createPortal(<div className="sidebar-empty">请先保留或还原皮肤，再编辑主题。</div>, themeListRoot)}
      {!skins.preview && (themeListRoot || showThemeManager) && <ThemeManager
        listRoot={themeListRoot}
        detailRoot={themeManagerPortalRoot}
        selectedThemeId={showThemeManager ? currentTheme : ''}
        themes={themeList}
        themeSources={themeSources}
        currentTheme={themeManagerCommittedThemeId || currentTheme}
        draftThemeId={themeDraftSession?.workingThemeId || null}
        hasUnsavedDraft={!!themeDraftSession?.dirty}
        tokenValues={themeTokenValues}
        flowLineConfig={themeFlowLine}
        preserveToolbarIconOriginalColors={themeIconConfig.preserveToolbarIconOriginalColors}
        canUndo={canUndoThemeDraft}
        onSelectTheme={selectThemeForEditing}
        onApplyTheme={async (themeId) => { await handleThemeManagerApplyTheme(themeId) }}
        onTokenChange={handleThemeTokenChange}
        gradients={themeGradients}
        onGradientChange={handleThemeGradientChange}
        onFlowLineModeChange={handleThemeFlowLineModeChange}
        onFlowLineMainColorChange={handleThemeFlowLineMainColorChange}
        onFlowLineDepthStepChange={handleThemeFlowLineDepthStepChange}
        onPreserveToolbarIconOriginalColorsChange={handlePreserveToolbarIconOriginalColorsChange}
        onResetToken={handleThemeTokenResetItem}
        onResetGroup={handleThemeTokenResetGroup}
        onResetAll={handleThemeTokenResetAll}
        onUndo={() => { void handleThemeDraftUndo() }}
        onRestoreBaseline={() => { void handleThemeDraftRestoreBaseline() }}
        onExportTheme={handleThemeManagerExport}
        onDeleteTheme={handleThemeManagerDelete}
        onSaveTheme={handleThemeManagerSaveTheme}
        onSaveAsTheme={handleThemeManagerSaveAsTheme}
        onRenameTheme={handleThemeManagerRename}
        onImportThemePrepare={handleThemeManagerImportPrepare}
        onImportThemeCommit={handleThemeManagerImportCommit}
      />}
    </div>
    </IconStyleContext.Provider>
  )
}

export default App
