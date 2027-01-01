import { lineText, type ChangeReview } from '../../../../shared/changeReview'
import { canEditAsTable } from '../../../../shared/languageVersion'
import { buildBlocks, parseLines } from '../Editor/eycBlocks'
import { variableNamesByLine } from '../Editor/editorDiagnosticsShared'
import type { RenderBlock, TblRow } from '../Editor/eycTableModel'
import { colorize, type Span } from '../Editor/editorCoreUtils'

export interface ReviewDeclaration {
  block: RenderBlock
  rows: { header: TblRow; data: TblRow }[]
}

export interface ReviewSource {
  declarations: Map<number, ReviewDeclaration>
  procedures: (number | undefined)[]
  variables: ReturnType<typeof variableNamesByLine>
  functions: Set<string>
}

export interface ReviewSources { before: ReviewSource; after: ReviewSource }

// Parse each revision in full, before slicing it into hunks. For example,
// .参数 is a different row in a DLL declaration than in a procedure.
function indexSource(text: string, path: string): ReviewSource {
  const declarations = new Map<number, ReviewDeclaration>()
  const parsed = parseLines(text)
  const variables = variableNamesByLine(parsed, new Set())
  const functions = new Set<string>()
  let procedure: number | undefined
  const procedures = parsed.map((line, i) => {
    if (line.type === 'sub') {
      procedure = i
      if (line.fields[0]) functions.add(line.fields[0])
    } else if (line.type === 'assembly' || line.type === 'dll' || line.type === 'dataType') {
      procedure = undefined
    }
    return procedure
  })
  for (const block of buildBlocks(text, /\.ecc$/i.test(path), /\.erc$/i.test(path))) {
    if (block.kind !== 'table') continue
    let header: TblRow | undefined
    for (const row of block.rows) {
      if (row.isHeader) { header = row; continue }
      // Ignore placeholders inserted by the editable table for incomplete
      // declarations. Only actual source rows can be included in a patch.
      if (!header || !row.cells.some(cell => cell.fieldIdx !== undefined)) continue
      let entry = declarations.get(row.lineIndex)
      if (!entry) {
        entry = { block, rows: [] }
        declarations.set(row.lineIndex, entry)
      }
      entry.rows.push({ header, data: row })
    }
  }
  return { declarations, variables, functions, procedures }
}

export function reviewSources(path: string, review: ChangeReview): ReviewSources | undefined {
  // A generated file with hundreds of thousands of lines should retain the
  // paged line preview without allocating editor objects for both revisions.
  if (!/\.(eyc|ecc|egv|ecs|edt|ell|erc)$/i.test(path) || !review.blocks.length || review.collapsed ||
      Math.max(review.before.length, review.after.length) > 30000) return
  const before = review.before.map(lineText).join('\n'), after = review.after.map(lineText).join('\n')
  if (!canEditAsTable(before) || !canEditAsTable(after)) return
  return { before: indexSource(before, path), after: indexSource(after, path) }
}

export function sameHeader(a: TblRow, b: TblRow) {
  return a === b || (a.cells.length === b.cells.length &&
    a.cells.every((cell, i) => cell.text === b.cells[i].text && cell.colSpan === b.cells[i].colSpan))
}

export function sameDeclaration(a: ReviewDeclaration, b: ReviewDeclaration) {
  return a.rows.length === b.rows.length && a.rows.every(({header, data}, i) =>
    sameHeader(header, b.rows[i].header) &&
    data.cells.every((cell, j) => cell.text === b.rows[i].data.cells[j]?.text))
}

// Use the editor lexer for colors only. In a review the exact characters,
// including tabs, spaces before a comment and flow markers, always win.
export function sourceSpans(text: string, source: ReviewSource, index: number): Span[] {
  const plain = [{ text, cls: '' }]
  if (!text.trim() || text.length > 4096) return plain
  const spans: Span[] = []
  let offset = 0
  for (const token of colorize(text.trimStart())) {
    if (!token.text.trim()) continue
    const start = text.indexOf(token.text, offset)
    if (start < 0) return plain
    if (start > offset) spans.push({ text: text.slice(offset, start), cls: '' })
    const { text: value, cls } = token
    const color = cls === 'assignTarget' || (!cls && source.variables[index]?.has(value)) ? 'Variablescolor'
      : cls === 'funccolor' && source.functions.has(value) ? 'eyc-subrefcolor'
      : !cls && /^[0-9０-９]+(?:[.．][0-9０-９]+)?$/.test(value) ? 'eyc-numcolor' : cls
    spans.push({ text: value, cls: color })
    offset = start + value.length
  }
  if (offset < text.length) spans.push({ text: text.slice(offset), cls: '' })
  return spans
}
