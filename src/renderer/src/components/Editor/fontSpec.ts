import type { FontSpec } from '../../../../shared/fontSpec'
export * from '../../../../shared/fontSpec'

// COLORREF(0xBBGGRR) ↔ CSS/hex —— 单一真源在 src/shared/colorNames，这里 re-export 供既有导入者复用。
export { colorrefToHex, hexToColorref } from '../../../../shared/colorNames'
import { colorrefToHex } from '../../../../shared/colorNames'

// 常用中英文字体（自绘字体选择器的候选；系统未装的字体运行时会回退到相近字体）。
export const COMMON_FONT_FAMILIES = [
  '宋体', '新宋体', '微软雅黑', '黑体', '楷体', '仿宋', '等线', '幼圆',
  'Arial', 'Times New Roman', 'Courier New', 'Consolas', 'Tahoma', 'Segoe UI', 'Verdana',
]

export function stringifyFontSpec(f: FontSpec): string {
  return JSON.stringify(f)
}

export function formatFontSummary(f: FontSpec | null): string {
  if (!f) return '（默认字体）'
  const parts: string[] = []
  if (f.bold) parts.push('粗')
  if (f.italic) parts.push('斜')
  if (f.underline) parts.push('下划线')
  if (f.strikeout) parts.push('删除线')
  return `${f.name} ${f.size}${parts.length ? ' ' + parts.join('/') : ''}`
}

// 字体 → CSS 声明（设计器预览用）。
export function fontSpecToCss(f: FontSpec | null): {
  fontFamily?: string
  fontSize?: string
  fontWeight?: string
  fontStyle?: string
  textDecoration?: string
  color?: string
} {
  if (!f) return {}
  const deco: string[] = []
  if (f.underline) deco.push('underline')
  if (f.strikeout) deco.push('line-through')
  return {
    fontFamily: `"${f.name}"`,
    // 磅→px 近似（96dpi：1pt ≈ 1.333px）
    fontSize: `${Math.round(f.size * 96 / 72)}px`,
    fontWeight: f.bold ? '700' : '400',
    fontStyle: f.italic ? 'italic' : 'normal',
    textDecoration: deco.length ? deco.join(' ') : 'none',
    ...(typeof f.color === 'number' ? { color: colorrefToHex(f.color) } : {}),
  }
}
