import type { DesignForm, DesignControl, LibUnitProperty } from './VisualDesigner'
import { isListView, listViewDefault, listViewDefaults, listViewType } from '../../../../shared/listView'

/** 从窗口字段获取属性的映射值 */
function getFormFieldValue(propName: string, form: DesignForm): string | number | boolean | undefined {
  switch (propName) {
    case '标题': return form.title
    case '左边': return 0
    case '顶边': return 0
    case '宽度': return form.width
    case '高度': return form.height
    case '可视': return true
    case '禁止': return false
    default: return undefined
  }
}

/** 从控件字段获取属性的映射值（标题→text, 左边→left 等） */
function getControlFieldValue(propName: string, control: DesignControl): string | number | boolean | undefined {
  switch (propName) {
    case '标题': return control.text
    case '内容': return control.text
    case '文本': return control.text
    case '左边': return control.left
    case '顶边': return control.top
    case '宽度': return control.width
    case '高度': return control.height
    case '可视': return control.visible
    case '禁止': return !control.enabled
    default: return undefined
  }
}

/** 获取窗口属性的显示值 */
export function resolveFormPropValue(prop: LibUnitProperty, form: DesignForm): string | number | boolean {
  // 优先读动态存储的属性值（用户已修改过的）
  const stored = form.properties?.[prop.name]
  if (stored !== undefined) return stored
  const field = getFormFieldValue(prop.name, form)
  if (field !== undefined) return field
  return getDefaultPropValue(prop)
}

/** 根据属性类型返回默认值 */
function getDefaultPropValue(prop: LibUnitProperty): string | number | boolean {
  if (prop.defaultValue !== undefined) return prop.defaultValue
  if (prop.typeName === '逻辑型') return false
  if (prop.pickOptions.length > 0) return 0
  if (prop.typeName === '整数型' || prop.typeName === '小数型' || prop.typeName === '双精度小数型' || prop.typeName === '选择整数' || prop.typeName === '选择特定整数') return 0
  if (prop.typeName === '颜色' || prop.typeName === '颜色(透明)' || prop.typeName === '背景颜色') return 0
  return ''
}

/** 获取控件属性的显示值（优先 properties，再映射字段，最后类型默认值） */
export function resolveControlPropValue(prop: LibUnitProperty, control: DesignControl): string | number | boolean {
  const stored = control.properties[prop.name]
  if (isListView(control)) {
    if (prop.name === '类型') return listViewType(control.properties)
    const fallback = listViewDefault(prop.name)
    if (stored === undefined && fallback !== undefined) return fallback
  }
  if (stored !== undefined && !Array.isArray(stored)) return stored
  // 组合框：旧窗体未保存「现行选中项」时按 -1（无选中项）解析，0 才是第一项
  if (control.type === '组合框' && prop.name === '现行选中项') return -1
  const field = getControlFieldValue(prop.name, control)
  if (field !== undefined) return field
  return getDefaultPropValue(prop)
}

const coreDefaults: Record<string, DesignControl['properties']> = {
  表格: { 缩放比:100, 表格线颜色:0x909090, 背景颜色:0xffffff, 允许选择块:true, 显示标尺:true, 显示空表格线:true, 允许粘贴扩展:true },
  数据源: { 允许添加:true, 允许删除:true },
  端口: { 端口号:1, 波特率:9600, 数据位数:8, 停止位数:1, 等待时间:1000, 自动启动:false },
  文件框: { 通常:true, 存档:true, 只读:true, 边框:1, 背景颜色:0xffffff },
  目录框: { 边框:1, 背景颜色:0xffffff },
  驱动器框: { 背景颜色:0xffffff },
  // 组合框默认不选中任何项：现行选中项 -1 显示空白，0 为第一项
  组合框: { 现行选中项:-1 },
}

export function initialProperties(library:string,type:string): DesignControl['properties'] {
  if (library === 'iext' && type === '超级列表框') return { ...listViewDefaults }
  return library==='krnln' ? {...coreDefaults[type]} : {}
}
