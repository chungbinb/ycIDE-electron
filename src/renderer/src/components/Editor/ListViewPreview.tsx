interface ListViewPreviewProps {
  properties: Record<string, unknown>
  background: string
  color: string
  textBackground?: string
}

const views = ['large-icon', 'small-icon', 'list', 'report'] as const
const viewLabels = ['大图标列表框', '小图标列表框', '普通列表框', '报表列表框']
const borders = ['none', '2px inset #c0c0c0', '2px outset #c0c0c0', '1px inset #c0c0c0', '2px ridge #c0c0c0', '1px solid #828790']
const isTrue = (value: unknown): boolean => value === true || value === '真' || value === 1

/** 设计时用示例表项区分视图布局；示例不会写入窗体或运行时表项。 */
export default function ListViewPreview({ properties, background, color, textBackground }: ListViewPreviewProps): React.JSX.Element {
  const kind = Number(properties['类型'] ?? 0)
  const view = views[kind] ?? views[0]
  const report = view === 'report'
  const rawColumns = properties['列']
  const columns = Array.isArray(rawColumns) ? rawColumns.flatMap((column: unknown) => {
    if (!column || typeof column !== 'object' || !('title' in column) || typeof column.title !== 'string') return []
    const width = 'width' in column ? Number(column.width) : 100
    const align = 'align' in column ? Number(column.align) : 0
    return [{ title: column.title, width: Number.isFinite(width) ? Math.min(4096, Math.max(0, width)) : 100,
      align: align === 1 ? 'right' as const : align === 2 ? 'center' as const : 'left' as const }]
  }) : []
  const showRows = !report || columns.length > 0
  return (
    <div className="vd-preview vd-preview-listview" data-view={view}
      data-align-left={Number(properties['图标对齐方式']) === 1}
      data-wrap={properties['标题自动换行'] === undefined || isTrue(properties['标题自动换行'])}
      data-grid={report && isTrue(properties['显示表格线'])}
      aria-label={viewLabels[views.indexOf(view)] + '设计预览'}
      style={{ background, color, border: borders[Number(properties['边框'] ?? 0)] ?? borders[0] }}>
      {report && !isTrue(properties['无表头']) && (
        <div className="vd-preview-listview-header">
          {columns.map((column, index) => <span key={index} style={{ width: column.width, textAlign: column.align }}>{column.title}</span>)}
        </div>
      )}
      {showRows && <div className="vd-preview-listview-items" title="设计预览示例">
        {[0, 1, 2].map(index => (
          <div key={index} className="vd-preview-listview-item">
            {report ? columns.map((column, columnIndex) => (
              <span key={columnIndex} className="vd-preview-listview-cell" style={{ width: column.width, textAlign: column.align, background: textBackground }}>
                {columnIndex === 0 ? '表项 ' + (index + 1) : ''}
              </span>
            )) : <>
              {isTrue(properties['是否有检查框']) && <span className="vd-preview-listview-check" />}
              <span className="vd-preview-listview-icon" aria-hidden="true" />
              <span className="vd-preview-listview-caption" style={{ background: textBackground }}>表项 {index + 1}</span>
            </>}
          </div>
        ))}
      </div>}
    </div>
  )
}
