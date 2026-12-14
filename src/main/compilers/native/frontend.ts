import { controlIndex, lowerControlAssignment, textQueries } from './controlAssignment'
import { parseExpr, type Expr } from '../../transpiler/parser'
import { parseSimpleCall } from '../../transpiler/stmtAst'
import { parseLocalVarDecl } from '../../transpiler/varDeclAst'
import type { ArithmeticOperator, ComparisonOperator, NativeFunction, NativeProgram, NativeStatement, NativeValue, NativeWindow, ScalarType } from './ir'

export const ENTRY_NAME = '_启动子程序'
const identifier = /^[\p{L}_][\p{L}0-9_]*$/u
const arithmetic = new Set<string>(['+', '-', '*'])
const comparisons = new Set<string>(['==', '=', '!=', '<', '<=', '>', '>='])
const ifEnd: Readonly<Record<string, string>> = { 如果: '如果结束', 如果真: '如果真结束', 判断开始: '判断结束' }
const closingCommands = new Set([...Object.values(ifEnd), '否则', '默认', '判断', '判断循环尾', '循环判断尾'])
const zero: NativeValue = { kind: 'literal', value: 0 }

interface SourceLine {
  text: string
  location: string
  lineNo: number
}

interface SourceFunction {
  name: string
  location: string
  module: string
  exported: boolean
  resultType?: ScalarType
  lines: SourceLine[]
}

interface TypedValue {
  type: ScalarType
  value: NativeValue
}

function scalarType(name: string): ScalarType | undefined {
  if (name === '整数型') return 'int'
  if (name === '逻辑型') return 'bool'
}

function fail(location: string, text: string): never {
  throw new Error(`${location}：${text}`)
}

function collectFunctions(sources: Iterable<[string, string]>): Map<string, SourceFunction> {
  const functions = new Map<string, SourceFunction>()
  for (const [file, content] of sources) {
    let current: SourceFunction | undefined
    let module = file
    for (const [index, raw] of content.split(/\r?\n/).entries()) {
      const text = raw.trim().replace(/（/g, '(').replace(/）/g, ')').replace(/，/g, ',')
      const location = `${file}:${index + 1}`
      if (!text || text.startsWith("'") || /^\.版本\s+2$/.test(text)) continue
      if (/^\.程序集\s+[^,]+$/.test(text)) {
        module = location
        current = undefined
        continue
      }
      const declaration = /^\.子程序\s+(.+)$/.exec(text)
      if (declaration) {
        const [name, returnType = '', ...attributes] = declaration[1].split(',').map(part => part.trim())
        const resultType = scalarType(returnType)
        if (!identifier.test(name) || (returnType && !resultType) ||
            attributes.some((value, column) => value && (column !== 0 || value !== '公开'))) {
          fail(location, '原生编译器仅支持无参数的整数型、逻辑型或无返回值子程序')
        }
        if (functions.has(name)) fail(location, `重复定义子程序「${name}」`)
        if (name === ENTRY_NAME && resultType) fail(location, '启动子程序必须为无返回值子程序')
        current = { name, location, module, exported: attributes[0] === '公开', resultType, lines: [] }
        functions.set(name, current)
      } else {
        if (!current) fail(location, '此处需要子程序声明')
        current.lines.push({ text, location, lineNo: index + 1 })
      }
    }
  }
  return functions
}

function alwaysReturns(body: NativeStatement[]): boolean {
  return body.some(stmt => stmt.kind === 'return' || (stmt.kind === 'if' && alwaysReturns(stmt.yes) && alwaysReturns(stmt.no)))
}

function lowerFunction(fn: SourceFunction, functions: Map<string, SourceFunction>, callableNames: Set<string>, window?: NativeWindow): NativeFunction {
  const locals = new Map<string, { type: ScalarType; slot: number }>()
  const initializers: NativeStatement[] = []
  let position = 0

  function visibleFunction(name: string, location: string): SourceFunction {
    const target = functions.get(name)
    if (!target || (target.module !== fn.module && !target.exported)) {
      fail(location, `未知子程序「${name}」或该子程序未公开`)
    }
    return target
  }

  function local(name: string, location: string): { type: ScalarType; slot: number } {
    const variable = locals.get(name)
    if (!variable) fail(location, `未知局部变量「${name}」`)
    return variable
  }

  function lowerValue(expr: Expr, location: string): TypedValue {
    if (window && expr.kind === 'call' && textQueries.includes(expr.name) && !callableNames.has(expr.name)) {
      const [source, needle] = expr.args
      const length = expr.name === '取文本长度'
      if (source?.kind !== 'ctrlProp' || expr.args.length !== (length ? 1 : 2)) fail(location, expr.name + '需要控件文本及正确的参数数量')
      const control = controlIndex(window, location, source.objectName, source.propertyName)
      if (length) return { type: 'int', value: { kind: 'length', control } }
      if (needle?.kind !== 'text') fail(location, '寻找文本的第二个参数需要文本常量')
      return { type: 'int', value: { kind: 'find', control, text: needle.value } }
    }
    switch (expr.kind) {
      case 'number':
        if (expr.isFloat || expr.value < -2147483648n || expr.value > 2147483647n) fail(location, '文字值超出整数型范围')
        return { type: 'int', value: { kind: 'literal', value: Number(expr.value) } }
      case 'bool':
        return { type: 'bool', value: { kind: 'literal', value: Number(expr.value) } }
      case 'var': {
        const { type, slot } = local(expr.name, location)
        return { type, value: { kind: 'load', slot } }
      }
      case 'call': {
        if (expr.args.length) fail(location, '原生子程序暂不接受参数')
        const { resultType } = visibleFunction(expr.name, location)
        if (!resultType) fail(location, `子程序「${expr.name}」没有返回值`)
        return { type: resultType, value: { kind: 'call', name: expr.name } }
      }
      case 'unop': {
        const { type, value } = lowerValue(expr.operand, location)
        if (type !== (expr.operator === '!' ? 'bool' : 'int')) fail(location, '一元运算的操作数类型不匹配')
        if (expr.operator === '+') return { type, value }
        return { type, value: { kind: 'unary', operator: expr.operator, operand: value } }
      }
      case 'binop': {
        if (window && ['=', '==', '!='].includes(expr.operator)) {
          const [source, literal] = expr.left.kind === 'text' ? [expr.right, expr.left] : [expr.left, expr.right]
          if (source.kind === 'ctrlProp' && literal.kind === 'text') {
            const control = controlIndex(window, location, source.objectName, source.propertyName)
            const equal: NativeValue = { kind: 'equals', control, text: literal.value }
            return { type: 'bool', value: expr.operator === '!=' ? { kind: 'unary', operator: '!', operand: equal } : equal }
          }
        }
        const left = lowerValue(expr.left, location)
        const right = lowerValue(expr.right, location)
        const operator = expr.operator === '=' ? '==' : expr.operator
        if (left.type !== right.type) fail(location, '二元运算的操作数类型不匹配')
        if (arithmetic.has(operator)) {
          if (left.type !== 'int') fail(location, '算术运算需要整数型操作数')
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
        return fail(location, '原生编译器当前仅支持整数型和逻辑型表达式')
    }
  }

  function scalar(text: string, location: string): TypedValue {
    const normalized = text.replace(/\s+且\s+/g, ' && ').replace(/\s+或\s+/g, ' || ').replace(/(^|[\s(])非(?=\s|\()/g, '$1!')
    const expr = parseExpr(normalized, { directCallables: window ? new Set([...callableNames, ...textQueries]) : callableNames, strictScalarExpressions: true })
    if (typeof expr === 'string') fail(location, `原生编译器无法解析表达式「${text}」`)
    return lowerValue(expr, location)
  }

  function value(text: string, location: string, expected?: ScalarType): NativeValue {
    const result = scalar(text, location)
    if (expected && result.type !== expected) fail(location, `需要${expected === 'int' ? '整数型' : '逻辑型'}表达式`)
    return result.value
  }

  while (fn.lines[position]?.text.startsWith('.局部变量 ')) {
    const line = fn.lines[position++]
    const declaration = parseLocalVarDecl(line.text, line.lineNo)
    const fields = line.text.slice(6).split(',').map(part => part.trim())
    const type = declaration && scalarType(declaration.type)
    if (!declaration || !type || !identifier.test(fields[0]) ||
        declaration.isArray || declaration.isStatic || fields.slice(2).some(Boolean)) {
      fail(line.location, '仅支持非静态的整数型或逻辑型局部变量')
    }
    if (locals.has(declaration.name)) fail(line.location, `重复声明局部变量「${declaration.name}」`)
    const slot = locals.size
    if (slot >= 1000) fail(line.location, '局部变量超过当前原生后端支持的数量')
    locals.set(declaration.name, { type, slot })
    initializers.push({ kind: 'store', slot, value: zero })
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
      } else if (name === '调试输出' && command && !functions.has(name)) {
        const args = command.args.filter(Boolean)
        statements.push({ kind: 'trace', values: args.map(arg => scalar(arg, location)) })
      } else if (name === '返回') {
        const args = command?.args ?? []
        if (!fn.resultType && args.length) fail(location, '无返回值子程序只能使用空返回')
        if (fn.resultType && (args.length !== 1 || !args[0])) fail(location, '返回需要一个与子程序类型匹配的值')
        statements.push({ kind: 'return', value: fn.resultType ? value(args[0], location, fn.resultType) : zero })
      } else {
        const control = window && lowerControlAssignment(text, location, window, callableNames, arg => {
          const count = lowerValue(arg, location)
          if (count.type !== 'int') fail(location, '截取长度需要整数型')
          return count.value
        })
        if (control) {
          statements.push(control)
          continue
        }
        const assignment = /^([\p{L}_][\p{L}0-9_]*)\s*[=＝](?!=)\s*(.+)$/u.exec(text)
        if (assignment) {
          const { type, slot } = local(assignment[1], location)
          statements.push({ kind: 'store', slot, value: value(assignment[2], location, type) })
        } else if (identifier.test(name) && /\(\s*\)$/.test(text)) {
          visibleFunction(name, location)
          statements.push({ kind: 'call', name })
        } else {
          fail(location, '原生编译器暂不支持这条语句')
        }
      }
    }
    return statements
  }

  function condition(args: string[] | undefined, line: SourceLine): NativeValue {
    if (args?.length !== 1 || !args[0]) fail(line.location, '此处需要一个条件表达式')
    return value(args[0], line.location)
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
  return { name: fn.name, localCount: locals.size, body: [...initializers, ...body] }
}

export function lowerSources(sources: Iterable<[string, string]>, requireEntry = true, window?: NativeWindow): NativeProgram {
  const functions = collectFunctions(sources)
  if (requireEntry && !functions.has(ENTRY_NAME)) throw new Error(`工程缺少 ${ENTRY_NAME}`)
  const callableNames = new Set(functions.keys())
  return { entry: ENTRY_NAME, functions: [...functions.values()].map(fn => lowerFunction(fn, functions, callableNames, window)) }
}
