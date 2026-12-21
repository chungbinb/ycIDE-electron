import { findOwner } from './bridge'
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
  name: string
  symbol: string
  version: LanguageVersion
  location: string
  module: string
  assemblyVars: VariableMap
  exported: boolean
  parameters: NativeParameter[]
  resultType?: NativeType
  lines: SourceLine[]
}

export interface RecordType {
  name: string
  location: string
  fields: Map<string, NativeType>
}

export class VariableMap extends Map<string, NativeSlot & { type: NativeType; location: string }> {
  readonly records = new Map<string, RecordType>()

  declaration(name: string): string | undefined {
    return this.get(name)?.location ?? this.records.get(name)?.location
  }
}

export function nativeType(name: string): NativeType | undefined {
  if (name === '整数型' || name === '字节型' || name === '短整数型') return 'int'
  if (name === '长整数型') return 'long'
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

function readParameter(fn: SourceFunction, line: SourceLine): NativeParameter {
  const { text, lineNo, location } = line
  const index = fn.parameters.length
  const label = '子程序「' + fn.name + '」的第 ' + (index + 1) + ' 个参数'
  if (fn.lines.length) fail(location, '参数必须声明在局部变量和语句之前')
  const param = parseParamDecl(text.replace(/^\.参数\s+/, '.参数 '), lineNo)
  if (!param || !identifier.test(param.name)) fail(location, label + '需要有效的参数名')
  const previous = fn.parameters.find(p => p.name === param.name)
  if (previous) fail(location, label + '「' + param.name + '」重复声明，首次声明在 ' + previous.location)
  const type = nativeType(param.type)
  if (!type) fail(location, label + '暂不支持「' + param.type + '」，仅支持整数型、逻辑型、文本型和字节集')
  const fields = text.split(',').map(part => part.trim())
  const flags = (fields[2] ?? '').replace(/\s+/g, '')
  const byRef = /参考|传址/.test(flags)
  const optional = flags.includes('可空')
  const array = flags.includes('数组')
  if (flags.replace(/参考|传址/, '').replace('可空', '').replace('数组', '')) {
    fail(location, label + '暂不支持重复或未知的标志「' + flags + '」，当前可用参考、可空、数组')
  }
  if (index >= 1000) fail(location, '参数超过当前原生后端支持的数量')
  return { name: param.name, type, location, byRef, optional, array }
}

function windowEvents(window?: NativeWindow): Set<string> {
  if (!window) return new Set()
  return new Set([
    '_' + window.name + '_创建完毕', '_' + window.name + '_被销毁',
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
        current = { name, location, fields: new Map() }
        types.set(name, current)
      } else {
        if (!current) fail(location, '成员之前需要数据类型声明', 'record.declaration')
        if (current.fields.has(name)) fail(location, '重复声明成员「' + name + '」', 'record.duplicate')
        const member = nativeType(type || '整数型')
        if (!member || flag || length) fail(location, '成员仅支持整数型、逻辑型、文本型和字节集，暂不支持指针或数组', 'record.type')
        current.fields.set(name, member)
      }
    }
  }
  for (const type of types.values()) {
    if (!type.fields.size) fail(type.location, '数据类型「' + type.name + '」没有成员', 'record.empty')
  }
  return types
}

export function collectDeclarations(sources: Iterable<[string, string]>, window?: NativeWindow) {
  const files = Array.from(sources)
  const libraries = new Set<string>()
  const records = collectRecordTypes(files)
  const functions = new Map<string, SourceFunction[]>()
  const ordered: SourceFunction[] = []
  const globals = new VariableMap()
  const managedStatics: NativeSlot[] = []
  let staticCount = 0
  for (const control of window?.controls ?? []) {
    if (!control.adapter || control.className) continue
    const slot = { storage: 'static' as const, slot: staticCount, type: 'object' as const, location: control.name, objectName: control.adapter.type, objectDll: control.adapter.dll }
    globals.set(control.name, slot)
    managedStatics.push(slot)
    staticCount += 2
  }
  const events = windowEvents(window)
  for (const [file, content] of files) {
    if (/\.edt$/i.test(file)) continue
    const { version, diagnostics, declaration: versionLine } = parseSourceVersion(content)
    if (!version || diagnostics.length) throw new NativeDiagnosticError({ file, ...diagnostics[0] })
    let current: SourceFunction | undefined
    let module = file
    let assemblyVars = new VariableMap()
    for (const [index, raw] of content.split(/\r\n?|\n/).entries()) {
      const text = normalizeSourceLine(raw)
      const location = `${file}:${index + 1}`
      if (!text || index + 1 === versionLine?.line) continue
      const library = /^\.支持库\s+([\w-]+)$/i.exec(text)
      if (library && !current && /\.eyc$/i.test(file)) {
        libraries.add(library[1].toLowerCase())
        continue
      }
      const variable = /^\.(全局变量|程序集变量)\s+(.+)$/.exec(text)
      if (/\.egv$/i.test(file) && variable?.[1] !== '全局变量') fail(location, '全局变量表中只能声明全局变量')
      if (variable) {
        const [, kind, fields] = variable
        if (current) fail(location, kind + '必须声明在子程序之前')
        const [name, declared, flag, dimensions] = fields.split(',').map(part => part.trim())
        const type = nativeType(declared || '整数型') ?? (findOwner(declared, libraries, location) ? 'object' : undefined)
        const record = records.get(declared)
        if (!identifier.test(name)) fail(location, kind + '名称无效')
        if ((!type && !record) || (flag && !(kind === '全局变量' && flag === '公开'))) {
          fail(location, kind + '的类型或标志无效')
        }
        const scope = kind === '全局变量' ? globals : assemblyVars
        const previous = scope.declaration(name)
        if (previous) fail(location, '重复声明' + kind + '「' + name + '」，首次声明在 ' + previous)
        const length = arrayLength(dimensions, location)
        function addStorage(key: string, type: NativeType): void {
          const target = { storage: 'static' as const, slot: staticCount, type, length, location, objectName: type === 'object' ? declared : undefined,
            objectDll: type === 'object' ? findOwner(declared, libraries, location)?.dll : undefined }
          if (isManaged(type) || length === 0) managedStatics.push(target)
          scope.set(key, target)
          staticCount += storageSlots(type, length)
        }
        if (type === 'object' && length !== undefined) fail(location, '暂不支持静态对象数组')
        if (record) {
          if (length !== undefined) fail(location, '暂不支持自定义类型的数组', 'record.array')
          scope.records.set(name, { ...record, location })
          for (const [key, member] of record.fields) addStorage(name + '.' + key, member)
        } else if (type) addStorage(name, type)
        if (staticCount > 0x1fffffff) fail(location, '静态存储区超过当前原生后端的寻址范围')
        continue
      }
      if (/^\.程序集\s+[^,]+(?:,\s*,\s*,.*)?$/.test(text)) {
        module = location
        assemblyVars = new VariableMap()
        current = undefined
        continue
      }
      const declaration = /^\.子程序\s+(.+)$/.exec(text)
      if (declaration) {
        const [name, returnType = '', ...attributes] = declaration[1].split(',').map(part => part.trim())
        const resultType = nativeType(returnType)
        if (!identifier.test(name) || (returnType && !resultType) || (attributes[0] && attributes[0] !== '公开')) {
          fail(location, '原生编译器仅支持整数型、逻辑型、文本型、字节集或无返回值子程序，可声明为公开')
        }
        const group = functions.get(name) ?? []
        const exported = attributes[0] === '公开'
        const previous = group.find(fn => fn.module === module || (fn.exported && exported) || name === ENTRY_NAME || events.has(name))
        if (previous) fail(location, '重复定义子程序「' + name + '」，首次声明在 ' + previous.location)
        if (name === ENTRY_NAME && resultType) fail(location, '启动子程序必须为无返回值子程序')
        if (events.has(name) && resultType) fail(location, '窗口事件「' + name + '」必须为无返回值子程序')
        // 同名私有子程序只在各自程序集内绑定。公开名称和唯一名称沿用原符号。
        current = { name, symbol: name, version, location, module, assemblyVars, exported, resultType, parameters: [], lines: [] }
        group.push(current)
        functions.set(name, group)
        ordered.push(current)
      } else {
        if (!current) fail(location, '此处需要子程序声明')
        const line = { text, location, lineNo: index + 1 }
        if (/^\.参数(?:\s|$)/.test(text)) {
          if (current.name === ENTRY_NAME) fail(location, '启动子程序不接受参数')
          if (events.has(current.name) && !current.name.endsWith('_图形鼠标左键被单击')) fail(location, '窗口事件「' + current.name + '」不接受参数')
          current.parameters.push(readParameter(current, line))
        } else current.lines.push(line)
      }
    }
  }
  for (const group of functions.values()) {
    for (const fn of group) {
      if (!events.has(fn.name) || !fn.name.endsWith('_图形鼠标左键被单击')) continue
      const [p] = fn.parameters
      if (fn.parameters.length !== 1 || p.type !== 'int' || p.array || p.byRef || p.optional) fail(fn.location, '图形事件需要一个整数型值参数')
    }
    if (group.length > 1) {
      for (const fn of group) if (!fn.exported) fn.symbol = fn.module + '::' + fn.name
    }
  }
  return { functions, ordered, globals, staticCount, managedStatics, records, libraries }
}
