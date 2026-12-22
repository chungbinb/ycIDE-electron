import { adapters, bridgeType, findOwner, invoke, tag } from './bridge'
import { readDllCommands, type DllCommand } from './dll'
import { bindLibraries, type NativeLibraries } from './libraryBinding'
import { controlIndex, lowerControlAssignment } from './controlAssignment'
import { parseExpr, type Expr } from '../../transpiler/parser'
import { parseSimpleCall } from '../../transpiler/callSyntax'
import { parseLocalVarDecl } from '../../transpiler/varDeclAst'
import { fail, NativeDiagnosticError } from './diagnostic'
import {
  arrayLength, collectDeclarations, ENTRY_NAME, identifier, nativeType,
  type SourceFunction, type SourceLine, type RecordType, VariableMap,
} from './declarations'
import type {
  ArithmeticOperator, ComparisonOperator, NativeArray, NativeCall, NativeElement, NativeFunction, NativeProgram, NativeSlot,
  NativeStatement, NativeValue, NativeWindow, NativeType, TypedValue,
} from './ir'
import { isManaged, storageSlots, typeName } from './ir'
import { bindRuntime, hasRuntimeCommand, runtimeValue } from './runtimeBinding'

export { ENTRY_NAME }
const arithmetic = new Set<string>(['+', '-', '*', '/', '%'])
const comparisons = new Set<string>(['==', '=', '!=', '<', '<=', '>', '>='])
const ifEnd: Readonly<Record<string, string>> = { 如果: '如果结束', 如果真: '如果真结束', 判断开始: '判断结束' }
const closingCommands = new Set([...Object.values(ifEnd), '否则', '默认', '判断', '判断循环尾', '循环判断尾', '计次循环尾', '变量循环尾'])
const zero: NativeValue = { kind: 'literal', value: 0 }

function alwaysReturns(body: NativeStatement[]): boolean {
  return body.some(stmt => stmt.kind === 'return' || (stmt.kind === 'if' && alwaysReturns(stmt.yes) && alwaysReturns(stmt.no)))
}

function lowerFunction(
  fn: SourceFunction, functions: Map<string, SourceFunction[]>, callableNames: Set<string>,
  globals: VariableMap, records: Map<string, RecordType>, libraries: NativeLibraries, constants: Map<string, TypedValue>, dlls: Map<string, DllCommand>, instantiate: (fn: SourceFunction, types: NativeType[]) => string, allocateStatic:(slots:number)=>number, managedStatics:NativeSlot[], window?: NativeWindow, forms: NativeWindow[] = [],
): NativeFunction {
  const locals = new VariableMap()
  const objects = new Map<string, { name: string; library: typeof adapters[string]; control?: number }>()
  for (const scope of [globals, fn.assemblyVars]) {
    for (const [key, variable] of scope) {
      if (!variable.objectName) continue
      const library = findOwner(variable.objectName, libraries.enabled, variable.location)
      if (library) objects.set(key, { name: variable.objectName, library })
    }
  }
  window?.controls.forEach(({ name, adapter, className }, index) => {
    if (adapter && className && adapter.id !== 'krnln') objects.set(name, { name: adapter.type, library: adapters[adapter.id], control: index + 1 })
  })
  if (window && !scopeOf(window.name)) objects.set(window.name,{name:'窗口',library:adapters.krnln})
  function isJediText(name:string,property:string) {
    return property === '内容' && window?.controls.some(c=>c.name===name && ['YcJediDir','YcJediFile','YcJediEdit'].includes(c.className))
  }
  function unitField(name:string,property:string) {
    if (!window || scopeOf(name) || ['标题','内容'].includes(property)) return
    const index=window.controls.findIndex(c=>c.name===name && !!c.className)
    if (index<0) return
    const control=window.controls[index]
    const owner=control.standard?.type ?? (control.buttonStyle===3||control.buttonStyle===9 ? '选择框'
      :control.className==='EDIT' ? '编辑框' :control.className==='msctls_progress32' ? '进度条'
      :control.className==='SysListView32' ? '超级列表框' : '')
    const fields=adapters.krnln.properties
    const field=fields?.find(p=>p.owner===owner && p.name===property)
      ?? (property==='位置' ? undefined : fields?.find(p=>p.owner==='窗口' && p.name===property))
    if (!field) return
    const value=invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:index+1}}],'object',[8])
    return {field,unit:{type:'object',value} as TypedValue}
  }
  function receiver(key: string, location: string): TypedValue {
    if (window && key===window.name && !scopeOf(key)) {
      return {type:'object',objectName:'窗口',value:invoke(adapters.krnln,10029,[{type:'int',value:{kind:'widget',control:-1}}],'object',[8])}
    }
    const control = objects.get(key)?.control
    return control ? { type: 'int', value: { kind: 'widget', control } } : scalar(key, location)
  }
  const dimensions = new Map<string, NativeSlot>()
  const matrixWidths = new Map<string, number>()
  const initializers: NativeStatement[] = []
  const managedLocals: NativeSlot[] = []
  let localCount = 0
  let position = 0
  let maxCallArgs = 0
  function addLocal(name: string, type: NativeType, location: string, length?: number, indirect = false) {
    const target = { type, storage: 'local' as const, slot: localCount, length, indirect, location }
    if ((isManaged(type) || length === 0) && !indirect) managedLocals.push(target)
    locals.set(name, target)
    localCount += indirect ? 2 : storageSlots(type, length)
    return target
  }
  // Preserve source-level arity for diagnostics. The internal ABI passes a record
  // as one scalar (or one address for reference parameters) per leaf.
  const parameters = fn.parameters.flatMap(param => {
    if (param.objectName) objects.set(param.name,{name:param.objectName,library:findOwner(param.objectName,libraries.enabled,param.location)!})
    if (!param.recordName) return [param]
    const record = records.get(param.recordName)!
    locals.records.set(param.name,param.array?{...record,arrayLength:0}:record)
    return [...record.fields].map(([key,type])=>({...param,name:param.name+'.'+key,type,array:param.array||record.lengths.has(key)}))
  })
  // Return records through caller-owned destinations, before optional flags.
  if (fn.resultRecord) {
    locals.records.set('$return',fn.resultRecord)
    for (const [key,type] of fn.resultRecord.fields) parameters.push({
      name:'$return.'+key,type,byRef:true,array:false,optional:false,location:fn.location,
    })
  }
  // Procedure values are opaque, full-width references to project functions.
  const procedures = new Map<string,number>()
  for (const param of parameters) {
    if (param.procedure) {
      procedures.set(param.name,localCount)
      localCount+=2
    } else addLocal(param.name, param.type, param.location, param.array ? 0 : undefined, param.byRef || param.array)
  }
  const omitted = new Map<string, NativeSlot>()
  for (const param of parameters) {
    if (param.optional) {
      const flag = {storage:'local' as const,slot:localCount++,type:'bool' as const}
      omitted.set(param.name,flag)
      if (param.recordName) omitted.set(param.name.split('.')[0],flag)
    }
  }
  // 省略的参考参数借用本次调用独有的零初值，退出时由本帧清理。
  for (const param of parameters) {
    if (!param.optional || (!param.byRef && !param.array)) continue
    const slot = locals.get(param.name)!.slot
    const length = param.array ? 0 : undefined
    const fallback = addLocal('#' + param.name, param.type, param.location, length)
    initializers.push({ kind: 'clear', slot: fallback.slot, bytes: storageSlots(param.type, length) * 4 })
    initializers.push({ kind: 'defaultReference', slot, fallback: fallback.slot, omitted: omitted.get(param.name)! })
  }

  // A by-value record owns a copy of each member array. Keep the incoming
  // descriptor alive in its argument slot, including when the argument was omitted.
  for (const param of parameters) {
    if (!param.recordName || !param.array || param.byRef || !param.name.includes('.')) continue
    const [,...parts]=param.name.split('.')
    if (!records.get(param.recordName)!.lengths.has(parts.join('.'))) continue
    if (param.type==='object') fail(param.location,'暂不支持按值传递对象数组成员')
    const source=locals.get(param.name)!
    locals.delete(param.name)
    const dest=addLocal(param.name,param.type,param.location,0)
    initializers.push({kind:'clear',slot:dest.slot,bytes:storageSlots(param.type,0)*4})
    initializers.push(invoke(adapters.krnln,10104,[
      {type:'int',value:{kind:'arrayPointer',array:{...dest,length:0}}},
      {type:'int',value:{kind:'arrayPointer',array:{...source,length:0}}},
      numberArg(tag[param.type])],'int',[1,1,1]))
  }

  function visibleFunction(name: string, location: string): SourceFunction {
    const group = functions.get(name)
    if (!group) fail(location, '未知子程序「' + name + '」', 'call.unknown')
    const target = group.find(candidate => candidate.module === fn.module) ?? group.find(candidate => candidate.exported || candidate.projectInternal)
    if (!target) fail(location, '子程序「' + name + '」未公开，声明在 ' + group[0].location, 'call.private')
    return target
  }

  function missing(name: string, index: number, location: string): never {
    const target = visibleFunction(name, location)
    const param = target.parameters[index]
    const expected = param ? typeName[param.type] + (param.array ? '数组' : '') : '无此形参'
    return fail(location, '子程序「' + name + '」第 ' + (index + 1) + ' 个参数需要' + expected + '，实际缺少实参，声明在 ' + (param?.location ?? target.location), 'call.missing')
  }

  function bindCall(name: string, args: Expr[], location: string, destination?: string): NativeCall {
    const target = visibleFunction(name, location)
    const types = target.parameters.map(param=>param.type)
    const flags: TypedValue[] = []
    const inputs = Array.from({ length: Math.max(args.length, target.parameters.length) }, (_, index): TypedValue | TypedValue[] => {
      const arg = args[index]
      const param = target.parameters[index]
      const label = '子程序「' + name + '」第 ' + (index + 1) + ' 个参数'
      const absent = !arg || arg.kind === 'omitted'
      if (param?.recordName) {
        if (absent && !param.optional) missing(name,index,location)
        const key = arg?.kind === 'var' ? arg.name : ''
        const actual = scopeOf(key)?.records.get(key)
        if (!absent && (actual?.name !== param.recordName || param.array !== (actual.arrayLength !== undefined)))
          fail(location,label + '需要' + param.recordName,'call.type')
        return [...records.get(param.recordName)!.fields].map(([field,type]): TypedValue => {
          if (param.optional) flags.push(numberArg(Number(absent)))
          if (absent) return {type,value:zero}
          const array = param.array || actual!.lengths.has(field)
          const slot = variable(key+'.'+field,location,array)
          if (array) return {type,value:{kind:'arrayPointer',array:{...slot,length:slot.length!}}}
          return {type,value:param.byRef?{kind:'address',target:slot}:{kind:'load',source:slot}}
        })
      }
      if (param?.optional) flags.push({ type: 'bool', value: { kind: 'literal', value: Number(absent) } })
      if (absent) {
        if (!param?.optional) missing(name, index, location)
        return { type: param.type, value: zero }
      }
      if (param?.procedure) {
        if (arg.kind !== 'var') return fail(location,label + '需要子程序指针')
        const slot = procedures.get(arg.name)
        if (slot !== undefined) return {type:'int',value:{kind:'callback',symbol:'',slot}}
        if (!arg.name.startsWith('&')) return fail(location,label + '需要工程内子程序地址')
        const callback = visibleFunction(arg.name.slice(1),location)
        if (callback.parameters.length || callback.resultType) return fail(location,label + '需要无参、无返回值的子程序')
        return {type:'int',value:{kind:'callback',symbol:callback.symbol}}
      }
      if (param?.array) {
        const array = arrayVariable(arg, location, label)
        if (param.generic && array.type !== 'object') types[index]=array.type
        if (array.type !== types[index] || (param.objectName && (arg.kind !== 'var' || objects.get(arg.name)?.name !== param.objectName))) {
          fail(location, label + '需要' + typeName[param.type] + '数组，实际为' + typeName[array.type] + '数组，声明在 ' + param.location, 'call.type')
        }
        return { type: types[index], value: { kind: 'arrayPointer', array } }
      }
      if (window && param.objectName && !param.byRef && arg.kind==='var' && !scopeOf(arg.name)) {
        const index = window.controls.findIndex(c=>c.name===arg.name && !c.adapter)
        const cls = window.controls[index]?.className
        const type = arg.name===window.name?'窗口':cls==='STATIC'?'标签':cls==='EDIT'?'编辑框':undefined
        if (type===param.objectName) {
          const handle:TypedValue={type:'int',value:{kind:'widget',control:index<0?-1:index+1}}
          return {type:'object',objectName:type,value:invoke(adapters.krnln,10029,[handle],'object',[8])}
        }
      }
      const unsupportedType = arg.kind === 'number' && arg.isFloat && !param?.generic && param?.type !== 'real' ? '小数型' : undefined
      const input = unsupportedType ? undefined : coerce(lowerValue(arg, location), param?.byRef || param?.generic ? undefined : param?.type)
      const actual = input ? typeName[input.type] : unsupportedType
      if (!param) fail(location, label + '多余，期望 ' + target.parameters.length + ' 个参数，实际传入' + actual + '，声明在 ' + target.location, 'call.extra')
      if (param.objectName && input?.objectName !== param.objectName) fail(location,label + '需要' + param.objectName,'call.type')
      if (param.generic && input && input.type !== 'object') types[index]=input.type
      if (!input || input.type !== types[index]) {
        fail(location, label + '「' + param.name + '」需要' + typeName[param.type] + '，实际为' + actual + '，声明在 ' + param.location, 'call.type')
      }
      if (param.byRef) {
        const { value } = input
        if ((arg.kind !== 'var' && arg.kind !== 'arrayIdx' && arg.kind !== 'ctrlProp') || (value.kind !== 'load' && value.kind !== 'element')) {
          fail(location, label + '「' + param.name + '」需要可写的参考变量或数组元素', 'call.reference')
        }
        return { type: input.type, value: { kind: 'address', target: value.kind === 'load' ? value.source : value.target } }
      }
      return input
    }).flat()
    if (target.resultRecord) {
      if (!destination || scopeOf(destination)?.records.get(destination)?.name !== target.resultRecord.name)
        fail(location,'需要将返回值赋给「'+target.resultRecord.name+'」变量','record.assignment')
      for (const [key,type] of target.resultRecord.fields) {
        inputs.push({type,value:{kind:'address',target:variable(destination+'.'+key,location)}})
      }
    }
    inputs.push(...flags)
    maxCallArgs = Math.max(maxCallArgs, inputs.length)
    return { kind: 'call', name: instantiate(target, types), args: inputs, resultType: target.resultRecord ? undefined : target.resultType, location }
  }

  function scopeOf(name: string): VariableMap | undefined {
    return [locals, fn.assemblyVars, globals].find(scope => scope.has(name) || scope.records.has(name))
  }

  function variable(name: string, location: string, allowArray = false): NativeSlot & { type: NativeType } {
    if (procedures.has(name)) fail(location,'子程序指针不可当作整数或普通变量使用')
    const root = name.split('.')[0]
    const scope = scopeOf(root)
    const variable = scope?.get(name)
    if (!variable && scope?.records.has(root)) fail(location, '需要有效的自定义类型成员「' + name + '」', 'record.member')
    if (!variable) fail(location, '未知变量「' + name + '」')
    if (variable.length !== undefined && !allowArray) fail(location, '数组「' + name + '」需要下标', 'array.index')
    return variable
  }

  function recordColumns(expr: Expr | undefined,location:string):NativeArray[]|undefined {
    if (expr?.kind !== 'var') return
    const record = scopeOf(expr.name)?.records.get(expr.name)
    if (record?.arrayLength === undefined) return
    return [...record.fields.keys()].map(key=>{
      const slot=variable(expr.name+'.'+key,location,true)
      return {...slot,length:slot.length!}
    })
  }

  function arrayVariable(expr: Expr | undefined, location: string, command: string): NativeArray {
    const columns = recordColumns(expr,location)
    const array = columns && (command==='取数组成员数'||command==='取数组下标') ? columns[0] : expr?.kind === 'var' ? variable(expr.name, location, true) : undefined
    if (array?.length === undefined) fail(location, command + '需要一个数组变量', 'array.expected')
    return { ...array, length: array.length }
  }

  function element(expr: Extract<Expr, { kind: 'arrayIdx' }>, location: string): NativeElement {
    const array = variable(expr.arrayName, location, true)
    const length = array.length
    if (length === undefined) fail(location, '「' + expr.arrayName + '」不是数组变量', 'array.expected')
    const columns = dimensions.get(expr.arrayName)
    if (columns && expr.indexExprs.length === 2) {
      const [row, col] = expr.indexExprs.map(e => lowerValue(e, location))
      if (row.type !== 'int' || col.type !== 'int') fail(location, '数组下标需要整数型', 'array.index')
      const index = runtimeValue('tableIndex', 'int', row, col, { type: 'int', value: { kind: 'load', source: columns } })
      return { array: { ...array, length }, index: index.value, location }
    }
    if (expr.indexExprs.length !== 1) fail(location, '当前仅支持一维下标', 'array.index')
    const index = lowerValue(expr.indexExprs[0], location)
    if (index.type !== 'int') fail(location, '数组下标需要整数型', 'array.index')
    if (index.value.kind === 'literal' && (index.value.value < 1 || (length > 0 && index.value.value > length))) {
      fail(location, '数组「' + expr.arrayName + '」下标越界，' + (length ? '应在 1 至 ' + length + ' 之间' : '下标从 1 开始'), 'array.range')
    }
    return { array: { ...array, length }, index: index.value, location }
  }

  function numberArg(value: number): TypedValue {
    return { type: 'int', value: { kind: 'literal', value } }
  }
  function widen(input: TypedValue, type?: NativeType): TypedValue {
    if (input.type==='long' && type==='real') return runtimeValue('longToReal',type,input)
    if (input.type !== 'int') return input
    if (type === 'long') return runtimeValue('toLong', type, input)
    if (type === 'real') return runtimeValue('toReal', type, input)
    return input
  }
  function coerce(input: TypedValue, type?: NativeType): TypedValue {
    if (type === 'int' && (input.type === 'long' || input.type === 'real')) {
      return runtimeValue('narrowInt', type, input, numberArg(Number(input.type === 'real')))
    }
    return widen(input, type)
  }
  function channelHooks(owner: string, location: string): TypedValue[] {
    const values: TypedValue[] = [window ? { type: 'int', value: { kind: 'widget', control: -1 } } : numberArg(0)]
    for (const event of ['数据到达', '客户进入', objects.get(owner)?.name === '客户' ? '连接断开' : '客户离开']) {
      const name = '_' + owner + '_' + event
      if (!callableNames.has(name)) { values.push(numberArg(0)); continue }
      const handler = visibleFunction(name, location)
      if (handler.parameters.length || handler.resultType) fail(location, name + ' 需要无参数、无返回值子程序')
      values.push({ type: 'int', value: { kind: 'callback', symbol: handler.symbol } })
    }
    return values
  }
  function bridgeCall(expr: Extract<Expr, { kind: 'call' }>, location: string, output?: string, statement = false): TypedValue | undefined {
    const parts = /^([\p{L}_][\p{L}0-9_]*)(\s*\[.+\])?\s*\.\s*([\p{L}_][\p{L}0-9_]*)$/u.exec(expr.name)
    let obj = parts ? objects.get(parts[1]) : undefined
    let unitIndex=-1
    const memberName=parts?.[3] ?? expr.name
    if (window && !callableNames.has(expr.name) && !parts?.[2] &&
        adapters.krnln.methods.some(m=>m.owner==='窗口' && m.name===memberName)) {
      if (!parts) return bridgeCall({...expr,name:window.name+'.'+expr.name}, location, output, statement)
      if (!scopeOf(parts[1]) && (!obj || (obj.control && !obj.library.methods.some(m=>m.owner===obj?.name && m.name===memberName)))) {
        unitIndex=window.controls.findIndex(c=>c.name===parts[1] && !!c.className)
        if (unitIndex>=0) obj={name:'窗口',library:adapters.krnln}
      }
    }
    if ((parts && !obj) || callableNames.has(expr.name)) return
    const name = parts ? parts[3] : expr.name
    const dll = !parts && dlls.get(name)
    if (dll) {
      if (!/^[\w-][\w.-]*\.dll$/i.test(dll.dll) || !/^[\w?$@][\w?$@.]*$/.test(dll.entry))
        fail(location, name + ' 需要 DLL 文件名和按名称导出的入口')
      const resultType = dll.result ? nativeType(dll.result) : 'int'
      if (!resultType || !['int','bool','long','real','text'].includes(resultType)) fail(location, name + ' 暂不支持此 DLL 返回类型 ' + dll.result)
      if (!dll.result && !statement) fail(location, name + ' 没有返回值')
      if (expr.args.length > dll.params.length || dll.params.length > 64) fail(location, name + ' DLL 参数数量错误')
      const dllRecords = new Map<number, {size:number;fields:{offset:number;width:number;slot:NativeSlot}[]}>()
      const args = dll.params.map((param, i): TypedValue => {
        const input = expr.args[i], expected = nativeType(param.type)
        const label = name + ' 第 ' + (i + 1) + ' 个参数'
        if (!input || input.kind === 'omitted') {
          if (!param.optional) fail(location, label + ' 不可省略')
          return numberArg(0)
        }
        if (records.has(param.type) && !param.array && input.kind === 'var') {
          const record = scopeOf(input.name)?.records.get(input.name)
          if (!record || record.name !== param.type || record.lengths.size || record.refs.size || record.widths.size !== record.fields.size || !record.fields.size)
            return fail(location,label + ' 需要定长整数成员结构 ' + param.type)
          let size = 0, alignment = 1
          const fields = [...record.widths].map(([key,width]) => {
            alignment = Math.max(alignment,width)
            const offset = Math.ceil(size/width)*width
            size = offset+width
            return {offset,width,slot:variable(input.name+'.'+key,location)}
          })
          dllRecords.set(i,{size:Math.ceil(size/alignment)*alignment,fields})
          return numberArg(0)
        }
        if (!expected || param.array || expected === 'object') fail(location, label + ' 暂不支持 ' + param.type)
        if (param.ref) {
          if (input.kind !== 'var' || !['int','bool','long','real'].includes(expected)) fail(location, label + ' 需要可传址的数值或逻辑变量')
          const target = variable(input.name, location)
          if (target.type !== expected) fail(location, label + ' 传址类型不匹配')
          return { type: expected, value: { kind: 'address', target } }
        }
        const arg = coerce(lowerValue(input, location), expected)
        if (arg.type !== expected) fail(location, label + ' 需要' + param.type)
        return arg
      })
      maxCallArgs = Math.max(maxCallArgs, args.length)
      return { type: resultType, value: { kind: 'runtime', operation: 'dll', dll, dllRecords, args, resultType } }
    }
    if (!parts && name === '复制易包常量') {
      if (expr.args.length !== 1) return fail(location,name + '需要一个参数')
      if (output) {
        const a = arrayVariable(expr.args[0],location,name)
        const dest = variable(output, location, true)
        if (a.type === 'object' || dest.type !== a.type || dest.length !== 0) return fail(location,name + '需要同类型的动态目标数组')
        return {type:'int',value:invoke(adapters.krnln,10104,[
          {type:'int',value:{kind:'arrayPointer',array:{...dest,length:0}}},
          {type:'int',value:{kind:'arrayPointer',array:a}},numberArg(tag[a.type])],'int',[1,1,1])}
      }
      const input = lowerValue(expr.args[0],location)
      if(input.type === 'object') return fail(location,name + '不支持对象')
      if(input.type !== 'text' && input.type !== 'bytes') return input
      return runtimeValue('concat',input.type,input,{type:input.type,value:{kind:'string',value:'',binary:input.type==='bytes'}})
    }
    if (!parts && name === '执行子程序' && expr.args[0]?.kind === 'var' && procedures.has(expr.args[0].name)) {
      if (!statement || expr.args.length !== 1) return fail(location,'子程序指针调用仅支持无参、无返回值的子程序')
      return { type:'int',value:{kind:'call',name,callbackSlot:procedures.get(expr.args[0].name),args:[],location} }
    }
    if (!parts && name === '执行子程序' && libraries.enabled.has('shellex')) {
      const [address, ...args] = expr.args
      if (output || address?.kind !== 'var' || !address.name.startsWith('&') || args.length > 1) return fail(location, '执行子程序需要工程内子程序地址及至多一个参数')
      const call = bindCall(address.name.slice(1), args, location)
      if (call.resultType !== 'int' && !statement) return fail(location, '执行子程序需要整数型返回值')
      return { type: call.resultType ?? 'int', value: call }
    }
    if (!parts && ['是否为空', '取数组成员数', '取数组下标', '删除成员', '复制数组', '加入成员', '重定义数组', '清除数组'].includes(name)) return
    const lib = obj?.library ?? Object.entries(adapters).find(([id, l]) =>
      id !== 'krnln' &&
      (libraries.enabled.has(id) || [...objects.values()].some(o => o.library === l)) && l.methods.some(m => !m.owner && (m.name === name || m.aliases?.includes(name))))?.[1]
      ?? (!parts && (!hasRuntimeCommand(name, libraries) || (name === '寻找文本' && expr.args.length === 4)) && adapters.krnln?.methods.some(m => !m.owner && m.name === name) ? adapters.krnln : undefined)
    if (!lib) return
    let operation = name
    if (lib === adapters.figures && name === '取操作接口' && expr.args.length === 1) {
      const indices = expr.args[0]
      if (indices.kind === 'arrayLit') expr = { ...expr, args: indices.elementExprs }
      if (indices.kind === 'call' && indices.name === parts?.[1] + '.取所有图形索引' && !indices.args.length) {
        operation = '$all'
        expr = { ...expr, args: [] }
      }
    }
    const method = lib.methods.find(m => m.owner === (obj?.name ?? '') && (m.name === operation || m.aliases?.includes(name)))
    if (!method) return fail(location, '当前原生后端未接入「' + expr.name + '」')
    const args: TypedValue[] = [], tags: number[] = []
    function push(arg: TypedValue, id = tag[arg.type]) { args.push(arg); tags.push(id) }
    const ret = bridgeType(method.ret)
    if (lib === adapters.krnln && !obj && ['取平均值','求和','取最大值','取最小值','取最大时间','取最小时间','计算数目','复制记录','计算排序','查找'].includes(name)) {
      const sort = name === '计算排序', find = name === '查找', count = name === '计算数目', copy = name === '复制记录'
      const at = (i: number) => expr.args[i] && expr.args[i].kind !== 'omitted' ? lowerValue(expr.args[i], location) : undefined
      if (!sort && !copy && expr.args.length > (find || count ? 1 : 2)) fail(location, name + '参数过多')
      const item = find || count || copy ? numberArg(1) : at(sort ? 1 : 0)
      if (!item || !['real','int','long','text'].includes(item.type)) return fail(location, name + '需要计算表达式')
      const condition = at(find || count ? 0 : sort ? 3 : 1)
      if ((find && !condition) || (condition && condition.type !== 'bool')) {
        if (functions.has(name)) visibleFunction(name,location)
        fail(location, name + '需要逻辑型记录条件')
      }
      if (sort || copy) {
        const start = sort ? 4 : 2
        for (const i of [0,sort?2:-1,...expr.args.slice(start).map((_,j)=>j+start)]) {
          const input = at(i)
          if (!input && i !== 0) push(numberArg(0),0)
          else if (!input || input.type !== (sort && i === 2 ? 'bool' : 'text')) fail(location,name + '参数类型错误')
          else push(input)
        }
      }
      const value = invoke(lib,10103,[],ret,[])
      value.scan = { begin: invoke(lib,method.op,args,'bool',tags), condition: condition?.value ?? numberArg(1).value,
        accept: invoke(lib,10101,[item],'int',[tag[item.type]]), next: invoke(lib,10102,[],'bool',[]) }
      return {type:ret,value}
    }
    if (method.array) {
      if (!output) return fail(location, '请将返回数组赋给动态数组变量')
      const a = variable(output, location, true)
      if ((a.length !== 0 && lib !== adapters.ecalc) || a.type !== ret || (ret === 'object' && objects.get(output)?.name !== method.ret)) {
        return fail(location, '需要' + method.ret + '动态数组')
      }
      push({ type: 'int', value: { kind: 'arrayPointer', array: { ...a, length: a.length ?? 0 } } })
      if (method.table) {
        const column = dimensions.get(output) ?? addLocal('$columns' + output, 'int', location)
        dimensions.set(output, column)
        push({ type: 'int', value: { kind: 'address', target: column } })
      } else push({ type: 'int', value: zero }, 0)
    } else if (output) return fail(location, '该方法不返回数组')
    if (unitIndex>=0) {
      const handle:TypedValue={type:'int',value:{kind:'widget',control:unitIndex+1}}
      push({type:'object',value:invoke(adapters.krnln,10029,[handle],'object',[8])},tag.object)
    } else if (parts && obj) push(receiver(parts[1] + (parts[2] || ''), location), obj.control ? 8 : tag.object)
    const params = method.params.slice()
    if (method.variadic && params.length) {
      while (params.length < expr.args.length) params.push(params[params.length - 1])
    }
    if (lib === adapters.krnln && (method.variadic || method.coreHost || method.owner)) push(numberArg(params.length))
    if (expr.args.length > params.length) fail(location, name + '实参过多', 'call.count')
    params.forEach(([type, optional, ref, array], i) => {
      const source = expr.args[i]
      const prefix = name + ' 第 ' + (i + 1) + ' 个参数'
      if (!source || source.kind === 'omitted') {
        if (!optional) fail(location, prefix + '不可省略', 'call.count')
        push({ type: 'int', value: zero }, 0)
        return
      }
      if (lib===adapters.krnln && name==='信息框' && i===3 && window && source.kind==='var' && source.name===window.name) {
        push({type:'int',value:{kind:'widget',control:-1}},8)
        return
      }
      if (lib === adapters.krnln && method.coreHost && type === '条件表达式') fail(location, prefix + '暂不支持跨进程条件表达式')
      if (lib === adapters.egrid && name === '打印到打印机') {
        if (source.kind !== 'var' || objects.get(source.name)?.name !== '打印机') return fail(location, prefix + '需要打印机对象')
        const dc = adapters.echartbar.methods.find(m => m.name === '$dc')!
        push({ type: 'long', value: invoke(adapters.echartbar, dc.op, [receiver(source.name, location)], 'long', [tag.object]) })
        return
      }
      if (method.event === '反馈事件' && type === '标签') {
        if (!window || source.kind !== 'var' || !window.controls.some(c => c.name === source.name && c.className === 'STATIC')) return fail(location, prefix + '需要标签')
        push({ type: 'int', value: zero }, 0)
        return
      }
      if (type === '窗口句柄') {
        if (source.kind !== 'var' || !objects.get(source.name)?.control) return fail(location, prefix + '需要窗口组件')
        push(receiver(source.name, location), 8)
        return
      }
      if (type === '子程序指针') {
        if (lib.dll === 'yc-downlib-v1.dll') return fail(location, '当前 FTP 连接不支持提供回调')
        if (source.kind !== 'var' || !source.name.startsWith('&') || window) return fail(location, prefix + '需要控制台子程序地址')
        const fn = visibleFunction(source.name.slice(1), location)
        if (lib === adapters.pop3) {
          if (fn.parameters.length !== 3 || fn.parameters.some(p => p.type !== 'int' || p.array || p.byRef || p.optional) || fn.resultType !== 'bool') {
            return fail(location, '邮件回调需要三个整数型值参数和逻辑型返回值')
          }
          push({ type: 'int', value: { kind: 'callback', symbol: fn.symbol } })
          return
        }
        const limit = name === '创建线程消息循环' ? 3 : ((lib === adapters.esslayer && name === '启动') || lib === adapters.opengl ? 0 : 1)
        if (fn.parameters.length > limit || fn.parameters.some(p => p.type !== 'int' || p.array || p.byRef || p.optional) || fn.resultType) {
          return fail(location, '回调需要无返回值、至多 ' + limit + ' 个整数型值参数的子程序')
        }
        push({ type: 'int', value: { kind: 'callback', symbol: fn.symbol } })
        return
      }
      if (array) {
        if (!ref && source.kind === 'arrayLit' && source.isText && type === '文本型') {
          const length = source.elementExprs.length
          const slot = addLocal('$literal' + localCount, 'text', location, length)
          const array = { ...slot, length }
          initializers.push({ kind: 'clear', slot: slot.slot, bytes: storageSlots('text', length) * 4 })
          source.elementExprs.forEach((item, index) => {
            if (item.kind !== 'text') return fail(location, prefix + '需要文本常量')
            initializers.push({ kind: 'storeElement', target: { array, index: numberArg(index + 1).value, location }, value: lowerValue(item, location).value })
          })
          push({ type: 'int', value: { kind: 'arrayPointer', array } })
          return
        }
        const a = arrayVariable(source, location, name)
        if (a.type === 'object' && (source.kind !== 'var' || objects.get(source.name)?.name !== type)) fail(location, prefix + '需要' + type + '数组')
        if (a.type !== bridgeType(type) || (ref && a.length)) fail(location, prefix + '需要' + type + '动态数组')
        const width = source.kind === 'var' && lib === adapters.ecalc ? matrixWidths.get(source.name) : undefined
        push({ type: 'int', value: { kind: 'arrayPointer', array: a } }, width ? -width : tag.int)
        return
      }
      const arg = coerce(lowerValue(source, location), ref ? undefined : bridgeType(type))
      if (type === '通用型' && ([adapters.esslayer, adapters.figures, adapters.commobj, adapters.deelxregex, adapters.sock, adapters.exmlparser].includes(lib!) ||
          (lib === adapters.eapi && ['取图片宽度', '取图片高度', '取图片格式', '安装字体'].includes(name))) &&
          arg.type !== 'text' && arg.type !== 'bytes') fail(location, prefix + '需要文本型或字节集', 'call.type')
      if (type === '通用型' && lib === adapters.ogrelib && name === '设置纹理') {
        if (arg.type !== 'int' && !(arg.type === 'object' && ['纹理','基础纹理','立体纹理','立方体纹理'].includes(arg.objectName ?? ''))) fail(location, prefix + '需要纹理对象或 0')
        push(arg)
        return
      }
      if (type === '通用型' && lib === adapters.eapi && ['取快捷方式目标', '删除字体'].includes(name) && !['text', 'int'].includes(arg.type)) fail(location, prefix + '需要整数型或文本型')
      if (type !== '通用型' && arg.type !== bridgeType(type)) fail(location, prefix + '需要' + type, 'call.type')
      if (arg.type === 'object' && !(lib === adapters.krnln && (type === '对象' || type === '变体型' || type === '通用型') && ['对象','变体型'].includes(arg.objectName || '')) && (source.kind !== 'var' || objects.get(source.name)?.name !== type)) {
        fail(location, prefix + '需要' + type + '对象', 'call.type')
      }
      if (arg.type === 'object') {
        push(arg)
      } else if (ref) {
        if (arg.value.kind !== 'load' && arg.value.kind !== 'element') return fail(location, prefix + '需要可写变量', 'call.type')
        const target = arg.value.kind === 'load' ? arg.value.source : arg.value.target
        push({ type: 'int', value: { kind: 'address', target } }, tag[arg.type])
      } else push(arg)
    })
    if (parts && lib === adapters.krnln && obj?.name === '客户' && name === '连接') {
      for (const arg of channelHooks(parts[1], location)) push(arg)
    }
    if (method.event) {
      const feedback = method.event === '反馈事件'
      const label = expr.args[3]
      const owner = feedback ? label?.kind === 'var' && label.name : parts?.[1]
      const eventName = '_' + owner + '_' + method.event
      const handler = window && owner && callableNames.has(eventName) && visibleFunction(eventName, location)
      if (handler) {
        const text = method.event === '识别到语音'
        const result = feedback ? 'int' : text ? undefined : 'bool'
        if (handler.resultType !== result || handler.parameters.length !== (feedback ? 2 : 1) ||
            handler.parameters.some(p => p.type !== (text ? 'text' : 'int') || p.byRef || p.optional || p.array)) {
          return fail(location, '支持库事件参数或返回值不匹配「' + eventName + '」')
        }
        push({ type: 'int', value: { kind: 'widget', control: -1 } }, 8)
        push({ type: 'int', value: { kind: 'callback', symbol: handler.symbol } })
      } else {
        push({ type: 'int', value: zero }, 0)
        push({ type: 'int', value: zero }, 0)
      }
    }
    if (!statement && method.ret === '无返回值') return fail(location, name + '没有返回值')
    const type = method.array ? 'int' : ret
    return { type, objectName: type === 'object' ? method.ret : undefined, value: invoke(lib, method.op, args, type, tags) }
  }

  function lowerValue(expr: Expr, location: string): TypedValue {
    switch (expr.kind) {
      case 'arrayLit': {
        const bytes = expr.elementExprs.map(item => {
          if (item.kind !== 'number' || item.isFloat || item.value < 0n || item.value > 255n) {
            return fail(location, '字节集成员必须是 0 至 255 的整数')
          }
          return Number(item.value)
        })
        return { type: 'bytes', value: { kind: 'string', binary: true, value: Buffer.from(bytes).toString('latin1') } }
      }
      case 'arrayIdx': {
        const slot = variable(expr.arrayName, location, true)
        if (slot.type === 'bytes' && slot.length === undefined) {
          if (expr.indexExprs.length !== 1) fail(location, '字节集只支持一维下标', 'array.index')
          const index = lowerValue(expr.indexExprs[0], location)
          if (index.type !== 'int') fail(location, '字节集下标需要整数型', 'array.index')
          return runtimeValue('byteAt', 'int', { type: 'bytes', value: { kind: 'load', source: slot } }, index)
        }
        const target = element(expr, location)
        return { type: target.array.type, objectName: objects.get(expr.arrayName)?.name, value: { kind: 'element', target } }
      }
      case 'ctrlProp': {
        const obj = objects.get(expr.objectName)
        const native=unitField(expr.objectName,expr.propertyName)
        if (native) {
          const type=bridgeType(native.field.type)
          return {type,value:invoke(adapters.krnln,native.field.read,[native.unit],type,[tag.object])}
        }
        if (obj && !isJediText(expr.objectName,expr.propertyName) && !(obj.control && expr.propertyName === '标题')) {
          const field = obj.library.properties?.find(p => p.owner === obj.name && p.name === expr.propertyName)
          if (!field) return fail(location, '不支持的对象属性「' + expr.propertyName + '」')
          const type = bridgeType(field.type)
          return { type, objectName: type === 'object' ? field.type : undefined, value: invoke(obj.library, field.read, [receiver(expr.objectName, location)], type, [obj.control ? 8 : tag.object]) }
        }
        if (scopeOf(expr.objectName)) {
          const source = variable(expr.objectName + '.' + expr.propertyName, location)
          return { type: source.type, value: { kind: 'load', source } }
        }
        if (!window) fail(location, '控制台工程不能访问窗口控件')
        const control = controlIndex(window, location, expr.objectName, expr.propertyName)
        return { type: 'text', value: { kind: 'control', control } }
      }
      case 'const': {
        const projectValue = constants.get(expr.name)
        if (projectValue) return projectValue
        if (/^[0-9a-f]{6}$/i.test(expr.name)) return numberArg(parseInt(expr.name.match(/../g)!.reverse().join(''), 16))
        const text = libraries.texts.get(expr.name)
        if (text !== undefined) return { type: 'text', value: { kind: 'string', value: text } }
        const implicit = [...objects.values()].flatMap(obj => obj.library.constants ?? []).find(([name]) => name === expr.name)
        if (implicit?.[1] === 'text') return { type: 'text', value: { kind: 'string', value: implicit[2] } }
        const real=libraries.reals.get(expr.name) ?? (implicit ? Number(implicit[2]) : undefined)
        if (real!==undefined && Number.isFinite(real) && !Number.isInteger(real)) {
          const bytes=Buffer.alloc(8)
          bytes.writeDoubleLE(real)
          return {type:'real',value:{kind:'string',binary:true,value:bytes.toString('latin1')}}
        }
        const value = libraries.integers.get(expr.name) ?? (implicit ? Number(implicit[2]) | 0 : undefined)
        if (value === undefined) return fail(location, '未知或未启用的支持库常量「#' + expr.name + '」')
        return { type: 'int', value: { kind: 'literal', value } }
      }
      case 'text':
        return { type: 'text', value: { kind: 'string', value: expr.value } }
      case 'number':
        if (expr.isFloat) {
          const data = Buffer.alloc(8)
          data.writeDoubleLE(Number(expr.rawText))
          return { type: 'real', value: { kind: 'string', binary: true, value: data.toString('latin1') } }
        }
        if (expr.value < -2147483648n || expr.value > 2147483647n) fail(location, '文字值超出整数型范围')
        return { type: 'int', value: { kind: 'literal', value: Number(expr.value) } }
      case 'bool':
        return { type: 'bool', value: { kind: 'literal', value: Number(expr.value) } }
      case 'var': {
        if (!scopeOf(expr.name.split('.')[0]) &&
            (constants.has(expr.name) || libraries.texts.has(expr.name) || libraries.integers.has(expr.name))) {
          return lowerValue({ kind: 'const', name: expr.name }, location)
        }
        const source = variable(expr.name, location)
        return { type: source.type, objectName: objects.get(expr.name)?.name, value: { kind: 'load', source } }
      }
      case 'call': {
        if (expr.name === '多项选择' && !callableNames.has(expr.name)) {
          if (expr.args.length < 2) fail(location,'多项选择需要索引和候选值','call.count')
          const [selector,...items] = expr.args.map(arg=>lowerValue(arg,location))
          const index = coerce(selector,'int')
          if (index.type !== 'int') fail(location,'多项选择需要整数型索引','call.type')
          const type = items.reduce((type,item)=>widen(item,type).type,items[0].type)
          const objectName = items[0].objectName
          const options = items.map(item=>{
            const candidate = widen(item,type)
            if (candidate.type !== type || candidate.objectName !== objectName) fail(location,'多项选择的候选值类型不一致','call.type')
            return candidate.value
          })
          return {type,objectName,value:{kind:'select',index:index.value,options,location}}
        }
        if (expr.name === '选择' && !callableNames.has(expr.name)) {
          if (expr.args.length !== 3) fail(location,'选择需要三个参数','call.count')
          const [condition,yes,no] = expr.args.map(arg=>lowerValue(arg,location))
          if (condition.type !== 'bool') fail(location,'选择的条件需要逻辑型','call.type')
          const a = widen(yes,no.type), b = widen(no,yes.type)
          if (a.type !== b.type || a.objectName !== b.objectName) fail(location,'选择的两个候选值类型不一致','call.type')
          return {type:a.type,objectName:a.objectName,value:{kind:'choose',condition:condition.value,yes:a.value,no:b.value}}
        }
        const linked = bridgeCall(expr, location)
        if (linked) return linked
        if (!callableNames.has(expr.name) && expr.name === '是否为空') {
          const input = expr.args[0]
          const source = input?.kind === 'var' && omitted.get(input.name)
          if (!source || expr.args.length !== 1) fail(location, '是否为空需要本子程序的可空参数变量', 'call.optional')
          return { type: 'bool', value: { kind: 'load', source } }
        }
        if (!callableNames.has(expr.name) && (expr.name === '取数组成员数' || expr.name === '取数组下标')) {
          const array = arrayVariable(expr.args[0], location, expr.name)
          if (expr.args.length !== 1 && !(expr.name === '取数组下标' && expr.args.length === 2 &&
              (expr.args[1].kind === 'omitted' || (expr.args[1].kind === 'number' && expr.args[1].value === 1n)))) {
            fail(location, expr.name + '当前仅支持一维数组', 'array.dimension')
          }
          return { type: 'int', value: array.length ? { kind: 'literal', value: array.length } : { kind: 'arrayCount', array } }
        }
        if (!callableNames.has(expr.name) && hasRuntimeCommand(expr.name, libraries)) {
          const output = libraries.optionalOutputs.get(expr.name)
          const args = expr.args.map((arg, i): TypedValue => {
            if (i === output) {
              if (arg.kind === 'omitted') return { type: 'bool', value: zero }
              const item = lowerValue(arg, location)
              if (item.type !== 'bool' || (item.value.kind !== 'load' && item.value.kind !== 'element')) {
                return fail(location, '执行结果需要可写的逻辑型变量', 'call.type')
              }
              return { type: 'bool', value: { kind: 'address', target: item.value.kind === 'load' ? item.value.source : item.value.target } }
            }
            if (arg.kind === 'omitted' && ((expr.name === '取代码' && i === 1) ||
                (i === 2 && (expr.name === '寻找文本' || expr.name === '取字节集数据')))) {
              return { type: 'int', value: { kind: 'literal', value: 1 } }
            }
            if (expr.name === '取字节集数据' && i === 1 && arg.kind === 'const') {
              const typeId = ['字节型', '短整数型', '整数型'].indexOf(arg.name) + 1
              return { type: 'int', value: { kind: 'literal', value: typeId } }
            }
            const input = lowerValue(arg, location)
            if (expr.name === '取字节集数据' && i === 2 && input.type === 'int' &&
                (arg.kind === 'var' || arg.kind === 'ctrlProp' || arg.kind === 'arrayIdx')) {
              const value = input.value
              if (value.kind === 'load' || value.kind === 'element') {
                return { type: 'int', value: { kind: 'address', target: value.kind === 'load' ? value.source : value.target } }
              }
            }
            return input
          })
          if (args.length === output) args.push({ type: 'bool', value: zero })
          return bindRuntime(expr.name, args, location, libraries)
        }
        const call = bindCall(expr.name, expr.args, location)
        if (!call.resultType) fail(location, '子程序「' + expr.name + '」没有返回值')
        return { type: call.resultType, objectName:visibleFunction(expr.name,location).resultObject,value: call }
      }
      case 'unop': {
        const { type, value } = lowerValue(expr.operand, location)
        if ((type === 'long' || type === 'real') && expr.operator !== '!') {
          const operand = { type, value }
          return expr.operator === '+' ? operand : runtimeValue('wideMath', type, widen(numberArg(0), type), operand, numberArg(1), numberArg(Number(type === 'real')))
        }
        if (type !== (expr.operator === '!' ? 'bool' : 'int')) fail(location, '一元运算的操作数类型不匹配')
        if (expr.operator === '+') return { type, value }
        return { type, value: { kind: 'unary', operator: expr.operator, operand: value } }
      }
      case 'binop': {
        const lhs = lowerValue(expr.left, location), rhs = lowerValue(expr.right, location)
        if (expr.operator==='÷') {
          const left=widen(lhs,'real'), right=widen(rhs,'real')
          if(left.type!=='real'||right.type!=='real') fail(location,'相除需要数值型操作数')
          return runtimeValue('wideMath','real',left,right,numberArg(3),numberArg(1))
        }
        const left = widen(lhs, rhs.type), right = widen(rhs, lhs.type)
        const operator = expr.operator === '=' ? '==' : expr.operator
        if (left.type !== right.type) fail(location, '二元运算的操作数类型不匹配')
        if (left.type === 'long' || left.type === 'real') {
          const compare = ['==', '!=', '<', '<=', '>', '>='].indexOf(operator)
          const op = ['+', '-', '*', '/', '%'].indexOf(operator)
          if (compare < 0 && (op < 0 || (op >= 3 && left.type === 'long'))) return fail(location, '不支持的宽数值运算')
          return runtimeValue(compare < 0 ? 'wideMath' : 'wideCompare', compare < 0 ? left.type : 'bool',
            left, right, numberArg(compare < 0 ? op : compare), numberArg(Number(left.type === 'real')))
        }
        if (left.type === 'object') return fail(location, '支持库对象不支持直接运算')
        if (isManaged(left.type)) {
          if (operator === '+') return runtimeValue('concat', left.type, left, right)
          if (operator === '==' || operator === '!=') {
            const equal = runtimeValue('equal', 'bool', left, right)
            return operator === '==' ? equal : { type: 'bool', value: { kind: 'unary', operator: '!', operand: equal.value } }
          }
          fail(location, typeName[left.type] + '当前仅支持连接和相等性比较')
        }
        if (arithmetic.has(operator)) {
          if (left.type !== 'int') fail(location, '算术运算需要整数型操作数')
          if (operator === '/' || operator === '%') {
            if (right.value.kind === 'literal' && !right.value.value) fail(location, '整除或求余数的除数不能为 0')
            return { type: 'int', value: { kind: 'divide', operator, left: left.value, right: right.value, location } }
          }
          return { type: 'int', value: { kind: 'binary', operator: operator as ArithmeticOperator, left: left.value, right: right.value } }
        }
        if (comparisons.has(operator)) {
          if (left.type !== 'int' && operator !== '==' && operator !== '!=') fail(location, '大小比较需要整数型操作数')
          return { type: 'bool', value: { kind: 'binary', operator: operator as ComparisonOperator, left: left.value, right: right.value } }
        }
        if (operator === '&&' || operator === '||') {
          if (left.type !== 'bool') fail(location, '逻辑运算需要逻辑型操作数')
          return { type: 'bool', value: { kind: 'binary', operator, left: left.value, right: right.value } }
        }
        return fail(location, `原生编译器暂不支持运算符「${operator}」`)
      }
      default:
        return fail(location, '原生编译器暂不支持该表达式')
    }
  }

  function expression(text: string, location: string): Expr {
    const expr = parseExpr(text, { strictScalarExpressions: true, keepOmittedArguments: true })
    if (typeof expr === 'string') fail(location, `原生编译器无法解析表达式「${text}」`)
    return expr
  }

  function scalar(text: string, location: string): TypedValue {
    return lowerValue(expression(text, location), location)
  }

  function value(text: string, location: string, expected?: NativeType): NativeValue {
    const result = coerce(scalar(text, location), expected)
    if (expected && result.type !== expected) fail(location, '需要' + typeName[expected] + '表达式，实际为' + typeName[result.type])
    return result.value
  }

  while (fn.lines[position]?.text.startsWith('.局部变量 ')) {
    const line = fn.lines[position++]
    const declaration = parseLocalVarDecl(line.text, line.lineNo)
    const fields = line.text.slice(6).split(',').map(part => part.trim())
    const record = declaration && records.get(declaration.type)
    const library = declaration && !record && findOwner(declaration.type, libraries.enabled, line.location)
    const type = declaration && (library ? 'object' : nativeType(declaration.type))
    if (!declaration || (!type && !record) || !identifier.test(fields[0]) ||
        (fields[2] && fields[2] !== '静态')) {
      fail(line.location, '无效的局部变量声明或暂不支持的类型「' + fields[1] + '」')
    }
    const previous = fn.parameters.find(param => param.name === declaration.name)
    if (previous) fail(line.location, '局部变量「' + declaration.name + '」与参数同名，参数声明在 ' + previous.location)
    if (locals.declaration(declaration.name)) fail(line.location, '重复声明局部变量「' + declaration.name + '」')
    if (locals.size >= 1000) fail(line.location, '局部变量超过当前原生后端支持的数量')
    const matrix = type === 'real' && /^["“]([1-9]\d*),\s*([1-9]\d*)["”]$/.exec(fields.slice(3).join(','))
    const length = arrayLength(matrix ? String(Number(matrix[1]) * Number(matrix[2])) : fields[3], line.location)
    if (declaration.isStatic || fields[2]==='静态') {
      if (!type || record || matrix || (library && length!==undefined)) fail(line.location,'暂不支持静态记录、矩阵或对象数组')
      const slot=allocateStatic(storageSlots(type,length))
      const variable={storage:'static' as const,slot,type,length,location:line.location,
        objectName:library?declaration.type:undefined,objectDll:library ? library.dll : undefined}
      locals.set(declaration.name,variable)
      if (isManaged(type) || length===0) managedStatics.push(variable)
      if (library) objects.set(declaration.name,{name:declaration.type,library})
      continue
    }
    if (matrix) {
      const width = Number(matrix[2])
      const column = addLocal('$columns' + declaration.name, 'int', line.location)
      dimensions.set(declaration.name, column)
      matrixWidths.set(declaration.name, width)
      initializers.push({ kind: 'store', target: column, value: { kind: 'literal', value: width } })
    }
    if (record) {
      if (length !== undefined && (record.lengths.size || record.refs.size)) fail(line.location,'暂不支持含数组或指针的结构数组','record.array')
      locals.records.set(declaration.name, { ...record, location: line.location,arrayLength:length })
      for (const [member, fieldType] of record.fields) {
        const count = length ?? record.lengths.get(member)
        const target = addLocal(declaration.name + '.' + member, fieldType, line.location, count)
        if (count !== undefined) initializers.push({ kind: 'clear', slot: target.slot, bytes: storageSlots(fieldType, count) * 4 })
        else initializers.push({ kind: 'store', target, value: zero })
      }
    } else if (type) {
      const target = addLocal(declaration.name, type, line.location, length)
      if (library) {
        objects.set(declaration.name, { name: declaration.type, library })
        if (length === undefined) {
          initializers.push({ kind: 'store', target, value: zero })
          initializers.push({ kind: 'store', target, value: invoke(library, library.constructors[declaration.type], [], 'object', []) })
          continue
        }
      }
      if (length !== undefined) initializers.push({ kind: 'clear', slot: target.slot, bytes: storageSlots(type, length) * 4 })
      else initializers.push({ kind: 'store', target, value: zero })
    }
  }

  function readFor(counting: boolean, args: string[], line: SourceLine, depth: number): NativeStatement {
    const { location } = line
    const name = counting ? '计次循环首' : '变量循环首'
    const required = counting ? 1 : 3
    if (args.length < required || args.length > required + 1 || args.slice(0, required).some(arg => !arg)) {
      fail(location, name + '需要 ' + required + ' 个整数型参数和一个可省略的循环变量')
    }
    const one: NativeValue = { kind: 'literal', value: 1 }
    const start = counting ? one : value(args[0], location, 'int')
    const limit = value(args[counting ? 0 : 1], location, 'int')
    const step = counting ? one : value(args[2], location, 'int')
    if (step.kind === 'literal' && !step.value) fail(location, '变量循环的递增值不能为 0')
    const userName = args[required]
    if (userName && !identifier.test(userName)) fail(location, name + '的循环变量必须是整数型变量')
    const user = userName ? variable(userName, location) : undefined
    if (user && user.type !== 'int') fail(location, name + '的循环变量必须是整数型变量')
    const counter: NativeSlot = !counting && user ? user : { storage: 'local', slot: localCount++ }
    const limitSlot = localCount++
    const stepSlot = localCount++
    const body = readBlock(depth + 1)
    const end = takeClosing(counting ? '计次循环尾' : '变量循环尾', line)
    if (end.args.length) fail(end.line.location, end.name + '不接受参数')
    return { kind: 'for', location, counter, record: counting ? user : undefined, start, limit, step, limitSlot, stepSlot, body }
  }

  function assignRecord(dest: string, record: RecordType, source: Expr, location: string, statements: NativeStatement[]) {
    if (source.kind === 'call') {
      statements.push(bindCall(source.name,source.args,location,dest))
      return
    }
    if (source.kind !== 'var' || scopeOf(source.name)?.records.get(source.name)?.name !== record.name) {
      fail(location,'赋值右侧需要「'+record.name+'」类型的变量','record.assignment')
    }
    for (const key of record.fields.keys()) {
      const target = variable(dest+'.'+key,location)
      const from = variable(source.name+'.'+key,location)
      statements.push({kind:'store',target,value:{kind:'load',source:from}})
    }
  }

  // Imported assembly code can qualify a control with the current form.
  // Keep literal text, shadowing variables and references to other forms intact.
  const localControls = new Set(window?.controls.map(control=>control.name))
  const lines = window && !scopeOf(window.name) ? fn.lines.map(line=>{
    if (!line.text.includes(window.name)) return line
    const text = line.text.replace(/“[^”]*”|"(?:[^"]|"")*"|(?<![.\p{L}\p{N}_])([\p{L}_][\p{L}\p{N}_]*)\s*\.\s*([\p{L}_][\p{L}\p{N}_]*)(?=\s*\.)/gu,
      (original,form,control)=>form===window.name && localControls.has(control) && (!scopeOf(control) || scopeOf(control)?.get(control)?.location===control) ? control : original)
    return text===line.text ? line : {...line,text}
  }) : fn.lines

  function readBlock(loopDepth: number): NativeStatement[] {
    const statements: NativeStatement[] = []
    let line: SourceLine | undefined
    while ((line = lines[position])) {
      const { text, location } = line
      const command = parseSimpleCall(text.replace(/^\./, ''), true)
      const name = command?.name ?? ''
      if (closingCommands.has(name)) break
      position++

      const expectedEnd = Object.prototype.hasOwnProperty.call(ifEnd, name) ? ifEnd[name] : undefined
      if (expectedEnd) {
        const first = name === '判断开始' && !command?.args.length ? peekClosing() : undefined
        if (first?.name === '判断') position++
        const test = first?.name === '判断' ? condition(first.args, first.line) : condition(command?.args, line)
        statements.push(readIf(test, name, expectedEnd, line, loopDepth))
      } else if (name === '计次循环首' || name === '变量循环首') {
        statements.push(readFor(name === '计次循环首', command?.args ?? [], line, loopDepth))
      } else if (name === '判断循环首' || name === '循环判断首') {
        const beforeBody = name === '判断循环首'
        const entryCondition = beforeBody ? condition(command?.args, line) : undefined
        if (!beforeBody && command?.args.length) fail(location, '循环判断首不接受参数')
        const body = readBlock(loopDepth + 1)
        const end = takeClosing(beforeBody ? '判断循环尾' : '循环判断尾', line)
        if (beforeBody && end.args.length) fail(end.line.location, '判断循环尾不接受参数')
        statements.push({ kind: beforeBody ? 'while' : 'do', condition: entryCondition ?? condition(end.args, end.line), body })
      } else if (name === '到循环尾' || name === '跳出循环') {
        if (!loopDepth) fail(location, `「${name}」只能在循环内使用`)
        if (command?.args.length) fail(location, `「${name}」不接受参数`)
        statements.push({ kind: name === '跳出循环' ? 'break' : 'continue' })
      } else if (name === '连续赋值' && command && !callableNames.has(name)) {
        const [source,...targets]=command.args
        if (!source || !targets.length) fail(location,'连续赋值需要源值和赋值目标')
        const input=scalar(source,location)
        if (input.type==='object') fail(location,'连续赋值暂不支持对象')
        const temp=addLocal('$assign'+localCount,input.type,location)
        statements.push({kind:'store',target:temp,value:input.value})
        for (const dest of targets) {
          const expr=expression(dest,location)
          const saved: TypedValue={type:input.type,value:{kind:'load',source:temp}}
          if (expr.kind==='ctrlProp' && window && input.type==='text' && (!objects.has(expr.objectName) || isJediText(expr.objectName,expr.propertyName))) {
            const control=controlIndex(window,location,expr.objectName,expr.propertyName)
            statements.push({kind:'setText',control,text:{kind:'managed',value:saved.value}})
          } else if (expr.kind==='ctrlProp' && !objects.has(expr.objectName) && window) {
            const native=unitField(expr.objectName,expr.propertyName)
            if (!native?.field.write || bridgeType(native.field.type)!==input.type) fail(location,'连续赋值目标属性无效「'+dest+'」')
            statements.push(invoke(adapters.krnln,native.field.write,[native.unit,saved],'int',[tag.object,tag[input.type]]))
          } else if (expr.kind==='ctrlProp' && objects.has(expr.objectName)) {
            const obj=objects.get(expr.objectName)!
            const field=obj.library.properties?.find(p=>p.owner===obj.name && p.name===expr.propertyName)
            if (!field?.write || bridgeType(field.type)!==input.type) fail(location,'连续赋值目标属性无效「'+dest+'」')
            statements.push(invoke(obj.library,field.write,[receiver(expr.objectName,location),saved],'int',[obj.control?8:tag.object,tag[input.type]]))
          } else {
            const target=variable(dest,location)
            const converted=coerce(saved,target.type)
            if (target.type!==converted.type) fail(location,'连续赋值目标类型不匹配「'+dest+'」')
            statements.push({kind:'store',target,value:converted.value})
          }
        }
      } else if (window && name === '载入' && command && !callableNames.has(name)) {
        const [target, parent, modal] = command.args
        forms[0].usesLoad = true
        if (fn.name === ENTRY_NAME) forms[0].loadsFromEntry = true
        if (!forms.some(form => form.name === target)) fail(location, '未知窗口「' + target + '」')
        if (parent && parent !== window.name) fail(location, '载入的父窗口目前仅支持当前窗口或省略')
        if (command.args.length > 3) fail(location, '载入最多接受三个参数')
        const wait = modal ? scalar(modal, location) : numberArg(0)
        if (modal && wait.type !== 'bool') fail(location, '载入的等待参数需要逻辑型')
        maxCallArgs = Math.max(maxCallArgs, 2)
        statements.push({kind:'call',name:'$load:'+target,location,args:[wait,numberArg(Number(!!parent))]})
      } else if (name === '结束' && !command?.args.length && !callableNames.has(name)) {
        statements.push({kind:'runtime',operation:'exitProcess',resultType:'int',args:[]})
      } else if (window && name === '销毁' && !command?.args.length && !callableNames.has(name)) {
        statements.push({ kind: 'runtime', operation: 'closeForm', resultType: 'bool',
          args: [{ type: 'int', value: { kind: 'widget', control: -1 } }] })
      } else if ((name === '调试输出' || name === '输出调试文本') && command && !callableNames.has(name)) {
        const args = command.args.filter(Boolean)
        const values = args.map(arg => scalar(arg, location))
        if (values.some(item => item.type === 'object')) fail(location, '请输出对象成员')
        if (values.some(item => item.type === 'bytes')) fail(location, '调试输出字节集请先转换为文本或取字节集长度')
        statements.push({ kind: 'trace', values })
      } else if (name === '返回') {
        const args = command?.args ?? []
        if (!fn.resultType && args.length) fail(location, '无返回值子程序只能使用空返回')
        if (fn.resultType && (args.length !== 1 || !args[0])) fail(location, '返回需要一个与子程序类型匹配的值')
        if (fn.resultRecord) {
          assignRecord('$return',fn.resultRecord,expression(args[0],location),location,statements)
          statements.push({kind:'return',value:zero})
        } else if (fn.resultObject) {
          const input = lowerValue(expression(args[0],location),location)
          if (input.objectName !== fn.resultObject) fail(location,'返回值需要「'+fn.resultObject+'」')
          statements.push({kind:'return',value:input.value})
        } else statements.push({ kind: 'return', value: fn.resultType ? value(args[0], location, fn.resultType) : zero })
      } else {
        const member = /^([\p{L}_][\p{L}0-9_]*)\s*\.\s*([\p{L}_][\p{L}0-9_.]*)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if (member && window && member[2] === '位置') {
          const index = window.controls.findIndex(c => c.name === member[1] && c.className === 'msctls_progress32')
          if (index >= 0) {
            statements.push({ kind: 'setProgress', control: index + 1, value: value(member[3], location, 'int') })
            continue
          }
        }
        const native = member && unitField(member[1],member[2])
        if (member && native) {
          const type=bridgeType(native.field.type)
          const input=coerce(scalar(member[3],location),type)
          if (!native.field.write || input.type!==type) fail(location,'属性需要'+native.field.type)
          statements.push(invoke(adapters.krnln,native.field.write,[native.unit,input],'int',[tag.object,tag[type]]))
          continue
        }
        if (member && !isJediText(member[1],member[2]) && objects.has(member[1]) && !(objects.get(member[1])?.control && member[2] === '标题')) {
          const obj = objects.get(member[1])!
          if (obj.library === adapters.krnln && ['组合框','列表框'].includes(obj.name)
              && member[2] === '列表项目' && /^\{\s*\}$/.test(member[3].trim())) {
            statements.push(invoke(obj.library,10036,[receiver(member[1],location)],'int',[tag.object]))
            continue
          }
          const field = obj.library.properties?.find(p => p.owner === obj.name && p.name === member[2])
          if (!field) return fail(location, '不支持的对象属性「' + member[2] + '」')
          const type = bridgeType(field.type)
          const input = coerce(scalar(member[3], location), type)
          if (!field.write) return fail(location, '该属性只读')
          if (input.type !== type || (type === 'object' && input.objectName !== field.type)) return fail(location, '属性需要' + field.type)
          const extra = obj.library === adapters.krnln && field.name === '端口' ? channelHooks(member[1], location) : []
          statements.push(invoke(obj.library, field.write, [receiver(member[1], location), input, ...extra], 'int', [obj.control ? 8 : tag.object, tag[type], ...extra.map(() => tag.int)]))
          continue
        }
        if (member && scopeOf(member[1])) {
          const target = variable(member[1] + '.' + member[2], location)
          statements.push({ kind: 'store', target, value: value(member[3], location, target.type) })
          continue
        }
        const control = window && lowerControlAssignment(text, location, window, callableNames, arg => lowerValue(arg, location))
        if (control) {
          statements.push(control)
          continue
        }
        const indexed = /^([\p{L}_][\p{L}0-9_.]*\s*\[.+?\](?:\s*\.\s*[\p{L}_][\p{L}0-9_.]*)?)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if (indexed) {
          const left = expression(indexed[1], location)
          if (left.kind !== 'arrayIdx') fail(location, '赋值左侧需要数组元素')
          const target = element(left, location)
          statements.push({ kind: 'storeElement', target, value: value(indexed[2], location, target.array.type) })
          continue
        }
        const assignment = /^([\p{L}_][\p{L}0-9_]*)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if (assignment) {
          const record = scopeOf(assignment[1])?.records.get(assignment[1])
          if (record) {
            assignRecord(assignment[1],record,expression(assignment[2],location),location,statements)
            continue
          }
          const target = variable(assignment[1], location, true)
          if (target.length !== undefined) {
            const rhs = expression(assignment[2], location)
            const linked = rhs.kind === 'call' && bridgeCall(rhs, location, assignment[1])
            if (!linked || linked.value.kind !== 'runtime') return fail(location, '数组变量需要下标或返回数组的支持库方法')
            statements.push(linked.value)
            continue
          }
          if (target.type === 'object') {
            const input = lowerValue(expression(assignment[2], location), location)
            const expected = objects.get(assignment[1])?.name
            if (input.type !== 'object' || !expected || input.objectName !== expected) fail(location, '赋值右侧需要「' + expected + '」对象')
            statements.push({ kind: 'store', target, value: input.value })
          } else statements.push({ kind: 'store', target, value: value(assignment[2], location, target.type) })
        } else if ((identifier.test(name) || name.includes('.')) && text.endsWith(')')) {
          const call = expression(text.replace(/^\./, ''), location)
          if (call.kind !== 'call') fail(location, '此处需要子程序调用')
          if (window && call.name.endsWith('.获取焦点') && !callableNames.has(call.name)) {
            const index = window.controls.findIndex(c => c.name === call.name.slice(0,-5) && c.className)
            if (index >= 0) {
              if (call.args.length) fail(location, '获取焦点不接受参数', 'call.count')
              statements.push(invoke(adapters.krnln,10043,[{type:'int',value:{kind:'widget',control:index+1}}],'int',[8]))
              continue
            }
          }
          if (window && call.name.endsWith('.加入文本') && !callableNames.has(call.name)) {
            const owner = call.name.slice(0, -5)
            if (window.controls.some(c => c.name === owner && c.className === 'EDIT')) {
              const control = controlIndex(window, location, owner, '内容')
              if (!call.args.length) fail(location, '加入文本需要文本参数', 'call.count')
              let result: TypedValue = { type: 'text', value: { kind: 'control', control } }
              for (const arg of call.args) {
                const part = lowerValue(arg, location)
                if (part.type !== 'text') fail(location, '加入文本需要文本参数', 'call.type')
                result = runtimeValue('concat', 'text', result, part)
              }
              statements.push({ kind: 'setText', control, text: { kind: 'managed', value: result.value } })
              continue
            }
          }
          const linked = bridgeCall(call, location, undefined, true)
          if (linked && (linked.value.kind === 'runtime' || linked.value.kind === 'call')) {
            statements.push(linked.value)
          } else if (!callableNames.has(call.name) && ['删除成员', '复制数组', '加入成员', '重定义数组', '清除数组'].includes(call.name)) {
            const [first, ...rest] = call.args
            const columns = recordColumns(first,location)
            const array = columns?.[0] ?? arrayVariable(first, location, call.name)
            if (array.length) fail(location, call.name + '需要动态数组，声明时将成员数设为 0', 'array.fixed')
            if (call.name === '删除成员' || call.name === '复制数组') {
              // Use element stores so text and byte buffers keep their ownership rules.
              const index = addLocal('$index'+localCount,'int',location)
              const i: NativeValue = {kind:'load',source:index}
              const one: NativeValue = {kind:'literal',value:1}
              const step: NativeStatement = {kind:'store',target:index,value:{kind:'binary',operator:'+',left:i,right:one}}
              const dest = columns ?? [array]
              if (call.name === '复制数组') {
                if (rest.length !== 1) fail(location,'复制数组需要 2 个参数','call.count')
                const src = recordColumns(rest[0],location) ?? [arrayVariable(rest[0],location,call.name)]
                if (src.length !== dest.length || src.some((s,k)=>s.type!==dest[k].type) ||
                    (first.kind==='var' && rest[0].kind==='var' &&
                    scopeOf(first.name)?.records.get(first.name)?.name !== scopeOf(rest[0].name)?.records.get(rest[0].name)?.name))
                  fail(location,'复制数组需要相同类型的数组','call.type')
                for (const [k,source] of src.entries()) {
                  const count: NativeValue = source.length ? {kind:'literal',value:source.length} : {kind:'arrayCount',array:source}
                  statements.push({kind:'resize',array:dest[k],preserve:one,count,location},
                    {kind:'store',target:index,value:one},
                    {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:count},body:[
                      {kind:'storeElement',target:{array:dest[k],index:i,location},value:{kind:'element',target:{array:source,index:i,location}}},step]})
                }
              } else {
                if (rest.length < 1 || rest.length > 2) fail(location,'删除成员需要 2 至 3 个参数','call.count')
                const start = coerce(lowerValue(rest[0],location),'int')
                const size = !rest[1] || rest[1].kind==='omitted' ? {type:'int',value:one} : coerce(lowerValue(rest[1],location),'int')
                if (start.type!=='int'||size.type!=='int') fail(location,'删除成员的位置和数量需要整数型','call.type')
                const slot = addLocal('$remove'+localCount,'int',location)
                const n: NativeValue = {kind:'load',source:slot}
                const len: NativeValue = {kind:'arrayCount',array}
                const available: NativeValue = {kind:'binary',operator:'+',left:{kind:'binary',operator:'-',left:len,right:i},right:one}
                const limit: NativeValue = {kind:'binary',operator:'-',left:len,right:n}
                const valid: NativeValue = {kind:'binary',operator:'&&',left:{kind:'binary',operator:'>=',left:i,right:one},right:{kind:'binary',operator:'<=',left:i,right:len}}
                statements.push({kind:'store',target:index,value:start.value},{kind:'store',target:slot,value:size.value},
                  {kind:'if',condition:{kind:'binary',operator:'&&',left:valid,right:{kind:'binary',operator:'>',left:n,right:zero}},no:[],yes:[
                    {kind:'if',condition:{kind:'binary',operator:'>',left:n,right:available},yes:[{kind:'store',target:slot,value:available}],no:[]},
                    {kind:'while',condition:{kind:'binary',operator:'<=',left:i,right:limit},body:[
                      ...dest.map((column):NativeStatement=>({kind:'storeElement',target:{array:column,index:i,location},
                        value:{kind:'element',target:{array:column,index:{kind:'binary',operator:'+',left:i,right:n},location}}})),step]},
                    ...dest.slice().reverse().map((column):NativeStatement=>({kind:'resize',array:column,preserve:one,count:limit,location}))
                  ]})
              }
            } else if (call.name === '加入成员') {
              if (!rest.length) fail(location, '加入成员至少需要一个要加入的值', 'call.count')
              if (columns && first.kind==='var') {
                const record=scopeOf(first.name)!.records.get(first.name)!
                const keys=[...record.fields.keys()]
                columns.forEach((column,i)=>{
                  const values=rest.map((arg):TypedValue=>{
                    const item=arg.kind==='var'?scopeOf(arg.name)?.records.get(arg.name):undefined
                    if (arg.kind!=='var'||item?.name!==record.name||item.arrayLength!==undefined)
                      return fail(location,'加入成员需要'+record.name+'变量','call.type')
                    return {type:column.type,value:{kind:'load',source:variable(arg.name+'.'+keys[i],location)}}
                  })
                  statements.push({kind:'append',array:column,values,location})
                })
                continue
              }
              const values = rest.map(arg => lowerValue(arg, location))
              for (const [index, item] of values.entries()) {
                if (item.type !== array.type) fail(location, '加入成员第 ' + (index + 2) + ' 个参数需要' + typeName[array.type], 'call.type')
              }
              statements.push({ kind: 'append', array, values, location })
            } else {
              const clear = call.name === '清除数组'
              if (rest.length !== (clear ? 0 : 2)) fail(location, call.name + '需要 ' + (clear ? 1 : 3) + ' 个参数', 'call.count')
              const preserve = clear || rest[0].kind === 'omitted' ? { type: 'bool', value: zero } : lowerValue(rest[0], location)
              const count = clear ? { type: 'int', value: zero } : coerce(lowerValue(rest[1], location),'int')
              if (preserve.type !== 'bool' || count.type !== 'int') fail(location, '重定义数组需要逻辑型保留标志和整数型成员数', 'call.type')
              if (count.value.kind === 'literal' && (count.value.value < 0 || count.value.value > 0xfffffff)) fail(location, '数组成员数超出范围', 'array.dimension')
              if (columns) {
                const keepSlot=addLocal('$keep'+localCount,'bool',location)
                const sizeSlot=addLocal('$size'+localCount,'int',location)
                statements.push({kind:'store',target:keepSlot,value:preserve.value},{kind:'store',target:sizeSlot,value:count.value})
                for (const column of columns) statements.push({kind:'resize',array:column,preserve:{kind:'load',source:keepSlot},count:{kind:'load',source:sizeSlot},location})
              } else statements.push({ kind: 'resize', array, preserve: preserve.value, count: count.value, location })
            }
          } else if (!callableNames.has(call.name) && hasRuntimeCommand(call.name, libraries)) {
            const result = lowerValue(call, location)
            if (result.value.kind !== 'runtime') fail(location, '此处需要有副作用的命令')
            statements.push(result.value)
          } else statements.push(bindCall(call.name, call.args, location))
        } else {
          fail(location, '原生编译器暂不支持这条语句')
        }
      }
    }
    return statements
  }

  function condition(args: string[] | undefined, line: SourceLine): NativeValue {
    if (args?.length !== 1 || !args[0]) fail(line.location, '此处需要一个条件表达式')
    const test = scalar(args[0], line.location)
    if (isManaged(test.type)) fail(line.location, '条件表达式需要逻辑型或整数型')
    return test.value
  }

  function peekClosing() {
    const line = lines[position]
    const command = line && parseSimpleCall(line.text.replace(/^\./, ''), true)
    return line && command ? { ...command, line } : undefined
  }

  function takeClosing(name: string, opening: SourceLine) {
    const closing = peekClosing()
    if (!closing || closing.name !== name) fail(opening.location, `缺少匹配的「${name}」`)
    position++
    return closing
  }

  function readIf(test: NativeValue, mode: string, end: string, opening: SourceLine, loopDepth: number): NativeStatement {
    const yes = readBlock(loopDepth)
    const branch = peekClosing()
    let no: NativeStatement[] = []
    if (branch?.name === '判断' && mode === '判断开始') {
      position++
      no = [readIf(condition(branch.args, branch.line), mode, end, opening, loopDepth)]
      return { kind: 'if', condition: test, yes, no }
    }
    if (branch?.name === (mode === '判断开始' ? '默认' : '否则')) {
      if (branch.args.length) fail(branch.line.location, `「${branch.name}」不接受参数`)
      position++
      no = readBlock(loopDepth)
    }
    const closing = takeClosing(end, opening)
    if (closing.args.length) fail(closing.line.location, `「${end}」不接受参数`)
    return { kind: 'if', condition: test, yes, no }
  }

  if (window && fn.name === '_' + window.name + '_创建完毕') {
    for (const control of window.controls) {
      if (control.standard) {
        const {type,settings:s}=control.standard
        const h:TypedValue={type:'int',value:{kind:'widget',control:window.controls.indexOf(control)+1}}
        const slider=type==='滑块条'
        const values=slider ? [s.最小位置??0,s.最大位置??100,s.页改变值??5,s.行改变值??1,s.单位刻度值??1,s.位置??0]
          : [type==='外形框'?1:type==='超级链接框'?2:3,s.背景颜色??-16777216,s.外形??0,s.线型??1,s.线宽??1,
             s.线条颜色??s.文本颜色??(type==='超级链接框'?0xff0000:0),s.填充颜色??s.颜色??-16777216,s.访问后的颜色??0x800080,s.热点颜色??255]
        const args:TypedValue[]=[h,...values.map(v=>numberArg(Number(v)|0))]
        const tags=[8,...values.map(()=>tag.int)]
        if (!slider) {
          const address=s.类型===0 && s.电子信箱地址 ? 'mailto:'+s.电子信箱地址 : String(s.Internet地址??'')
          args.push({type:'text',value:{kind:'string',value:address}})
          tags.push(tag.text)
        }
        initializers.push(invoke(adapters.krnln,slider?10058:10057,args,'int',tags))
      }
      if (control.buttonImages?.length) {
        initializers.push(invoke(adapters.krnln,10047,[
          {type:'int',value:{kind:'widget',control:window.controls.indexOf(control)+1}},
          {type:'bytes',value:{kind:'string',binary:true,value:control.buttonImages.toString('latin1')}}
        ],'int',[8,tag.bytes]))
      }
      if (control.adapter?.type==='通用对话框' && control.adapter.id==='krnln') {
        initializers.push(invoke(adapters.krnln,10049,[receiver(control.name,fn.location),
          {type:'int',value:{kind:'widget',control:-1}}],'int',[tag.object,8]))
      } else if (control.adapter?.type === '时钟' && control.adapter.id === 'krnln') {
        initializers.push(invoke(adapters.krnln, 10032, [
          receiver(control.name, fn.location), {type:'int',value:{kind:'widget',control:-1}},
          numberArg(window.controls.indexOf(control) + 1)
        ], 'int', [tag.object,8,tag.int]))
      } else if (control.adapter?.id === 'krnln') {
        initializers.push(invoke(adapters.krnln,['画板','图片框'].includes(control.adapter.type) ? 10021 : control.adapter.type === '组合框' ? 10041 : 10024,[receiver(control.name,fn.location),{type:'int',value:{kind:'widget',control:window.controls.indexOf(control)+1}}],'int',[tag.object,8]))
      }
      if (!control.librarySettings) continue
      const columns = control.librarySettings.列
      if (control.adapter?.id === 'iext' && control.adapter.type === '超级列表框' && Array.isArray(columns)) {
        const method = adapters.iext.methods.find(m => m.owner === '超级列表框' && m.name === '插入列')
        if (!method) fail(fn.location, '超级列表框缺少插入列方法')
        for (const col of columns) {
          if (!col || typeof col.title !== 'string') fail(fn.location, '超级列表框列定义无效')
          initializers.push(invoke(adapters.iext, method.op, [
            receiver(control.name,fn.location),numberArg(-1),{type:'text',value:{kind:'string',value:col.title}},
            numberArg(col.width|0),numberArg(col.align|0),numberArg(col.image|0),numberArg(Number(!!col.right))
          ],'int',[8,tag.int,tag.text,tag.int,tag.int,tag.int,tag.bool]))
        }
      }
      const items = control.librarySettings.列表项目
      if (control.adapter?.id === 'krnln' && ['列表框','组合框'].includes(control.adapter.type) && Array.isArray(items)) {
        for (const item of items) {
          initializers.push(invoke(adapters.krnln,10042,[receiver(control.name,fn.location),
            {type:'text',value:{kind:'string',value:String(item)}}],'int',[tag.object,tag.text]))
        }
      }
      for (const field of (adapters[control.adapter!.id].properties ?? []).filter(p => p.owner === control.adapter?.type)) {
        const v = control.librarySettings[field.name]
        if (field.write && field.type === '字节集' && Buffer.isBuffer(v)) {
          initializers.push(invoke(adapters[control.adapter!.id], field.write, [receiver(control.name,fn.location),
            {type:'bytes',value:{kind:'string',binary:true,value:v.toString('latin1')}}],'int',[tag.object,tag.bytes]))
          continue
        }
        if (!field.write || v === undefined || field.type === '双精度小数型' || field.type === '字节集') continue
        const type = bridgeType(field.type)
        const input: TypedValue = type === 'text' ? { type, value: { kind: 'string', value: String(v) } }
          : { type, value: { kind: 'literal', value: Number(v) | 0 } }
        initializers.push(invoke(adapters[control.adapter!.id], field.write, [receiver(control.name, fn.location), input], 'int', [8, tag[type]]))
      }
    }
  }
  const body = readBlock(0)
  const unexpected = fn.lines[position]
  if (unexpected) fail(unexpected.location, '没有匹配的流程块开始语句')
  if (!alwaysReturns(body)) {
    const mouseEvent=fn.resultType==='bool' && window?.controls.some(c=>['画板','图片框'].includes(c.adapter?.type??'') && ['鼠标左键被按下','鼠标左键被放开','鼠标位置被移动'].some(e=>fn.name==='_'+c.name+'_'+e))
    const keyEvent=window && fn.resultType==='bool' && ['按下某键','放开某键'].some(e=>fn.name==='_'+window.name+'_'+e)
    if (fn.resultType && !mouseEvent && !keyEvent) fail(fn.location, '存在没有返回值的执行路径')
    body.push({ kind: 'return', value: zero })
  }
  return {
    name: fn.symbol, location: fn.location, parameters, resultType: fn.resultRecord ? undefined : fn.resultType,
    module: fn.module, version: fn.version, exported: fn.exported,
    maxCallArgs, localCount, managedLocals, body: [...initializers, ...body],
  }
}

function readConstants(file: string, source: string, constants: Map<string, TypedValue>) {
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line || line.startsWith("'") || /^\.版本\s+2$/.test(line)) continue
    const location = file + ':' + (index + 1)
    const match = /^\.(长文本常量|常量)\s+([^,，]+)[,，]\s*("(?:[^"\\]|\\.)*"|“[^”]*”|[^"“，,]*)(?:\s*[,，].*)?$/.exec(line)
    if (!match) fail(location, '常量声明格式错误')
    const name = match[2].trim(), value = match[3].trim() || (match[1] === '长文本常量' ? '""' : '0')
    if (!identifier.test(name) || constants.has(name)) fail(location, '无效或重复的常量名「' + name + '」')
    if (value.startsWith('"') || value.startsWith('“')) {
      let text = value.slice(1, -1)
      if (match[1] === '长文本常量' && value.startsWith('"')) {
        try { text = JSON.parse(value) } catch { fail(location, '长文本常量转义格式错误') }
      }
      constants.set(name, { type: 'text', value: { kind: 'string', value: text } })
    } else if (value === '真' || value === '假') {
      constants.set(name, { type: 'bool', value: { kind: 'literal', value: Number(value === '真') } })
    } else if (/^[+-]?\d+$/.test(value) && Number(value) >= -2147483648 && Number(value) <= 2147483647) {
      constants.set(name, { type: 'int', value: { kind: 'literal', value: Number(value) } })
    } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))) {
      if (/^[+-]?\d+$/.test(value) && !Number.isSafeInteger(Number(value))) fail(location, '常量超出精确数值范围')
      const data = Buffer.alloc(8)
      data.writeDoubleLE(Number(value))
      constants.set(name, { type: 'real', value: { kind: 'string', binary: true, value: data.toString('latin1') } })
    } else fail(location, '不支持的常量值「' + name + '」')
  }
}

export function lowerSources(sources: Iterable<[string, string]>, requireEntry = true, window?: NativeWindow, resources: ReadonlyMap<string, Buffer> = new Map()): NativeProgram {
  const dlls = new Map<string, DllCommand>()
  const constants = new Map<string, TypedValue>()
  for (const [name, data] of resources) constants.set(name, { type: 'bytes', value: { kind: 'string', binary: true, value: data.toString('latin1') } })
  const code: [string, string][] = []
  for (const entry of sources) {
    if (/\.ecs$/i.test(entry[0])) readConstants(entry[0], entry[1], constants)
    else if (/\.ell$/i.test(entry[0])) readDllCommands(entry[0], entry[1], dlls)
    else code.push(entry)
  }
  const { functions, ordered, globals, scopes, staticCount, managedStatics, records, libraries: enabled } = collectDeclarations(code, window)
  const forms = window ? [window, ...window.secondary ?? []] : []
  for (const window of forms) if (window.controls.some(control => control.standard || control.buttonImages?.length || control.adapter?.id === 'krnln' || Array.isArray(control.librarySettings?.列) || (control.librarySettings && control.adapter && adapters[control.adapter.id]?.external))) {
    const name = '_' + window.name + '_创建完毕'
    if (!functions.get(name)?.some(fn => fn.form === window)) {
      const init: SourceFunction = { form:window, name, symbol: name, module: window.name, version: 2, location: window.name,
        assemblyVars: scopes.get(window)!, lines: [], parameters: [], exported: false }
      functions.set(name, [...functions.get(name) ?? [],init])
      ordered.push(init)
    }
  }
  if (forms.length > 1) {
    for (const form of forms) form.handlers = new Map()
    for (const fn of ordered) fn.form?.handlers?.set(fn.name,fn.symbol)
  }
  const libraries = bindLibraries(enabled)
  if (requireEntry && !functions.has(ENTRY_NAME)) throw new NativeDiagnosticError({ code: 'entry.missing', message: '工程缺少 ' + ENTRY_NAME })
  const publicNames = ordered.filter(fn => fn.exported || fn.projectInternal).map(fn => fn.name)
  const visible = new Map<string, Set<string>>()
  for (const fn of ordered) {
    if (!visible.has(fn.module)) visible.set(fn.module, new Set(publicNames))
    visible.get(fn.module)!.add(fn.name)
  }
  // Compile each distinct scalar layout once, so reference parameters keep the
  // actual width and lifetime of the caller's variable.
  const queue = ordered.filter(fn=>!fn.parameters.some(p=>p.generic))
  const variants = new Set<string>()
  const bound = new Set<SourceFunction>()
  function instantiate(target: SourceFunction, types: NativeType[]): string {
    if (!target.parameters.some(p=>p.generic)) return target.symbol
    const symbol = target.symbol+'$'+types.join('_')
    if (!variants.has(symbol)) {
      if (variants.size >= 4096) fail(target.location,'通用型参数组合过多')
      variants.add(symbol)
      bound.add(target)
      queue.push({...target,symbol,parameters:target.parameters.map((p,i)=>({...p,type:types[i]}))})
    }
    return symbol
  }
  let nextStatic=staticCount
  function allocateStatic(slots:number) {
    const first=nextStatic
    nextStatic+=slots
    if (nextStatic>0x1fffffff) fail('静态局部变量','静态存储区超过当前原生后端的寻址范围')
    return first
  }
  const lowered: NativeFunction[]=[]
  function drain() {
    while (lowered.length<queue.length) {
      const fn = queue[lowered.length]
      lowered.push(lowerFunction(fn,functions,visible.get(fn.module)!,globals,records,libraries,constants,dlls,instantiate,allocateStatic,managedStatics,fn.form ?? window,forms))
    }
  }
  drain()
  for (const fn of ordered) {
    if (fn.parameters.some(p=>p.generic) && !bound.has(fn)) {
      instantiate(fn,fn.parameters.map(p=>p.type))
      drain()
    }
  }
  return {entry:ENTRY_NAME,staticCount:nextStatic,managedStatics,window,functions:lowered}
}
