import { TabIcon } from '../../workbench/skins/WorkbenchIcon'
import { useClipHistory } from '../../stores/clipHistory'
import type { WorkspaceIndex } from '../../languages/eyc/workspaceIndex'
import FormWorkspace, { type FormView } from './FormWorkspace'
import ControlRemovalDialog, { type RemovalRequest } from './ControlRemovalDialog'
import ProjectRenameDialog from './ProjectRenameDialog'
import { publishBatch, type RenameBatch, type RenameRequest } from '../../languages/eyc/projectRename'
import { LibraryDetail } from '../LibraryDialog/LibraryDialog'
import { SourceDecorations, SourceTextEditor } from './SourceDecorations'
import { createPortal, flushSync } from 'react-dom'
import { applyDesign, createFormTab, documentText, editFormSource, formSnapshot, type FormDraft, type FormSnapshot } from '../../languages/eyc/formDocument'
import { useUiLayoutStore } from '../../stores/uiLayoutStore'
import { useEditorLibraries } from './editorLibraries'
import { DocumentViewContext, DocumentRevisions, debugFileKey } from './documentView'
import { EditorWindow, useTabWindows } from './useTabWindows'
import { DocumentWindows } from './DocumentWindows'
import PluginManagerDialog from '../PluginManagerDialog/PluginManagerDialog'
import Icon from '../Icon/Icon'
import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo, useImperativeHandle, forwardRef, Component, type ErrorInfo, type ReactNode } from 'react'
import { useEycProjectSymbols, isEycSourceLanguage, windowMenuNames } from '../../languages/eyc/projectSymbols'
import { collectProjectCallables, projectSourcePath, sourcePathKey } from '../../languages/eyc/projectCallables'
import { EycLanguageServiceContext, EMPTY_DECORATIONS } from '../../languages/eyc/languageService'
import { collectRenderers, pickRenderer } from '../../../../shared/plugin/rendererContributions'
import { FlowLineRendererContext, getFlowLineRenderer } from './flowLineRenderers'
import TabStrip from '../../workbench/layout/TabStrip'
import { useEnabledManifests, useCommandHandlers, dispatchKeybinding } from '../../workbench/commands'
import { getBlocksFlowModelCached } from './editorBlocksModelShared'
import { collectEditors, editorsForLanguage, pickEditor, type EditorEntry } from '../../../../shared/plugin/editorContributions'
import PluginWebEditor from '../../workbench/pluginWebEditor'
import './monaco-setup' // 必须在 @monaco-editor/react 首次 init 前：用本地 monaco 替代 CDN（离线可用）
import MonacoEditor, { OnMount, type Monaco } from '@monaco-editor/react'
import type { editor, languages } from 'monaco-editor'
import EycTableEditor, { type EycTableEditorHandle, type SourceLocation, type FileProblem } from './EycTableEditor'
import { useEditorDiagnosticsProblems } from './editorDiagnostics'
import type { EditorDiagnosticsProblem } from './editorDiagnosticsShared'
import { sweepFileDiagnostics, type SweepWindowControl } from './projectDiagnosticsSweep'
import { moduleCommands, useModules } from '../../modules'
import { buildCompletionCatalog } from './editorCompletionCatalogUtils'
import VisualDesigner, { type DesignForm, type DesignControl, type ControlPropertyValue, type SelectionTarget, type LibUnitEvent } from './VisualDesigner'
import { eycToInternalFormat, eycToYiFormat, sanitizePastedTextForCurrent, extractAssemblyVarLinesFromPasted, extractRoutedDeclarationLinesFromPasted } from './eycFormat'
import { parseLines } from './eycBlocks'
import { requestVersionChange } from './languageUpgrade'
import { canEditAsTable, parseSourceVersion } from '../../../../shared/languageVersion'
import { parseColorLiteralToColorref } from '../../../../shared/colorNames'
import { buildMultiLinePasteResult } from './editorPasteUtils'
import { EYC_LONG_TEXT_PLACEHOLDER_RE } from './useEditorInteractionHandlers'
import { buildMonacoThemeTokens } from './monacoThemeTokens'
import { parseFontSpec, stringifyFontSpec } from './fontSpec'
import { FileIcon, fileIconKey } from '../Icon/FileIcon'
import mascot from '../../assets/peach/app/mascot.svg'
import '../Icon/Icon.css'
import './Editor.css'

// 同时具备「字体」与独立「文本颜色」属性的控件类型：这两处文本色需双向同步（见 updateFormProperty）。
// 与 lib/krnln/window-units.json 中「字体+文本颜色」并存的 10 个单元一致；控件 type 存中文名（.efw/addControl 均用中文），故只列中文。
const FONT_TEXTCOLOR_SYNC_TYPES = new Set([
  '标签', '编辑框', '选择框', '单选框', '列表框', '组合框', '分组框', '画板', '月历', '超级链接框',
])

/** 注册 eyc 语言到 Monaco Editor */
function registerEycLanguage(monaco: Monaco): void {
  // 避免重复注册
  if (monaco.languages.getLanguages().some((lang: { id: string }) => lang.id === 'eyc')) return

  // 注册语言
  monaco.languages.register({
    id: 'eyc',
      extensions: ['.eyc', '.egv', '.ecs', '.edt', '.ell', '.erc'],
    aliases: ['易语言源码', 'EYC', 'eyc'],
  })

  // 语法高亮规则 (Monarch tokenizer)
  monaco.languages.setMonarchTokensProvider('eyc', {
    defaultToken: '',
    ignoreCase: false,

    // 易语言关键字
    keywords: [
      '如果', '如果真', '否则', '如果结束', '如果真结束',
      '判断', '判断结束', '默认',
      '计次循环首', '计次循环尾', '循环判断首', '循环判断尾',
      '变量循环首', '变量循环尾', '到循环尾', '跳出循环',
      '返回', '结束',
      '等待', '延时',
    ],

    // 声明关键字（以 . 开头）
    declarations: [
      '版本', '支持库', '程序集', '子程序', '局部变量', '参数',
      '全局变量', '程序集变量', '常量', '数据类型', '自定义数据类型',
      'DLL命令', '指针命令', '模块引用',
    ],

    // 数据类型
    typeKeywords: [
      '整数型', '小数型', '双精度小数型', '文本型', '字节型',
      '短整数型', '长整数型', '逻辑型', '日期时间型', '子程序指针',
      '字节集', '通用型',
    ],

    // 内置命令
    builtins: [
      '信息框', '输入框', '标题', '输出调试文本', '到文本', '到数值',
      '取文本长度', '取文本左边', '取文本右边', '取文本中间',
      '寻找文本', '替换文本', '删全部空', '文本替换',
      '取数组成员数', '加入成员', '删除成员', '清除数组',
      '写到文件', '读入文件', '文件是否存在', '创建目录',
      '取现行时间', '时间到文本', '是否为空',
      '取随机数', '置随机数种子',
      '载入', '销毁', '可视', '宽度', '高度', '左边', '顶边',
    ],

    // 逻辑常量
    constants: ['真', '假', '空'],

    // 名色（#红色 等）——颜色字面量高亮用
    colorNames: ['黑色', '白色', '红色', '绿色', '蓝色', '黄色', '青色', '紫红色', '灰色'],

    // 运算符
    operators: ['＝', '≠', '＞', '＜', '≥', '≤', '＋', '－', '×', '÷', '且', '或', '非'],

    // 符号
    symbols: /[=><!~?:&|+\-*\/\^%]+/,

    tokenizer: {
      root: [
        // 以 . 开头的声明关键字
        [/\.([\u4e00-\u9fa5\u3400-\u4dbf\uac00-\ud7a3\u3040-\u30ffA-Za-z_][\u4e00-\u9fa5\u3400-\u4dbf\uac00-\ud7a3\u3040-\u30ffA-Za-z0-9_]*)/, {
          cases: {
            '$1@declarations': 'keyword.declaration',
            '@default': 'keyword.declaration',
          }
        }],

        // 行注释 (以 ' 开头 或 // 开头)
        [/\/\/.*$/, 'comment'],
        [/'.*$/, 'comment'],

        // 字符串
        [/"([^"]*)"/, 'string'],
        [/\u201c([^\u201d]*)\u201d/, 'string'],

        // 中文括号
        [/\uff08/, 'delimiter.parenthesis'],
        [/\uff09/, 'delimiter.parenthesis'],

        // 颜色字面量：#hex(3/6/8 位) / #名色 / rgb()rgba() → constant.color（配 DocumentColorProvider 出色块）
        [/#[0-9a-fA-F]{8}(?![0-9a-fA-F])/, 'constant.color'],
        [/#[0-9a-fA-F]{6}(?![0-9a-fA-F])/, 'constant.color'],
        [/#[0-9a-fA-F]{3}(?![0-9a-fA-F])/, 'constant.color'],
        [/#([一-龥㐀-䶿가-힣぀-ヿA-Za-z_][一-龥㐀-䶿가-힣぀-ヿA-Za-z0-9_]*)/, { cases: { '$1@colorNames': 'constant.color', '@default': 'constant' } }],
        [/[rR][gG][bB][aA]?(?=\s*[（(])/, 'constant.color'],

        // 数字
        [/\d+\.\d*/, 'number.float'],
        [/\d+/, 'number'],

        // 标识符匹配
        [/[\u4e00-\u9fa5\u3400-\u4dbf\uac00-\ud7a3\u3040-\u30ffA-Za-z_][\u4e00-\u9fa5\u3400-\u4dbf\uac00-\ud7a3\u3040-\u30ffA-Za-z0-9_]*/, {
          cases: {
            '@keywords': 'keyword',
            '@typeKeywords': 'type',
            '@builtins': 'predefined',
            '@constants': 'constant',
            '@operators': 'operator',
            '@default': 'identifier',
          },
        }],

        // 空白
        [/[ \t\r\n]+/, 'white'],

        // 标点
        [/[{}()\[\]，,。；;：:]/, 'delimiter'],
      ],
    },
  })

  // 语言配置（括号匹配、注释等）
  monaco.languages.setLanguageConfiguration('eyc', {
    comments: {
      lineComment: "'",
    },
    brackets: [
      ['\uff08', '\uff09'],
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ],
    autoClosingPairs: [
      { open: '\uff08', close: '\uff09' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: '\u201c', close: '\u201d' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
    ],
    surroundingPairs: [
      { open: '\uff08', close: '\uff09' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: '\u201c', close: '\u201d' },
    ],
    indentationRules: {
      increaseIndentPattern: /^\s*\.(子程序|如果|否则|判断开始|判断|计次循环首|循环判断首|变量循环首)/,
      decreaseIndentPattern: /^\s*\.(如果结束|如果真结束|否则|判断结束|计次循环尾|循环判断尾|变量循环尾)/,
    },
  })

  // 颜色字面量色块：Monaco 原生可编辑色块 + 真实颜色（#hex / #名色 / rgb()rgba()）。
  // 字符串内的颜色由 Monarch 的 string 规则先吃掉、这里正则也不会误命中（跳过引号内）。
  monaco.languages.registerColorProvider('eyc', {
    provideDocumentColors(model: editor.ITextModel) {
      const out: { range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }; color: { red: number; green: number; blue: number; alpha: number } }[] = []
      const re = /#(?:[0-9a-fA-F]{8}(?![0-9a-fA-F])|[0-9a-fA-F]{6}(?![0-9a-fA-F])|[0-9a-fA-F]{3}(?![0-9a-fA-F])|[一-龥㐀-䶿가-힣぀-ヿA-Za-z_][一-龥㐀-䶿가-힣぀-ヿA-Za-z0-9_]*)|[rR][gG][bB][aA]?\s*[（(]\s*\d+\s*[,，]\s*\d+\s*[,，]\s*\d+/g
      for (let ln = 1; ln <= model.getLineCount(); ln++) {
        const text = model.getLineContent(ln)
        re.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = re.exec(text)) !== null) {
          const tok = m[0]
          let cref: number | null = null
          if (tok[0] === '#') {
            cref = parseColorLiteralToColorref(tok)
          } else {
            const am = tok.match(/(\d+)\s*[,，]\s*(\d+)\s*[,，]\s*(\d+)/)
            if (am) cref = Math.min(255, +am[1]) | (Math.min(255, +am[2]) << 8) | (Math.min(255, +am[3]) << 16)
          }
          if (cref === null) continue
          const r = cref & 0xff, g = (cref >> 8) & 0xff, b = (cref >> 16) & 0xff
          out.push({
            range: { startLineNumber: ln, startColumn: m.index + 1, endLineNumber: ln, endColumn: m.index + 1 + tok.length },
            color: { red: r / 255, green: g / 255, blue: b / 255, alpha: 1 },
          })
        }
      }
      return out
    },
    provideColorPresentations(_model: editor.ITextModel, colorInfo: languages.IColorInformation) {
      const c = colorInfo.color
      const hex = `#${[c.red, c.green, c.blue].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`
      return [{ label: hex }]
    },
  })

  // 代码补全
  monaco.languages.registerCompletionItemProvider('eyc', {
    provideCompletionItems: (model: editor.ITextModel, position: { lineNumber: number; column: number }) => {
      const word = model.getWordUntilPosition(position)
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      }

      const suggestions = [
        { label: '.子程序', kind: monaco.languages.CompletionItemKind.Keyword, insertText: '.子程序 ${1:子程序名}\n.参数 ${2:参数名}, ${3:整数型}\n\n    $0', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '定义子程序', range },
        { label: '.局部变量', kind: monaco.languages.CompletionItemKind.Keyword, insertText: '.局部变量 ${1:变量名}, ${2:整数型}', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '声明局部变量', range },
        { label: '.如果', kind: monaco.languages.CompletionItemKind.Keyword, insertText: '.如果 (${1:条件})\n    $0\n.如果结束', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '条件判断', range },

        { label: '计次循环首', kind: monaco.languages.CompletionItemKind.Keyword, insertText: '计次循环首 (${1:次数}, ${2:计数变量})\n    $0\n计次循环尾 ()', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '计次循环', range },
        { label: '信息框', kind: monaco.languages.CompletionItemKind.Function, insertText: '信息框 (${1:"内容"}, ${2:0}, ${3:"标题"}, )', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '弹出信息框', range },
        { label: '输出调试文本', kind: monaco.languages.CompletionItemKind.Function, insertText: '输出调试文本 (${1:内容})', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '输出调试信息', range },
        { label: '到文本', kind: monaco.languages.CompletionItemKind.Function, insertText: '到文本 (${1:数值})', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '数值转文本', range },
        { label: '标题', kind: monaco.languages.CompletionItemKind.Function, insertText: '标题 (${1:"窗口标题"})', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '设置窗口标题', range },
        { label: '返回', kind: monaco.languages.CompletionItemKind.Keyword, insertText: '返回 (${1:值})', insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: '返回值', range },
      ]

      return { suggestions }
    },
  })
}

function registerEditorThemes(monaco: Monaco, themeTokenValues: Record<string, string> = {}): void {
  const darkTokens = buildMonacoThemeTokens('dark', themeTokenValues)
  monaco.editor.defineTheme('ycide-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: darkTokens.rules,
    colors: darkTokens.colors,
  })

  const lightTokens = buildMonacoThemeTokens('light', themeTokenValues)
  monaco.editor.defineTheme('ycide-light', {
    base: 'vs',
    inherit: true,
    rules: lightTokens.rules,
    colors: lightTokens.colors,
  })
}

function createMonacoEditorOptions(
  editorFontFamily: string,
  editorFontSize: number,
  editorLineHeight: number,
): editor.IStandaloneEditorConstructionOptions {
  return {
    fontSize: editorFontSize,
    fontFamily: editorFontFamily,
    lineHeight: editorLineHeight,
    fontLigatures: true,
    minimap: { enabled: true, scale: 1 },
    scrollBeyondLastLine: false,
    smoothScrolling: true,
    cursorBlinking: 'smooth',
    cursorSmoothCaretAnimation: 'on',
    renderLineHighlight: 'all',
    renderWhitespace: 'selection',
    bracketPairColorization: { enabled: true },
    autoIndent: 'full',
    formatOnPaste: true,
    wordWrap: 'off',
    lineNumbers: 'on',
    glyphMargin: true,
    folding: true,
    foldingStrategy: 'indentation',
    links: true,
    contextmenu: true,
    mouseWheelZoom: true,
    padding: { top: 8, bottom: 8 },
    suggest: {
      showKeywords: true,
      showSnippets: true,
      preview: true,
    },
    tabSize: 4,
    insertSpaces: true,
    automaticLayout: true,
  }
}

// 打开的文件标签页
export interface EditorTab {
  id: string
  label: string
  language: string
  value: string
  formDraft?: FormDraft  // 尚未通过解析或工程引用检查的窗口源码
  savedValue: string  // 用于判断是否有未保存更改
  filePath?: string   // 实际文件路径
  formData?: DesignForm // 可视化设计器的窗口数据
  aiDiffBase?: string // AI 编辑前的源码或设计器快照，包含用户尚未保存的修改
  aiModified?: boolean // 未保存更改来自 AI 编辑（人工再编辑即清除，回归人工修改样式）
}

export interface EditorHandle {
  save: () => void
  saveAs: () => void
  saveAgentFile: (path:string) => Promise<boolean>
  saveAll: () => Promise<boolean>
  saveProject: (projectDir: string) => Promise<boolean>
  openThemeDetail: () => void
  rememberNavigation: ()=>void
  pasteHistory: (text:string)=>boolean
  insertLibraryCode: (text:string)=>boolean
  openLibraryDetail: (name: string) => void
  openPluginDetail: (name: string) => void
  closeActiveTab: () => void
  closeProjectTabs: (projectDir: string) => void
  closeFileTab: (fileIdOrPath: string) => void
  clearAllTabs: () => void
  hasModifiedTabs: () => boolean
  editorAction: (action: string) => void
  getEditorFiles: (projectOnly?: boolean) => Record<string, string>
  sweepProjectDiagnostics: () => Promise<Array<{ file: string; problems: EditorDiagnosticsProblem[] }>>
  openFile: (tab: EditorTab, targetLine?: number) => void
  upsertFile: (tab: EditorTab) => void
  refreshDiskTabs: (updates: Map<EditorTab, EditorTab | null>) => void
  clearDiffHighlight: (filePath: string) => void
  insertDeclaration: () => void
  insertLocalVariable: () => void
  insertConstant: () => void
  navigateToLine: (line: number, expectedTabId?: string) => void
  getHintSources: () => Array<{ filePath: string; text: string }>
  navigateToSubprogram: (subName: string, fallbackLine?: number, targetFilePath?: string) => void
  getVisibleLineForSourceLine: (line: number) => number
  updateFormProperty: (targetKind: 'form' | 'control', controlId: string | null, propName: string, value: ControlPropertyValue) => void
  navigateToEventSub: (sel: SelectionTarget, eventName: string, eventArgs: Array<{ name: string; description: string; dataType: string; isByRef: boolean }>, eventReturnType?: string) => void
}

// 编辑器的保存、撤销和 Git 工作区保护共用同一个文档基线。
function isTabModified(tab: EditorTab): boolean {
  return documentText(tab) !== tab.savedValue
}

function getTabSaveContent(tab: EditorTab): string {
  if (isEycSourceLanguage(tab.language)) return eycToYiFormat(tab.value)
  return documentText(tab)
}

function markSaved(tab: EditorTab, snapshot = tab): EditorTab {
  const savedValue = documentText(snapshot)
  // 磁盘写入期间到达的下一次编辑仍需保留修改标记。
  if (tab.value !== snapshot.value || tab.formData !== snapshot.formData || tab.formDraft !== snapshot.formDraft)
    return { ...tab, savedValue }
  return { ...tab, savedValue, aiModified: undefined, aiDiffBase: undefined }
}

function joinPathByBaseDir(baseDir: string, fileName: string): string {
  const separator = baseDir.includes('/') ? '/' : '\\'
  const normalizedBaseDir = (baseDir || '').replace(/[\\/]+$/, '')
  const normalizedFileName = (fileName || '').replace(/^[\\/]+/, '')
  return `${normalizedBaseDir}${separator}${normalizedFileName}`
}

function isFileInProjectDir(filePath: string | undefined, projectDir: string): boolean {
  if (!filePath || !projectDir) return false
  const normalize = (text: string) => text.replace(/\//g, '\\').replace(/[\\]+$/, '').toLowerCase()
  const normalizedPath = normalize(filePath)
  const normalizedDir = normalize(projectDir)
  return normalizedPath === normalizedDir || normalizedPath.startsWith(`${normalizedDir}\\`)
}

function extractAssemblyLabel(content: string): string | null {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n')
  for (const line of lines) {
    const match = /^\s*\.程序集\s+([^,\s，]+)/.exec(line)
    if (!match) continue
    const name = (match[1] || '').trim()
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

function getFileNameFromPath(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath
}

function resolveEycTabLabel(filePath: string, content: string): string {
  const assembly = extractAssemblyLabel(content)
  if (assembly) return assembly
  const fileName = filePath.split(/[\\/]/).pop() || filePath
  return stripFileExtension(fileName)
}

const MONACO_DIAGNOSTICS_OWNER = 'ycide-eyc-diagnostics'



type RoutedDeclLanguage = 'ell' | 'egv' | 'ecs' | 'edt'

const ROUTED_DECL_DEFAULTS: Record<RoutedDeclLanguage, { label: string; language: RoutedDeclLanguage }> = {
  ell: { label: 'DLL命令.ell', language: 'ell' },
  egv: { label: '全局变量.egv', language: 'egv' },
  ecs: { label: '常量.ecs', language: 'ecs' },
  edt: { label: '自定义数据类型.edt', language: 'edt' },
}

type EycEditorMode = 'table' | 'text'
type PendingSubNavigation =
  | { kind: 'create-or-open'; subName: string; params: Array<{ name: string; dataType: string; isByRef: boolean }>; returnType?: string }
  | { kind: 'navigate'; subName: string; fallbackLine?: number; createdAt?: number }

// EycTableEditor 已用 memo 隔离重渲染，空值兜底必须用稳定引用，禁止内联 || []
const EMPTY_BREAKPOINT_LINES: number[] = []
const EMPTY_DEBUG_VARIABLES: Array<{ name: string; type: string; value: string }> = []


interface EycEditorErrorBoundaryProps {
  tabId: string
  onError: (tabId: string, error: Error, info: ErrorInfo) => void
  children: ReactNode
}

interface EycEditorErrorBoundaryState {
  hasError: boolean
}

class EycEditorErrorBoundary extends Component<EycEditorErrorBoundaryProps, EycEditorErrorBoundaryState> {
  state: EycEditorErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): EycEditorErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError(this.props.tabId, error, info)
  }

  componentDidUpdate(prevProps: EycEditorErrorBoundaryProps): void {
    if (prevProps.tabId !== this.props.tabId && this.state.hasError) {
      this.setState({ hasError: false })
    }
  }

  render(): ReactNode {
    if (this.state.hasError) return null
    return this.props.children
  }
}

function SourceSymbols({ tab, resolve, children }: {
  tab: EditorTab
  resolve: ReturnType<typeof useEycProjectSymbols>['forSource']
  children: ReactNode
}) {
  const symbols = useMemo(() => resolve(tab), [resolve, tab])
  return <EycLanguageServiceContext.Provider value={symbols}>{children}</EycLanguageServiceContext.Provider>
}

const ignoreSelection = (): void => {}
const THEME_PAGE_ID = 'ycide:theme'
const isToolPage = (id: string | null) => id === THEME_PAGE_ID || id === pluginPage.id || id === libraryPage.id
interface ThemePageProps {
  themeName?: string
  themeDirty?: boolean
  themeDetailRef?: React.Ref<HTMLDivElement>
  onCloseTheme?: () => Promise<boolean>
}
const libraryPage: EditorTab = { id: 'ycide:libraries', label: '支持库管理', language: 'libraries', value: '', savedValue: '' }
const pluginPage: EditorTab = { id: 'ycide:plugins', label: '插件管理', language: 'plugins', value: '', savedValue: '' }


const Editor = forwardRef<EditorHandle, ThemePageProps & { welcomePage?: React.ReactNode; loadRenameTab?: (path: string) => Promise<EditorTab | null>; renameManifest?: string; onSelectControl?: (target: SelectionTarget) => void; onSidebarTab?: (tab: 'project' | 'library' | 'property') => void; selection?: SelectionTarget; onMultiSelectChange?: (count: number) => void; openProjectFiles?: EditorTab[]; onIndex?: (index?:WorkspaceIndex)=>void; onOpenTabsChange?: (tabs: EditorTab[]) => void; onActiveTabChange?: (tabId: string | null) => void; onOpenDefinition?: (filePath: string, line: number) => void; onCommandClick?: (commandName: string, paramIndex?: number) => void; onCommandClear?: () => void; onProblemsChange?: (problems: FileProblem[]) => void; onCursorChange?: (line: number, column: number, sourceLine?: number) => void; onDocTypeChange?: (docType: string) => void; projectDir?: string; onProjectTreeRefresh?: () => void; breakpointsByFile?: Record<string, number[]>; debugLocation?: { file: string; line: number } | null; debugVariables?: Array<{ name: string; type: string; value: string }>; currentTheme?: string; themeTokenValues?: Record<string, string>; editorFontFamily?: string; editorFontSize?: number; editorLineHeight?: number; editorFreezeSubTableHeader?: boolean; editorShowMinimapPreview?: boolean; editorShowVarSummaryPanel?: boolean; tableRendererId?: string; designerCanvasMode?: 'center' | 'topleft'; targetPlatform?: string; targetArch?: string; readFileForExternalCheck?: (filePath: string) => Promise<string | null>; resolveFileEncoding?: (filePath: string) => string | undefined; onPreviewWindow?: (efwFileName: string) => void }>(function Editor({ welcomePage, loadRenameTab, renameManifest, themeName, themeDirty, themeDetailRef, onCloseTheme, onSelectControl, onSidebarTab, selection, onMultiSelectChange, openProjectFiles, onIndex, onOpenTabsChange, onActiveTabChange, onOpenDefinition, onCommandClick, onCommandClear, onProblemsChange, onCursorChange, onDocTypeChange, projectDir, onProjectTreeRefresh, breakpointsByFile = {}, debugLocation = null, debugVariables = [], currentTheme = '', themeTokenValues = {}, editorFontFamily = '"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace', editorFontSize = 14, editorLineHeight = 20, editorFreezeSubTableHeader = false, editorShowMinimapPreview = true, editorShowVarSummaryPanel = true, tableRendererId = '', designerCanvasMode = 'topleft', targetPlatform = 'windows', targetArch = 'x64', readFileForExternalCheck, resolveFileEncoding, onPreviewWindow }, ref) {
  const [tabs, setTabs] = useState<EditorTab[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  // 工具页不参与项目保存、编译和源文件索引。
  const [libraryTab, setLibraryTab] = useState<EditorTab | null>(null)
  const [pluginTab, setPluginTab] = useState<EditorTab | null>(null)
  const themeTab = useMemo<EditorTab | null>(() => themeName ? {
    id: THEME_PAGE_ID, label: '主题 · ' + themeName, language: 'theme', value: '', savedValue: '',
  } : null, [themeName])
  const pages = useMemo(() => [...tabs, ...[pluginTab, libraryTab, themeTab].filter((t): t is EditorTab => !!t)], [tabs, pluginTab, libraryTab, themeTab])
  const { floating, current, docked, dock, detach, gestures } = useTabWindows(pages, activeTabId, setActiveTabId)
  const lastFile = useRef<string | null>(null)
  useEffect(() => {
    if (current && !isToolPage(current.id)) lastFile.current = current.id
  }, [current])
  const openThemeDetail = useCallback(() => {
    setActiveTabId(THEME_PAGE_ID)
    floating.get(THEME_PAGE_ID)?.popup.focus()
  }, [floating])
  const closeToolPage = useCallback(async (pageId: string) => {
    if (pageId === THEME_PAGE_ID) {
      if (onCloseTheme && !(await onCloseTheme())) return
    } else if (pageId === libraryPage.id) {
      setLibraryTab(null)
    } else {
      setPluginTab(null)
    }
    const files = pages.filter(t => t.id !== pageId && !floating.has(t.id))
    const previous = files.find(t => t.id === lastFile.current) ?? files[0]
    setActiveTabId(id => id === pageId ? previous?.id ?? null : id)
  }, [pages, floating, onCloseTheme])
  const openLibraryDetail = useCallback((name: string) => {
    setLibraryTab({ ...libraryPage, label: '支持库 · ' + name })
    setActiveTabId(libraryPage.id)
    floating.get(libraryPage.id)?.popup.focus()
  }, [floating])
  const openPluginDetail = useCallback((name: string) => {
    setPluginTab({ ...pluginPage, label: '插件 · ' + name })
    setActiveTabId(pluginPage.id)
    floating.get(pluginPage.id)?.popup.focus()
  }, [floating])
  const viewStates = useRef(new Map<string, Map<string, unknown>>())
  const [revisions] = useState(() => new DocumentRevisions())
  const monacoEditors = useRef(new Map<string, editor.IStandaloneCodeEditor>())
  // 标签切换会卸载编辑器，保留文档模型才能在返回后撤销版本修改。
  const sourceModels = useRef(new Map<string, editor.ITextModel>())
  useEffect(() => {
    const models = sourceModels.current
    return () => {
      for (const model of models.values()) model.dispose()
      models.clear()
    }
  }, [])
  // 防抖版 tabs：项目元数据收集（全局变量/常量/数据类型/DLL命令/类）依赖它而非 tabs，
  // 避免每次按键都重跑 5 遍全文解析 + readDir + 逐个 readFile（这些声明不随普通代码行输入变化）。
  const [debouncedTabs, setDebouncedTabs] = useState<EditorTab[]>([])
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedTabs(tabs), 300)
    return () => window.clearTimeout(timer)
  }, [tabs])
  // 项目语义（全局变量、常量、DLL 命令、数据类型、类、窗口与控件、窗口组件）由 ycide.lang-eyc 语言服务索引，
  // 经 EycLanguageServiceContext 提供给表格编辑器（设计稿 §6.2 eyc/symbols），不再逐个作为 props 下传
  const { modules: referencedModules } = useModules(projectDir)
  const editorLibraries = useEditorLibraries(projectDir, targetPlatform)
  const { shared: eycLanguageService, forSource } = useEycProjectSymbols({ projectDir, tabs, debouncedTabs, targetPlatform })
  useEffect(()=>onIndex?.(eycLanguageService.workspace),[onIndex,eycLanguageService.workspace])
  const { projectGlobalVars, projectDataTypes, projectDllCommands, windowUnits } = eycLanguageService
  const mdi = useUiLayoutStore(s=>s.layout.documents==='mdi')
  const tabBarPosition = useUiLayoutStore(s=>s.layout.editorEdge)
  const changeLayout = useUiLayoutStore(s=>s.changeLayout)
  const menuLocation = useRef<SourceLocation | undefined>(undefined)
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; tabId: string | null } | null>(null)
  const [eycFallbackTabs, setEycFallbackTabs] = useState<Record<string, true>>({})
  const [eycEditorModeTabs, setEycEditorModeTabs] = useState<Record<string, EycEditorMode>>({})
  useEffect(() => {
    for (const [id, model] of sourceModels.current) {
      if (model.isAttachedToEditor()) continue
      const tab = tabs.find(candidate => candidate.id === id)
      if (tab && !isEycSourceLanguage(tab.language) && model.getValue() === tab.value) continue
      if (tab && (eycEditorModeTabs[id] === 'text' || !canEditAsTable(tab.value))
        && model.getValue() === eycToYiFormat(tab.value)) continue
      model.dispose()
      sourceModels.current.delete(id)
    }
  }, [tabs, eycEditorModeTabs])
  // 「打开方式」：标签页 → 用户选的编辑器 ID（插件网页编辑器，或窗口文件改用文本编辑器）
  const [formViews, setFormViews] = useState<Record<string,FormView>>({})
  const [removal, setRemoval] = useState<RemovalRequest>()
  const [editorChoiceTabs, setEditorChoiceTabs] = useState<Record<string, string>>({})
  // 编辑器崩溃回退（设计稿 §6.3）：标签页 → 出错的编辑器与原因；出错后改用文本编辑器打开
  const [editorFailures, setEditorFailures] = useState<Record<string, { editorId: string; editorName: string; reason: string }>>({})
  const reportEditorFailure = useCallback((tabId: string, editorId: string, editorName: string, reason: string) => {
    console.error('[Editor] 编辑器出错，回退到文本编辑器', { tabId, editorId, reason })
    void window.api?.debug?.logRendererError({ source: 'EditorFallback', message: `${editorName}: ${reason}`, extra: { tabId, editorId } })
    setEditorFailures(prev => ({ ...prev, [tabId]: { editorId, editorName, reason } }))
    setEditorChoiceTabs(prev => ({ ...prev, [tabId]: 'ycide.text' }))
  }, [])
  const retryFailedEditor = useCallback((tabId: string) => {
    const failure = editorFailures[tabId]
    setEditorFailures(prev => {
      const next = { ...prev }
      delete next[tabId]
      return next
    })
    setEditorChoiceTabs(prev => {
      const next = { ...prev }
      if (failure && failure.editorId !== 'ycide.formDesigner') next[tabId] = failure.editorId
      else delete next[tabId]
      return next
    })
  }, [editorFailures])
  const [externalChangePrompt, setExternalChangePrompt] = useState<{
    tabId: string
    filePath: string
    externalContent: string
  } | null>(null)
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  const monacoRef = useRef<Monaco | null>(null)
  const eycEditorRef = useRef<EycTableEditorHandle | null>(null)
  const pendingNavigateRef = useRef<(PendingSubNavigation & {target: string; expectedVersion?: number; expectedText?: string}) | null>(null)
  const navigationSequence = useRef(0)
  const pendingLine = useRef<{id: string; line: number; text: string; version?: number} | null>(null)
  const tabsRef = useRef<EditorTab[]>([])
  const activeTabIdRef = useRef<string | null>(null)

  // 按活动文档挑选撤销记录。表格与设计器共享多文件事务，重命名一次整体撤回。
  type GlobalUndoKind = 'content' | 'formData' | 'formSource' | 'formDraft' | 'formDelete' | 'property'
  // 普通快照条目：回退某标签页的 content(代码文本) / formData(设计器窗体)
  interface GlobalUndoSnapshotEntry { kind: GlobalUndoKind; tabId: string; before: string | FormSnapshot; after: string | FormSnapshot }
  // 改名条目：窗口/控件改名牵连磁盘文件重命名，撤销=反向改名（复用 updateFormProperty 的完整改名机制）
  interface GlobalUndoRenameEntry { kind: 'rename'; targetKind: 'form' | 'control'; controlId: string | null; formName: string; oldName: string; newName: string }
  type GlobalUndoEntry = GlobalUndoSnapshotEntry | GlobalUndoRenameEntry | RenameBatch
  const [renameRequest, setRenameRequest] = useState<RenameRequest>()
  useEffect(() => {
    setRenameRequest(undefined)
    setRemoval(undefined)
    undoStackRef.current = undoStackRef.current.filter(e=>e.kind!=='batch')
    redoStackRef.current = redoStackRef.current.filter(e=>e.kind!=='batch')
  }, [projectDir])
  const publishRename = useCallback((batch: RenameBatch, direction: 'apply'|'undo'|'redo') => {
    publishBatch(tabsRef.current,batch.changes,direction,next=>{
      const form = next.find(t=>t.id===activeTabIdRef.current)?.formData
      const selectedId = selection?.kind==='control' ? selection.control.id : undefined
      const control = form?.controls.find(c=>c.id===selectedId)
      tabsRef.current = next
      setTabs(next)
      onOpenTabsChange?.(next)
      if (form && control) onSelectControl?.({kind:'control',form,control})
    })
    undoLastRef.current = null
    undoEchoRef.current = null
    if (direction==='apply') {
      for (const change of batch.changes) {
        if (change.draft) undoStackRef.current = undoStackRef.current.filter(e=>e.kind!=='formDraft' || e.tabId!==change.before.id)
      }
      undoStackRef.current.push(batch)
      if (undoStackRef.current.length>100) undoStackRef.current.shift()
      redoStackRef.current=[]
      setRenameRequest(undefined)
    }
  },[onOpenTabsChange,onSelectControl,selection])
  const undoStackRef = useRef<GlobalUndoEntry[]>([])
  const redoStackRef = useRef<GlobalUndoEntry[]>([])
  const undoLastRef = useRef<{ tabId: string; kind: GlobalUndoKind; time: number } | null>(null)
  // 撤销/重做把旧值回灌给子编辑器时，子编辑器可能再次触发 onChange（回声），用它跳过一次以免污染栈
  const undoEchoRef = useRef<{ tabId: string; kind: GlobalUndoKind; value: string | FormSnapshot } | null>(null)
  // 撤销/重做改名时会反向调用 updateFormProperty，用它抑制那次调用再产生新的撤销记录
  const isApplyingUndoRef = useRef(false)
  // 打破声明顺序环：applyRename 需调用 updateFormProperty，但后者定义在后面，用 ref 中转
  const updateFormPropertyRef = useRef<((targetKind: 'form' | 'control', controlId: string | null, propName: string, value: ControlPropertyValue, forTabId?: string) => void) | null>(null)
  // 同理：命令式 editorAction('navBack')(供 App 全局 Ctrl+J)需要 navigateBack，但后者定义在后面
  const navigateBackRef = useRef<(() => void) | null>(null)

  const recordUndo = useCallback((tabId: string, kind: GlobalUndoKind, before: string | FormSnapshot, after: string | FormSnapshot) => {
    if (isApplyingUndoRef.current) return
    const eq = (a: string | FormSnapshot, b: string | FormSnapshot): boolean =>
      (typeof a === 'string' || typeof b === 'string') ? a === b : documentText(a) === documentText(b) && a.value === b.value && a.formDraft?.kind === b.formDraft?.kind
    const echo = undoEchoRef.current
    if (echo && echo.tabId === tabId && echo.kind === kind && eq(echo.value, after)) {
      undoEchoRef.current = null
      return
    }
    undoEchoRef.current = null
    if (eq(before, after)) return
    const now = Date.now()
    const stack = undoStackRef.current
    const last = stack[stack.length - 1]
    const lastMeta = undoLastRef.current
    // 同一标签页、同类型、且 600ms 内的连续改动（拖动控件、连续输入）合并为一条撤销
    if (last && last.kind !== 'rename' && last.kind !== 'batch' && lastMeta && last.tabId === tabId && last.kind === kind && kind !== 'formDelete' && kind !== 'property' && (kind === 'formDraft' || now - lastMeta.time < 600)) {
      last.after = after
      lastMeta.time = now
    } else {
      stack.push({ kind, tabId, before, after })
      undoLastRef.current = { tabId, kind, time: now }
      if (stack.length > 300) stack.shift()
    }
    redoStackRef.current = redoStackRef.current.filter(e => e.kind === 'batch'
      ? e.changes.every(c => c.before.id !== tabId && c.after.id !== tabId)
      : e.kind !== 'rename' && e.tabId !== tabId)
  }, [])

  // 已确认或已修复的草稿并入同一次操作，撤销直接回到上一个有效窗口。
  const finishFormDraft = useCallback((tab: EditorTab) => {
    if (!tab.formDraft || !tab.formData) return
    const stack = undoStackRef.current
    for (let i=stack.length-1; i>=0; i--) {
      const entry = stack[i]
      if (entry.kind === 'batch' || entry.kind === 'rename' || entry.tabId !== tab.id) continue
      if (entry.kind !== 'formDraft') break
      stack.splice(i,1)
    }
    undoLastRef.current = null
  }, [])

  const recordRename = useCallback((entry: Omit<GlobalUndoRenameEntry, 'kind'>) => {
    if (isApplyingUndoRef.current) return
    const stack = undoStackRef.current
    stack.push({ kind: 'rename', ...entry })
    if (stack.length > 300) stack.shift()
    undoLastRef.current = null
    redoStackRef.current = []
  }, [])

  const applyUndoEntry = useCallback((entry: GlobalUndoSnapshotEntry, target: 'before' | 'after') => {
    const value = target === 'before' ? entry.before : entry.after
    undoEchoRef.current = { tabId: entry.tabId, kind: entry.kind, value }
    setActiveTabId(entry.tabId)
    setTabs(prev => {
      const next = prev.map(t => {
        if (t.id !== entry.tabId) return t
        return entry.kind === 'content'
          ? { ...t, value: value as string, aiModified: undefined, aiDiffBase: undefined }
          : { ...t, ...value as FormSnapshot, aiModified: undefined, aiDiffBase: undefined }
      })
      onOpenTabsChange?.(next)
      return next
    })
  }, [onOpenTabsChange])

  // 改名撤销/重做：反向再改一次名（undo→改回旧名，redo→改成新名）。复用 updateFormProperty
  // 的完整改名机制（同步更新标签内容/路径 + 异步磁盘文件重命名 + .epp + 项目树），
  // 因 renameWindow 是对称的（交换新旧名即可完全反向）。isApplyingUndoRef 抑制其再记录撤销。
  const applyRename = useCallback((entry: GlobalUndoRenameEntry, direction: 'undo' | 'redo') => {
    const targetName = direction === 'undo' ? entry.oldName : entry.newName
    // 定位承载该窗体的 .efw 标签页：改窗口名时窗口名会变，按当前应有的名字找；
    // 改控件名时窗口名不变，按 formName 找。
    const expectedFormName = entry.targetKind === 'form'
      ? (direction === 'undo' ? entry.newName : entry.oldName)
      : entry.formName
    const efwTab = tabsRef.current.find(t => t.language === 'efw' && t.formData?.name === expectedFormName)
    if (!efwTab) return
    setActiveTabId(efwTab.id) // 切到该窗体标签页，让改名回退可见（改窗口名时 updateFormProperty 内部还会再切到新路径）
    isApplyingUndoRef.current = true
    try {
      updateFormPropertyRef.current?.(entry.targetKind, entry.controlId, '__name__', targetName, efwTab.id)
    } finally {
      isApplyingUndoRef.current = false
    }
  }, [])

  // 编辑归活动文档。跨文件改名仍是一条事务，任一参与文件都能发起整批撤销。
  const travelHistory = useCallback((direction: 'undo' | 'redo') => {
    const active = tabsRef.current.find(t => t.id === activeTabIdRef.current)
    if (!active) return
    const undo = direction === 'undo'
    const stack = undo ? undoStackRef.current : redoStackRef.current
    const destination = undo ? redoStackRef.current : undoStackRef.current
    for (let i = stack.length - 1; i >= 0; i--) {
      const entry = stack[i]
      if (entry.kind === 'batch') {
        if (!entry.changes.some(c => c.before.id === active.id || c.after.id === active.id)) continue
        try {
          publishRename(entry, direction)
        } catch (error) {
          window.alert((error as Error).message)
          return
        }
      } else if (entry.kind === 'rename') {
        const name = entry.targetKind === 'form' ? (undo ? entry.newName : entry.oldName) : entry.formName
        if (active.formData?.name !== name) continue
        applyRename(entry, direction)
      } else {
        if (entry.tabId !== active.id) continue
        applyUndoEntry(entry, undo ? 'before' : 'after')
      }
      stack.splice(i, 1)
      destination.push(entry)
      undoLastRef.current = null
      return
    }
  }, [applyUndoEntry, applyRename, publishRename])
  const globalUndo = useCallback(() => travelHistory('undo'), [travelHistory])
  const globalRedo = useCallback(() => travelHistory('redo'), [travelHistory])

  const monacoThemeId = currentTheme === '默认浅色' ? 'ycide-light' : 'ycide-dark'
  const monacoEditorOptions = useMemo(
    () => createMonacoEditorOptions(editorFontFamily, editorFontSize, editorLineHeight),
    [editorFontFamily, editorFontSize, editorLineHeight],
  )

  useEffect(() => {
    editorRef.current?.updateOptions(monacoEditorOptions)
  }, [monacoEditorOptions])

  const buildEventSubName = useCallback((targetName: string, eventName: string): string => {
    const normalized = targetName.replace(/^_+/, '')
    return `_${normalized}_${eventName}`
  }, [])

  const saveTabToDisk = useCallback(async (tab: EditorTab, filePathOverride?: string): Promise<void> => {
    const targetFilePath = filePathOverride || tab.filePath
    if (!targetFilePath) return
    if (tab.formDraft) throw Error(tab.label + ' 的窗口源码尚未通过检查')
    if (!filePathOverride && tab.language === 'efw' && tab.savedValue === tab.value) return
    // 用户保存的版本必须可以单独撤回，不能与紧随其后的输入合并。
    if (undoLastRef.current?.tabId === tab.id) undoLastRef.current = null
    const content = getTabSaveContent(tab)
    const encoding = resolveFileEncoding?.(targetFilePath)
    await window.api?.file?.save(targetFilePath, content, encoding)
  }, [resolveFileEncoding])

  const matchesSavedContent = (tab: EditorTab, diskContent: string): boolean => {
    if (tab.language === 'efw') return tab.savedValue === diskContent
    if (isEycSourceLanguage(tab.language)) {
      return eycToYiFormat(tab.savedValue) === diskContent || eycToInternalFormat(diskContent) === tab.savedValue
    }
    return tab.savedValue === diskContent
  }

  const syncSidebarByLanguage = useCallback((language?: string) => {
    if (!language) return
    if (language === 'efw') onSidebarTab?.('property')
    else onSidebarTab?.('project')
  }, [onSidebarTab])

  const normalizeIncomingTab = (tab: EditorTab): EditorTab => {
    if (!isEycSourceLanguage(tab.language)) return tab
    return {
      ...tab,
      value: eycToInternalFormat(tab.value),
      savedValue: eycToInternalFormat(tab.savedValue),
    }
  }

  useLayoutEffect(() => {
    const before=tabsRef.current
    revisions.sync(tabs)
    tabsRef.current = tabs
    if(before.length===tabs.length && before.every((tab,i)=>tab.id===tabs[i].id))return
    const open = new Set(tabs.map(tab => tab.id))
    for (const id of viewStates.current.keys()) if (!open.has(id)) viewStates.current.delete(id)
    // 关闭后重新打开同一文件时，不继承旧缓冲区里的普通撤销记录。
    const keep = (e: GlobalUndoEntry) => e.kind === 'batch' || e.kind === 'rename' || open.has(e.tabId)
    undoStackRef.current = undoStackRef.current.filter(keep)
    redoStackRef.current = redoStackRef.current.filter(keep)
  }, [tabs, revisions])

  useLayoutEffect(() => {
    activeTabIdRef.current = activeTabId
    editorRef.current = monacoEditors.current.get(activeTabId ?? '') ?? null
  }, [activeTabId])

  const showLine = useCallback((line: number) => {
    const editor = editorRef.current
    if (editor) {
      editor.setPosition({ lineNumber: line, column: 1 })
      editor.revealLineInCenter(line)
      editor.focus()
    } else eycEditorRef.current?.navigateToLine(line)
  }, [])

  // 在目标视图提交后定位，延迟挂载的 Monaco 在 onMount 再接收请求。
  // 使用文档版本约束异步结果，避免旧请求在快速切换时把光标移动到另一个文件。
  const deliverLine = useCallback(() => {
    const request = pendingLine.current
    if (!request) return
    const target = tabsRef.current.find(t => t.id === request.id)
    if (activeTabIdRef.current !== request.id || !target || target.value !== request.text ||
        (request.version !== undefined && request.version !== revisions.version(request.id))) {
      pendingLine.current = null
      return
    }
    if (!editorRef.current && !eycEditorRef.current) return
    pendingLine.current = null
    showLine(request.line)
  }, [revisions, showLine])

  useEffect(() => {
    deliverLine()
  }, [activeTabId, tabs, deliverLine])

  const revealDraft = useCallback((tab: EditorTab) => {
    if (!tab.formDraft) return false
    setActiveTabId(tab.id)
    floating.get(tab.id)?.popup.focus()
    monacoEditors.current.get(tab.id)?.focus()
    return true
  }, [floating])

  // 表格连续输入会延迟同步。键盘切页、保存和退出必须先接收最后一个字符。
  const finishInput = useCallback((id = activeTabIdRef.current) => {
    if (!id) return
    if (id === activeTabIdRef.current) eycEditorRef.current?.flushPendingInput()
    const popup = floating.get(id)?.popup
    if (popup?.closed) return
    const input = (popup?.document ?? document).activeElement as HTMLElement | null
    if (input?.matches('.eyc-cell-input, .eyc-inline-input, .eyc-param-input')
      && input.closest<HTMLElement>('[data-document]')?.dataset.document === id) {
      flushSync(() => input.blur())
    }
  }, [floating])

  const saveTabAs = useCallback(async (tabId: string): Promise<string | null> => {
    finishInput(tabId)
    const tab = tabsRef.current.find(t => t.id === tabId)
    if (!tab || revealDraft(tab)) return null

    const defaultFileName = tab.filePath ? getFileNameFromPath(tab.filePath) : tab.label
    const savedPath = await window.api?.file?.saveDialog?.(defaultFileName)
    if (!savedPath) return null
    const existing = tabsRef.current.find(t => t.id !== tabId && t.filePath && sourcePathKey(t.filePath) === sourcePathKey(savedPath))
    if (existing || tabsRef.current.find(t => t.id === tabId) !== tab) {
      window.alert(existing ? '目标文件已在编辑器中打开。' : '文档已更改，请重新保存。')
      return null
    }

    await saveTabToDisk(tab, savedPath)

    const nextTabId = savedPath
    setTabs(prev => {
      const nextTabs = prev.map(t => {
        if (t.id !== tabId) return t
        const nextLabel = t.language === 'eyc'
          ? resolveEycTabLabel(savedPath, t.value)
          : getFileNameFromPath(savedPath)
        const nextTab = {
          ...t,
          id: nextTabId,
          filePath: savedPath,
          label: nextLabel,
        }
        return markSaved(nextTab,tab)
      })
      onOpenTabsChange?.(nextTabs)
      return nextTabs
    })
    if (activeTabIdRef.current === tabId) {
      setActiveTabId(nextTabId)
    }

    return nextTabId
  }, [onOpenTabsChange, saveTabToDisk, revealDraft, finishInput])

  // 保存当前文件
  const saveCurrentFile = useCallback((currentId = activeTabIdRef.current) => {
    void (async () => {
      if (!currentId) return
      finishInput(currentId)
      const tab = tabsRef.current.find(t => t.id === currentId)
      if (!tab || revealDraft(tab)) return
      if (!tab.filePath) {
        await saveTabAs(currentId)
        return
      }

      await saveTabToDisk(tab)
      setTabs(prev => {
        const nextTabs = prev.map(t => t.id === currentId ? markSaved(t, tab) : t)
        onOpenTabsChange?.(nextTabs)
        return nextTabs
      })
    })().catch(error=>window.alert('保存失败，修改已保留。'+String(error)))
  }, [onOpenTabsChange, saveTabAs, saveTabToDisk, revealDraft, finishInput])

  // 先检查整个范围，再写盘。窗口草稿未通过检查时保留所有未保存状态，阻止关闭。
  const saveAllFiles = useCallback(async (directory?: string) => {
    finishInput()
    const pending = tabsRef.current.filter(t => (!directory || (t.filePath && isFileInProjectDir(t.filePath,directory))) && isTabModified(t))
    if (pending.some(revealDraft)) return false
    try {
      for (const tab of pending) {
        if (!tabsRef.current.includes(tab)) return false
        if (!tab.filePath) {
          if (!await saveTabAs(tab.id)) return false
          continue
        }
        await saveTabToDisk(tab)
        setTabs(prev=>{
          const next = prev.map(t=>t.id===tab.id ? markSaved(t,tab) : t)
          onOpenTabsChange?.(next)
          return next
        })
      }
      return pending.every(t => !t.filePath || tabsRef.current.some(live => live.id === t.id && documentText(live) === documentText(t)))
    } catch (error) {
      window.alert('保存失败，修改已保留。'+String(error))
      return false
    }
  }, [saveTabToDisk, revealDraft, onOpenTabsChange, finishInput, saveTabAs])

  const saveProjectFiles = useCallback((directory: string) =>
    directory ? saveAllFiles(directory) : Promise.resolve(false), [saveAllFiles])

  const applyExternalFileContent = useCallback(() => {
    setTabs(prev => {
      if (!externalChangePrompt) return prev
      const nextTabs = prev.map(t => {
        if (t.id !== externalChangePrompt.tabId) return t
        if (isEycSourceLanguage(t.language)) {
          const normalized = normalizeIncomingTab({
            ...t,
            value: externalChangePrompt.externalContent,
            savedValue: externalChangePrompt.externalContent,
          })
          return {
            ...t,
            aiModified: undefined,
            aiDiffBase: undefined,
            value: normalized.value,
            savedValue: normalized.savedValue,
          }
        }
        if (t.language === 'efw') {
          return createFormTab(t.filePath || t.id, externalChangePrompt.externalContent, t)
        }
        return {
          ...t,
          value: externalChangePrompt.externalContent,
          savedValue: externalChangePrompt.externalContent,
        }
      })
      onOpenTabsChange?.(nextTabs)
      return nextTabs
    })
    setExternalChangePrompt(null)
  }, [externalChangePrompt, onOpenTabsChange])

  const keepIdeContentAndOverwriteExternal = useCallback(async () => {
    const prompt = externalChangePrompt
    if (!prompt) return
    const currentTab = tabsRef.current.find(t => t.id === prompt.tabId)
    if (!currentTab?.filePath) {
      setExternalChangePrompt(null)
      return
    }
    if (revealDraft(currentTab)) {
      setExternalChangePrompt(null)
      return
    }
    await saveTabToDisk(currentTab,currentTab.filePath)
    setTabs(prev => {
      const nextTabs = prev.map(t => t.id === prompt.tabId ? markSaved(t,currentTab) : t)
      onOpenTabsChange?.(nextTabs)
      return nextTabs
    })
    setExternalChangePrompt(null)
  }, [externalChangePrompt, onOpenTabsChange, saveTabToDisk, revealDraft])

  // 统一关闭标签逻辑：有改动时先提示保存（保存/不保存/取消）
  const closeTabWithPrompt = useCallback(async (tabId: string) => {
    finishInput(tabId)
    const tab = tabsRef.current.find(t => t.id === tabId)
    if (!tab) return true

    let closingTabId = tabId

    if (isTabModified(tab)) {
      const action = await window.api?.dialog?.confirmSaveBeforeClose(tab.label)
      if (action === 'cancel' || tabsRef.current.find(t => t.id === tabId) !== tab) return false
      if (action === 'save') {
        if (revealDraft(tab)) return false
        if (tab.filePath) {
          await saveTabToDisk(tab)
          if (tabsRef.current.find(t => t.id === tabId) !== tab) return false
        } else {
          const savedTabId = await saveTabAs(tab.id)
          if (!savedTabId) return false
          closingTabId = savedTabId
        }
      }
    }

    setTabs(prev => {
      const closingTab = prev.find(t => t.id === closingTabId)
      const updatedPrev = (closingTab && isTabModified(closingTab))
        ? prev.map(t => {
          if (t.id !== closingTabId) return t
          return markSaved(t)
        })
        : prev

      const newTabs = updatedPrev.filter(t => t.id !== closingTabId)
      if (newTabs.length === 0) {
        setActiveTabId(null)
      } else if (activeTabIdRef.current === closingTabId) {
        const idx = updatedPrev.findIndex(t => t.id === closingTabId)
        const newActive = newTabs[Math.min(idx, newTabs.length - 1)]
        setActiveTabId(newActive.id)
      }
      onOpenTabsChange?.(newTabs)
      setEycFallbackTabs(prevFallback => {
        if (!prevFallback[closingTabId]) return prevFallback
        const next = { ...prevFallback }
        delete next[closingTabId]
        return next
      })
      setEycEditorModeTabs(prevModes => {
        if (!prevModes[closingTabId]) return prevModes
        const next = { ...prevModes }
        delete next[closingTabId]
        return next
      })
      return newTabs
    })
    return true
  }, [onOpenTabsChange, saveTabAs, saveTabToDisk, revealDraft, finishInput])

  // 关闭当前标签页
  const closeActiveFile = useCallback(() => {
    if (!activeTabId) return
    if (isToolPage(activeTabId)) return void closeToolPage(activeTabId)
    void closeTabWithPrompt(activeTabId)
  }, [activeTabId, closeTabWithPrompt, closeToolPage])

  // 清空全部标签（用于关闭项目）
  const clearAllTabs = useCallback(() => {
    undoStackRef.current = []
    redoStackRef.current = []
    undoLastRef.current = null
    setTabs([])
    setLibraryTab(null)
    setPluginTab(null)
    setActiveTabId(null)
    setEycFallbackTabs({})
    setEycEditorModeTabs({})
    setFormViews({})
    navigationSequence.current++
    pendingNavigateRef.current = null
    setRemoval(undefined)
    onOpenTabsChange?.([])
  }, [onOpenTabsChange])

  const closeProjectTabs = useCallback((projectDir: string) => {
    if (!projectDir) return
    setTabs(prev => {
      const filtered = prev.filter(t => !isFileInProjectDir(t.filePath, projectDir))
      onOpenTabsChange?.(filtered)
      setEycFallbackTabs(prevFallback => {
        const next: Record<string, true> = {}
        for (const [tabId, enabled] of Object.entries(prevFallback)) {
          const tab = filtered.find(item => item.id === tabId)
          if (!tab || !enabled) continue
          next[tabId] = true
        }
        return next
      })
      setEycEditorModeTabs(prevModes => {
        const next: Record<string, EycEditorMode> = {}
        for (const [tabId, mode] of Object.entries(prevModes)) {
          if (!filtered.some(item => item.id === tabId)) continue
          next[tabId] = mode
        }
        return next
      })

      if (filtered.length === 0) {
        setActiveTabId(null)
      } else if (activeTabId && !filtered.some(t => t.id === activeTabId)) {
        setActiveTabId(filtered[0].id)
      }

      return filtered
    })
  }, [activeTabId, onOpenTabsChange])

  // 磁盘级重命名：更新项目中未打开的 .eyc 文件
  // 磁盘级重命名：更新项目中未打开的 .eyc 文件（仅控件改名使用）
  const renameDiskFiles = useCallback(async (openFilePaths: Set<string>, pattern: string, replacement: string) => {
    if (!projectDir) return
    const dirFiles = await window.api?.file?.readDir(projectDir)
    if (!dirFiles) return
    const eycFiles = (dirFiles as string[]).filter(f => f.toLowerCase().endsWith('.eyc'))
    for (const fileName of eycFiles) {
      const filePath = projectSourcePath(projectDir, fileName)
      if (openFilePaths.has(filePath)) continue // 已在标签页中修改过
      const content = await window.api?.project?.readFile(filePath)
      if (!content || !content.includes(pattern)) continue
      const newContent = content.split(pattern).join(replacement)
      await window.api?.file?.save(filePath, newContent)
    }
  }, [projectDir])

  // 窗口重命名：更新 .eyc 内容中所有引用模式。
  // 命名约定（与编译器/双击窗体生成一致）：**程序集名**用剥前导下划线的核心名（_启动窗口 →
  // 窗口程序集_启动窗口，前导下划线兼作分隔符，直接拼原名会得到双下划线匹配不上）；
  // **窗口事件名**用原始名（_启动窗口 的事件是「__启动窗口_创建完毕」，双下划线合法）；
  // 跨窗口成员引用（旧名.）用原始名。与 App 粘贴窗口、主进程 renameWindow 的规则一致。
  const applyWindowRenameToContent = (content: string, oldName: string, newName: string, forceAssemblyName = false): string => {
    const oldCore = oldName.replace(/^_+/, '')
    const newCore = newName.replace(/^_+/, '')
    let result = content
    // 程序集名：窗口程序集_旧核心名 → 窗口程序集_新核心名
    result = result.split('窗口程序集_' + oldCore).join('窗口程序集_' + newCore)
    // 兼容旧规则：若程序集名仍是“旧窗口名”，迁移为“窗口程序集_新窗口名”
    if (forceAssemblyName) {
      const escapedOldName = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const escapedOldCore = oldCore.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const assemblyLineRe = new RegExp(
        '^(\\s*\\.程序集\\s+)(窗口程序集_' + escapedOldCore + '|' + escapedOldName + ')(?=\\s|,|$)',
        'm'
      )
      result = result.replace(assemblyLineRe, '$1窗口程序集_' + newCore)
    }
    // 事件引用：_原始旧名_ → _原始新名_（_启动窗口 → __启动窗口_创建完毕 的双下划线由此而来）
    result = result.split('_' + oldName + '_').join('_' + newName + '_')
    // 跨窗口引用：旧名.控件名.属性 或 旧名._事件
    result = result.split(oldName + '.').join(newName + '.')
    return result
  }

  // 类名重命名：按标识符边界替换项目源码中的类名引用
  const applyClassRenameToContent = useCallback((content: string, oldName: string, newName: string): string => {
    if (!content.includes(oldName)) return content
    const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(
      '(?<=[^\\u4e00-\\u9fa5\\u3400-\\u4dbf\\uac00-\\ud7a3\\u3040-\\u30ffA-Za-z0-9_.]|^)' + escaped + '(?=[^\\u4e00-\\u9fa5\\u3400-\\u4dbf\\uac00-\\ud7a3\\u3040-\\u30ffA-Za-z0-9_.]|$)',
      'g'
    )
    return content.replace(regex, newName)
  }, [])

  // 类模块名重命名：同步更新标签、文件名、项目引用
  const handleClassModuleNameRename = useCallback((oldName: string, newName: string) => {
    setTabs(prev => {
      if (!projectDir) return prev
      const current = prev.find(t => t.id === activeTabId)
      if (!current?.filePath || !/\.ecc$/i.test(current.filePath)) return prev
      const oldFilePath = current.filePath
      const oldFileName = oldFilePath.split(/[\\/]/).pop() || ''
      const expectedOldFileName = oldName + '.ecc'
      if (oldFileName.toLowerCase() !== expectedOldFileName.toLowerCase()) return prev
      const newFileName = newName + '.ecc'
      if (!newName || newFileName.toLowerCase() === oldFileName.toLowerCase()) return prev
      const dir = oldFilePath.replace(/[\\/][^\\/]+$/, '')
      const newFilePath = (dir ? dir + '\\' : '') + newFileName

      const sourceLangSet = new Set(['eyc', 'egv', 'ecs', 'edt', 'ell', 'erc'])
      const openSourcePaths: string[] = []

      const updatedTabs = prev.map(t => {
        let next = t
        const isSource = sourceLangSet.has(t.language)
        if (isSource && t.filePath) openSourcePaths.push(t.filePath)
        if (isSource && t.value.includes(oldName)) {
          const replaced = applyClassRenameToContent(t.value, oldName, newName)
          if (replaced !== t.value) next = { ...next, value: replaced }
        }
        if (t.filePath && t.filePath.toLowerCase() === oldFilePath.toLowerCase()) {
          next = { ...next, id: newFilePath, label: newFileName, filePath: newFilePath }
        }
        return next
      })

      setTimeout(() => {
        setActiveTabId(newFilePath)
        onOpenTabsChange?.(updatedTabs)
      }, 0)

      const prevTabs = prev
      const openPathsForIpc = openSourcePaths.map(p => p.toLowerCase() === oldFilePath.toLowerCase() ? newFilePath : p)
      ;(async () => {
        try {
          const result = await window.api?.project?.renameClassModule(projectDir, oldFileName, newFileName, oldName, newName, openPathsForIpc)
          if (!result || !result.success) {
            setTabs(prevTabs)
            setActiveTabId(oldFilePath)
            onOpenTabsChange?.(prevTabs)
            if (result?.reason === 'exists') {
              window.alert('类模块重命名失败：目标文件“' + newFileName + '”已存在，请使用其他类名。')
            } else {
              const msg = result && 'message' in result ? result.message : '未知错误'
              window.alert('类模块重命名失败，已回滚：' + msg)
            }
            return
          }
          onProjectTreeRefresh?.()
        } catch (error) {
          setTabs(prevTabs)
          setActiveTabId(oldFilePath)
          onOpenTabsChange?.(prevTabs)
          const msg = error instanceof Error ? error.message : String(error)
          window.alert('类模块重命名失败，已回滚：' + msg)
        }
      })()

      return updatedTabs
    })
  }, [activeTabId, applyClassRenameToContent, onOpenTabsChange, onProjectTreeRefresh, projectDir])

  // 属性面板修改属性值 → 更新 formData 和 selection
  const updateFormProperty = useCallback((targetKind: 'form' | 'control', controlId: string | null, propName: string, value: ControlPropertyValue, forTabId?: string) => {
    const activeId = forTabId ?? activeTabId
    if (tabsRef.current.find(t=>t.id===activeId)?.formDraft) return
    if (propName === '__name__' && targetKind === 'control' && controlId && !isApplyingUndoRef.current && projectDir && loadRenameTab) {
      const tab = tabsRef.current.find(t=>t.id===activeId)
      const control = tab?.formData?.controls.find(c=>c.id===controlId)
      if (tab?.filePath && control && control.name!==String(value)) {
        setRenameRequest({path:tab.filePath,name:control.name,controlId,initial:String(value)})
      }
      return
    }
    // 改名（__name__）记入全局撤销栈：撤销=反向改名（见 applyRename）。放在 setTabs 外，
    // 从 tabsRef 取当前旧名，避免在 reducer 里读状态。
    if (propName === '__name__' && !isApplyingUndoRef.current && activeId) {
      const curForm = tabsRef.current.find(t => t.id === activeId)?.formData
      if (curForm) {
        const oldNm = targetKind === 'form' ? curForm.name : (curForm.controls.find(c => c.id === controlId)?.name ?? '')
        const newNm = String(value)
        if (oldNm && oldNm !== newNm) {
          recordRename({ targetKind, controlId, formName: curForm.name, oldName: oldNm, newName: newNm })
        }
      }
    }
    setTabs(prev => {
      const tab = prev.find(t => t.id === activeId)
      if (!tab || !tab.formData || tab.formDraft) return prev
      const form = tab.formData

      let newForm: DesignForm
      let updatedTabs = prev

      if (targetKind === 'form') {
        if (Array.isArray(value)) return prev
        if (propName === '__name__') {
          const oldName = form.name
          const newName = String(value)
          const newSourceFile = newName + '.eyc'
          newForm = { ...form, name: newName, sourceFile: newSourceFile }

          // 计算新旧文件路径
          const oldEfwPath = tab.filePath
          const efwDir = oldEfwPath ? oldEfwPath.replace(/[/\\][^/\\]+$/, '') : projectDir
          const newEfwPath = efwDir ? joinPathByBaseDir(efwDir, newName + '.efw') : undefined
          const oldEycPath = efwDir
            ? joinPathByBaseDir(efwDir, form.sourceFile || oldName + '.eyc')
            : undefined
          const newEycPath = efwDir ? joinPathByBaseDir(efwDir, newName + '.eyc') : undefined

          // 更新所有 .eyc 标签页中的内容引用
          const openEycPaths: string[] = []
          updatedTabs = prev.map(t => {
            if (t.language === 'eyc') {
              if (t.filePath) openEycPaths.push(t.filePath)
              if (t.value.includes(oldName)) {
                const newValue = applyWindowRenameToContent(t.value, oldName, newName, !!oldEycPath && !!t.filePath && t.filePath === oldEycPath)
                // 若是当前窗口关联的 .eyc 标签页，同时更新路径
                if (oldEycPath && t.filePath === oldEycPath && newEycPath) {
                  return { ...t, id: newEycPath, label: resolveEycTabLabel(newEycPath, newValue), filePath: newEycPath, value: newValue }
                }
                return { ...t, value: newValue }
              }
              // 即使内容未命中旧名，也要确保当前窗口关联 .eyc 的程序集名规则迁移并更新路径
              if (oldEycPath && t.filePath === oldEycPath && newEycPath) {
                const normalizedValue = applyWindowRenameToContent(t.value, oldName, newName, true)
                return { ...t, id: newEycPath, label: resolveEycTabLabel(newEycPath, normalizedValue), filePath: newEycPath, value: normalizedValue }
              }
            }
            return t
          })

          // 更新当前 .efw 标签页的路径和标签
          if (newEfwPath) {
            updatedTabs = updatedTabs.map(t =>
              t.id === activeId
                ? { ...applyDesign(t,newForm), id: newEfwPath, label: newName + '.efw', filePath: newEfwPath }
                : t
            )
            // 更新 activeTabId（异步，在 setTabs 后执行）
            setTimeout(() => setActiveTabId(newEfwPath), 0)
          }

          // 异步：磁盘文件重命名 + 更新未打开的 .eyc + 更新 .epp + 刷新项目树
          if (projectDir) {
            // 通知标签变化以保存新路径
            setTimeout(() => onOpenTabsChange?.(updatedTabs), 0)
            ;(async () => {
              await window.api?.project?.renameWindow(projectDir, oldName, newName, openEycPaths)
              onProjectTreeRefresh?.()
            })()
          }
        } else {
          const fieldMap: Record<string, string> = { '宽度': 'width', '高度': 'height', '标题': 'title' }
          const field = fieldMap[propName]
          if (field) {
            newForm = { ...form, [field]: value }
          } else {
            // 其他属性（如逻辑型、枚举型等）存入 properties
            newForm = { ...form, properties: { ...form.properties, [propName]: value } }
          }
        }
        onSelectControl?.({ kind: 'form', form: newForm })
      } else {
        const fieldMap: Record<string, string> = {
          '左边': 'left',
          '顶边': 'top',
          '宽度': 'width',
          '高度': 'height',
          '标题': 'text',
          '内容': 'text',
          '文本': 'text',
        }
        const boolMap: Record<string, { field: string; invert?: boolean }> = {
          '可视': { field: 'visible' },
          '禁止': { field: 'enabled', invert: true },
        }
        const field = fieldMap[propName]
        const boolDef = boolMap[propName]
        newForm = {
          ...form,
          controls: form.controls.map(c => {
            if (c.id !== controlId) return c
            if (propName === '列' && Array.isArray(value)) {
              const properties: DesignControl['properties'] = { ...c.properties, 列: value }
              delete properties.报表列
              return { ...c, properties }
            }
            if (propName === '__name__') {
              return { ...c, name: String(value) }
            }
            if (field) {
              return { ...c, [field]: value }
            }
            if (boolDef) {
              return { ...c, [boolDef.field]: boolDef.invert ? !value : value }
            }
            // 「字体」内的文本颜色 ↔ 独立「文本颜色」属性双向同步（二者代表同一文本色；运行时多数控件用独立
            // 「文本颜色」上色而字体对话框只显示 font.color——不同步则所见≠所得）。仅同时具备两者的控件类型生效。
            if (FONT_TEXTCOLOR_SYNC_TYPES.has(c.type) && (propName === '字体' || propName === '文本颜色')) {
              const next = { ...c.properties, [propName]: value }
              if (propName === '字体') {
                const newFont = parseFontSpec(typeof value === 'string' ? value : '')
                // 清除整个字体（值为空/不可解析）不改文本颜色（清字体≠清颜色，避免抹掉用户独立设的文本色）。
                if (newFont) {
                  // 仅当 font.color 相对旧值真的变了才镜像（改字族/字号/粗体不应重置文本颜色）。
                  const oldFc = parseFontSpec(typeof c.properties['字体'] === 'string' ? (c.properties['字体'] as string) : '')?.color
                  if (newFont.color !== oldFc) next['文本颜色'] = typeof newFont.color === 'number' ? newFont.color : 0  // undefined=默认→0(黑)
                }
              } else {
                // 独立文本颜色变了 → 写回已有字体的 font.color（0=默认→undefined，非 0=显式色）。
                // 无字体的控件不凭空建字体（避免把系统默认字体锁成宋体9改变外观）——此时独立文本颜色即权威，codegen 也读它。
                const curFont = parseFontSpec(typeof c.properties['字体'] === 'string' ? (c.properties['字体'] as string) : '')
                if (curFont) {
                  const tc = Number(value)
                  next['字体'] = stringifyFontSpec({ ...curFont, color: tc === 0 ? undefined : tc })
                }
              }
              return { ...c, properties: next }
            }
            return { ...c, properties: { ...c.properties, [propName]: value } }
          })
        }
        const updatedCtrl = newForm.controls.find(c => c.id === controlId)
        if (updatedCtrl) onSelectControl?.({ kind: 'control', control: updatedCtrl, form: newForm })
      }

      // 对窗口改名的情况，formData 已在上面处理过，不再覆盖
      if (targetKind === 'form' && propName === '__name__') {
        return updatedTabs
      }
      // 记入全局撤销栈：属性面板的普通属性改动一并可撤销；改名（__name__）已在函数开头
      // 用 recordRename 记为「反向改名」型撤销，这里不再重复记录。
      const changed = applyDesign(tab,newForm)
      if (changed === tab) return prev
      if (activeId && propName !== '__name__') {
        recordUndo(activeId, 'property', formSnapshot(tab), formSnapshot(changed))
      }
      const next = updatedTabs.map(t => t.id === activeId ? changed : t)
      onOpenTabsChange?.(next)
      return next
    })
  }, [activeTabId, onSelectControl, loadRenameTab, projectDir, onProjectTreeRefresh, onOpenTabsChange, recordUndo, recordRename])
  // 把最新的 updateFormProperty 暴露给 applyRename（打破声明顺序环，见上方 updateFormPropertyRef）
  updateFormPropertyRef.current = updateFormProperty

  // 设计器、菜单和属性面板共用同一个源码入口。读取期间若设计器被关闭或修改，
  // 或已激活其他文件，就放弃旧请求。读取完成后再核对是否已有相同路径的缓冲区。
  const openCompanion = useCallback(async (owner: EditorTab,
    request?: Extract<PendingSubNavigation, {kind:'create-or-open'}>, showProject = true) => {
    if (owner.language !== 'efw' || !owner.filePath) return
    const sequence = ++navigationSequence.current
    const filePath = owner.formData?.sourceFile
      ? joinPathByBaseDir(owner.filePath.replace(/[/\\][^/\\]+$/, ''), owner.formData.sourceFile)
      : owner.filePath.replace(/\.efw$/i, '.eyc')
    const key = sourcePathKey(filePath)
    const find = () => tabsRef.current.find(t => t.filePath && sourcePathKey(t.filePath) === key)
    let target = find()
    if (!target) {
      const start = activeTabIdRef.current
      const version = revisions.version(owner.id)
      const content = await window.api?.project?.readFile(filePath)
      if (navigationSequence.current !== sequence || !version || revisions.version(owner.id) !== version ||
        activeTabIdRef.current !== start || content == null) return
      target = find()
      if (!target) {
        const value = eycToInternalFormat(content)
        target = {id:filePath, filePath, value, savedValue:value, label:resolveEycTabLabel(filePath, content), language:'eyc'}
        const next = [...tabsRef.current, target]
        tabsRef.current = next
        setTabs(next)
        onOpenTabsChange?.(next)
      }
    }
    if (showProject) onSidebarTab?.('project')
    pendingNavigateRef.current = request
      ? { ...request, target: key, expectedVersion: revisions.version(target.id), expectedText: target.value }
      : null
    const popup = floating.get(target.id)?.popup
    if (popup && !popup.closed) popup.focus()
    else if (floating.has(owner.id)) window.focus()
    setActiveTabId(target.id)
    if (request && target.id === activeTabIdRef.current) {
      pendingNavigateRef.current = null
      eycEditorRef.current?.navigateOrCreateSub(request.subName, request.params, request.returnType)
    }
  }, [floating, revisions, onOpenTabsChange, onSidebarTab])

  const navigateToEventSub = useCallback(async (
    sel: SelectionTarget,
    eventName: string,
    eventArgs: Array<{ name: string; description: string; dataType: string; isByRef: boolean }>,
    eventReturnType?: string
  ) => {
    if (!sel) return
    const owner = tabsRef.current.find(t => t.formData === sel.form)
      ?? tabsRef.current.find(t => t.id === activeTabIdRef.current && t.formData?.name === sel.form.name)
    if (!owner) return
    const subName = sel.kind === 'form' ? `_${sel.form.name}_${eventName}` : buildEventSubName(sel.control.name,eventName)
    const params = eventArgs.map(arg => ({
      name:arg.name || 'param', dataType:arg.dataType || '整数型', isByRef:arg.isByRef ?? false
    }))
    await openCompanion(owner, {kind:'create-or-open', subName, params, returnType:eventReturnType}, false)
  }, [openCompanion, buildEventSubName])

  // 暴露给父组件的方法
  useImperativeHandle(ref, () => ({
    getHintSources: () => {
      const sources = new Map([...eycLanguageServiceRef.current.workspace.documents].map(([key, entry]) => [key, entry.doc]))
      for (const tab of tabs) {
        if (!tab.filePath || !/\.(eyc|ecc)$/i.test(tab.filePath)) continue
        const key = sourcePathKey(tab.filePath)
        if (sources.get(key)?.text !== tab.value) sources.set(key, {filePath:tab.filePath, text:tab.value})
      }
      return [...sources.values()]
    },
    rememberNavigation: ()=>pushNavLocation(eycEditorRef.current?.captureLocation()),
    pasteHistory: text=>{
      const tab=tabsRef.current.find(t=>t.id===activeTabIdRef.current)
      if (!tab || !isEycSourceLanguage(tab.language)) return false
      if (eycEditorRef.current) return eycEditorRef.current.pasteHistory(text)
      const ed=editorRef.current
      const range=ed?.getSelection()
      if (!ed || !range || ed.getRawOptions().readOnly) return false
      ed.pushUndoStop()
      const ok=ed.executeEdits('clipHistory',[{range,text,forceMoveMarkers:true}])
      ed.pushUndoStop()
      ed.focus()
      return ok
    },
    insertLibraryCode: text=>eycEditorRef.current?.insertLibraryCode(text) ?? false,
    openLibraryDetail,
    openPluginDetail,
    openThemeDetail,
    save: () => saveCurrentFile(),
    saveAs: () => {
      const currentId = activeTabIdRef.current
      if (!currentId) return
      void saveTabAs(currentId)
    },
    saveAgentFile: async path => {
      const tab=tabsRef.current.find(t=>t.filePath && sourcePathKey(t.filePath)===sourcePathKey(path))
      if(!tab || !projectDir || !isFileInProjectDir(path,projectDir))throw new Error('只能保存已打开的当前项目文件。')
      const disk = await window.api.project.readFile(path)
      if(typeof disk!=='string'||!matchesSavedContent(tab,disk))throw new Error('文件已被外部修改，请在 IDE 中处理冲突。')
      if(!tabsRef.current.includes(tab))throw new Error('编辑器内容已变化，请重新读取。')
      if(tab.formDraft)throw new Error('窗口源码尚未通过检查。')
      if(!isTabModified(tab))return false
      await saveTabToDisk(tab)
      setTabs(prev=>{
        const next=prev.map(t=>t.id===tab.id?markSaved(t,tab):t)
        onOpenTabsChange?.(next)
        return next
      })
      return true
    },
    saveAll: saveAllFiles,
    saveProject: saveProjectFiles,
    closeActiveTab: closeActiveFile,
    closeProjectTabs,
    closeFileTab: (fileIdOrPath: string) => {
      const normalize = (text: string): string => (text || '').replace(/\//g, '\\').toLowerCase()
      const target = normalize(fileIdOrPath)
      if (!target) return
      setTabs(prev => {
        const filtered = prev.filter(t => normalize(t.id) !== target && normalize(t.filePath || '') !== target)
        if (filtered.length === prev.length) return prev
        onOpenTabsChange?.(filtered)
        if (filtered.length === 0) {
          setActiveTabId(null)
        } else if (activeTabId && !filtered.some(t => t.id === activeTabId)) {
          setActiveTabId(filtered[0].id)
        }
        return filtered
      })
    },
    clearAllTabs,
    hasModifiedTabs: () => {
      finishInput()
      return tabsRef.current.some(isTabModified)
    },
    editorAction: (action: string) => {
      if (action === 'navBack') { navigateBackRef.current?.(); return } // 「跳回先前位置」(Ctrl+J)，全局可用
      const active = tabs.find(t => t.id === activeTabId)
      const activeIsEycSource = !!active && isEycSourceLanguage(active.language)
      const activeIsTableMode = !!active && activeIsEycSource
        && (eycEditorModeTabs[active.id] || 'table') === 'table'
        && canEditAsTable(active.value)
        && !eycFallbackTabs[active.id]

      // 撤销/重做：表格代码编辑器与可视化设计器统一走全局栈（Monaco 文本模式仍用自身 undo）
      if (action === 'undo' || action === 'redo') {
        const activeIsDesigner = active?.language === 'efw'
        if (activeIsTableMode || activeIsDesigner) {
          if (action === 'undo') globalUndo()
          else globalRedo()
          return
        }
      }

      if (activeIsTableMode) {
        eycEditorRef.current?.editorAction(action)
        return
      }

      if (action === 'paste' && (activeIsEycSource || (active?.language === 'efw' && !editorRef.current?.hasTextFocus() && !active.formDraft))) {
        void handleCommandPaste()
        return
      }

      const ed = editorRef.current
      if (!ed) return
      switch (action) {
        case 'undo': ed.trigger('menu', 'undo', null); break
        case 'redo': ed.trigger('menu', 'redo', null); break
        case 'cut': ed.trigger('menu', 'editor.action.clipboardCutAction', null); break
        case 'copy': ed.trigger('menu', 'editor.action.clipboardCopyAction', null); break
        case 'paste': ed.trigger('menu', 'editor.action.clipboardPasteAction', null); break
        case 'delete': ed.trigger('menu', 'deleteRight', null); break
        case 'selectAll': ed.trigger('menu', 'editor.action.selectAll', null); break
        case 'find': ed.trigger('menu', 'actions.find', null); break
        case 'replace': ed.trigger('menu', 'editor.action.startFindReplaceAction', null); break
      }
    },
    getEditorFiles: (projectOnly = false) => {
      const files: Record<string, string> = {}
      for (const t of tabs) {
        if (projectOnly && projectDir && !isFileInProjectDir(t.filePath, projectDir)) continue
        const fileName = projectOnly && projectDir && t.filePath
          ? t.filePath.slice(projectDir.replace(/[\\/]+$/, '').length + 1).replace(/\\/g, '/')
          : t.filePath?.replace(/^.*[\\/]/, '') || t.label
        if (t.language === 'efw') {
          files[fileName] = documentText(t)
        } else if (t.language === 'eyc' || t.language === 'egv' || t.language === 'ecs' || t.language === 'edt' || t.language === 'ell' || t.language === 'erc') {
          files[fileName] = eycToYiFormat(t.value)
        } else {
          files[fileName] = t.value
        }
      }
      return files
    },
    sweepProjectDiagnostics: async () => {
      // 编译前全项目诊断扫描：项目全部源文件（含未打开的）跑问题面板同款诊断。
      // 打开的文件用标签页最新内容（含未保存修改），未打开的读盘；关联窗口控件
      // 同样按「打开的 efw 用最新 formData、未打开的读盘解析」取得。
      if (!projectDir) return []
      try {
        const dirFiles = (await window.api?.file?.readDir(projectDir)) as string[] | undefined
        const eppFile = dirFiles?.find(f => f.toLowerCase().endsWith('.epp'))
        if (!eppFile) return []
        const eppInfo = await window.api?.project?.parseEpp(joinPathByBaseDir(projectDir, eppFile)) as
          { files?: Array<{ type: string; fileName: string }> } | null
        if (!eppInfo?.files?.length) return []

        const rawCmds = await window.api.library.getAllCommands(targetPlatform).catch(() => [])
        const { independentItems } = buildCompletionCatalog([...(rawCmds || []), ...moduleCommands(referencedModules)])

        const openTabs = new Map(tabs.filter(tab => tab.filePath).map(tab => [sourcePathKey(tab.filePath!), tab]))
        const readDiskText = async (fileName: string): Promise<string> =>
          (await window.api?.project?.readFile(joinPathByBaseDir(projectDir, fileName))) || ''

        const forms: Array<{ sourceFile: string; controls: SweepWindowControl[] }> = []
        for (const f of eppInfo.files) {
          if (f.type !== 'EFW') continue
          const tab = openTabs.get(sourcePathKey(projectSourcePath(projectDir, f.fileName)))
          let fd = tab?.formData || null
          if (!fd) {
            try { fd = JSON.parse(await readDiskText(f.fileName)) as typeof fd } catch { fd = null }
          }
          if (!fd?.name) continue
          forms.push({
            sourceFile: (fd.sourceFile || `${fd.name}.eyc`).toLowerCase(),
            controls: [
              { name: fd.name, type: '窗口' },
              ...(fd.controls || []).map(c => ({ name: c.name, type: c.type, libraryId: c.libraryId, typeId: c.typeId, properties: c.properties })),
              // 窗口菜单项也是源码里可引用的对象名（「弹出菜单 (菜单, , )」），一并作为已知窗口对象。
              ...windowMenuNames(fd.menu).map(name => ({ name, type: '菜单' })),
            ],
          })
        }

        const globalNames = projectGlobalVars.map(v => v.name)
        const dllItems = projectDllCommands.map(c => ({
          name: c.name,
          returnType: c.returnType,
          params: (c.params || []).map(p => ({ name: p.name, type: p.type, optional: p.optional, isArray: p.isArray })),
        }))

        const sources = await Promise.all(eppInfo.files
          .filter(f => ['EYC', 'ECC', 'EGV', 'ECS', 'EDT', 'ELL'].includes(f.type))
          .map(async f => {
            const filePath = projectSourcePath(projectDir, f.fileName)
            const text = openTabs.get(sourcePathKey(filePath))?.value ?? eycToInternalFormat(await readDiskText(f.fileName))
            return { fileName: f.fileName, filePath, text }
          }))
        const { subprograms } = collectProjectCallables(sources.filter(source => /\.(eyc|ecc)$/i.test(source.filePath)))
        const out: Array<{ file: string; problems: EditorDiagnosticsProblem[] }> = []
        for (const f of sources) {
          const { text } = f
          if (!text) continue
          const form = forms.find(fm => fm.sourceFile === f.fileName.toLowerCase())
          // 多窗口：其它窗口的窗名/控件名也是合法标识符（载入 (选题窗口, …)、跨窗控件访问），
          // 并入已知集；本窗控件在前（重名时类型判定以本窗为准）。
          const ownControls = form?.controls || []
          const seenCtrlNames = new Set(ownControls.map(c => c.name))
          const crossControls = forms
            .filter(fm => fm !== form)
            .flatMap(fm => fm.controls)
            .filter(c => c.name && !seenCtrlNames.has(c.name) && (seenCtrlNames.add(c.name), true))
          const problems = sweepFileDiagnostics({
            text,
            catalogCommands: independentItems,
            dllCommands: dllItems,
            projectGlobalVarNames: globalNames,
            targetArch,
            projectGlobalVars,
            projectDataTypes,
            projectSubprogramNames: subprograms.filter(sub => sub.filePath !== f.filePath).map(sub => sub.name),
            windowControls: [...ownControls, ...crossControls],
            windowUnits,
          }).filter(p => p.severity === 'error')
          if (problems.length) out.push({ file: f.fileName, problems })
        }
        return out
      } catch {
        return []
      }
    },
    openFile: (tab: EditorTab, targetLine?: number) => {
      const match = (t: EditorTab) => t.id === tab.id || !!(t.filePath && tab.filePath && sourcePathKey(t.filePath) === sourcePathKey(tab.filePath))
      const incoming = tabsRef.current.find(match) ?? normalizeIncomingTab(tab)
      const popup = floating.get(incoming.id)?.popup
      if (popup && !popup.closed) popup.focus()
      else if (targetLine) window.focus()
      pendingLine.current = targetLine && targetLine > 0 && !incoming.formData
        ? {id: incoming.id, line: targetLine, text: incoming.value, version: revisions.version(incoming.id)}
        : null
      if (incoming.id === activeTabIdRef.current) deliverLine()
      setTabs(prev => {
        const existing = prev.find(match)
        if (existing) {
          setActiveTabId(existing.id)
          return prev
        }
        const merged = [...prev, incoming]
        onOpenTabsChange?.(merged)
        setActiveTabId(incoming.id)
        return merged
      })
      syncSidebarByLanguage(incoming.language)
    },
    refreshDiskTabs: updates => {
      // The tab object is the read snapshot. Never replace an edit that
      // arrived while a checkout or the subsequent disk reads were running.
      const replaced = new Set<string>()
      const next = tabsRef.current.flatMap(tab => {
        const fresh = updates.get(tab)
        if (fresh === undefined || isTabModified(tab)) return [tab]
        const normalized = fresh?.language === 'efw' && fresh.formDraft && tab.formData
          ? createFormTab(fresh.filePath || tab.id,documentText(fresh),tab)
          : fresh && normalizeIncomingTab(fresh)
        if (normalized && tab.savedValue === normalized.savedValue &&
            documentText(tab) === documentText(normalized) && tab.label === normalized.label) return [tab]
        replaced.add(tab.id)
        return normalized ? [{ ...normalized, id: tab.id }] : []
      })
      if (!replaced.size) return
      // A batch must remain atomic. Keep undo history for unrelated files.
      const previousForms = tabsRef.current.filter(t => replaced.has(t.id) && t.formData).map(t => t.formData!.name)
      const keep = (entry: GlobalUndoEntry) => {
        if (entry.kind === 'batch') return entry.changes.every(c => !replaced.has(c.before.id) && !replaced.has(c.after.id))
        if (entry.kind === 'rename') return !previousForms.some(name => name === entry.formName ||
          (entry.targetKind === 'form' && (name === entry.newName || name === entry.oldName)))
        return !replaced.has(entry.tabId)
      }
      undoStackRef.current = undoStackRef.current.filter(keep)
      redoStackRef.current = redoStackRef.current.filter(keep)
      undoLastRef.current = undoEchoRef.current = null
      setExternalChangePrompt(prev => prev && replaced.has(prev.tabId) ? null : prev)
      tabsRef.current = next
      setTabs(next)
      onOpenTabsChange?.(next)
      if (activeTabId && replaced.has(activeTabId)) {
        const active = next.find(t => t.id === activeTabId)
        if (!active) setActiveTabId(next[0]?.id ?? null)
        onSelectControl?.(active?.formData ? { kind:'form', form:active.formData } : null)
      }
    },
    upsertFile: (tab: EditorTab) => {
      const key = sourcePathKey(tab.filePath || tab.id)
      const open = tabsRef.current.find(t => sourcePathKey(t.filePath || t.id) === key)
      const incoming = normalizeIncomingTab(open ? {...tab, id:open.id, filePath:open.filePath} : tab)
      floating.get(incoming.id)?.popup.focus()
      if (incoming.aiModified) {
        // 一个 AI 操作单独撤销，路径写法不同时仍归已有缓冲区所有。
        undoLastRef.current = null
        if (incoming.formData) {
          const previous = open ?? createFormTab(incoming.id, incoming.savedValue)
          recordUndo(incoming.id, 'formData', formSnapshot(previous), formSnapshot(incoming))
        } else {
          recordUndo(incoming.id, 'content', open?.value ?? incoming.savedValue, incoming.value)
        }
        undoLastRef.current = null
      }
      setTabs(prev => {
        const idx = prev.findIndex(t => t.id === incoming.id)
        const before = prev[idx]
        // 从最新的标签状态取基线，避免连续工具调用或切换窗口时使用过期的行号。
        const aiDiffBase = incoming.aiModified && (incoming.formData || isEycSourceLanguage(incoming.language))
          ? before?.aiDiffBase ?? before?.value ?? incoming.savedValue
          : undefined
        const merged = [...prev]
        merged[idx >= 0 ? idx : prev.length] = { ...before, ...incoming, aiDiffBase }
        onOpenTabsChange?.(merged)
        setActiveTabId(incoming.id)
        return merged
      })
      syncSidebarByLanguage(incoming.language)
    },
    clearDiffHighlight: (filePath: string) => {
      setTabs(prev => {
        const key = sourcePathKey(filePath)
        const next = prev.map(t => sourcePathKey(t.filePath || t.id) === key ? { ...t, aiDiffBase: undefined } : t)
        onOpenTabsChange?.(next)
        return next
      })
    },
    insertDeclaration: () => {
      eycEditorRef.current?.insertSubroutine()
    },
    insertLocalVariable: () => {
      eycEditorRef.current?.insertLocalVariable()
    },
    insertConstant: () => {
      eycEditorRef.current?.insertConstant()
    },
    navigateToLine: (line: number, expectedTabId?: string) => {
      if (expectedTabId && expectedTabId !== activeTabIdRef.current) return
      pendingLine.current = null
      showLine(line)
    },
    navigateToSubprogram: (subName: string, fallbackLine?: number, targetFilePath?: string) => {
      const active = tabs.find(t => t.id === activeTabId)
      const activeIsSource = !!active && isEycSourceLanguage(active.language)
      if (targetFilePath && (!active || sourcePathKey(active.filePath || active.id) !== sourcePathKey(targetFilePath))) {
        pendingNavigateRef.current = {kind:'navigate', subName, fallbackLine, target:sourcePathKey(targetFilePath), createdAt:Date.now()}
        return
      }
      if (active && activeIsSource && !canEditAsTable(active.value)) {
        const index = parseLines(active.value).findIndex(line => line.type === 'sub' && line.fields[0] === subName)
        const lineNumber = index >= 0 ? index + 1 : fallbackLine
        if (lineNumber) {
          editorRef.current?.setPosition({ lineNumber, column: 1 })
          editorRef.current?.revealLineInCenter(lineNumber)
        }
        return
      }
      const activeMode: EycEditorMode = active ? (eycEditorModeTabs[active.id] || 'table') : 'table'
      const fallbackTextMode = !!(active && eycFallbackTabs[active.id])
      const useTextMode = activeMode === 'text' || fallbackTextMode

      if (activeIsSource && !useTextMode && eycEditorRef.current) {
        eycEditorRef.current.navigateToSubprogram(subName, fallbackLine)
        return
      }

      if (!active) return
      pendingNavigateRef.current = { kind: 'navigate', subName, fallbackLine, target: sourcePathKey(active.filePath || active.id) }

      if (active && activeIsSource && activeMode === 'text' && !fallbackTextMode) {
        setEycEditorModeTabs(prev => {
          if (!prev[active.id]) return prev
          const next = { ...prev }
          delete next[active.id]
          return next
        })
      }
    },
    getVisibleLineForSourceLine: (line: number) => {
      return eycEditorRef.current?.getVisibleLineForSourceLine(line) ?? line
    },
    updateFormProperty,
    navigateToEventSub,
  }), [finishInput, deliverLine, showLine, revisions, referencedModules, floating, openThemeDetail, openLibraryDetail, openPluginDetail, saveCurrentFile, saveTabAs, saveAllFiles, saveProjectFiles, closeActiveFile, closeProjectTabs, clearAllTabs, tabs, activeTabId, onOpenTabsChange, onSelectControl, syncSidebarByLanguage, updateFormProperty, navigateToEventSub, eycEditorModeTabs, eycFallbackTabs, globalUndo, globalRedo, projectDir, targetPlatform, targetArch, projectGlobalVars, projectDataTypes, projectDllCommands, windowUnits, recordUndo, saveTabToDisk])

  // 接收外部打开的项目文件
  useEffect(() => {
    if (openProjectFiles && openProjectFiles.length > 0) {
      const seen = new Set<string>()
      const normalizedIncoming = openProjectFiles.map(tab => {
        const key = sourcePathKey(tab.filePath || tab.id)
        return tabsRef.current.find(t => sourcePathKey(t.filePath || t.id) === key) ?? normalizeIncomingTab(tab)
      }).filter(tab => {
        const key = sourcePathKey(tab.filePath || tab.id)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      setTabs(prev => {
        const existingIds = new Set(prev.map(t => t.id))
        const newTabs = normalizedIncoming.filter(t => !existingIds.has(t.id))
        const merged = [...prev, ...newTabs]
        onOpenTabsChange?.(merged)
        return merged
      })
      // 激活第一个新文件
      floating.get(normalizedIncoming[0].id)?.popup.focus()
      setActiveTabId(normalizedIncoming[0].id)
      syncSidebarByLanguage(normalizedIncoming[0].language)
    }
  }, [openProjectFiles, syncSidebarByLanguage, floating])

  useEffect(() => {
    onActiveTabChange?.(isToolPage(activeTabId) ? null : activeTabId)
    const activeTab = tabs.find(t => t.id === activeTabId)
    if (activeTab) {
      const langMap: Record<string, string> = { eyc: '易语言源码', egv: '全局变量', ecs: '常量表', edt: '自定义数据类型', ell: 'DLL命令', erc: '资源表', efw: '窗口设计', typescript: 'TypeScript', javascript: 'JavaScript', html: 'HTML', css: 'CSS', json: 'JSON', python: 'Python', plaintext: '纯文本' }
      onDocTypeChange?.(langMap[activeTab.language] || activeTab.language)
    } else {
      onDocTypeChange?.(activeTabId === THEME_PAGE_ID ? '主题配置' : activeTabId === libraryPage.id ? '支持库详情' : activeTabId === pluginPage.id ? '插件详情' : '')
    }
  }, [activeTabId])

  useEffect(() => {
    if (!activeTabId) {
      setExternalChangePrompt(null)
      return
    }
    // 用 ref 读取当前标签，避免把 tabs 放进依赖——否则每次按键都会重建 2s 轮询并立即读盘一次。
    const active = tabsRef.current.find(t => t.id === activeTabId)
    if (!active?.filePath) {
      setExternalChangePrompt(null)
      return
    }

    let disposed = false
    const checkExternalChange = async (): Promise<void> => {
      const latestActiveTabId = activeTabIdRef.current
      if (!latestActiveTabId) return
      const latestTab = tabsRef.current.find(t => t.id === latestActiveTabId)
      if (!latestTab?.filePath) return
      const version = revisions.version(latestActiveTabId)
      const diskContent = readFileForExternalCheck
        ? await readFileForExternalCheck(latestTab.filePath)
        : await window.api?.project?.readFile(latestTab.filePath)
      if (disposed || diskContent == null || version !== revisions.version(latestActiveTabId)) return

      const current = tabsRef.current.find(t => t.id === latestActiveTabId)
      if (!current || activeTabIdRef.current !== latestActiveTabId || current.filePath !== latestTab.filePath ||
          current.savedValue !== latestTab.savedValue) return
      if (!matchesSavedContent(latestTab, diskContent)) {
        setExternalChangePrompt(prev => {
          if (prev && prev.tabId === latestTab.id && prev.externalContent === diskContent) return prev
          return {
            tabId: latestTab.id,
            filePath: latestTab.filePath!,
            externalContent: diskContent,
          }
        })
      } else {
        setExternalChangePrompt(prev => (prev && prev.tabId === latestTab.id ? null : prev))
      }
    }

    void checkExternalChange()
    const timer = window.setInterval(() => {
      void checkExternalChange()
    }, 2000)
    return () => {
      disposed = true
      window.clearInterval(timer)
    }
  }, [activeTabId, readFileForExternalCheck, revisions])

  // 设计器双击/属性事件跳转创建子程序后，仅刷新项目树，不自动保存。
  // 保持标签页 dirty 状态，避免“先变更后瞬间变已保存”的误导行为。
  const syncProjectTreeAfterEventSubChange = useCallback(() => {
    setTimeout(() => {
      onProjectTreeRefresh?.()
    }, 180)
  }, [onProjectTreeRefresh])

  // 双击可视化设计器控件 → 跳转到 .eyc 文件并定位/创建事件子程序
  type Location = { tabId: string; source?: SourceLocation; component?: string }
  const designerTarget = useRef<{path: string; name: string} | null>(null)
  useEffect(() => {
    const target = designerTarget.current
    const tab = tabs.find(t => t.id === activeTabId)
    if (!target || !tab?.formData || tab.filePath !== target.path) return
    designerTarget.current = null
    if (formViews[tab.id]==='source' || editorChoiceTabs[tab.id]==='ycide.text') {
      setFormViews(prev=>({...prev,[tab.id]:'split'}))
      setEditorChoiceTabs(prev=>{const next={...prev}; delete next[tab.id]; return next})
    }
    const form = tab.formData
    const control = form.controls.find(c => c.name === target.name)
    onSelectControl?.(control ? { kind: 'control', control, form } : { kind: 'form', form })
  }, [activeTabId, tabs, onSelectControl, formViews, editorChoiceTabs])
  const back = useRef<Location[]>([])
  const forward = useRef<Location[]>([])
  const restoring = useRef<Location | null>(null)
  useEffect(() => {
    back.current = []
    forward.current = []
    restoring.current = null
  }, [projectDir])
  const pushNavLocation = useCallback((source?: SourceLocation) => {
    const tabId = activeTabIdRef.current
    if (!tabId) return
    forward.current = []
    const last = back.current[back.current.length - 1]
    if (last?.tabId === tabId && last.source?.line === source?.line) back.current.pop()
    back.current.push({tabId, source})
    if (back.current.length > 50) back.current.shift()
  }, [])
  useEffect(() => {
    const next = restoring.current
    if (!next) return
    restoring.current = null
    if (next.tabId === activeTabId && next.source) eycEditorRef.current?.restoreLocation(next.source)
  }, [activeTabId])
  const travel = useCallback((reverse: boolean) => {
    const [from,to] = reverse ? [back.current,forward.current] : [forward.current,back.current]
    const active = activeTabIdRef.current
    while (from.length) {
      const next = from.pop()!
      if (!tabsRef.current.some(t => t.id === next.tabId) || (next.tabId === active && !next.source)) continue
      if (active) to.push({ tabId: active, source: eycEditorRef.current?.captureLocation(),
        component: tabsRef.current.find(t => t.id === active)?.formData && selection?.kind === 'control' ? selection.control.name : undefined })
      if (next.component) designerTarget.current = { path: next.tabId, name: next.component }
      if (next.tabId === active && next.source) {
        eycEditorRef.current?.restoreLocation(next.source)
      } else {
        restoring.current = next
        const popup = floating.get(next.tabId)?.popup
        if (popup) popup.focus()
        else if (active && floating.has(active)) window.focus()
        setActiveTabId(next.tabId)
      }
      return true
    }
    return false
  }, [floating, selection])
  const navigateBack = useCallback(() => { travel(true) }, [travel])
  const canNavigateBack = useCallback(
    () => back.current.some(l => (l.source || l.tabId !== activeTabIdRef.current) && tabsRef.current.some(t => t.id === l.tabId)),
    [],
  )
  useEffect(() => {
    const views = [window, ...Array.from(floating.values(),f => f.popup)]
    const handle = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
          (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      const target = event.target as HTMLElement
      if (target.closest?.('dialog,[role="dialog"],.module-public,.output-tabs,.editor-tabs,[data-dock-tab]') || target.ownerDocument?.querySelector('.library-public,.symbol-search')) return
      if (travel(event.key === 'ArrowLeft')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    views.forEach(v => v.addEventListener('keydown',handle,true))
    return () => views.forEach(v => v.removeEventListener('keydown',handle,true))
  }, [floating,travel])
  navigateBackRef.current = navigateBack // 暴露给命令式 editorAction('navBack')

  const openDesignerEvent = useCallback((tab: EditorTab, name: string, event: LibUnitEvent | null, isForm = false) => {
    pushNavLocation()
    const eventName = event?.name || (isForm ? '被创建完毕' : '被单击')
    const subName = isForm ? `_${name}_${eventName}` : buildEventSubName(name, eventName)
    const params = (event?.args || []).map(arg => ({
      name:arg.name || 'param', dataType:arg.dataType || '整数型', isByRef:arg.isByRef ?? false
    }))
    return openCompanion(tab, {kind:'create-or-open', subName, params, returnType:event?.returnType || ''}, !isForm)
  }, [pushNavLocation, buildEventSubName, openCompanion])

  // 菜单项改名 → 同步源代码里的事件引用：_旧名_被选择 → _新名_被选择（打开的 .eyc 标签 + 磁盘未打开的）。
  // 事件名拼法与编译器一致：剥掉菜单项名的前导下划线（`_${name.replace(/^_+/,'')}_被选择`）。
  const handleMenuItemRenames = useCallback((renames: Array<{ oldName: string; newName: string }>) => {
    if (!renames.length) return
    const openEycPaths = new Set<string>()
    for (const t of tabsRef.current) {
      if (t.language === 'eyc' && t.filePath) openEycPaths.add(t.filePath)
    }
    const subNameOf = (name: string): string => `_${name.replace(/^_+/, '')}_被选择`
    setTabs(prev => {
      const next = prev.map(t => {
        if (t.language !== 'eyc') return t
        let val = t.value
        for (const r of renames) {
          const oldSub = subNameOf(r.oldName)
          if (val.includes(oldSub)) val = val.split(oldSub).join(subNameOf(r.newName))
        }
        return val === t.value ? t : { ...t, value: val }
      })
      onOpenTabsChange?.(next)
      return next
    })
    for (const r of renames) {
      renameDiskFiles(openEycPaths, subNameOf(r.oldName), subNameOf(r.newName))
    }
  }, [onOpenTabsChange, renameDiskFiles])

  // 标签切换后执行挂起的子程序导航
  useEffect(() => {
    const pending = pendingNavigateRef.current
    if (!pending) return
    const activeT = tabs.find(t => t.id === activeTabId)
    if (pending.kind === 'navigate' && pending.createdAt) {
      if (Date.now() - pending.createdAt > 3000) {
        pendingNavigateRef.current = null
        return
      }
      if (!activeT || sourcePathKey(activeT.filePath || activeT.id) !== pending.target) return
    }
    if (!activeT || activeT.language !== 'eyc' ||
      sourcePathKey(activeT.filePath || activeT.id) !== pending.target ||
      (pending.expectedVersion !== undefined && pending.expectedVersion !== revisions.version(activeT.id)) ||
      (pending.expectedText !== undefined && pending.expectedText !== activeT.value) || !canEditAsTable(activeT.value)) {
      pendingNavigateRef.current = null
      return
    }

    const tabMode: EycEditorMode = eycEditorModeTabs[activeT.id] || 'table'
    const fallbackTextMode = !!eycFallbackTabs[activeT.id]
    const useTextMode = tabMode === 'text' || fallbackTextMode

    // 手动文本模式下先切回表格，再执行跳转，避免先在文本态产生视觉定位。
    if (useTextMode) {
      if (!fallbackTextMode) {
        setEycEditorModeTabs(prev => {
          if (!prev[activeT.id]) return prev
          const next = { ...prev }
          delete next[activeT.id]
          return next
        })
      }
      return
    }

    if (!eycEditorRef.current) return
    pendingNavigateRef.current = null
    const sequence = ++navigationSequence.current
    const version = revisions.version(activeT.id)
    requestAnimationFrame(() => {
      // useImperativeHandle 会随布局重建，核对文档和版本后再取最新的编辑器句柄。
      const editor = eycEditorRef.current
      if (!editor || navigationSequence.current !== sequence ||
        activeTabIdRef.current !== activeT.id || !version || revisions.version(activeT.id) !== version) return
      if (pending.kind === 'create-or-open') {
        editor.navigateOrCreateSub(pending.subName, pending.params, pending.returnType)
        syncProjectTreeAfterEventSubChange()
        return
      }
      editor.navigateToSubprogram(pending.subName, pending.fallbackLine)
    })
  }, [activeTabId, tabs, eycEditorModeTabs, eycFallbackTabs, syncProjectTreeAfterEventSubChange, revisions])

  const activeTab = tabs.find(t => t.id === activeTabId) ?? null

  useEffect(() => {
    if (!activeTabId && current && !mdi) setActiveTabId(current.id)
  }, [activeTabId, current, mdi])
  // 语言服务对插件开放的接口（ycide.lang-eyc 声明的命令；第三方插件需要 workspace:read）
  const eycLanguageServiceRef = useRef(eycLanguageService)
  eycLanguageServiceRef.current = eycLanguageService
  useCommandHandlers({
    'eyc:getProjectSymbols': () => {
      const s = eycLanguageServiceRef.current
      return {
        globalVars: s.projectGlobalVars,
        constants: s.projectConstants,
        dllCommands: s.projectDllCommands,
        dataTypes: s.projectDataTypes,
        classNames: s.projectClassNames,
        windows: s.projectWindows,
      }
    },
    'eyc:parseBlocks': (rawText: unknown, rawOptions: unknown) => {
      if (typeof rawText !== 'string') throw new Error('需要源码文本')
      const options = (rawOptions ?? {}) as { classModule?: unknown }
      const model = getBlocksFlowModelCached(rawText.replace(/\r\n/g, '\n'), options.classModule === true, false)
      return {
        blocks: model.blocks,
        flowMaxDepth: model.flowMaxDepth,
        flowLines: [...model.flowMap.entries()],
      }
    },
  })
  // 装饰服务：当前文档的断点、调试位置与变量、AI 改动差异
  const activeTabLabel = activeTab ? debugFileKey(projectDir,activeTab.filePath || activeTab.label) : ''
  const activeBreakpointLines = breakpointsByFile[activeTabLabel]
  const activeDebugLine = debugLocation?.file.replace(/\\/g,'/') === activeTabLabel ? debugLocation.line : undefined
  const activeDocumentDecorations = useMemo(() => ({
    ...EMPTY_DECORATIONS,
    breakpointLines: activeBreakpointLines || EMPTY_BREAKPOINT_LINES,
    debugSourceLine: activeDebugLine,
    debugVariables: activeDebugLine !== undefined ? debugVariables : EMPTY_DEBUG_VARIABLES,
  }), [activeBreakpointLines, activeDebugLine, debugVariables])
  const activeTabEycMode: EycEditorMode = activeTab ? (eycEditorModeTabs[activeTab.id] || 'table') : 'table'
  // 编辑器提供者：哪种文档用哪个编辑器由插件的 editors 贡献点决定（设计稿 §6.3）
  const enabledManifests = useEnabledManifests()
  const editorEntries = useMemo(() => collectEditors(enabledManifests), [enabledManifests])
  const eycTableAvailable = editorEntries.some(e => e.ui.type === 'builtin' && e.ui.component === 'eycTable')
  const formDesignerAvailable = editorEntries.some(e => e.ui.type === 'builtin' && e.ui.component === 'formDesigner')
  // 画布挂载时由设计器发布选中项，避免父组件用旧选择覆盖刚刚放置的新组件。
  const formSourceOnly = activeTab?.language==='efw' && (!activeTab.formData || !formDesignerAvailable ||
    editorFailures[activeTab.id] || editorChoiceTabs[activeTab.id]==='ycide.text' || formViews[activeTab.id]==='source')
  useEffect(()=>{
    if (!formSourceOnly) return
    const form = activeTab?.formData
    if (!form) { if (selection) onSelectControl?.(null); return }
    if (selection?.form === form) return
    const id = selection?.kind==='control' && selection.form.name===form.name ? selection.control.id : undefined
    const control = form.controls.find(c=>c.id===id)
    onSelectControl?.(control ? {kind:'control',form,control} : {kind:'form',form})
  },[formSourceOnly,activeTab?.formData,selection,onSelectControl])
  // 流程线渲染后端：来自渲染后端插件（contributes.renderers），设置里选的不可用时回到 DOM
  const flowLineRenderer = useMemo(() => {
    const picked = pickRenderer('eycTable.flowLines', collectRenderers(enabledManifests), tableRendererId)
    return getFlowLineRenderer(picked?.implementation)
  }, [enabledManifests, tableRendererId])
  const activeTabFallbackTextMode = !!(activeTab && eycFallbackTabs[activeTab.id])
  const activeTabForceTableForPendingNavigation = !!(
    activeTab
    && isEycSourceLanguage(activeTab.language)
    && pendingNavigateRef.current?.target === sourcePathKey(activeTab.filePath || activeTab.id)
    && activeTabEycMode === 'text'
    && !activeTabFallbackTextMode
  )
  // 表格编辑器插件不可用时，易语言源码一律用文本编辑器打开
  const versionProblem = useMemo(() => activeTab && isEycSourceLanguage(activeTab.language)
    ? parseSourceVersion(activeTab.value).diagnostics[0] : undefined, [activeTab])
  const activeTabUseTextMode = !eycTableAvailable || !!versionProblem
    || ((activeTabEycMode === 'text' || activeTabFallbackTextMode) && !activeTabForceTableForPendingNavigation)
  // 只有文本模式才需要转换格式：表格模式下每次按键都整篇转换是输入延迟的热点之一
  const activeTabTextModeValue = useMemo(() => {
    if (!activeTab || !isEycSourceLanguage(activeTab.language) || !activeTabUseTextMode) return ''
    return eycToYiFormat(activeTab.value)
  }, [activeTab, activeTabUseTextMode])
  const textModeValidCommandNames = useMemo(() => new Set<string>(), [])
  const textModeAllKnownVarNames = useMemo(() => new Set<string>(), [])
  const textModeReservedNameSet = useMemo(() => new Set<string>(), [])
  const textModeDiagnosticsProblems = useEditorDiagnosticsProblems({
    text: activeTabTextModeValue,
    hasCommandCatalog: false,
    validCommandNames: textModeValidCommandNames,
    allKnownVarNames: textModeAllKnownVarNames,
    reservedNameSet: textModeReservedNameSet,
    targetArch,
    projectGlobalVars,
    projectDataTypes,
  })

  useEffect(() => {
    const monaco = monacoRef.current
    const ed = editorRef.current
    if (!monaco || !ed) return
    const model = ed.getModel()
    if (!model) return

    const isSourceTextMode = !!activeTab && isEycSourceLanguage(activeTab.language) && activeTabUseTextMode
    if (!isSourceTextMode) {
      monaco.editor.setModelMarkers(model, MONACO_DIAGNOSTICS_OWNER, [])
      return
    }

    const markers: editor.IMarkerData[] = textModeDiagnosticsProblems.map(problem => {
      const startLineNumber = Math.max(1, Math.floor(problem.line || 1))
      const startColumn = Math.max(1, Math.floor(problem.column || 1))
      return {
        startLineNumber,
        startColumn,
        endLineNumber: startLineNumber,
        endColumn: startColumn + 1,
        message: problem.message,
        severity: problem.severity === 'error'
          ? monaco.MarkerSeverity.Error
          : monaco.MarkerSeverity.Warning,
      }
    })

    monaco.editor.setModelMarkers(model, MONACO_DIAGNOSTICS_OWNER, markers)
    onProblemsChange?.(textModeDiagnosticsProblems as FileProblem[])
  }, [activeTab, activeTabUseTextMode, onProblemsChange, textModeDiagnosticsProblems])

  const mountEditor = (id: string, focus = true): OnMount => (instance, monaco) => {
    // 子窗口样式可能晚于 Monaco 挂载，使用所在窗口的尺寸观察器修正初始布局。
    const host = instance.getContainerDomNode()
    const view = host.ownerDocument.defaultView
    if (view && view !== window) {
      const observer = new view.ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect
        if (width && height) instance.layout({ width, height })
      })
      observer.observe(host)
      instance.onDidDispose(() => observer.disconnect())
    }
    const recordCopy = () => {
      const history = useClipHistory.getState()
      const tab = tabsRef.current.find(t=>t.id===id)
      if (!history.enabled || !isEycSourceLanguage(tab?.language) || !instance.hasTextFocus()) return
      const range = instance.getSelection()
      const model = instance.getModel()
      if (range && model && !range.isEmpty() && model.getValueLengthInRange(range)<=8192)
        history.record(model.getValueInRange(range))
    }
    host.addEventListener('copy',recordCopy,true)
    instance.onDidDispose(()=>host.removeEventListener('copy',recordCopy,true))
    monacoEditors.current.set(id, instance)
    monacoRef.current = monaco
    instance.onDidDispose(() => {
      if (monacoEditors.current.get(id) === instance) monacoEditors.current.delete(id)
      if (editorRef.current === instance) editorRef.current = null
    })
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveCurrentFile(id))
    instance.onDidChangeCursorPosition(e => {
      if (activeTabIdRef.current === id) onCursorChange?.(e.position.lineNumber, e.position.column)
    })
    if (activeTabIdRef.current === id) {
      editorRef.current = instance
      if (focus) instance.focus()
      deliverLine()
    }
  }

  useEffect(() => {
    if (!monacoRef.current) return
    registerEditorThemes(monacoRef.current, themeTokenValues)
  }, [currentTheme, themeTokenValues])

  const changeFormSource = useCallback((id: string, text: string) => {
    const before = tabsRef.current.find(t=>t.id===id)
    if (!before) return
    const updated = editFormSource(before,text,!!(projectDir && loadRenameTab && isFileInProjectDir(before.filePath,projectDir)))
    if (updated === before) return
    if (!before.formData) setFormViews(prev=>({...prev,[id]:'source'}))
    if (!updated.formDraft) finishFormDraft(before)
    const start = !updated.formDraft && before.formData ? {...before,formDraft:undefined} : before
    recordUndo(id,updated.formDraft ? 'formDraft' : 'formSource',formSnapshot(start),formSnapshot(updated))
    const next = tabsRef.current.map(t=>t===before ? updated : t)
    tabsRef.current = next
    setTabs(next)
    onOpenTabsChange?.(next)
  }, [projectDir,loadRenameTab,recordUndo,finishFormDraft,onOpenTabsChange])

  // 多个窗口可能同时触发修改（如失焦提交），按文档标识写回，不能依赖焦点。
  const updateText = useCallback((id: string, value: string | undefined, record = false) => {
    if (value === undefined) return
    if (tabsRef.current.find(t=>t.id===id)?.language === 'efw') return changeFormSource(id,value)
    if (record) {
      const before = tabsRef.current.find(t => t.id === id)?.value
      if (before !== undefined) recordUndo(id, 'content', before, value)
    }
    setTabs(prev => {
      const next = prev.map(t => t.id === id && t.value !== value ? { ...t, value, aiModified: undefined, aiDiffBase: undefined } : t)
      onOpenTabsChange?.(next)
      return next
    })
  }, [onOpenTabsChange, recordUndo, changeFormSource])

  const handleRouteDeclarationPaste = useCallback((routes: Array<{ language: RoutedDeclLanguage; lines: string[] }>) => {
    if (!routes || routes.length === 0) return
    const persistedTargets: Array<{ id: string; language: RoutedDeclLanguage; filePath?: string; content: string }> = []
    setTabs(prev => {
      let next = [...prev]

      for (const route of routes) {
        const lines = route.lines.filter(line => line.trim().length > 0)
        if (lines.length === 0) continue

        let targetIndex = next.findIndex(t => t.language === route.language)
        if (targetIndex < 0) {
          const meta = ROUTED_DECL_DEFAULTS[route.language]
          const id = projectDir ? joinPathByBaseDir(projectDir, meta.label) : `__auto__/${meta.label}`
          const created: EditorTab = normalizeIncomingTab({
            id,
            label: meta.label,
            language: meta.language,
            value: '',
            savedValue: '',
            filePath: projectDir ? id : undefined,
          })
          next = [...next, created]
          targetIndex = next.length - 1
        }

        const target = next[targetIndex]
        const current = target.value || ''
        const appended = current.trim().length > 0
          ? `${current.replace(/\n+$/, '')}\n${lines.join('\n')}`
          : lines.join('\n')
        next[targetIndex] = { ...target, value: appended }
        persistedTargets.push({ id: next[targetIndex].id, language: route.language, filePath: next[targetIndex].filePath, content: appended })
      }

      onOpenTabsChange?.(next)
      return next
    })

    // 将自动路由到声明文档的内容立即落盘，确保文件被项目树识别。
    // 对应标签同时更新 savedValue，避免显示为未保存脏状态。
    void (async () => {
      if (!projectDir || persistedTargets.length === 0) return
      const unique = new Map<string, { id: string; language: RoutedDeclLanguage; filePath?: string; content: string }>()
      for (const item of persistedTargets) unique.set(item.id, item)
      let wroteAny = false

      for (const target of unique.values()) {
        if (!target.filePath) continue
        const fileName = target.filePath.replace(/^.*[\\/]/, '')
        const fileType = target.language.toUpperCase()
        // addFile 同时负责写盘与将文件注册进 .epp；若已存在会跳过重复注册。
        await window.api?.project?.addFile(projectDir, fileName, fileType, target.content)
        wroteAny = true
      }

      if (wroteAny) {
        setTabs(prev => prev.map(t => {
          const target = unique.get(t.id)
          if (!target) return t
          return { ...t, savedValue: target.content }
        }))
        onProjectTreeRefresh?.()
      }
    })()
  }, [onOpenTabsChange, onProjectTreeRefresh, projectDir])

  /** 把（可能已还原过的）剪贴板文本落到当前标签页：文本模式走整行粘贴，其余仅做跨文档声明路由 */
  const applyPastedTextToActiveTab = useCallback((clipText: string) => {
    if (!activeTab) return
    if (isEycSourceLanguage(activeTab.language) && activeTabUseTextMode) {
      const cursorLine = Math.max(0, (editorRef.current?.getPosition()?.lineNumber || 1) - 1)
      const result = buildMultiLinePasteResult({
        currentText: activeTab.value || '',
        clipText,
        cursorLine,
        sanitizePastedText: sanitizePastedTextForCurrent,
        extractAssemblyVarLines: extractAssemblyVarLinesFromPasted,
        extractRoutedDeclarationLines: extractRoutedDeclarationLinesFromPasted,
      })
      if (!result) return
      if (result.routedDeclarations.length > 0) handleRouteDeclarationPaste(result.routedDeclarations)
      setTabs(prev => prev.map(t => (t.id === activeTab.id ? { ...t, value: result.nextText } : t)))
      return
    }
    const routed = extractRoutedDeclarationLinesFromPasted(clipText, '')
    if (routed.length > 0) handleRouteDeclarationPaste(routed)
  }, [activeTab, activeTabUseTextMode, handleRouteDeclarationPaste])

  const handleEditorContentPasteCapture = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!activeTab || activeTab.formDraft || (e.target as HTMLElement)?.closest?.('.form-source')) return
    const clipText = e.clipboardData?.getData('text/plain') || ''
    if (!clipText || clipText.trim().length === 0) return

    const sourceLanguage = isEycSourceLanguage(activeTab.language)
    const tableModeSource = sourceLanguage && !activeTabUseTextMode

    // 表格模式由 EycTableEditor 内部统一处理，避免重复拦截。
    if (tableModeSource) return

    // 从易语言复制的长文本常量在文本形态里只是 `<文本长度: N>` 占位；文本模式编辑器与
    // 设计器下的跨文档路由同样要先还原真值，否则各编辑器行为不一致（表格模式已还原）。
    if (EYC_LONG_TEXT_PLACEHOLDER_RE.test(clipText)) {
      e.preventDefault()
      e.stopPropagation()
      void (async () => {
        let effective = clipText
        try {
          const restored = await window.api?.clipboard?.restoreEycLongTexts?.(clipText)
          if (restored?.text) effective = restored.text
        } catch { /* 还原失败按原文处理 */ }
        applyPastedTextToActiveTab(effective)
      })()
      return
    }

    if (sourceLanguage && activeTabUseTextMode) {
      const cursorLine = Math.max(0, (editorRef.current?.getPosition()?.lineNumber || 1) - 1)
      const result = buildMultiLinePasteResult({
        currentText: activeTab.value || '',
        clipText,
        cursorLine,
        sanitizePastedText: sanitizePastedTextForCurrent,
        extractAssemblyVarLines: extractAssemblyVarLinesFromPasted,
        extractRoutedDeclarationLines: extractRoutedDeclarationLinesFromPasted,
      })
      if (!result) return

      e.preventDefault()
      e.stopPropagation()

      if (result.routedDeclarations.length > 0) {
        handleRouteDeclarationPaste(result.routedDeclarations)
      }

      setTabs(prev => prev.map(t => {
        if (t.id !== activeTab.id) return t
        return { ...t, value: result.nextText }
      }))
      return
    }

    // 可视化设计器或其它编辑器：若粘贴内容中包含声明，则执行跨文档路由。
    const routed = extractRoutedDeclarationLinesFromPasted(clipText, '')
    if (routed.length === 0) return
    e.preventDefault()
    e.stopPropagation()
    handleRouteDeclarationPaste(routed)
  }, [activeTab, activeTabUseTextMode, handleRouteDeclarationPaste])

  const handleCommandPaste = useCallback(async () => {
    if (!activeTab) return
    let clipText = ''
    try {
      clipText = await navigator.clipboard.readText()
    } catch {
      return
    }
    if (!clipText || clipText.trim().length === 0) return

    // 易语言长文本常量占位 → 还原真值（与其它粘贴入口保持一致）
    if (EYC_LONG_TEXT_PLACEHOLDER_RE.test(clipText)) {
      try {
        const restored = await window.api?.clipboard?.restoreEycLongTexts?.(clipText)
        if (restored?.text) clipText = restored.text
      } catch { /* 还原失败按原文处理 */ }
    }

    const sourceLanguage = isEycSourceLanguage(activeTab.language)
    if (sourceLanguage && activeTabUseTextMode) {
      const cursorLine = Math.max(0, (editorRef.current?.getPosition()?.lineNumber || 1) - 1)
      const result = buildMultiLinePasteResult({
        currentText: activeTab.value || '',
        clipText,
        cursorLine,
        sanitizePastedText: sanitizePastedTextForCurrent,
        extractAssemblyVarLines: extractAssemblyVarLinesFromPasted,
        extractRoutedDeclarationLines: extractRoutedDeclarationLinesFromPasted,
      })
      if (!result) return

      if (result.routedDeclarations.length > 0) {
        handleRouteDeclarationPaste(result.routedDeclarations)
      }

      setTabs(prev => prev.map(t => {
        if (t.id !== activeTab.id) return t
        return { ...t, value: result.nextText }
      }))
      return
    }

    const routed = extractRoutedDeclarationLinesFromPasted(clipText, sourceLanguage ? (activeTab.value || '') : '')
    if (routed.length > 0) {
      handleRouteDeclarationPaste(routed)
    }
  }, [activeTab, activeTabUseTextMode, handleRouteDeclarationPaste])

  // 可视化设计器 form 改变
  const handleFormChange = useCallback((id: string, form: DesignForm) => {
    const before = tabsRef.current.find(t=>t.id===id)
    if (!before?.formData || before.formDraft) return
    const updated = applyDesign(before,form)
    if (updated === before) return
    recordUndo(id,form.controls.length < before.formData.controls.length ? 'formDelete' : 'formData',formSnapshot(before),formSnapshot(updated))
    const next = tabsRef.current.map(t=>t===before ? updated : t)
    tabsRef.current = next
    setTabs(next)
    onOpenTabsChange?.(next)
  }, [onOpenTabsChange, recordUndo])

  function reviewFormDraft(tab: EditorTab) {
    const draft = tab.formDraft
    if (draft?.kind==='rename' && tab.filePath) {
      setRenameRequest({path:tab.filePath,name:draft.name,controlId:draft.id,initial:draft.next,formSource:draft.text})
    } else if (draft?.kind==='delete') {
      setRemoval({tab,ids:draft.ids})
    }
  }

  function commitRemoval(request: RemovalRequest) {
    const {tab,ids,approved} = request
    if (!tab.formData || !tabsRef.current.includes(tab)) throw Error('窗口已变化，请重新检查')
    const start = {...tab,formDraft:undefined}
    const changed = tab.formDraft?.kind==='delete'
      ? {...start,...formSnapshot(createFormTab(tab.id,tab.formDraft.text)),aiModified:undefined,aiDiffBase:undefined}
      : applyDesign(start,{...tab.formData,controls:tab.formData.controls.filter(c=>!ids.includes(c.id))})
    if (changed.formDraft) throw Error(changed.formDraft.message)
    finishFormDraft(tab)
    recordUndo(tab.id,'formDelete',formSnapshot(start),formSnapshot(changed))
    const next = tabsRef.current.map(t=>t===tab ? changed : t)
    approved?.()
    tabsRef.current = next
    setTabs(next)
    onOpenTabsChange?.(next)
    if (tab.id===activeTabIdRef.current && changed.formData) onSelectControl?.({kind:'form',form:changed.formData})
    setRemoval(undefined)
  }

  const setFormView = (id: string, view: FormView) => {
    setFormViews(prev=>({...prev,[id]:view}))
    setEditorChoiceTabs(prev=>{
      const next = {...prev}
      if (view==='source') next[id]='ycide.text'
      else delete next[id]
      return next
    })
  }

  // 可视化设计器选中控件变化
  const handleSelectControl = useCallback((target: SelectionTarget) => {
    onSelectControl?.(target)
  }, [onSelectControl])

  const closeTab = useCallback((e: React.MouseEvent, tabId: string) => {
    e.stopPropagation()
    if (isToolPage(tabId)) return void closeToolPage(tabId)
    void closeTabWithPrompt(tabId)
  }, [closeTabWithPrompt, closeToolPage])

  const switchTab = useCallback((tabId: string) => {
    if (tabId !== activeTabIdRef.current) finishInput()
    setActiveTabId(tabId)
    if (isToolPage(tabId)) return
    const tab = tabs.find(t => t.id === tabId)
    syncSidebarByLanguage(tab?.language)
    // 切换后聚焦编辑器
    setTimeout(() => { if(activeTabIdRef.current===tabId) monacoEditors.current.get(tabId)?.focus() }, 0)
  }, [tabs, syncSidebarByLanguage, finishInput])

  function reorderDocument(source: string, target: string) {
    const items = tabsRef.current
    const from = items.findIndex(t => t.id === source)
    const to = items.findIndex(t => t.id === target)
    if (from < 0 || to < 0 || from === to) return
    const next = items.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    setTabs(next)
    onOpenTabsChange?.(next)
  }

  const isModified = (tab: EditorTab) => tab.id === THEME_PAGE_ID ? !!themeDirty : isTabModified(tab)

  useEffect(() => {
    if (!tabContextMenu) return
    document.documentElement.style.setProperty('--editor-tab-context-menu-x', `${tabContextMenu.x}px`)
    document.documentElement.style.setProperty('--editor-tab-context-menu-y', `${tabContextMenu.y}px`)
    const close = (): void => setTabContextMenu(null)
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
  }, [tabContextMenu])

  const handleTabContextMenu = useCallback((e: React.MouseEvent, tabId: string | null = null) => {
    e.preventDefault()
    e.stopPropagation()
    setTabContextMenu({ x: e.clientX, y: e.clientY, tabId })
  }, [])

  const toggleTabBarPosition = useCallback(() => {
    changeLayout({editorEdge:tabBarPosition==='bottom'?'top':'bottom'})
    setTabContextMenu(null)
  }, [changeLayout,tabBarPosition])

  const contextMenuTab = tabContextMenu
    ? tabs.find(t => t.id === (tabContextMenu.tabId ?? activeTabId)) || null
    : null
  const contextMenuTabIsEyc = isEycSourceLanguage(contextMenuTab?.language)
  const sourceVersion = contextMenuTab && contextMenuTabIsEyc ? parseSourceVersion(contextMenuTab.value) : undefined
  const contextMenuEditors: EditorEntry[] = contextMenuTab ? editorsForLanguage(contextMenuTab.language, editorEntries) : []
  const contextMenuTabMode: EycEditorMode = contextMenuTab ? (eycEditorModeTabs[contextMenuTab.id] || 'table') : 'table'
  const contextMenuTabFallbackTextMode = !!(contextMenuTab && eycFallbackTabs[contextMenuTab.id])
  const contextMenuTabUseTextMode = contextMenuTabMode === 'text' || contextMenuTabFallbackTextMode
    || !!(contextMenuTab && contextMenuTabIsEyc && !canEditAsTable(contextMenuTab.value))

  // 「打开方式」选择编辑器：易语言源码的表格 / 文本仍走原有的模式切换，其它记在 editorChoiceTabs
  const chooseEditorForTab = useCallback((tabId: string, language: string, entry: EditorEntry) => {
    const builtinComponent = entry.ui.type === 'builtin' ? entry.ui.component : null
    if (language==='efw' && builtinComponent) setFormViews(prev=>({...prev,[tabId]:builtinComponent==='text' ? 'source' : 'design'}))
    setEditorChoiceTabs(prev => {
      const next = { ...prev }
      if (builtinComponent && (isEycSourceLanguage(language) || builtinComponent !== 'text')) delete next[tabId]
      else next[tabId] = entry.id
      return next
    })
    if (isEycSourceLanguage(language) && builtinComponent) {
      setEycEditorModeTabs(prev => {
        const next = { ...prev }
        if (builtinComponent === 'text') next[tabId] = 'text'
        else delete next[tabId]
        return next
      })
      if (builtinComponent === 'eycTable') {
        setEycFallbackTabs(prev => {
          if (!prev[tabId]) return prev
          const next = { ...prev }
          delete next[tabId]
          return next
        })
      }
    }
    setTabContextMenu(null)
  }, [])

  const toggleContextMenuTabEditorMode = useCallback(() => {
    const targetTabId = tabContextMenu?.tabId ?? activeTabId
    if (!targetTabId) {
      setTabContextMenu(null)
      return
    }
    const targetTab = tabs.find(t => t.id === targetTabId)
    if (!targetTab || !isEycSourceLanguage(targetTab.language)) {
      setTabContextMenu(null)
      return
    }
    const mode = eycEditorModeTabs[targetTabId] || 'table'
    const fallbackTextMode = !!eycFallbackTabs[targetTabId]
    const useTextMode = mode === 'text' || fallbackTextMode
    const nextMode: EycEditorMode = useTextMode ? 'table' : 'text'
    setEycEditorModeTabs(prev => {
      const next = { ...prev }
      if (nextMode === 'table') delete next[targetTabId]
      else next[targetTabId] = 'text'
      return next
    })
    if (nextMode === 'table') {
      setEycFallbackTabs(prev => {
        if (!prev[targetTabId]) return prev
        const next = { ...prev }
        delete next[targetTabId]
        return next
      })
    }
    setTabContextMenu(null)
  }, [tabContextMenu, activeTabId, tabs, eycEditorModeTabs, eycFallbackTabs])

  const welcomeRequested = useUiLayoutStore(s => s.welcome)
  const showWelcome = welcomeRequested || (!pages.length && !!welcomePage)
  useEffect(() => {
    useUiLayoutStore.setState({ welcome: false })
  }, [activeTabId, projectDir])
  const renderPage = (activeTab: EditorTab | null) => {
    if (activeTab?.id === libraryPage.id) return <LibraryDetail onActivate={() => setActiveTabId(libraryPage.id)} />
    if (activeTab?.id === THEME_PAGE_ID) {
      return <div className="editor-content theme-page" ref={themeDetailRef} onPointerDownCapture={() => setActiveTabId(THEME_PAGE_ID)} />
    }
    const focused = activeTab?.id === activeTabId && (!showWelcome || floating.has(activeTab.id))
    const name = activeTab && debugFileKey(projectDir,activeTab.filePath || activeTab.label)
    const inactivePoints = name && breakpointsByFile[name]
    const memory = activeTab ? viewStates.current.get(activeTab.id) ?? new Map<string, unknown>() : new Map<string, unknown>()
    if (activeTab) viewStates.current.set(activeTab.id, memory)
    const activeEditorChoice = activeTab ? editorChoiceTabs[activeTab.id] : undefined
    const picked = activeTab ? pickEditor(activeTab.language, editorEntries, activeEditorChoice) : null
    const activeWebEditor = picked?.ui.type === 'web' ? picked : null
    const activeTabFallbackTextMode = !!activeTab && !!eycFallbackTabs[activeTab.id]
    const problem = focused ? versionProblem : activeTab && isEycSourceLanguage(activeTab.language)
      ? parseSourceVersion(activeTab.value).diagnostics[0] : undefined
    const textMode = focused ? activeTabUseTextMode : !eycTableAvailable || !!problem || activeTabFallbackTextMode || (activeTab && eycEditorModeTabs[activeTab.id] === 'text')
    return (
      <DocumentViewContext.Provider value={{ id:activeTab?.id,active: focused, state: memory }} key={activeTab?.id}>
      <div className="editor-content" data-document={activeTab?.id} onFocusCapture={() => { if (activeTab && !focused) setActiveTabId(activeTab.id) }} onPointerDownCapture={() => { if (activeTab && !focused) setActiveTabId(activeTab.id) }} onPasteCapture={focused ? handleEditorContentPasteCapture : undefined}>
      {focused && externalChangePrompt && activeTab && externalChangePrompt.tabId === activeTab.id && (
        <div className="editor-external-change-banner" role="alert">
          <span className="editor-external-change-text">
            文件已被外部修改
          </span>
          <div className="editor-external-change-actions">
            <button type="button" className="editor-external-change-btn" onClick={applyExternalFileContent}>更新为外部内容</button>
            <button type="button" className="editor-external-change-btn primary" onClick={() => { void keepIdeContentAndOverwriteExternal() }}>保留 IDE 当前内容</button>
          </div>
        </div>
      )}
        {!activeTab ? (
          <div className="editor-empty">
            <img className="editor-mascot" src={mascot} alt="ycIDE 蜜桃小狐" draggable={false} />
            <div className="editor-empty-text">没有打开的文件</div>
            <div className="editor-empty-hint">{projectDir ? '双击项目树中的文件开始编辑' : '通过 文件 → 新建项目 或 文件 → 打开项目 开始'}</div>
          </div>
        ) : activeWebEditor ? (
          <PluginWebEditor
            key={`${activeWebEditor.id}:${activeTab.id}`}
            editor={activeWebEditor}
            uri={activeTab.filePath || activeTab.id}
            label={activeTab.label}
            language={activeTab.language}
            text={documentText(activeTab)}
            themeTokenValues={themeTokenValues}
            onChange={value => updateText(activeTab.id, value)}
            onFailure={(reason) => reportEditorFailure(activeTab.id, activeWebEditor.id, activeWebEditor.displayName, reason)}
          />
        ) : activeTab.language === 'efw' ? (
          <FormWorkspace key={activeTab.id} tab={activeTab}
            canDesign={formDesignerAvailable && !editorFailures[activeTab.id]}
            view={activeEditorChoice==='ycide.text' ? 'source' : formViews[activeTab.id] || 'design'}
            setView={view=>setFormView(activeTab.id,view)}
            selectedId={focused && selection?.kind==='control' ? selection.control.id : undefined}
            select={index=>{
              const form = activeTab.formData
              if (!form) return
              const control = form.controls[index]
              onSelectControl?.(control ? {kind:'control',control,form} : {kind:'form',form})
            }}
            update={text=>changeFormSource(activeTab.id,text)}
            restore={()=>changeFormSource(activeTab.id,activeTab.value)}
            review={()=>reviewFormDraft(activeTab)}
            save={()=>saveCurrentFile(activeTab.id)} undo={globalUndo} redo={globalRedo}
            theme={monacoThemeId} options={monacoEditorOptions} onMount={mountEditor(activeTab.id,false)}
            beforeMount={monaco=>registerEditorThemes(monaco,themeTokenValues)}>
          {activeTab.formData && <EycEditorErrorBoundary
            tabId={activeTab.id}
            onError={(tabId, error) => reportEditorFailure(tabId, 'ycide.formDesigner', '窗口设计器', error.message || '渲染出错')}
          >
          <VisualDesigner
            form={activeTab.formData}
            readOnly={!!activeTab.formDraft || !!removal || !!renameRequest}
            onRequestDelete={(ids,approved)=>setRemoval({tab:activeTab,ids,approved})}
            onChange={form => handleFormChange(activeTab.id, form)}
            onSelectControl={focused ? handleSelectControl : ignoreSelection}
            windowUnits={windowUnits}
            targetPlatform={targetPlatform}
            canvasMode={designerCanvasMode}
            externalSelectedId={!focused || selection?.form.name!==activeTab.formData.name ? undefined :
              selection.kind==='form' ? '__form__' : selection.control.id}
            onMultiSelectChange={focused ? onMultiSelectChange : undefined}
            onControlDoubleClick={(control, event) => openDesignerEvent(activeTab, control.name, event)}
            onFormDoubleClick={(form, event) => openDesignerEvent(activeTab, form.name, event, true)}
            onUndo={globalUndo}
            onOpenWindowSource={() => {
              pushNavLocation()
              return openCompanion(activeTab)
            }}
            onNavigateBack={navigateBack}
            onCanNavigateBack={canNavigateBack}
            onPreviewWindow={() => {
              const activeT = tabsRef.current.find(t => t.id === activeTabIdRef.current)
              if (activeT?.language === 'efw' && activeT.filePath) {
                onPreviewWindow?.(activeT.filePath.replace(/^.*[\\/]/, ''))
              }
            }}
            onMenuItemActivate={name => {
              if (!name) return
              pushNavLocation()
              return openCompanion(activeTab, {
                kind:'create-or-open', subName:buildEventSubName(name, '被选择'), params:[]
              })
            }}
            onMenuItemRenames={handleMenuItemRenames}
          />
          </EycEditorErrorBoundary>}
          </FormWorkspace>
        ) : isEycSourceLanguage(activeTab.language) ? (
          textMode ? (
            <div className="editor-eyc-textmode-shell">
              {problem && (
                <div className="editor-eyc-fallback-banner" role="alert">
                  <span className="editor-eyc-fallback-text">第 {problem.line} 行第 {problem.column} 列，{problem.message}</span>
                </div>
              )}
              {!problem && activeTabFallbackTextMode && (
                <div className="editor-eyc-fallback-banner" role="alert">
                  <span className="editor-eyc-fallback-text">表格模式异常，已临时切换到文本模式</span>
                  <button
                    type="button"
                    className="editor-eyc-fallback-btn"
                    onClick={() => {
                      setEycFallbackTabs(prev => {
                        const next = { ...prev }
                        delete next[activeTab.id]
                        return next
                      })
                    }}
                  >
                    重试表格模式
                  </button>
                </div>
              )}
              <div className="editor-eyc-textmode-main">
                <SourceTextEditor
                  base={activeTab.aiDiffBase}
                  key={activeTab.id}
                  path={'ycide-source:///' + encodeURIComponent(activeTab.id)}
                  keepCurrentModel
                  language="eyc"
                  value={focused ? activeTabTextModeValue : eycToYiFormat(activeTab.value)}
                  theme={monacoThemeId}
                  onChange={value => { if (value !== undefined) updateText(activeTab.id, eycToInternalFormat(value)) }}
                  onMount={(instance, monaco) => {
                    const model = instance.getModel()
                    if (model) sourceModels.current.set(activeTab.id, model)
                    mountEditor(activeTab.id)(instance, monaco)
                  }}
                  beforeMount={(monaco) => {
                    registerEycLanguage(monaco)
                    registerEditorThemes(monaco, themeTokenValues)
                  }}
                  options={monacoEditorOptions}
                  loading={
                    <div className="editor-loading">
                      <span>编辑器加载中...</span>
                    </div>
                  }
                />
              </div>
            </div>
          ) : (
            <EycEditorErrorBoundary
              tabId={activeTab.id}
              onError={(tabId, error, info) => {
                console.error('[Editor] EycTableEditor render failed, fallback to Monaco', { tabId, error, info })
                void window.api?.debug?.logRendererError({
                  source: 'EycEditorErrorBoundary',
                  message: error.message || 'EycTableEditor render failed',
                  stack: error.stack,
                  extra: {
                    tabId,
                    componentStack: info.componentStack,
                  },
                })
                setEycFallbackTabs(prev => ({ ...prev, [tabId]: true }))
              }}
            >
              <SourceSymbols tab={activeTab} resolve={forSource}>
              <SourceDecorations base={activeTab.aiDiffBase} source={activeTab.value} debug={focused ? activeDocumentDecorations : inactivePoints ? {...EMPTY_DECORATIONS,breakpointLines:inactivePoints} : EMPTY_DECORATIONS}>
              <FlowLineRendererContext.Provider value={flowLineRenderer}>
              <EycTableEditor
                ref={focused ? eycEditorRef : null}
                value={activeTab.value}
                docLanguage={activeTab.language}
                filePath={activeTab.filePath}
                editorFontFamily={editorFontFamily}
                editorFontSize={editorFontSize}
                editorLineHeight={editorLineHeight}
                freezeSubTableHeader={editorFreezeSubTableHeader}
                showMinimapPreview={editorShowMinimapPreview}
                showVarSummaryPanel={editorShowVarSummaryPanel}
                projectDir={projectDir}
                libraries={editorLibraries}
                targetArch={targetArch}
                isClassModule={/\.ecc$/i.test(activeTab.filePath || activeTab.label)}
                onClassNameRename={handleClassModuleNameRename}
                onChange={value => updateText(activeTab.id, value, true)}
                onGlobalUndo={globalUndo}
                onGlobalRedo={globalRedo}
                onNavigationStart={pushNavLocation}
                onProjectRename={projectDir && loadRenameTab ? setRenameRequest : undefined}
                onOpenDefinition={onOpenDefinition}
                onOpenDesigner={(path, name) => {
                  designerTarget.current = { path, name }
                  onOpenDefinition?.(path, 0)
                }}
                onCommandClick={onCommandClick}
                onCommandClear={onCommandClear}
                onProblemsChange={focused ? onProblemsChange : undefined}
                onCursorChange={focused ? onCursorChange : undefined}
                onRouteDeclarationPaste={handleRouteDeclarationPaste}
              />
              </FlowLineRendererContext.Provider>
              </SourceDecorations>
              </SourceSymbols>
            </EycEditorErrorBoundary>
          )
        ) : (
          <div className="editor-eyc-textmode-shell">
          {editorFailures[activeTab.id] && (
            <div className="editor-eyc-fallback-banner" role="alert">
              <span className="editor-eyc-fallback-text">
                {`「${editorFailures[activeTab.id].editorName}」出错（${editorFailures[activeTab.id].reason}），已改用文本编辑器打开`}
              </span>
              <button type="button" className="editor-eyc-fallback-btn" onClick={() => retryFailedEditor(activeTab.id)}>
                重试
              </button>
            </div>
          )}
          <div className="editor-eyc-textmode-main">
          <MonacoEditor
          path={'ycide-document:///' + encodeURIComponent(activeTab.id)}
          keepCurrentModel
          key={activeTab.id}
          language={activeTab.language}
          value={activeTab.value}
          theme={monacoThemeId}
          onChange={value => updateText(activeTab.id, value)}
          onMount={(instance, monaco) => {
            const model = instance.getModel()
            if (model) sourceModels.current.set(activeTab.id, model)
            mountEditor(activeTab.id)(instance, monaco)
          }}
          beforeMount={(monaco) => {
            // 注册 eyc 易语言
            registerEycLanguage(monaco)
            registerEditorThemes(monaco, themeTokenValues)
          }}
          options={monacoEditorOptions}
          loading={
            <div className="editor-loading">
              <span>编辑器加载中...</span>
            </div>
          }
        />
          </div>
          </div>
        )}
      </div>
      </DocumentViewContext.Provider>
    )
  }

  const pluginPopup = floating.get(pluginPage.id)?.popup
  const activePopup = activeTabId ? floating.get(activeTabId)?.popup : undefined
  useEffect(()=>{
    if (!projectDir || !loadRenameTab || !activeTab?.formData || activeTab.formDraft || !activeTab.filePath || selection?.kind!=='control' || renameRequest) return
    const control = activeTab.formData.controls.find(c=>c.id===selection.control.id)
    if (!control) return
    const view=activePopup || window
    const start=(event: KeyboardEvent)=>{
      if (event.key!=='F2' || event.isComposing || event.altKey || event.shiftKey || event.ctrlKey ||
          (event.target as HTMLElement)?.closest?.('input,textarea,[role="dialog"],[contenteditable=true]')) return
      event.preventDefault()
      event.stopPropagation()
      setRenameRequest({path:activeTab.filePath!,name:control.name,controlId:control.id})
    }
    view.addEventListener('keydown',start,true)
    return ()=>view.removeEventListener('keydown',start,true)
  },[activePopup,activeTab,selection,renameRequest,loadRenameTab,projectDir])
  useEffect(() => {
    if (!activeTabId || isToolPage(activeTabId)) return
    const popup = activePopup
    if (!popup) return
    const shortcut = (event: KeyboardEvent) => {
      if(activeTabIdRef.current!==activeTabId || event.defaultPrevented || event.isComposing)return
      dispatchKeybinding(event)
    }
    popup.addEventListener('keydown', shortcut)
    return () => popup.removeEventListener('keydown', shortcut)
  }, [activeTabId, activePopup])
  return (
    <div className={`editor editor-tabs-${tabBarPosition}${showWelcome?' showing-welcome':''}`} role="main" aria-label="代码编辑器">
      {removal && createPortal(
        <ControlRemovalDialog request={removal} units={windowUnits}
          dir={projectDir && isFileInProjectDir(removal.tab.filePath,projectDir) ? projectDir : ''}
          manifest={renameManifest} current={()=>tabsRef.current}
          load={async path=>{
            const tab=await loadRenameTab?.(path)
            return tab ? normalizeIncomingTab(tab) : null
          }}
          commit={()=>commitRemoval(removal)} close={()=>setRemoval(undefined)} />,
        floating.get(removal.tab.id)?.popup.document.body || document.body)}
      {renameRequest && projectDir && loadRenameTab && createPortal(
        <ProjectRenameDialog request={renameRequest} dir={projectDir} manifest={renameManifest}
          current={()=>tabsRef.current} units={windowUnits} platform={targetPlatform}
          reserved={moduleCommands(referencedModules).map(c=>c.name)}
          load={async path=>{
            const tab=await loadRenameTab(path)
            return tab ? normalizeIncomingTab(tab) : null
          }}
          commit={changes=>publishRename({kind:'batch',changes},'apply')}
          close={()=>setRenameRequest(undefined)} />,
        activePopup?.document.body || document.body)}
      {showWelcome && welcomePage}
      {!current && !showWelcome && renderPage(null)}
      {current && current !== pluginTab && isToolPage(current.id) && renderPage(current)}
      {pluginTab && <PluginManagerDialog visible={current === pluginTab || !!pluginPopup} popup={pluginPopup} onActivate={() => setActiveTabId(pluginPage.id)} />}
      {pages.map(tab => {
        const popup = floating.get(tab.id)?.popup
        if (!popup || popup.closed) return null
        return createPortal(
          <EditorWindow.Provider value={popup}>
            <div className="editor-floating-header">
              <span>{tab.label}{isModified(tab) ? ' ●' : ''}</span>
              <button type="button" onClick={() => dock(tab.id)}>停靠到主窗口</button>
            </div>
            {tab !== pluginTab && renderPage(tab)}
          </EditorWindow.Provider>, popup.document.body, tab.id)
      })}

      <DocumentWindows pages={pages} docked={docked} current={current} activeId={activeTabId}
        tool={isToolPage} modified={isModified} floating={floating} dock={dock} detach={detach}
        select={switchTab} deactivate={()=>setActiveTabId(null)} close={closeTabWithPrompt}
        keepAlive={tab=>pickEditor(tab.language,editorEntries,editorChoiceTabs[tab.id])?.ui.type==='web'}
        renderPage={renderPage}>
      {(minimized,choose,names)=><TabStrip
        selection={mdi ? activeTabId ?? undefined : current?.id}
        className={'editor-tabs'+(mdi && !minimized.size && !pages.some(t=>isToolPage(t.id)) ? ' mdi-file-tabs' : '')}
        role="tablist"
        aria-label="打开的文件"
        onContextMenu={(e) => handleTabContextMenu(e, activeTabId)}
      >
        {docked.map((tab, index) => (
          <button
            key={tab.id}
            className={`editor-tab ${tab.id === (mdi?activeTabId:current?.id) ? 'active' : ''}`}
            data-minimized={minimized.has(tab.id)}
            role="tab"
            aria-selected={tab.id === (mdi ? activeTabId : current?.id)}
            data-tab-index={index}
            {...gestures(tab.id, isToolPage(tab.id) ? undefined : reorderDocument)}
            onKeyDown={event => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
              const vertical = tabBarPosition === 'left' || tabBarPosition === 'right'
              const forward = event.key === (vertical ? 'ArrowDown' : 'ArrowRight')
              if (!forward && event.key !== (vertical ? 'ArrowUp' : 'ArrowLeft')) return
              event.preventDefault()
              event.stopPropagation()
              const target = index + (forward ? 1 : -1)
              if (event.altKey) {
                if (docked[target]) reorderDocument(tab.id, docked[target].id)
                const button = event.currentTarget
                requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
              } else {
                const next = (target + docked.length) % docked.length
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.editor-tab')[next]?.focus()
                choose(docked[next].id)
              }
            }}
            onClick={() => choose(tab.id)}
            onPointerDownCapture={e => {
              if (e.button === 2) menuLocation.current = tab.id === activeTabIdRef.current
                ? eycEditorRef.current?.captureLocation() : undefined
            }}
            onContextMenu={(e) => handleTabContextMenu(e, tab.id)}
            title={(tab.filePath || tab.label) + (isToolPage(tab.id)
              ? ' · 双击或拖出以独立显示' : ' · 拖动或 Alt + 方向键排序，双击或拖出以独立显示')}
          >
            <span className="editor-tab-icon">
              <TabIcon name={tab === themeTab ? 'color-picker' : tab === libraryTab ? 'library-manager' : tab === pluginTab ? 'extension' : fileIconKey(tab.filePath || tab.id, tab.language) ?? 'text'}>
              {tab === themeTab ? <Icon name="color-picker" /> : tab === libraryTab ? <Icon name="library-manager" /> : tab === pluginTab ? <Icon name="extension" /> : <FileIcon icon={fileIconKey(tab.filePath || tab.id, tab.language) ?? 'text'} />}
              </TabIcon>
            </span>
            <span className={`editor-tab-label ${getTabLabelClass(tab.language)}`}>{names.get(tab.id)}</span>
            {isEycSourceLanguage(tab.language) && (
              <SourceVersionLabel source={tab.value} />
            )}
            {isModified(tab) && (
              <span
                className={`editor-tab-modified${tab.aiModified ? ' editor-tab-modified-ai' : ''}`}
                title={tab.aiModified ? '未保存更改（AI 修改）' : '未保存更改'}
              >●</span>
            )}
            <span
              className="editor-tab-close"
              aria-label={`关闭 ${tab.label}`}
              onClick={(e) => closeTab(e, tab.id)}
            >×</span>
          </button>
        ))}
      </TabStrip>}
      </DocumentWindows>

      {tabContextMenu && (
        <div
          className="editor-tab-context-menu"
          onClick={e => e.stopPropagation()}
          onContextMenu={e => e.preventDefault()}
        >
          <button
            type="button"
            className="editor-tab-context-item"
            onClick={toggleTabBarPosition}
          >
            {tabBarPosition === 'bottom' ? '将文件标签移到编辑器上边' : '将文件标签移到编辑器下边'}
          </button>
          {contextMenuTab && sourceVersion && (
            <button type="button" className="editor-tab-context-item"
              disabled={!!sourceVersion.diagnostics.length}
              title={sourceVersion.diagnostics[0]?.message ?? '只修改当前文件的版本声明'}
              onClick={() => {
                setTabContextMenu(null)
                const current = tabsRef.current.find(t => t.id === contextMenuTab.id)
                if (!current) return
                const location = menuLocation.current
                menuLocation.current = undefined
                let shift = 0
                requestVersionChange(current.value, sourceVersion.version === 3 ? 2 : 3,
                  message => window.confirm(message), (before, after) => {
                    if (!parseSourceVersion(before).declaration) shift = 1
                    updateText(current.id, after, true)
                  })
                if (current.id !== activeTabIdRef.current) return
                requestAnimationFrame(() => {
                  if (current.id !== activeTabIdRef.current || document.activeElement !== document.body) return
                  if (contextMenuTabUseTextMode) monacoEditors.current.get(current.id)?.focus()
                  else if (location?.selection) eycEditorRef.current?.restoreLocation({...location, line: location.line + shift})
                })
              }}>
              切换到语言版本 {sourceVersion.version === 3 ? 2 : 3}
            </button>
          )}
          {contextMenuTabIsEyc && eycTableAvailable && (
            <button
              type="button"
              className="editor-tab-context-item"
              onClick={toggleContextMenuTabEditorMode}
            >
              {contextMenuTabUseTextMode ? '切换为表格模式' : '切换为文本模式'}
            </button>
          )}
          {/* 打开方式：插件提供的其它编辑器（设计稿 §6.3） */}
          {contextMenuTab && contextMenuEditors.length > 1 && contextMenuEditors.map(entry => {
            const current = editorChoiceTabs[contextMenuTab.id]
              ?? (contextMenuTabIsEyc ? (contextMenuTabUseTextMode ? 'ycide.text' : 'ycide.eycTable') : pickEditor(contextMenuTab.language, editorEntries)?.id)
            return (
              <button
                key={entry.id}
                type="button"
                className="editor-tab-context-item"
                onClick={() => chooseEditorForTab(contextMenuTab.id, contextMenuTab.language, entry)}
              >
                {`${current === entry.id ? '✓ ' : ''}打开方式：${entry.displayName}`}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
})

/** 根据语言返回标签文字样式 */
function getTabLabelClass(language: string): string {
  const classMap: Record<string, string> = {
    eyc: 'tab-label-eyc',
    egv: 'tab-label-egv',
    ecs: 'tab-label-ecs',
    edt: 'tab-label-edt',
    ell: 'tab-label-ell',
    erc: 'tab-label-resource',
    efw: 'tab-label-efw',
    typescript: 'tab-label-ts',
    javascript: 'tab-label-js',
    html: 'tab-label-html',
    css: 'tab-label-css',
    json: 'tab-label-json',
    python: 'tab-label-python',
  }
  return classMap[language] || 'tab-label-default'
}

export default Editor

function SourceVersionLabel({ source }: { source: string }) {
  const parsed = useMemo(() => parseSourceVersion(source), [source])
  return <span title={parsed.diagnostics[0]?.message ?? '当前文件的语言版本，右键标签可切换'}>
    {parsed.diagnostics.length ? 'V?' : 'V' + parsed.version}
  </span>
}
