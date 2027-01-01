import type { CompletionItem } from './editorCoreUtils'
import { isEnglishMatch, matchScore } from '../../utils/pinyin'

export interface AcDisplayItem {
  cmd: CompletionItem
  engMatch: boolean
  isMore?: boolean
  remainCount?: number
  hiddenItems?: AcDisplayItem[]
}

// 将完整补全列表分页，尾部注入“更多”占位项。
export function paginateCompletionDisplayItems(fullMatches: AcDisplayItem[], pageSize: number): AcDisplayItem[] {
  if (fullMatches.length <= pageSize) return fullMatches

  const hiddenItems = fullMatches.slice(pageSize)
  return [
    ...fullMatches.slice(0, pageSize),
    {
      cmd: {
        name: '...',
        englishName: '',
        description: '双击显示剩余项',
        returnType: '',
        category: '补全提示',
        libraryName: '',
        isMember: false,
        ownerTypeName: '',
        params: [],
      },
      engMatch: false,
      isMore: true,
      remainCount: hiddenItems.length,
      hiddenItems,
    },
  ]
}

const scopeRank = new Map([['局部变量', 5], ['参数', 5], ['程序集变量', 4], ['窗口组件', 3], ['全局变量', 2], ['子程序', 1]])
const usage = new Map<string, number>()
function completionKey(item: CompletionItem) {
  return [item.libraryName, item.ownerTypeName, item.category, item.name].join('\0')
}
export function recordCompletion(item: CompletionItem) {
  const key = completionKey(item)
  const count = usage.get(key) ?? 0
  usage.delete(key)
  usage.set(key, count + 1)
  if (usage.size > 512) usage.delete(usage.keys().next().value!)
}

interface BuildCompletionMatchesParams {
  expectedType?: string
  sourceList: CompletionItem[]
  word: string
  isClassNameCellEdit: boolean
  isTypeCellEdit: boolean
  hashMode: boolean
  allowEmptyWord: boolean
}

// 对候选项打分、排序并生成展示态（含英文别名命中标记）。
export function buildCompletionMatches(params: BuildCompletionMatchesParams): AcDisplayItem[] {
  const {
    sourceList,
    word,
    isClassNameCellEdit,
    isTypeCellEdit,
    hashMode,
    allowEmptyWord,
  } = params

  const shouldAllowByEmptyWord = isClassNameCellEdit || isTypeCellEdit || hashMode || allowEmptyWord

  return sourceList
    .map(cmd => {
      const score = shouldAllowByEmptyWord
        ? (word.length === 0 ? (cmd.name.length > 0 ? 1 : 0) : matchScore(word, cmd.name, cmd.englishName))
        : matchScore(word, cmd.name, cmd.englishName)
      const type = params.expectedType && cmd.returnType === params.expectedType ? 1 : 0
      const scope = scopeRank.get(cmd.category) ?? 0
      return { cmd, score, type, scope, count: score ? usage.get(completionKey(cmd)) ?? 0 : 0 }
    })
    .filter(m => m.score > 0)
    .sort((a, b) => b.score - a.score || b.type - a.type || b.scope - a.scope || b.count - a.count || a.cmd.name.length - b.cmd.name.length)
    .map(m => ({
      cmd: m.cmd,
      engMatch: !isTypeCellEdit
        && !isClassNameCellEdit
        && !hashMode
        && isEnglishMatch(word, m.cmd.englishName)
        && !m.cmd.name.includes(word),
    }))
}

export function computeCompletionPopupPosition(input: HTMLInputElement, value: string, wordStart: number, scale = 1): { left: number; top: number; leftOffset: number } {
  // 与输入框字体保持一致，估算到当前词起点的像素偏移。
  const rect = input.getBoundingClientRect()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  let leftOffset = 0
  if (ctx) {
    ctx.font = getComputedStyle(input).font || '13px Consolas, "Microsoft YaHei", monospace'
    leftOffset = ctx.measureText(value.slice(0, wordStart)).width
  }
  // 编辑器根节点用 zoom 缩放（eycScale），弹窗 fixed 坐标会被 zoom 再放大一次，
  // 而 rect 已是放大后的视口坐标——写入前必须反向缩放补偿（同右键菜单的处理）。
  const safeScale = Math.max(scale, 0.01)
  return {
    left: (rect.left + leftOffset) / safeScale,
    top: (rect.bottom + 2) / safeScale,
    leftOffset,
  }
}
