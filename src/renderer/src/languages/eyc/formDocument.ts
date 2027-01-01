import { findNodeAtLocation, parseTree, ParseErrorCode, type Node, type ParseError } from 'jsonc-parser'
import type { EditorTab } from '../../components/Editor/Editor'
import type { DesignControl, DesignForm } from '../../components/Editor/VisualDesigner'

// value 始终是与画布对应的原文。输入未完成或需要工程检查时，草稿单独保存。
export type FormDraft = { text: string; message: string; offset: number } & (
  | { kind: 'invalid' | 'blocked' }
  | { kind: 'delete'; ids: string[] }
  | { kind: 'rename'; id: string; name: string; next: string }
)
export type FormSnapshot = Pick<EditorTab, 'value' | 'formData' | 'formDraft'>
export const formSnapshot = ({value, formData, formDraft}: FormSnapshot): FormSnapshot => ({value, formData, formDraft})
export const documentText = (tab: Pick<EditorTab,'value'|'formDraft'>) => tab.formDraft?.text ?? tab.value

const isObject = (o: unknown): o is Record<string, unknown> => o !== null && typeof o === 'object' && !Array.isArray(o)
const captionKeys = ['标题', '内容', '文本']
const stripBom = (text: string) => text.replace(/^\uFEFF/, '')
const baseName = (file: string) => file.split(/[\\/]/).pop()!.replace(/\.efw$/i, '')
const syntaxErrors: Partial<Record<ParseErrorCode,string>> = {
  [ParseErrorCode.PropertyNameExpected]: '需要带双引号的属性名',
  [ParseErrorCode.ValueExpected]: '缺少属性值',
  [ParseErrorCode.ColonExpected]: '属性名后需要冒号',
  [ParseErrorCode.CommaExpected]: '缺少逗号',
  [ParseErrorCode.CloseBraceExpected]: '缺少右花括号 }',
  [ParseErrorCode.CloseBracketExpected]: '缺少右方括号 ]',
  [ParseErrorCode.EndOfFileExpected]: '窗口对象后有多余内容',
  [ParseErrorCode.UnexpectedEndOfString]: '字符串缺少结束引号',
  [ParseErrorCode.InvalidCommentToken]: '窗口 JSON 不支持注释',
}

type Path = (string | number)[]
type Parsed = { form: DesignForm; tree: Node } | { error: FormDraft }

export function parseFormSource(text: string, file: string): Parsed {
  // 用空格占位使所有偏移量与原文一致。
  const errors: ParseError[] = []
  let tree: Node | undefined
  const invalid = (message: string, path: Path = [], offset?: number): Parsed => ({
    error: {kind: 'invalid', text, message, offset: offset ?? (tree && findNodeAtLocation(tree, path)?.offset) ?? 0}
  })
  let raw: unknown
  try {
    tree = parseTree(text.replace(/^\uFEFF/, ' '), errors, {disallowComments:true})
    if (!tree || errors.length) {
      const first = errors[0]
      return invalid(syntaxErrors[first?.error] || '请检查窗口 JSON 格式', [], first?.offset)
    }
    raw = JSON.parse(stripBom(text))
  } catch {
    return invalid('无法解析窗口 JSON，请检查格式和嵌套层数')
  }
  if (!isObject(raw)) return invalid('窗口根节点应为 JSON 对象')
  // 重复键会使 JSON.parse 与按位置写回选择不同的值，必须在允许设计器编辑前拒绝。
  const nodes = [tree]
  while (nodes.length) {
    const node = nodes.pop()!
    if (!node.children) continue
    if (node.type === 'object') {
      const keys = new Set<string>()
      for (const child of node.children) {
        const key = child.children![0].value
        if (keys.has(key)) return invalid('属性名重复 · ' + key, [], child.offset)
        keys.add(key)
      }
    }
    for (const child of node.children) nodes.push(child)
  }
  for (const field of ['name','title','formName','formTitle','sourceFile']) {
    if (raw[field] != null && typeof raw[field] !== 'string') return invalid(field+' 应为文本', [field])
  }
  for (const field of ['width','height','formWidth','formHeight']) {
    if (raw[field] != null && (!Number.isFinite(raw[field]) || Number(raw[field]) <= 0))
      return invalid('窗口 '+field+' 应为正数', [field])
  }
  if (raw.properties != null && !isObject(raw.properties)) return invalid('窗口 properties 应为对象', ['properties'])
  const props = isObject(raw.properties) ? raw.properties : {}
  for (const field of ['宽度','高度']) {
    if (props[field] != null && (!Number.isFinite(props[field]) || Number(props[field])<=0))
      return invalid('窗口'+field+'应为正数',['properties',field])
  }
  if (props['标题']!=null && typeof props['标题']!=='string') return invalid('窗口标题应为文本',['properties','标题'])
  if (raw.menu != null) {
    const menus: {items: unknown; path: Path}[] = [{items:raw.menu, path:['menu']}]
    while (menus.length) {
      const {items, path} = menus.pop()!
      if (!Array.isArray(items)) return invalid('菜单应为数组',path)
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (!isObject(item) || ['name','caption','shortcut'].some(k=>item[k]!=null && typeof item[k]!=='string'))
          return invalid('菜单项格式错误',[...path,i])
        if (item.children != null) menus.push({items:item.children, path:[...path,i,'children']})
      }
    }
  }
  const entries = raw.controls ?? []
  if (!Array.isArray(entries)) return invalid('controls 应为组件数组', ['controls'])
  const ids = new Set<string>()
  const names = new Set<string>()
  const controls: DesignControl[] = []
  for (let i = 0; i < entries.length; i++) {
    const c: unknown = entries[i]
    const path: Path = ['controls',i]
    if (!isObject(c)) return invalid('组件应为对象',path)
    if (typeof c.name !== 'string' || !c.name.trim()) return invalid('组件缺少名称',[...path,'name'])
    if (typeof c.type !== 'string' || !c.type.trim()) return invalid('组件缺少类型',[...path,'type'])
    for (const field of ['libraryId','typeId']) {
      if (c[field] != null && typeof c[field] !== 'string') return invalid(field+' 应为文本',[...path,field])
    }
    const id = c.id ?? '@legacy:'+c.name
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) return invalid('组件标识无效或重复',[...path,'id'])
    if (names.has(c.name)) return invalid('组件名称重复 · '+c.name,[...path,'name'])
    ids.add(id)
    names.add(c.name)
    for (const field of ['x','y','left','top','width','height']) {
      if (c[field] != null && !Number.isFinite(c[field])) return invalid(field+' 应为数值',[...path,field])
    }
    for (const field of ['visible','enabled','locked']) {
      if (c[field] != null && typeof c[field] !== 'boolean') return invalid(field+' 应为布尔值',[...path,field])
    }
    const properties = c.properties ?? {}
    if (!isObject(properties)) return invalid('组件 properties 应为对象',[...path,'properties'])
    const caption = properties['标题'] ?? properties['内容'] ?? properties['文本'] ?? c.text ?? c.name
    if (typeof caption === 'object') return invalid('组件文本格式错误',path)
    controls.push({
      id, type:c.type, name:c.name, libraryId:c.libraryId, typeId:c.typeId,
      left:c.x ?? c.left ?? 0, top:c.y ?? c.top ?? 0, width:c.width ?? 100, height:c.height ?? 30,
      text:String(caption), visible:c.visible!==false && properties['可视']!==false,
      enabled:c.enabled!==false && properties['禁止']!==true, locked:c.locked ?? undefined, properties
    } as DesignControl)
  }
  return {tree, form:{
    name:raw.name || raw.formName || baseName(file), title:props['标题'] ?? raw.formTitle ?? raw.title ?? '',
    width:props['宽度'] ?? raw.formWidth ?? raw.width ?? 592, height:props['高度'] ?? raw.formHeight ?? raw.height ?? 384,
    sourceFile:raw.sourceFile ?? undefined, properties:raw.properties ?? undefined, menu:raw.menu ?? undefined, controls
  } as DesignForm}
}

export function createFormTab(file: string, text: string, previous?: EditorTab): EditorTab {
  const parsed = parseFormSource(text, file)
  const state = 'error' in parsed
    ? {formDraft:parsed.error, formData:previous?.formData, value:previous?.value ?? text}
    : {formDraft:undefined, formData:parsed.form, value:text}
  return {id:file, filePath:file, language:'efw', label:state.formData?.name || baseName(file), savedValue:text, ...state}
}

// 编辑器的换行符与 BOM 由 Monaco 统一处理。保留文件原样，尤其是仅切换视图时。
export function editFormSource(tab: EditorTab, input: string, project: boolean): EditorTab {
  if (tab.formDraft && tab.formData && input===tab.value) return {...tab,formDraft:undefined}
  const previous = documentText(tab)
  const text = (previous.startsWith('\uFEFF') ? '\uFEFF' : '') + stripBom(input)
    .replace(/\r\n?|\n/g, (tab.value || previous).includes('\r\n') ? '\r\n' : '\n')
  if (text === previous) return tab
  const parsed = parseFormSource(text, tab.filePath || tab.label)
  if ('error' in parsed) return {...tab, formDraft:parsed.error}
  const {form,tree} = parsed
  const old = tab.formData
  const offset = (...path: Path) => findNodeAtLocation(tree,path)?.offset ?? 0
  if (old) {
    const blocked = (message: string, field: string): EditorTab =>
      ({...tab,formDraft:{kind:'blocked',message,text,offset:offset(field)}})
    if (project && old.name !== form.name)
      return blocked('请通过属性面板修改窗口名称，以便同时更新工程文件','name')
    const byId = new Map(form.controls.map((c,i)=>[c.id,i]))
    const renamed: {id:string;name:string;next:string;index:number}[] = []
    const removed: string[] = []
    const oldIds = new Set(old.controls.map(c=>c.id))
    const nextNames = new Set(form.controls.map(c=>c.name))
    for (const [pos,c] of old.controls.entries()) {
      let index = byId.get(c.id)
      // 旧控件没有 id 时，名称本身就是临时标识。同位置、同类型的单项改名仍走 A4。
      const candidate = form.controls[pos]
      if (index===undefined && c.id==='@legacy:'+c.name && candidate?.type===c.type &&
          !oldIds.has(candidate.id) && !nextNames.has(c.name) && form.controls.length===old.controls.length) index=pos
      if (index === undefined) {
        if (!nextNames.has(c.name)) removed.push(c.id)
      } else if (form.controls[index].name !== c.name) {
        renamed.push({id:c.id,name:c.name,next:form.controls[index].name,index})
      }
    }
    if (project && renamed.length) {
      if (renamed.length > 1 || removed.length) return blocked('请逐个重命名组件，删除操作请分开进行','controls')
      const {id,name,next,index} = renamed[0]
      return {...tab,formDraft:{kind:'rename',text,id,name,next,offset:offset('controls',index,'name'),
        message:'重命名 '+name+' 为 '+next+'，请预览绑定事件与工程引用'}}
    }
    if (removed.length) return {...tab,formDraft:{kind:'delete',text,ids:removed,offset:offset('controls'),
      message:'将移除 '+removed.length+' 个组件，请先检查关联事件与引用'}}
  }
  return {...tab, value:text, formData:form, formDraft:undefined, aiModified:undefined, aiDiffBase:undefined}
}

// 用原始节点的切片拼装结果。仅新增的值需要序列化，避免改写扩展字段、大整数、转义和旧工程的缩进。
function writeSource(text: string, tree: Node, before: unknown, after: unknown, order: number[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? (text.includes('\n') ? '  ' : '')
  const render = (value: unknown, level: number) => JSON.stringify(value,null,indent).replace(/\n/g, eol+indent.repeat(level))
  const slice = (node: Node) => text.slice(node.offset,node.offset+node.length)
  function write(node: Node, prev: unknown, next: unknown, level: number, controls = false): string {
    if (Object.is(prev,next)) return slice(node)
    const entries = node.children ?? []
    const parts: {index:number; value:string}[] = []
    if (isObject(prev) && isObject(next) && node.type === 'object') {
      const indexes = new Map(entries.map((entry,i)=>[entry.children![0].value as string,i]))
      // Object.keys 会把数字形的键提前。先按文件中的顺序处理已存在的属性。
      const keys = [...indexes.keys(), ...Object.keys(next).filter(key=>!indexes.has(key))]
      for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(next,key) || next[key] === undefined) continue
        const index = indexes.get(key)
        if (index === undefined) {
          parts.push({index:-1,value:JSON.stringify(key)+(indent ? ': ' : ':')+render(next[key],level+1)})
        } else {
          const entry = entries[index]
          const child = entry.children![1]
          parts.push({index,value:text.slice(entry.offset,child.offset)
            +write(child,prev[key],next[key],level+1,level===0 && key==='controls')})
        }
      }
    } else if (Array.isArray(prev) && Array.isArray(next) && node.type === 'array') {
      next.forEach((value,i)=>{
        const index = controls ? order[i] : i
        parts.push({index,value:entries[index] ? write(entries[index],prev[index],value,level+1) : render(value,level+1)})
      })
    } else return render(next,level)
    if (!entries.length && !parts.length) return slice(node)
    const start = node.offset
    const end = node.offset+node.length-1
    const multiline = text.slice(start,end).includes('\n') || (!entries.length && !!indent)
    const pad = multiline ? eol+indent.repeat(level+1) : ''
    const prefix = entries.length ? text.slice(start+1,entries[0].offset) : pad
    const last = entries[entries.length-1]
    const suffix = last ? text.slice(last.offset+last.length,end) : multiline ? eol+indent.repeat(level) : ''
    let result = text[start]
    parts.forEach((part,i)=>{
      if (!i) result += prefix
      else if (part.index>0 && entries[part.index]) {
        const left = entries[part.index-1]
        result += text.slice(left.offset+left.length,entries[part.index].offset)
      } else result += ','+pad
      result += part.value
    })
    return result+(parts.length ? suffix : '')+text[end]
  }
  return text.slice(0,tree.offset)+write(tree,before,after,0)+text.slice(tree.offset+tree.length)
}

function changedFields<T extends object>(raw: Record<string,unknown>, before: T, after: T, fields: (keyof T)[]) {
  const result = {...raw}
  for (const key of fields) {
    if (after[key] !== before[key]) result[String(key)] = after[key]
  }
  return result
}

function updateControl(raw: Record<string,unknown>, before: DesignControl, after: DesignControl) {
  if (before === after) return raw
  const result = changedFields(raw,before,after,['name','type','libraryId','typeId','width','height','visible','enabled','locked'])
  // properties 省略时画布使用空对象，深拷贝不应把这个默认值补写进旧文件。
  if (before.properties!==after.properties && (raw.properties!=null || Object.keys(after.properties).length))
    result.properties = after.properties
  for (const [key,alias] of [['left','x'],['top','y']] as const) {
    if (before[key]===after[key]) continue
    if (alias in raw) result[alias] = after[key]
    if (key in raw || !(alias in raw)) result[key] = after[key]
  }
  for (const [field,key] of [['left','左边'],['top','顶边'],['width','宽度'],['height','高度'],['visible','可视'],['enabled','禁止']] as const) {
    if (before[field]===after[field] || before.properties?.[key]===undefined) continue
    result.properties = {...result.properties as DesignControl['properties'],[key]:field==='enabled' ? !after.enabled : after[field]}
  }
  if (before.text !== after.text) {
    const key = captionKeys.find(k=>before.properties[k]!=null)
    if (key) result.properties = {...result.properties as DesignControl['properties'],[key]:after.text}
    if (!key || 'text' in raw) result.text = after.text
  }
  return result
}

export function applyDesign(tab: EditorTab, next: DesignForm): EditorTab {
  const old = tab.formData
  if (!old || tab.formDraft || old === next) return tab
  // 尚未落盘的内存窗体可能没有原文。
  const text = tab.value || JSON.stringify(old,null,2)
  const tree = parseTree(text.replace(/^\uFEFF/,' '))
  if (!tree) return tab
  const raw = JSON.parse(stripBom(text))
  const result = changedFields(raw,old,next,['sourceFile','properties','menu'])
  for (const [key,alias,prop] of [['name','formName',''],['title','formTitle','标题'],['width','formWidth','宽度'],['height','formHeight','高度']] as const) {
    if (old[key]===next[key]) continue
    const stored = !!prop && old.properties?.[prop]!=null
    if (stored) result.properties = {...result.properties as DesignForm['properties'],[prop]:next[key]}
    if (alias in raw) result[alias] = next[key]
    if (key in raw || (!(alias in raw) && !stored)) result[key] = next[key]
  }
  const order: number[] = []
  if (next.controls !== old.controls && (old.controls.length || next.controls.length)) {
    const indices = new Map(old.controls.map((c,i)=>[c.id,i]))
    result.controls = next.controls.map(c=>{
      const i = indices.get(c.id) ?? -1
      order.push(i)
      return i<0 ? c : updateControl(raw.controls[i],old.controls[i],c)
    })
  }
  const value = writeSource(text,tree,raw,result,order)
  if (value === tab.value) return tab
  const parsed = parseFormSource(value,tab.filePath || tab.label)
  if ('error' in parsed) return {...tab,formDraft:parsed.error}
  return {...tab,value,formData:parsed.form,aiModified:undefined,aiDiffBase:undefined}
}
