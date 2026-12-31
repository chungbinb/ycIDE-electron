import { adapters, findOwner } from './bridge'
import { parseParamDecl } from '../../transpiler/varDeclAst'
import { parseSourceVersion, type LanguageVersion } from '../../../shared/languageVersion'
import { fail, NativeDiagnosticError } from './diagnostic'
import { isManaged, storageSlots, type NativeParameter, type NativeSlot, type NativeWindow, type NativeType } from './ir'

export const ENTRY_NAME = '_启动子程序'
export const identifier = /^[\p{L}_][\p{L}0-9_]*$/u

export interface SourceLine {
  text: string
  location: string
  lineNo: number
}

export interface SourceFunction {
  single?: boolean
  commentedReturn?: boolean
  form?: NativeWindow
  name: string
  symbol: string
  version: LanguageVersion
  location: string
  module: string
  instance?: RecordType
  assemblyVars: VariableMap
  exportName?: string
  exported: boolean
  projectInternal?: boolean
  parameters: NativeParameter[]
  resultType?: NativeType
  resultRecord?: RecordType
  resultObject?: string
  lines: SourceLine[]
}

export interface RecordType {
  arrayLength?: number
  name: string
  location: string
  fields: Map<string, NativeType>
  baseClass?: string
  classTag?: number
  methods?: Map<string, {name:string; exported:boolean}>
  procedureFields?: Set<string>
  objectTypes?: Map<string,string>
  singles?: Set<string>
  widths: Map<string, number>
  lengths: Map<string, number>
  nested?: Map<string,RecordType>
  refs: Set<string>
}

export class VariableMap extends Map<string, NativeSlot & { type: NativeType; location: string }> {
  readonly records = new Map<string, RecordType>()

  declaration(name: string): string | undefined {
    return this.get(name)?.location ?? this.records.get(name)?.location
  }
}

export function nativeType(name: string): NativeType | undefined {
  if (name === '菜单' || name === '整数型' || name === '字节型' || name === '短整数型') return 'int'
  if (name === '长整数型' || name === '子程序指针') return 'long'
  if (name === '小数型' || name === '双精度小数型' || name === '日期时间型') return 'real'
  if (name === '逻辑型') return 'bool'
  if (name === '文本型') return 'text'
  if (name === '字节集') return 'bytes'
}

export function arrayLength(field: string | undefined, location: string): number | undefined {
  if (!field) return
  const count = /^"([0-9]+)"$|^“([0-9]+)”$|^([0-9]+)$/.exec(field)
  const length = Number(count?.[1] ?? count?.[2] ?? count?.[3])
  if (!Number.isInteger(length) || length < 0 || length > 0xfffffff) {
    fail(location, '目前仅支持一维数组，成员数应为 0 至 268435455 的整数，0 表示动态数组', 'array.dimension')
  }
  return length
}

// Scalar reference fields have an owned value slot. Nested pointer graphs
// cannot be represented by the flattened record layout.
export function hasIndirectLayout(record:RecordType){
  return [...record.refs].some(key=>!record.fields.has(key)||record.lengths.has(key)||record.nested?.has(key))
}

function readParameter(fn: SourceFunction, line: SourceLine, records: Map<string,RecordType>, libraries: Set<string>): NativeParameter {
  const { text, lineNo, location } = line
  const index = fn.parameters.length
  const label = '子程序「' + fn.name + '」的第 ' + (index + 1) + ' 个参数'
  if (fn.lines.length) fail(location, '参数必须声明在局部变量和语句之前')
  const param = parseParamDecl(text.replace(/^\.参数\s+/, '.参数 '), lineNo)
  if (!param || !identifier.test(param.name)) fail(location, label + '需要有效的参数名')
  const previous = fn.parameters.find(p => p.name === param.name)
  if (previous) fail(location, label + '「' + param.name + '」重复声明，首次声明在 ' + previous.location)
  const record = records.get(param.type)
  const procedure = param.type === '子程序指针'
  const generic = param.type === '通用型'
  const isEnum=[...libraries].some(id=>adapters[id]?.enums?.includes(param.type))
  const scalar = procedure || generic || isEnum ? 'int' : nativeType(param.type)
  const objectName = ['纵向滚动条','横向滚动条'].includes(param.type)?'滑块条':!record && !scalar && findOwner(param.type,libraries,location) ? param.type : undefined
  const type = scalar ?? (record || objectName ? 'object' : undefined)
  if (!type) fail(location, label + '暂不支持「' + param.type + '」')
  const fields = text.split(',').map(part => part.trim())
  const flags = (fields[2] ?? '').replace(/\s+/g, '')
  const byRef = /参考|传址/.test(flags)
  const optional = flags.includes('可空')
  const array = flags.includes('数组')
  if (flags.replace(/参考|传址/, '').replace('可空', '').replace('数组', '')) {
    fail(location, label + '暂不支持重复或未知的标志「' + flags + '」，当前可用参考、可空、数组')
  }
  if (index >= 1000) fail(location, '参数超过当前原生后端支持的数量')
  if (procedure && (array || byRef)) fail(location,label + '暂不支持子程序指针数组或传址')
  if (record && hasIndirectLayout(record)) fail(location,label + '暂不支持指针成员或嵌套结构数组')
  return { name: param.name, integerBytes:param.type==='字节型'?1:param.type==='短整数型'?2:undefined, single: param.type === '小数型', menu:param.type==='菜单', type, location, byRef, optional, array, ...(generic ? {generic:true} : procedure ? {procedure:true} : record ? {recordName:record.name} : objectName ? {objectName} : {}) }
}

function windowEvents(window?: NativeWindow): Set<string> {
  if (!window) return new Set()
  return new Set([
    ...window.menuEvents ?? [],
    ...window.controls.filter(c=>c.standard?.type==='颜色选择器').map(c=>'_'+c.name+'_颜色被改变'),
    ...window.controls.filter(c=>c.standard?.type==='滑块条').map(c=>'_'+c.name+'_位置被改变'),
    ...window.controls.filter(c=>['YcJediEdit','YcJediDir','YcJediFile'].includes(c.className)).flatMap(c=>['_'+c.name+'_按钮被单击','_'+c.name+'_内容被改变']),
    '_' + window.name + '_尺寸被改变', '_' + window.name + '_将被销毁',
    '_' + window.name + '_创建完毕', '_' + window.name + '_被销毁',
    ...window.controls.filter(c=>c.adapter?.type==='字体选择框').map(c=>'_'+c.name+'_字体被选择'),
    ...window.controls.filter(c => ['COMBOBOX','LISTBOX'].includes(c.className)).map(c => '_' + c.name + '_列表项被选择'),
    ...window.controls.filter(c => c.adapter?.type === '时钟').map(c => '_' + c.name + '_周期事件'),
    ...window.controls.filter(c => c.className === 'YcFigureWindow').map(c => '_' + c.name + '_图形鼠标左键被单击'),
    ...window.controls.filter(c => c.adapter?.click || ['BUTTON', 'ycButton'].includes(c.className)).map(c => '_' + c.name + '_被单击'),
  ])
}

function normalizeSourceLine(raw: string): string {
  // 仅转换语法中的全角标点，控件文本和字符串中的单引号保持原样。
  return raw.replace(/“[^”]*”|"[^"]*"|'.*$|[（），]/g, token => {
    if (token.startsWith("'")) return ''
    if (token === '（') return '('
    if (token === '）') return ')'
    if (token === '，') return ','
    return token
  }).trim()
}

function collectRecordTypes(files: Array<[string, string]>) {
  const types = new Map<string, RecordType>()
  const enabled=new Set(['krnln',...files.flatMap(([,source])=>[...source.matchAll(/^\.支持库\s+([\w-]+)/gm)].map(m=>m[1].toLowerCase()))])
  const ogre = files.some(([, source]) => /^\.支持库\s+ogrelib\s*$/im.test(source))
  const members = new Map<RecordType, Map<string, { type: string; length?: number; ref: boolean; location: string }>>()
  for (const [file, content] of files) {
    if (!/\.edt$/i.test(file)) continue
    const version = parseSourceVersion(content)
    if (version.diagnostics.length) throw new NativeDiagnosticError({ file, ...version.diagnostics[0] })
    let current: RecordType | undefined
    for (const [index, raw] of content.split(/\r\n?|\n/).entries()) {
      const text = normalizeSourceLine(raw)
      if (!text || index + 1 === version.declaration?.line) continue
      const location = file + ':' + (index + 1)
      const declaration = /^\.(数据类型|成员)\s+(.+)$/.exec(text)
      if (!declaration) fail(location, '数据类型表只能包含数据类型和成员声明', 'record.declaration')
      const [name, type, flag, length] = declaration[2].split(',').map(part => part.trim())
      if (!identifier.test(name)) fail(location, '无效的' + declaration[1] + '名称')
      if (declaration[1] === '数据类型') {
        const previous = types.get(name)
        if (previous) fail(location, '重复定义数据类型「' + name + '」，首次声明在 ' + previous.location, 'record.duplicate')
        if (nativeType(name) || (type && type !== '公开')) fail(location, '无效的数据类型声明「' + name + '」')
        current = { name, location, fields: new Map(), widths: new Map(), lengths: new Map(), refs: new Set() }
        members.set(current, new Map())
        types.set(name, current)
      } else {
        if (!current) fail(location, '成员之前需要数据类型声明', 'record.declaration')
        if (members.get(current)!.has(name)) fail(location, '重复声明成员「' + name + '」', 'record.duplicate')
        if (flag && flag !== '传址' && flag !== '参考') fail(location, '无效的成员标志「' + flag + '」', 'record.type')
        const matrix=/^["“]([1-9]\d*),\s*([1-9]\d*)["”](?:,|$)/.exec(declaration[2].split(',').slice(3).join(',').trim())
        members.get(current)!.set(name, { type: type || '整数型', length: arrayLength(matrix?String(Number(matrix[1])*Number(matrix[2])):length, location), ref: flag === '传址' || flag === '参考', location })
      }
    }
  }
  // Resolve after reading all tables: SDK structures often refer to later definitions.
  const resolving = new Set<RecordType>()
  function expand(type: RecordType) {
    if (resolving.has(type) || resolving.size > 64) fail(type.location, '数据类型循环嵌套或层数过多「' + type.name + '」', 'record.type')
    if (type.fields.size) return
    resolving.add(type)
    for (const [name, field] of members.get(type)!) {
      const nested = types.get(field.type)
      const objectName=['纵向滚动条','横向滚动条'].includes(field.type)?'滑块条':field.type
      if((!nested||nested===type) && !nativeType(field.type) && (field.type!=='对象'||type.location.includes('.eyc.edt:')) && !field.ref &&
        !(ogre&&field.type==='三维向量'&&!type.location.includes('.eyc.edt:')) && [...enabled].some(id=>Object.prototype.hasOwnProperty.call(adapters[id]?.constructors??{},objectName))){
        type.fields.set(name,'object')
        if(field.length!==undefined)type.lengths.set(name,field.length)
        ;(type.objectTypes??=new Map()).set(name,objectName)
        continue
      }
      if (!nested && ogre && field.type === '三维向量' && !field.ref) {
        for (const axis of ['X', 'Y', 'Z']) {
          const key = name + '.' + axis
          type.fields.set(key, 'real')
          ;(type.singles ??= new Set()).add(key)
          if (field.length !== undefined) type.lengths.set(key, field.length)
        }
        continue
      }
      if (field.ref) type.refs.add(name)
      if (nested && !(field.ref && resolving.has(nested))) {
        expand(nested)
        if(!field.ref)(type.nested??=new Map()).set(name,field.length===undefined?nested:{...nested,arrayLength:field.length})
        if (nested.fields.size + type.fields.size > 65536) fail(field.location, '数据类型成员过多', 'record.type')
        for (const [key, value] of nested.fields) {
          const path = name + '.' + key
          // A record array inside a class uses the same column representation
          // as a standalone record array. Each row owns its inner array payload.
          const packed=field.length!==undefined && nested.lengths.has(key)
          type.fields.set(path, packed?'bytes':value)
          if(!packed && nested.objectTypes?.has(key))(type.objectTypes??=new Map()).set(path,nested.objectTypes.get(key)!)
          if(nested.widths.has(key))type.widths.set(path,nested.widths.get(key)!)
          if (nested.singles?.has(key)) (type.singles ??= new Set()).add(path)
          const inner = nested.lengths.get(key)
          const count = field.length ?? inner
          if (count !== undefined && count > 0xfffffff) fail(field.location, '嵌套数组成员过大', 'record.type')
          if (count !== undefined) type.lengths.set(path, count)
          if (nested.refs.has(key)) type.refs.add(path)
        }
      } else {
        const scalar = nativeType(field.type) ?? (field.type === '对象' ? 'object' :
          field.type === '子程序指针' || nested ? 'long' : undefined)
        if (!scalar) fail(field.location, '未知的成员类型「' + field.type + '」', 'record.type')
        if(field.type==='子程序指针')(type.procedureFields??=new Set()).add(name)
        type.fields.set(name, scalar)
        if (field.type === '小数型') (type.singles ??= new Set()).add(name)
        if (scalar === 'int' || scalar === 'bool') type.widths.set(name, field.type === '字节型' ? 1 : field.type === '短整数型' ? 2 : 4)
        if (field.length !== undefined) type.lengths.set(name, field.length)
      }
    }
    resolving.delete(type)
    if (!type.fields.size) fail(type.location, '数据类型「' + type.name + '」没有成员', 'record.empty')
  }
  for (const type of types.values()) expand(type)
  return types
}

export function collectDeclarations(sources: Iterable<[string, string]>, window?: NativeWindow, dllOutput=false) {
  const files = Array.from(sources)
  const libraries = new Set<string>()
  // Class fields use the same per-instance layout as user records. Keep the
  // original source lines for diagnostics and give each method a private symbol.
  const classes = new Map<string,string>()
  const layouts: [string,string][]=[]
  for(const [file,source] of files) {
    if(!/\.(eyc|ecc)$/i.test(file))continue
    const headers=[...source.matchAll(/^\.程序集[ \t]+([^,\r\n]+)(?:,[ \t]*([^,\r\n]*))?/gm)]
    if(headers.length!==1||headers[0][2]?.trim())continue
    const name=headers[0][1].trim()
    const used=files.some(([,body])=>body.split(/\r?\n/).some(line=>/^\.(?:全局变量|程序集变量|局部变量|参数)\s/.test(line)&&line.split(',')[1]?.trim()===name))
    const constructor=/^\.子程序\s+_初始化\s*(?:,|$)/m.test(source)
    const base=files.some(([,body])=>/^\.程序集[ \t]+[^,\r\n]+,[ \t]*([^,\r\n]+)/m.exec(body)?.[1].trim()===name)
    if(!(/\.ecc(?:\.eyc)?$/i.test(file)) && !constructor && !(used && /^\.程序集变量\s/m.test(source) && /^\.子程序\s+[^,\r\n]+,[^,\r\n]*,\s*公开/m.test(source)))continue
    if(!(/\.ecc(?:\.eyc)?$/i.test(file))&&!used&&!base&&!dllOutput)continue
    const members=source.split(/\r?\n/).filter(line=>/^\.程序集变量\s/.test(line)).map(line=>line.replace(/^\.程序集变量/,'.成员'))
    if(!members.length)members.push('.成员 _ycEmpty, 整数型')
    classes.set(file,name)
    layouts.push([file+'.edt',['.版本 2','.数据类型 '+name,...members].join('\n')])
  }
  // Resolve base layouts before children, independent of project file order.
  // The inherited prefix contains a shared discriminator for virtual calls.
  const derived=new Map<string,string>()
  const pending=new Map(files)
  let previousSize=-1
  while(previousSize!==derived.size){
    previousSize=derived.size
    for(const [file,source] of pending){
    if(!/\.(eyc|ecc)$/i.test(file))continue
    const header=/^\.程序集[ \t]+([^,\r\n]+),[ \t]*([^,\r\n]+)/m.exec(source)
    if(!header)continue
    const name=header[1].trim(),base=header[2].trim()
    const layout=layouts.find(([,text])=>text.split('\n')[1]==='.数据类型 '+base)
    if(!layout)continue
    pending.delete(file)
    if(!layout[1].includes('\n.成员 _ycClassTag,'))layout[1]+='\n.成员 _ycClassTag, 整数型'
    const own=source.split(/\r?\n/).filter(line=>/^\.程序集变量\s/.test(line)).map(line=>line.replace(/^\.程序集变量/,'.成员'))
    layouts.push([file+'.edt',[layout[1].replace('.数据类型 '+base,'.数据类型 '+name),...own].join('\n')])
    derived.set(name,base)
    classes.set(file,name)
    }
  }
  // A base-class array stores complete instances in parallel columns. Give
  // every variant identical field offsets when their declarations agree.
  for(const base of new Set(derived.values())){
    if(derived.has(base)||[...derived.values()].some(parent=>derived.get(parent)===base)||!files.some(([,text])=>text.split(/\r?\n/).some(line=>{
      if(!/^\.(?:全局变量|程序集变量|局部变量|成员|参数)\s/.test(line))return false
      const fields=line.split(',')
      return fields[1]?.trim()===base && (!!fields[3]?.trim()||fields[2]?.includes('数组'))
    })))continue
    const variants=layouts.filter(([,s])=>{
      const name=s.split('\n')[1].slice('.数据类型 '.length)
      return name===base||derived.get(name)===base
    })
    const union=new Map<string,string>()
    let compatible=true
    const signature=(s:string)=>s.split(',').slice(0,4).map(v=>v.trim()).join().replace(/,+$/,'')
    for(const [,layout] of variants)for(const field of layout.split('\n').slice(2)){
      const key=field.split(',')[0].trim()
      const prior=union.get(key)
      if(prior && signature(prior)!==signature(field))compatible=false
      if(!prior)union.set(key,field)
    }
    if(compatible)for(const row of variants)row[1]=[...row[1].split('\n').slice(0,2),...union.values()].join('\n')
  }
  const records = collectRecordTypes([...files,...layouts])
  for(const name of classes.values()) records.get(name)!.methods=new Map()
  const functions = new Map<string, SourceFunction[]>()
  const ordered: SourceFunction[] = []
  const globals = new VariableMap()
  const managedStatics: NativeSlot[] = []
  let staticCount = 0
  const forms = window ? [window, ...window.secondary ?? []] : []
  const scopes = new Map<NativeWindow, VariableMap>()
  for (const form of forms) {
    const scope = forms.length === 1 ? globals : new VariableMap()
    scopes.set(form, scope)
    for (const control of form.controls) {
    if (!control.adapter || (control.className && control.adapter.id !== 'krnln')) continue
    const slot = { storage: 'static' as const, slot: staticCount, type: 'object' as const, location: control.name, objectName: control.adapter.type, objectDll: control.adapter.dll }
    control.nativeSlot=slot
    scope.set(control.name, slot)
    managedStatics.push(slot)
    staticCount += 2
  }
  }
  const keyEvents = new Set(forms.flatMap(form=>['按下某键','放开某键'].map(event=>'_'+form.name+'_'+event)))
  const mouseEvents = new Set(forms.flatMap(form=>form.controls.filter(c=>['画板','图片框'].includes(c.adapter?.type??'')).flatMap(c=>['鼠标左键被按下','鼠标左键被放开','鼠标位置被移动'].map(event=>'_'+c.name+'_'+event))))
  const paintEvents = new Set(forms.flatMap(form=>form.controls.filter(c=>c.adapter?.type==='画板').map(c=>'_'+c.name+'_绘画')))
  const events = new Set(forms.flatMap(form => [...windowEvents(form)]))
  const resizedByFile = files.map(([,source])=>new Set([...source.matchAll(/^[ \t]*(?:加入成员|删除成员|插入成员|重定义数组|清除数组|复制数组)\s*[(（]\s*([^,，)）\s]+)/gm)].map(m=>m[1])))
  const resizedGlobals=new Set(resizedByFile.flatMap(names=>[...names]))
  let sourceIndex=-1
  for (const [file, content] of files) {
    sourceIndex++
    if (/\.edt$/i.test(file)) continue
    const { version, diagnostics, declaration: versionLine } = parseSourceVersion(content)
    if (!version || diagnostics.length) throw new NativeDiagnosticError({ file, ...diagnostics[0] })
    const instance = records.get(classes.get(file)??'')
    const form = forms.find(w => w.sourceFile?.toLowerCase() === file.toLowerCase()) ?? window
    const newScope = () => {
      const vars = new VariableMap()
      if (form && forms.length > 1) for (const [name,slot] of scopes.get(form)!) vars.set(name,slot)
      return vars
    }
    let current: SourceFunction | undefined
    let module = file
    let assemblyVars = newScope()
    for (const [index, raw] of content.split(/\r\n?|\n/).entries()) {
      const text = normalizeSourceLine(raw)
      const location = `${file}:${index + 1}`
      if(current && /^\s*'\s*返回\s*[(（]/.test(raw))current.commentedReturn=true
      if (!text || index + 1 === versionLine?.line) continue
      const library = /^\.支持库\s+([\w-]+)$/i.exec(text)
      if (library && !current && /\.(eyc|ecc)$/i.test(file)) {
        libraries.add(library[1].toLowerCase())
        continue
      }
      const variable = /^\.(全局变量|程序集变量)\s+(.+)$/.exec(text)
      if (/\.egv$/i.test(file) && variable?.[1] !== '全局变量') fail(location, '全局变量表中只能声明全局变量')
      if (variable) {
        const [, kind, fields] = variable
        if(instance && kind==='程序集变量')continue
        if (current) fail(location, kind + '必须声明在子程序之前')
        const [name, declared, flag, dimensions] = fields.split(',').map(part => part.trim())
        const type = nativeType(declared || '整数型') ?? (!records.has(declared) && findOwner(declared, libraries, location) ? 'object' : undefined)
        const record = records.get(declared)
        if (!identifier.test(name)) fail(location, kind + '名称无效')
        if ((!type && !record) || (flag && !(kind === '全局变量' && flag === '公开'))) {
          fail(location, kind + '的类型或标志无效')
        }
        const scope = kind === '全局变量' ? globals : assemblyVars
        const previous = scope.declaration(name)
        if (previous) fail(location, '重复声明' + kind + '「' + name + '」，首次声明在 ' + previous)
        const matrix = (type || record) && /^["“]([1-9]\d*),\s*([1-9]\d*)(?:,\s*([1-9]\d*))?["”](?:,|$)/.exec(fields.split(',').slice(3).join(',').trim())
        const length = arrayLength(matrix ? String(Number(matrix[1])*Number(matrix[2])*Number(matrix[3]??1)) : dimensions, location)
        // An assembly array can have both an initial size and later resize calls.
        const resizable=!!length && type!=='object' && (kind==='全局变量'?resizedGlobals:resizedByFile[sourceIndex]).has(name)
        function addStorage(key: string, type: NativeType, count = length, objectName=declared): void {
          const length = resizable ? 0 : count
          const target = { storage: 'static' as const, slot: staticCount, type, length, single: declared === '小数型', windowProc:declared==='子程序指针'&&length===undefined?{}:undefined, menu:declared==='菜单',integerBytes:declared==='字节型'?1:declared==='短整数型'?2:4, initialLength:resizable?count:undefined,
            depth:!resizable&&matrix&&matrix[3]?Number(matrix[3]):undefined,initialDepth:resizable&&matrix&&matrix[3]?Number(matrix[3]):undefined,initialWidth:resizable&&matrix?Number(matrix[2]):undefined,columns:!resizable&&matrix?Number(matrix[2]):undefined, location, objectName: type === 'object' ? objectName : undefined,
            objectDll: type === 'object' ? findOwner(objectName, libraries, location)?.dll : undefined }
          if (isManaged(type) || length === 0) managedStatics.push(target)
          scope.set(key, target)
          staticCount += storageSlots(type, length)
        }
        if (record) {
          if (length !== undefined && hasIndirectLayout(record)) fail(location, '暂不支持含指针的结构数组', 'record.array')
          scope.records.set(name, { ...record, location, arrayLength:resizable?0:length })
          for (const [key, member] of record.fields) {
            const inner=record.lengths.get(key)
            if(length!==undefined&&inner!==undefined)addStorage(name+'.'+key,'bytes',length)
            else {
              const path = name+'.'+key
              addStorage(path,member,inner,record.objectTypes?.get(key))
              const slot = scope.get(path)!
              if (member === 'int') slot.integerBytes = record.widths.get(key) ?? 4
              if (member === 'real') slot.single = record.singles?.has(key)
            }
          }
        } else if (type) addStorage(name, type)
        if (staticCount > 0x1fffffff) fail(location, '静态存储区超过当前原生后端的寻址范围')
        continue
      }
      if ((instance&&/^\.程序集\s/.test(text)) || /^\.程序集\s+[^,]+(?:,\s*,\s*,.*)?$/.test(text)) {
        module = location
        assemblyVars = newScope()
        current = undefined
        continue
      }
      const declaration = /^\.子程序\s+(.+)$/.exec(text)
      if (declaration) {
        const [methodName, returnType = '', ...attributes] = declaration[1].split(',').map(part => part.trim())
        const name=instance?'_ycClass'+sourceIndex+'_'+methodName:methodName
        if(instance){
          if(!identifier.test(methodName))fail(location,'无效的类方法名')
          instance.methods!.set(methodName,{name,exported:attributes[0]==='公开'})
        }
        const resultRecord = records.get(returnType)
        if (resultRecord && hasIndirectLayout(resultRecord)) fail(location,'暂不支持含指针的结构返回值「'+returnType+'」')
        const scalar = nativeType(returnType)
        const resultObject = returnType && !scalar && !resultRecord && findOwner(returnType,libraries,location) ? returnType : undefined
        const resultType = scalar ?? (resultRecord || resultObject ? 'object' : undefined)
        if (!identifier.test(name) || (returnType && !resultType) || (attributes[0] && attributes[0] !== '公开' && attributes[0] !== '工程内')) {
          fail(location, '子程序名称、公开标志或返回类型无效「' + returnType + '」')
        }
        const group = functions.get(name) ?? []
        const exported = attributes[0] === '公开'
        const projectInternal = attributes[0] === '工程内'
        const previous = group.find(fn => fn.module === module || ((fn.exported || fn.projectInternal) && (exported || projectInternal)) || name === ENTRY_NAME || (events.has(name) && fn.form === form))
        if (previous) fail(location, '重复定义子程序「' + name + '」，首次声明在 ' + previous.location)
        if (name === ENTRY_NAME && resultType && resultType !== 'int') fail(location, '启动子程序仅支持整数型或无返回值')
        if (events.has(name) && resultType && !(name.endsWith('_被选择') && resultType==='bool' && (version===2 || version===3))) fail(location, '窗口事件「' + name + '」必须为无返回值子程序')
        // 同名私有子程序只在各自程序集内绑定。公开名称和唯一名称沿用原符号。
        current = { single: returnType === '小数型', form, name, symbol: name, version, location, module, assemblyVars, exported, projectInternal, resultType, resultRecord, resultObject, parameters: [], lines: [] }
        if(instance){
          current.instance=instance
          current.projectInternal=true
          current.exported=dllOutput&&exported
          if(current.exported)current.exportName='_'+instance.name+'_'+methodName
          current.parameters.push({name:'$self',type:'int',recordName:instance.name,byRef:true,array:false,optional:false,location})
        }
        group.push(current)
        functions.set(name, group)
        ordered.push(current)
      } else {
        if (!current) fail(location, '此处需要子程序声明')
        const line = { text, location, lineNo: index + 1 }
        if (/^\.参数(?:\s|$)/.test(text)) {
          if (current.name === ENTRY_NAME) fail(location, '启动子程序不接受参数')
          // 导入的版本 2 文件可能为无参事件保留无类型、无名称的空参数槽。
          if((current.version===2 || current.version===3) && events.has(current.name) && current.name.endsWith('_被单击') && /^\.参数\s+_Local_0x[\dA-F]+$/i.test(text))continue
          if (events.has(current.name) && !((current.version===2 || current.version===3) && current.name.endsWith('_被选择')) && !current.name.endsWith('_图形鼠标左键被单击')) fail(location, '窗口事件「' + current.name + '」不接受参数')
          current.parameters.push(readParameter(current, line, records, libraries))
        } else current.lines.push(line)
      }
    }
  }
  for (const group of functions.values()) {
    for (const fn of group) {
      if(fn.instance?.procedureFields)for(const param of fn.parameters){
        if(!param.procedure||!fn.lines.some(l=>{
          const [field,rhs]=l.text.split('=').map(s=>s.trim())
          return fn.instance?.procedureFields?.has(field)&&rhs===param.name
        }))continue
        param.procedure=false
        param.textHandler=true
        param.type='int'
      }
      if (forms.some(form=>['被双击','鼠标位置被移动','鼠标左键被按下','鼠标左键被放开','鼠标右键被按下','鼠标右键被放开'].some(event=>fn.name==='_'+form.name+'_'+event)) && (fn.parameters.length!==3||fn.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional)||(fn.resultType&&fn.resultType!=='bool')))fail(fn.location,'窗口鼠标位置事件需要三个整数型值参数')
      if(events.has(fn.name) && fn.name.endsWith('_被选择') && (fn.parameters.length>1 || fn.parameters.some(p=>!p.optional||p.byRef||p.array||p.type!=='text')))
        fail(fn.location,'菜单事件只接受一个可空文本参数')
      if (keyEvents.has(fn.name) && (fn.parameters.length!==2 || fn.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional) || (fn.resultType && fn.resultType!=='bool'))) fail(fn.location,'键盘事件需要两个整数型值参数和逻辑型或空返回值')
      if (paintEvents.has(fn.name) && (fn.resultType || fn.parameters.length!==4 || fn.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional))) fail(fn.location,'画板绘画事件需要四个整数型值参数和空返回值')
      if (mouseEvents.has(fn.name) && (fn.parameters.length!==3 || fn.parameters.some(p=>p.type!=='int'||p.byRef||p.array||p.optional) || (fn.resultType && fn.resultType!=='bool'))) fail(fn.location,'鼠标事件需要三个整数型值参数和逻辑型或空返回值')
      if (!events.has(fn.name) || !fn.name.endsWith('_图形鼠标左键被单击')) continue
      const [p] = fn.parameters
      if (fn.parameters.length !== 1 || p.type !== 'int' || p.array || p.byRef || p.optional) fail(fn.location, '图形事件需要一个整数型值参数')
    }
    if (group.length > 1) {
      for (const fn of group) if (!fn.exported) fn.symbol = fn.module + '::' + fn.name
    }
  }
  let nextTag=1
  for(const [name,base] of derived){
    const child=records.get(name)!,parent=records.get(base)!
    child.baseClass=base
    child.classTag=nextTag++
    for(const [key,method] of parent.methods!)if(!child.methods!.has(key))child.methods!.set(key,method)
    for(const scope of [globals,...ordered.map(f=>f.assemblyVars)]){
      const values=[...scope.records.values()].filter(r=>r.name===name)
      for(const value of values){value.baseClass=base;value.classTag=child.classTag}
    }
  }
  // Array fields receive a layout copy before class inheritance is resolved.
  for(const owner of records.values())for(const nested of owner.nested?.values()??[]){
    const type=records.get(nested.name)
    if(nested.arrayLength!==undefined && type?.methods){
      nested.methods=type.methods
      nested.baseClass=type.baseClass
      nested.classTag=type.classTag
    }
  }
  return { functions, ordered, globals, scopes, staticCount, managedStatics, records, libraries }
}
