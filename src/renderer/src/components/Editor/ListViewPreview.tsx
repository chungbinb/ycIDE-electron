import { listViewColumns, listViewDefaults, listViewFlag as isTrue, listViewType } from '../../../../shared/listView'

interface ListViewPreviewProps {
  properties: Record<string, unknown>
  background: string
  color: string
  textBackground?: string
}

const views = ['large-icon', 'small-icon', 'list', 'report'] as const
const viewLabels = ['大图标列表框', '小图标列表框', '普通列表框', '报表列表框']
const borders = ['none', '2px inset #c0c0c0', '2px outset #c0c0c0', '1px inset #c0c0c0', '2px ridge #c0c0c0', '1px solid #828790']
const alignment = ['left', 'center', 'right'] as const

/** 设计时用示例表项区分视图布局；示例不会写入窗体或运行时表项。 */
export default function ListViewPreview({ properties, background, color, textBackground }: ListViewPreviewProps): React.JSX.Element {
  const columns = listViewColumns(properties)
  const kind = listViewType(properties, columns)
  const view = views[kind] ?? views[0]
  const report = view === 'report'
  const check = isTrue(properties['是否有检查框']) && <span className="vd-preview-listview-check" />
  const showRows = !report || columns.length > 0
  return (
    <div className="vd-preview vd-preview-listview" data-view={view}
      data-align-left={Number(properties['图标对齐方式']) === 1}
      data-wrap={properties['标题自动换行'] === undefined || isTrue(properties['标题自动换行'])}
      data-grid={report && isTrue(properties['显示表格线'])}
      aria-label={viewLabels[views.indexOf(view)] + '设计预览'}
      style={{ background, color, border: borders[Number(properties['边框'] ?? listViewDefaults.边框)] ?? borders[0] }}>
      {report && !isTrue(properties['无表头']) && (
        <div className="vd-preview-listview-header">
          {columns.map((column, index) => column.width > 0 && <span key={index} style={{ width: column.width, textAlign: alignment[column.align] }}>{column.title}</span>)}
        </div>
      )}
      {showRows && <div className="vd-preview-listview-items" title="设计预览示例">
        {[0, 1, 2].map(index => (
          <div key={index} className="vd-preview-listview-item">
            {report ? columns.map((column, columnIndex) => column.width > 0 && (
              <span key={columnIndex} className="vd-preview-listview-cell" style={{ width: column.width, textAlign: alignment[column.align], background: textBackground }}>
                {columnIndex === 0 && <>{check}表项 {index + 1}</>}
              </span>
            )) : <>
              {check}
              <span className="vd-preview-listview-icon" aria-hidden="true" />
              <span className="vd-preview-listview-caption" style={{ background: textBackground }}>表项 {index + 1}</span>
            </>}
          </div>
        ))}
      </div>}
    </div>
  )
}
