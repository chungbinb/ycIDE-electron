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
  globals: VariableMap, records: Map<string, RecordType>, window?: NativeWindow,
): NativeFunction {
  const locals = new VariableMap()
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
  for (const param of fn.parameters) addLocal(param.name, param.type, param.location, param.array ? 0 : undefined, param.byRef || param.array)
  const omitted = new Map<string, NativeSlot>()
  for (const param of fn.parameters) {
    if (param.optional) omitted.set(param.name, { storage: 'local', slot: localCount++, type: 'bool' })
  }
  // 省略的参考参数借用本次调用独有的零初值，退出时由本帧清理。
  for (const param of fn.parameters) {
    if (!param.optional || (!param.byRef && !param.array)) continue
    const slot = locals.get(param.name)!.slot
    const length = param.array ? 0 : undefined
    const fallback = addLocal('#' + param.name, param.type, param.location, length)
    initializers.push({ kind: 'clear', slot: fallback.slot, bytes: storageSlots(param.type, length) * 4 })
    initializers.push({ kind: 'defaultReference', slot, fallback: fallback.slot, omitted: omitted.get(param.name)! })
  }

  function visibleFunction(name: string, location: string): SourceFunction {
    const group = functions.get(name)
    if (!group) fail(location, '未知子程序「' + name + '」', 'call.unknown')
    const target = group.find(candidate => candidate.module === fn.module) ?? group.find(candidate => candidate.exported)
    if (!target) fail(location, '子程序「' + name + '」未公开，声明在 ' + group[0].location, 'call.private')
    return target
  }

  function missing(name: string, index: number, location: string): never {
    const target = visibleFunction(name, location)
    const param = target.parameters[index]
    const expected = param ? typeName[param.type] + (param.array ? '数组' : '') : '无此形参'
    return fail(location, '子程序「' + name + '」第 ' + (index + 1) + ' 个参数需要' + expected + '，实际缺少实参，声明在 ' + (param?.location ?? target.location), 'call.missing')
  }

  function bindCall(name: string, args: Expr[], location: string): NativeCall {
    const target = visibleFunction(name, location)
    const flags: TypedValue[] = []
    const inputs = Array.from({ length: Math.max(args.length, target.parameters.length) }, (_, index): TypedValue => {
      const arg = args[index]
      const param = target.parameters[index]
      const label = '子程序「' + name + '」第 ' + (index + 1) + ' 个参数'
      const absent = !arg || arg.kind === 'omitted'
      if (param?.optional) flags.push({ type: 'bool', value: { kind: 'literal', value: Number(absent) } })
      if (absent) {
        if (!param?.optional) missing(name, index, location)
        return { type: param.type, value: zero }
      }
      if (param?.array) {
        const array = arrayVariable(arg, location, label)
        if (array.type !== param.type) {
          fail(location, label + '需要' + typeName[param.type] + '数组，实际为' + typeName[array.type] + '数组，声明在 ' + param.location, 'call.type')
        }
        return { type: param.type, value: { kind: 'arrayPointer', array } }
      }
      const unsupportedType = arg.kind === 'number' && arg.isFloat ? '小数型' : undefined
      const input = unsupportedType ? undefined : lowerValue(arg, location)
      const actual = input ? typeName[input.type] : unsupportedType
      if (!param) fail(location, label + '多余，期望 ' + target.parameters.length + ' 个参数，实际传入' + actual + '，声明在 ' + target.location, 'call.extra')
      if (!input || input.type !== param.type) {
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
    })
    inputs.push(...flags)
    maxCallArgs = Math.max(maxCallArgs, inputs.length)
    return { kind: 'call', name: target.symbol, args: inputs, resultType: target.resultType, location }
  }

  function scopeOf(name: string): VariableMap | undefined {
    return [locals, fn.assemblyVars, globals].find(scope => scope.has(name) || scope.records.has(name))
  }

  function variable(name: string, location: string, allowArray = false): NativeSlot & { type: NativeType } {
    const root = name.split('.')[0]
    const scope = scopeOf(root)
    const variable = scope?.get(name)
    if (!variable && scope?.records.has(root)) fail(location, '需要有效的自定义类型成员「' + name + '」', 'record.member')
    if (!variable) fail(location, '未知变量「' + name + '」')
    if (variable.length !== undefined && !allowArray) fail(location, '数组「' + name + '」需要下标', 'array.index')
    return variable
  }

  function arrayVariable(expr: Expr | undefined, location: string, command: string): NativeArray {
    const array = expr?.kind === 'var' ? variable(expr.name, location, true) : undefined
    if (array?.length === undefined) fail(location, command + '需要一个数组变量', 'array.expected')
    return { ...array, length: array.length }
  }

  function element(expr: Extract<Expr, { kind: 'arrayIdx' }>, location: string): NativeElement {
    const array = variable(expr.arrayName, location, true)
    const length = array.length
    if (length === undefined) fail(location, '「' + expr.arrayName + '」不是数组变量', 'array.expected')
    if (expr.indexExprs.length !== 1) fail(location, '当前仅支持一维下标', 'array.index')
    const index = lowerValue(expr.indexExprs[0], location)
    if (index.type !== 'int') fail(location, '数组下标需要整数型', 'array.index')
    if (index.value.kind === 'literal' && (index.value.value < 1 || (length > 0 && index.value.value > length))) {
      fail(location, '数组「' + expr.arrayName + '」下标越界，' + (length ? '应在 1 至 ' + length + ' 之间' : '下标从 1 开始'), 'array.range')
    }
    return { array: { ...array, length }, index: index.value, location }
  }

  function lowerValue(expr: Expr, location: string): TypedValue {
    switch (expr.kind) {
      case 'arrayIdx': {
        const target = element(expr, location)
        return { type: target.array.type, value: { kind: 'element', target } }
      }
      case 'ctrlProp': {
        if (scopeOf(expr.objectName)) {
          const source = variable(expr.objectName + '.' + expr.propertyName, location)
          return { type: source.type, value: { kind: 'load', source } }
        }
        if (!window) fail(location, '控制台工程不能访问窗口控件')
        const control = controlIndex(window, location, expr.objectName, expr.propertyName)
        return { type: 'text', value: { kind: 'control', control } }
      }
      case 'text':
        return { type: 'text', value: { kind: 'string', value: expr.value } }
      case 'number':
        if (expr.isFloat || expr.value < -2147483648n || expr.value > 2147483647n) fail(location, '文字值超出整数型范围')
        return { type: 'int', value: { kind: 'literal', value: Number(expr.value) } }
      case 'bool':
        return { type: 'bool', value: { kind: 'literal', value: Number(expr.value) } }
      case 'var': {
        const source = variable(expr.name, location)
        return { type: source.type, value: { kind: 'load', source } }
      }
      case 'call': {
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
        if (!callableNames.has(expr.name) && hasRuntimeCommand(expr.name)) {
          const args = expr.args.map((arg, i): TypedValue => {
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
          return bindRuntime(expr.name, args, location)
        }
        const call = bindCall(expr.name, expr.args, location)
        if (!call.resultType) fail(location, '子程序「' + expr.name + '」没有返回值')
        return { type: call.resultType, value: call }
      }
      case 'unop': {
        const { type, value } = lowerValue(expr.operand, location)
        if (type !== (expr.operator === '!' ? 'bool' : 'int')) fail(location, '一元运算的操作数类型不匹配')
        if (expr.operator === '+') return { type, value }
        return { type, value: { kind: 'unary', operator: expr.operator, operand: value } }
      }
      case 'binop': {
        const left = lowerValue(expr.left, location)
        const right = lowerValue(expr.right, location)
        const operator = expr.operator === '=' ? '==' : expr.operator
        if (left.type !== right.type) fail(location, '二元运算的操作数类型不匹配')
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
    const result = scalar(text, location)
    if (expected && result.type !== expected) fail(location, '需要' + typeName[expected] + '表达式，实际为' + typeName[result.type])
    return result.value
  }

  while (fn.lines[position]?.text.startsWith('.局部变量 ')) {
    const line = fn.lines[position++]
    const declaration = parseLocalVarDecl(line.text, line.lineNo)
    const fields = line.text.slice(6).split(',').map(part => part.trim())
    const type = declaration && nativeType(declaration.type)
    const record = declaration && records.get(declaration.type)
    if (!declaration || (!type && !record) || !identifier.test(fields[0]) ||
        declaration.isStatic || fields[2]) {
      fail(line.location, '无效的局部变量声明或暂不支持的类型「' + fields[1] + '」')
    }
    const previous = fn.parameters.find(param => param.name === declaration.name)
    if (previous) fail(line.location, '局部变量「' + declaration.name + '」与参数同名，参数声明在 ' + previous.location)
    if (locals.declaration(declaration.name)) fail(line.location, '重复声明局部变量「' + declaration.name + '」')
    if (locals.size >= 1000) fail(line.location, '局部变量超过当前原生后端支持的数量')
    const length = arrayLength(fields[3], line.location)
    if (record) {
      if (length !== undefined) fail(line.location, '暂不支持自定义类型的数组', 'record.array')
      locals.records.set(declaration.name, { ...record, location: line.location })
      for (const [member, fieldType] of record.fields) {
        const target = addLocal(declaration.name + '.' + member, fieldType, line.location)
        initializers.push({ kind: 'store', target, value: zero })
      }
    } else if (type) {
      const target = addLocal(declaration.name, type, line.location, length)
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

  function readBlock(loopDepth: number): NativeStatement[] {
    const statements: NativeStatement[] = []
    let line: SourceLine | undefined
    while ((line = fn.lines[position])) {
      const { text, location } = line
      const command = parseSimpleCall(text.replace(/^\./, ''), true)
      const name = command?.name ?? ''
      if (closingCommands.has(name)) break
      position++

      const expectedEnd = Object.prototype.hasOwnProperty.call(ifEnd, name) ? ifEnd[name] : undefined
      if (expectedEnd) {
        statements.push(readIf(condition(command?.args, line), name, expectedEnd, line, loopDepth))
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
      } else if (name === '调试输出' && command && !callableNames.has(name)) {
        const args = command.args.filter(Boolean)
        const values = args.map(arg => scalar(arg, location))
        if (values.some(item => item.type === 'bytes')) fail(location, '调试输出字节集请先转换为文本或取字节集长度')
        statements.push({ kind: 'trace', values })
      } else if (name === '返回') {
        const args = command?.args ?? []
        if (!fn.resultType && args.length) fail(location, '无返回值子程序只能使用空返回')
        if (fn.resultType && (args.length !== 1 || !args[0])) fail(location, '返回需要一个与子程序类型匹配的值')
        statements.push({ kind: 'return', value: fn.resultType ? value(args[0], location, fn.resultType) : zero })
      } else {
        const member = /^([\p{L}_][\p{L}0-9_]*)\s*\.\s*([\p{L}_][\p{L}0-9_]*)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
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
        const indexed = /^([\p{L}_][\p{L}0-9_]*\s*\[.+?\])\s*[=＝](?!=)\s*(.+)$/u.exec(text)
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
            const source = expression(assignment[2], location)
            if (source.kind !== 'var' || scopeOf(source.name)?.records.get(source.name)?.name !== record.name) {
              fail(location, '赋值右侧需要「' + record.name + '」类型的变量', 'record.assignment')
            }
            for (const key of record.fields.keys()) {
              const target = variable(assignment[1] + '.' + key, location)
              const from = variable(source.name + '.' + key, location)
              statements.push({ kind: 'store', target, value: { kind: 'load', source: from } })
            }
            continue
          }
          const target = variable(assignment[1], location)
          statements.push({ kind: 'store', target, value: value(assignment[2], location, target.type) })
        } else if (identifier.test(name) && text.endsWith(')')) {
          const call = expression(text.replace(/^\./, ''), location)
          if (call.kind !== 'call') fail(location, '此处需要子程序调用')
          if (!callableNames.has(call.name) && ['加入成员', '重定义数组', '清除数组'].includes(call.name)) {
            const [first, ...rest] = call.args
            const array = arrayVariable(first, location, call.name)
            if (array.length) fail(location, call.name + '需要动态数组，声明时将成员数设为 0', 'array.fixed')
            if (call.name === '加入成员') {
              if (!rest.length) fail(location, '加入成员至少需要一个要加入的值', 'call.count')
              const values = rest.map(arg => lowerValue(arg, location))
              for (const [index, item] of values.entries()) {
                if (item.type !== array.type) fail(location, '加入成员第 ' + (index + 2) + ' 个参数需要' + typeName[array.type], 'call.type')
              }
              statements.push({ kind: 'append', array, values, location })
            } else {
              const clear = call.name === '清除数组'
              if (rest.length !== (clear ? 0 : 2)) fail(location, call.name + '需要 ' + (clear ? 1 : 3) + ' 个参数', 'call.count')
              const preserve = clear || rest[0].kind === 'omitted' ? { type: 'bool', value: zero } : lowerValue(rest[0], location)
              const count = clear ? { type: 'int', value: zero } : lowerValue(rest[1], location)
              if (preserve.type !== 'bool' || count.type !== 'int') fail(location, '重定义数组需要逻辑型保留标志和整数型成员数', 'call.type')
              if (count.value.kind === 'literal' && (count.value.value < 0 || count.value.value > 0xfffffff)) fail(location, '数组成员数超出范围', 'array.dimension')
              statements.push({ kind: 'resize', array, preserve: preserve.value, count: count.value, location })
            }
          } else if (!callableNames.has(call.name) && hasRuntimeCommand(call.name)) {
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
    const line = fn.lines[position]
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

  const body = readBlock(0)
  const unexpected = fn.lines[position]
  if (unexpected) fail(unexpected.location, '没有匹配的流程块开始语句')
  if (!alwaysReturns(body)) {
    if (fn.resultType) fail(fn.location, '存在没有返回值的执行路径')
    body.push({ kind: 'return', value: zero })
  }
  return {
    name: fn.symbol, location: fn.location, parameters: fn.parameters, resultType: fn.resultType,
    module: fn.module, version: fn.version, exported: fn.exported,
    maxCallArgs, localCount, managedLocals, body: [...initializers, ...body],
  }
}

export function lowerSources(sources: Iterable<[string, string]>, requireEntry = true, window?: NativeWindow): NativeProgram {
  const { functions, ordered, globals, staticCount, managedStatics, records } = collectDeclarations(sources, window)
  if (requireEntry && !functions.has(ENTRY_NAME)) throw new NativeDiagnosticError({ code: 'entry.missing', message: '工程缺少 ' + ENTRY_NAME })
  const publicNames = ordered.filter(fn => fn.exported).map(fn => fn.name)
  const visible = new Map<string, Set<string>>()
  for (const fn of ordered) {
    if (!visible.has(fn.module)) visible.set(fn.module, new Set(publicNames))
    visible.get(fn.module)!.add(fn.name)
  }
  return {
    entry: ENTRY_NAME, staticCount, managedStatics, window,
    functions: ordered.map(fn => lowerFunction(fn, functions, visible.get(fn.module)!, globals, records, window)),
  }
}
