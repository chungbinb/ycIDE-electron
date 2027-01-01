import { Fragment, memo, useMemo, useState, type ReactNode } from 'react'
import { diffWordsWithSpace } from 'diff'
import { lineText, type ChangeBlock, type ChangeReview } from '../../../../shared/changeReview'
import { renderDeclarationText } from '../Editor/declarationText'
import type { TblRow } from '../Editor/eycTableModel'
import {
  sameDeclaration, sameHeader, sourceSpans,
  type ReviewDeclaration, type ReviewSource, type ReviewSources,
} from './reviewSource'

interface Line {
  index: number
  raw: string
  side?: 'del' | 'add'
  parts?: ReturnType<typeof diffWordsWithSpace>
  source?: ReviewSource
  declaration?: ReviewDeclaration
  opposite?: ReviewDeclaration
}
type Pair = [Line | undefined, Line | undefined]

function lineContent({ raw, source, side, parts, index }: Line, syntax = true) {
  const text = lineText(raw)
  if (!source || !syntax) {
    return parts ? parts.map((part, i) => {
      if (side === 'del' ? part.added : part.removed) return null
      return part.added || part.removed ? <mark key={i}>{part.value}</mark> : part.value
    }) : text
  }

  // Word boundaries and syntax tokens are independent. Walk both in order
  // instead of tokenizing individual slices of strings, numbers and comments.
  const tokens = sourceSpans(text, source, index)
  const pieces = parts?.filter(p => side === 'del' ? !p.added : !p.removed)
  const nodes: ReactNode[] = []
  let t = 0, offset = 0
  for (const piece of pieces ?? [{ value: text, added: false, removed: false }]) {
    let remaining = piece.value.length
    const content: ReactNode[] = []
    while (remaining && t < tokens.length) {
      const { text: value, cls } = tokens[t]
      const end = Math.min(value.length, offset + remaining)
      content.push(<span key={t} className={cls || undefined}>{value.slice(offset, end)}</span>)
      remaining -= end - offset
      offset = end
      if (offset === value.length) { t++; offset = 0 }
    }
    nodes.push(piece.added || piece.removed ? <mark key={nodes.length}>{content}</mark>
      : <Fragment key={nodes.length}>{content}</Fragment>)
  }
  return nodes
}

function CodeCell({ line }: { line?: Line }) {
  if (!line) return <div className="review-cell blank" />
  return <div className={'review-cell ' + (line.side || '')}>
    <span aria-hidden="true">{line.index + 1}</span>
    <code>{lineContent(line)}{!/[\r\n]$/.test(line.raw) && <small>末尾无换行</small>}</code>
  </div>
}

function DeclarationTable({ lines }: { lines: Line[] }) {
  let previous: TblRow | undefined
  const rows: ReactNode[] = []
  for (const line of lines) {
    const { declaration, opposite, index, side, raw } = line
    if (!declaration) continue
    const key = (side || 'context') + '-' + index
    const fields = declaration.rows
    const columnCount = fields[0].data.cells.reduce((n, cell) => n + (cell.colSpan || 1), 0)
    const rawVisible = side && (fields.some(row => row.data.cells.some(cell => cell.longText)) ||
      (opposite && sameDeclaration(declaration, opposite)))
    fields.forEach(({ header, data }, r) => {
      if (!previous || !sameHeader(previous, header)) {
        rows.push(<tr key={key + '-header-' + r} className="eyc-hdr-row">
          <td className="review-gutter" aria-hidden="true" />
          {header.cells.map((cell, i) => <th className={'Rowheight ' + cell.cls} scope="col" key={i}
            colSpan={cell.colSpan}>{cell.text}</th>)}
        </tr>)
      }
      previous = header
      const other = opposite?.rows[r]
      const comparable = other && sameHeader(header, other.header)
      rows.push(<tr key={key + '-data-' + r} className={'review-data-row ' + (side || '')}
        data-source-line={index + 1} title={lineText(raw)}>
        <td className="review-gutter" aria-hidden="true">{r ? '' : index + 1}</td>
        {data.cells.map((cell, i) => {
          const peer = comparable ? other.data.cells[i]?.text : undefined
          const changed = peer !== undefined && peer !== cell.text
          const content = <span className={cell.cls}>{renderDeclarationText(cell)}</span>
          return <td key={i} colSpan={cell.colSpan} data-field={cell.fieldIdx}
            className={'Rowheight' + (cell.align ? ' eyc-cell-align-center' : '') + (changed ? ' review-field-change' : '')}>
            {changed ? <span className="review-field">
              {/* Reserve the same space on both sides, including wrapped notes.
                  The measuring glyphs are not part of selected/copied text. */}
              <span aria-hidden="true" className="review-measure" data-value={peer} />
              {cell.text.trim() ? <mark>{content}</mark> : content}
            </span> : content}
          </td>
        })}
      </tr>)
    })
    // Different source may have the same display (quotes, spaces or a hidden
    // flag). Never let a lossy table transformation conceal that change.
    if (rawVisible || !/[\r\n]$/.test(raw)) {
      rows.push(<tr key={key + '-raw'} className={'review-original ' + (side || '')}>
        <td className="review-gutter" aria-hidden="true" />
        <td colSpan={columnCount}>{rawVisible && <code>{lineContent(line, false)}</code>}
          {!/[\r\n]$/.test(raw) && <small>末尾无换行</small>}</td>
      </tr>)
    }
  }
  return <div className="review-cell review-declarations">
    <table className="eyc-decl-table" aria-label="声明对比"><tbody>{rows}</tbody></table>
  </div>
}

function displayCell(lines: Line[]) {
  if (!lines[0]?.declaration) return <CodeCell line={lines[0]} />
  return <DeclarationTable lines={lines} />
}

function displayRows(pairs: Pair[], split: boolean) {
  const output: ReactNode[] = []
  for (let i = 0; i < pairs.length;) {
    const [a, b] = pairs[i]
    // Keep headers, parameters and fields in their original table so colSpans
    // and column widths line up. A new hunk always starts with its own header.
    let end = i + 1
    if ((a?.declaration || b?.declaration) && (!a || a.declaration) && (!b || b.declaration)) {
      while (end < pairs.length && pairs[end].every((line, j) => {
        const start = pairs[i][j]
        return start ? line?.declaration?.block === start.declaration?.block : !line
      })) end++
    }
    const group = pairs.slice(i, end)
    const left = group.flatMap(([line]) => line ? [line] : [])
    const right = group.flatMap(([,line]) => line ? [line] : [])
    output.push(<div className="review-pair" key={i}>
      {split && displayCell(left)}
      {displayCell(right)}
    </div>)
    i = end
  }
  return output
}

interface Props {
  block: ChangeBlock
  review: ChangeReview
  index: number
  split: boolean
  sources?: ReviewSources
}

export const BlockRows = memo(function BlockRows({ block, review, index, split, sources }: Props) {
  const [limit, setLimit] = useState(100)
  const { oldAt: a, newAt: b, removed, added } = block
  const highlights = useMemo(() => {
    if (removed.length !== added.length || removed.length > 300) return []
    return removed.slice(0, limit).map((line, i) => line.length + added[i].length > 2048 ? undefined :
      diffWordsWithSpace(lineText(line), lineText(added[i]), { maxEditLength: 40, timeout: 2 }))
  }, [removed, added, limit])
  const prev = review.blocks[index - 1], next = review.blocks[index + 1]
  const lead = prev ? Math.min(2, Math.floor((a - prev.oldAt - prev.removed.length) / 2)) : Math.min(2, a)
  const tail = next ? Math.min(2, Math.ceil((next.oldAt - a - removed.length) / 2)) : Math.min(2, review.before.length - a - removed.length)
  const line = (version: 'before' | 'after', at: number): Line => {
    const source = sources?.[version]
    return { index: at, raw: review[version][at], source, declaration: source?.declarations.get(at) }
  }
  const pairs: Pair[] = []
  function context(left: number, right: number) {
    pairs.push([split ? line('before', left) : undefined, line('after', right)])
  }

  // Include the unchanged procedure signature even if the edit is far below
  // the two context lines. It is only a heading, never an extra selectable edit.
  if (sources) {
    // A zero-length side may point at the next procedure, or at EOF.
    const oldSub = sources.before.procedures[removed.length ? a : a - 1]
    const newSub = sources.after.procedures[added.length ? b : b - 1]
    if (oldSub !== undefined && newSub !== undefined && oldSub < a - lead && newSub < b - lead &&
        lineText(review.before[oldSub]) === lineText(review.after[newSub])) {
      context(oldSub, newSub)
    }
  }
  for (let i = lead; i > 0; i--) context(a - i, b - i)
  const length = Math.max(removed.length, added.length)
  const additions: Pair[] = []
  for (let i = 0; i < Math.min(limit, length); i++) {
    const oldLine = i < removed.length ? line('before', a + i) : undefined
    const newLine = i < added.length ? line('after', b + i) : undefined
    if (oldLine) {
      oldLine.side = 'del'
      oldLine.parts = highlights[i]
      oldLine.opposite = newLine?.declaration
    }
    if (newLine) {
      newLine.side = 'add'
      newLine.parts = highlights[i]
      newLine.opposite = oldLine?.declaration
    }
    if (split) pairs.push([oldLine, newLine])
    else {
      if (oldLine) pairs.push([undefined, oldLine])
      if (newLine) additions.push([undefined, newLine])
    }
  }
  pairs.push(...additions)
  if (length <= limit) {
    for (let i = 0; i < tail; i++) context(a + removed.length + i, b + added.length + i)
  }
  return <>
    {displayRows(pairs, split)}
    {length > limit && <button className="review-more" onClick={() => setLimit(n => n + 300)}>继续显示剩余 {length-limit} 行</button>}
  </>
})
