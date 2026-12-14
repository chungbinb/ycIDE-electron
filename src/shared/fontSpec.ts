// 控件「字体」属性的共享数据模型与解析（面板选择器、设计器预览、导出均复用）。
// 字体值以 JSON 字符串形式存放在控件 properties['字体'] 里；空串/未设 = 使用默认字体。

export interface FontSpec {
  name: string
  size: number          // 磅（point）
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikeout?: boolean
  color?: number        // 文本颜色 COLORREF(0xBBGGRR)；undefined = 默认文本色
}

export const DEFAULT_FONT_NAME = '宋体'
export const DEFAULT_FONT_SIZE = 9

export function parseFontSpec(value: unknown): FontSpec | null {
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return null
  try {
    const o = JSON.parse(value) as Partial<FontSpec>
    if (o && typeof o === 'object' && typeof o.name === 'string' && o.name.trim()) {
      return {
        name: o.name.trim(),
        size: Number.isFinite(o.size) && (o.size as number) > 0 ? Math.round(o.size as number) : DEFAULT_FONT_SIZE,
        bold: !!o.bold,
        italic: !!o.italic,
        underline: !!o.underline,
        strikeout: !!o.strikeout,
        color: typeof o.color === 'number' && o.color >= 0 ? Math.floor(o.color) : undefined,
      }
    }
  } catch { /* 非法 JSON → 视为未设 */ }
  return null
}
