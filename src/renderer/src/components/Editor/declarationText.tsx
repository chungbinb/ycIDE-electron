import type { ReactNode } from 'react'
import type { CellData } from './eycTableModel'

/** The editor, read-only previews and minimap use the same tick glyph. */
export function renderDeclarationText(cell: Pick<CellData, 'cls' | 'text'>): ReactNode {
  if (cell.cls !== 'eTickcolor' || cell.text !== '√') return cell.text || '\u00A0'
  return (
    <svg className="eyc-checkmark" viewBox="0 0 16 16" role="img" aria-label="已勾选"
      fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 8.2 6.2 12 13.5 4" />
    </svg>
  )
}
