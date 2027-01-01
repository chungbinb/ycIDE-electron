import type { WindowControlIdentity } from './plugin/windowControls'

export interface ListViewColumn {
  title: string
  width: number
  /** iext 插入列的参数顺序为左、中、右。 */
  align: 0 | 1 | 2
  image: number
  right: boolean
}

export type ListViewProperties = Record<string, unknown>

export function isListView(control: WindowControlIdentity): boolean {
  const library = control.libraryId?.replace(/^ycide\./, '')
  if (library && library !== 'iext') return false
  if (control.typeId !== undefined) return library === 'iext' && control.typeId === 'ListView'
  return control.type === '超级列表框' || control.type === 'ListView'
}

export const listViewDefaults = {
  边框: 1, 文本颜色: 0, 文本背景色: 0xffffff, 背景颜色: 0xffffff,
  图标对齐方式: 0, 自动排列图标: true, 标题自动换行: true,
  无表头: false, 表头可单击: true, 整行选择: false, 显示表格线: false, 表列可拖动: false,
  热点跟踪: false, 手形指针: true, 标注非热点: false, 标注热点: false, 允许编辑: false,
  排序方式: 0, 是否有检查框: false, 平面滚动条: false, 单一选择: true, 现行选中项: -1, 始终显示选择项: false,
} as const

export function listViewFlag(value: unknown): boolean {
  return value === true || value === '真' || value === 1 || value === '1' || value === 'true'
}

function integer(value: unknown, fallback: number, min: number, max: number): number {
  if (value == null || value === '') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max,Math.max(min,Math.trunc(n))) : fallback
}

/** 老版属性面板把报表列保存为 JSON 文本，导入器则保存为列数组。无效输入不能覆盖有效列。 */
function parseColumns(raw: unknown): ListViewColumn[] | undefined {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { return undefined }
  }
  if (!Array.isArray(raw)) return undefined
  const result: ListViewColumn[] = []
  for (const column of raw) {
    if (!column || typeof column.title !== 'string') return undefined
    const align = Number(column.align)
    result.push({
      title: column.title, width: integer(column.width, 100, 0, 32767),
      align: align === 1 || align === 2 ? align : 0,
      image: integer(column.image, -1, -1, 2147483647), right: listViewFlag(column.right),
    })
  }
  return result
}

/** undefined 表示有列数据但格式损坏。缺少设置和主动清空都返回空数组。 */
export function readListViewColumns(properties: ListViewProperties): ListViewColumn[] | undefined {
  const { 报表列, 列 } = properties
  if ((报表列 == null || 报表列 === '') && (列 == null || 列 === '')) return []
  return parseColumns(报表列) ?? parseColumns(列)
}

export function listViewColumns(properties: ListViewProperties): ListViewColumn[] {
  return readListViewColumns(properties) ?? []
}

export function listViewType(properties: ListViewProperties, columns = listViewColumns(properties)): number {
  const type = properties.类型
  if (type != null && type !== '' && [0,1,2,3].includes(Number(type))) return Number(type)
  return columns.length ? 3 : 0
}

export function listViewDefault(name: string): number | boolean | undefined {
  return Object.prototype.hasOwnProperty.call(listViewDefaults, name) ? listViewDefaults[name as keyof typeof listViewDefaults] : undefined
}
