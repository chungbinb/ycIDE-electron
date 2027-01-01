import { listViewColumns, listViewDefault, type ListViewProperties } from '../../shared/listView'

// iext v1 的固定头由版本号和 24 个 32 位字段组成。变长数据在头之后单独存放。
const fields = [
  '边框','文本颜色','文本背景色','背景颜色','类型','图标对齐方式','自动排列图标','标题自动换行',
  '无表头','表头可单击','整行选择','显示表格线','表列可拖动','热点跟踪','手形指针','标注非热点',
  '标注热点','允许编辑','排序方式','是否有检查框','平面滚动条','单一选择','现行选中项','始终显示选择项'
]

const blockNames = ['字体','表头图片组','图片组','列','状态图片组','表项'] as const
type ListViewBlocks = Partial<Record<typeof blockNames[number],Buffer>>

/** 窗体保留原始扩展块，运行时直接使用其中的图片和表项，不在 .efw 中复制二进制数据。 */
export function listViewBlocks(data: Buffer): ListViewBlocks {
  const blocks: ListViewBlocks = {}
  if (data.length < 100 || data.readInt32LE(0) !== 1) return blocks
  let pos = 100
  for (const field of blockNames) {
    if (pos + 4 > data.length) break
    const size = data.readUInt32LE(pos)
    pos += 4
    if (size > data.length - pos) break
    if (size) blocks[field] = data.subarray(pos,pos+size)
    pos += size
  }
  return blocks
}

export function readListViewProperties(data: Buffer): ListViewProperties {
  const properties: ListViewProperties = {}
  if (data.length < 100 || data.readInt32LE(0) !== 1) return properties
  fields.forEach((field,index) => {
    const value = data.readInt32LE(4 + index * 4)
    if (field === '类型' && (value < 0 || value > 3)) return
    properties[field] = typeof listViewDefault(field) === 'boolean' ? value !== 0 : value
  })
  const block = listViewBlocks(data).列
  if (!block) return properties
  const end = block.length
  let pos = 0
  const columns = []
  const decoder = new TextDecoder('gbk')
  while (pos + 13 < end) {
    const stop = block.indexOf(0,pos+13)
    if (stop < 0 || stop >= end) return properties
    columns.push({title:decoder.decode(block.subarray(pos+13,stop)),width:block.readInt32LE(pos+9),
      align:block.readInt32LE(pos+5),image:block.readInt32LE(pos+1),right:!!block[pos]})
    pos = stop + 1
  }
  if (pos === end && columns.length) properties.列 = listViewColumns({列:columns})
  return properties
}
