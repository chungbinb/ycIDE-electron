import { parseExpr, type Expr } from '../../transpiler/parser'
import { fail as failSource } from './diagnostic'
import type { NativeStatement, NativeWindow, RealExpression, TypedValue } from './ir'

const unary = new Map<string, Extract<RealExpression, { kind: 'math' }>['operation']>([
  ['求平方根', 'sqrt'], ['求正弦', 'sin'], ['求余弦', 'cos'], ['求正切', 'tan'],
  ['求反正切', 'atan'], ['求自然对数', 'log'], ['求反对数', 'exp'],
])
const commands = new Set([...unary.keys(), '求次方', '到数值'])

export function controlIndex(form: NativeWindow, location: string, name: string, property: string): number {
  const index = form.controls.findIndex(control => control.name === name)
  if (index < 0) failSource(location, '未知控件「' + name + '」', 'control.unknown')
  const expected = ['EDIT','RICHEDIT50W','YcJediDir','YcJediFile','YcJediEdit'].includes(form.controls[index].className) ? '内容' : '标题'
  if (property !== expected) failSource(location, '控件「' + name + '」当前仅支持「' + expected + '」', 'control.property')
  return index + 1
}

export function lowerControlAssignment(
  line: string, location: string, form: NativeWindow, userFunctions: ReadonlySet<string>, lowerValue: (expr: Expr) => TypedValue,
): NativeStatement | undefined {
  const match = /^([\p{L}_][\p{L}0-9_]*)\s*\.\s*([\p{L}_][\p{L}0-9_]*)\s*[=＝](?!=)\s*(.+)$/u.exec(line)
  if (!match) return

  function fail(reason: string): never {
    failSource(location, reason, 'control.expression')
  }

  function controlId(name: string, property: string): number {
    return controlIndex(form, location, name, property)
  }

  function checkCall(call: Extract<Expr, { kind: 'call' }>, count: number): void {
    if (userFunctions.has(call.name)) fail('不能将同名子程序「' + call.name + '」作为内置命令调用')
    if (call.args.some(arg => arg.kind === 'omitted')) fail('无法解析「' + call.name + '」中缺少的实参')
    if (call.args.length !== count) fail('「' + call.name + '」需要 ' + count + ' 个参数')
  }

  function real(expr: Expr): RealExpression {
    if (expr.kind === 'var' || (expr.kind === 'call' && (userFunctions.has(expr.name) || !commands.has(expr.name)))) {
      const integer = lowerValue(expr)
      if (integer.type !== 'int') fail('此处需要整数型表达式')
      return { kind: 'integer', value: integer.value }
    }
    if (expr.kind === 'number') {
      const value = Number(expr.rawText)
      if (!Number.isFinite(value)) fail('数字超出双精度范围')
      return { kind: 'constant', value }
    }
    if (expr.kind === 'binop') {
      const op = expr.operator === '÷' ? '/' : expr.operator
      if (op === '+' || op === '-' || op === '*' || op === '/') {
        return { kind: 'operation', operator: op, left: real(expr.left), right: real(expr.right) }
      }
    }
    if (expr.kind === 'unop' && expr.operator !== '!') {
      const right = real(expr.operand)
      return expr.operator === '+' ? right : { kind: 'operation', operator: '-', left: { kind: 'constant', value: 0 }, right }
    }
    if (expr.kind === 'call') {
      checkCall(expr, expr.name === '求次方' ? 2 : 1)
      const [arg, exponent] = expr.args
      if (expr.name === '到数值') {
        if (arg.kind === 'ctrlProp') return { kind: 'parse', control: controlId(arg.objectName, arg.propertyName) }
        return real(arg)
      }
      if (expr.name === '求次方') return { kind: 'operation', operator: 'pow', left: real(arg), right: real(exponent) }
      const operation = unary.get(expr.name)
      if (operation) return { kind: 'math', operation, arg: real(arg) }
    }
    return fail('不支持的数值表达式，读取控件数字请使用到数值 (控件.内容)')
  }

  function needsReal(expr: Expr): boolean {
    if (expr.kind === 'number') return expr.isFloat
    if (expr.kind === 'binop') return expr.operator === '÷' || needsReal(expr.left) || needsReal(expr.right)
    if (expr.kind === 'unop') return needsReal(expr.operand)
    return expr.kind === 'call' && !userFunctions.has(expr.name) && commands.has(expr.name)
  }

  function hasProperty(expr:Expr):boolean {
    if(expr.kind==='const'||expr.kind==='arrayIdx')return true
    if(expr.kind==='var')return lowerValue(expr).type!=='int'
    if(expr.kind==='ctrlProp')return !['内容','标题'].includes(expr.propertyName)
    if(expr.kind==='binop')return hasProperty(expr.left)||hasProperty(expr.right)
    if(expr.kind==='unop')return hasProperty(expr.operand)
    if(expr.kind==='call' && (!commands.has(expr.name)||userFunctions.has(expr.name)))return lowerValue(expr).type!=='int'
    return expr.kind==='call' && expr.args.some(hasProperty)
  }
  const control = controlId(match[1], match[2])
  const expr = parseExpr(match[3], { strictScalarExpressions: true, keepOmittedArguments: true })
  if (typeof expr === 'string') return fail('无法解析控件赋值「' + match[3] + '」')
  if (expr.kind === 'call' && expr.name === '到文本' && !userFunctions.has(expr.name) && expr.args.length === 1 && needsReal(expr.args[0]) && !hasProperty(expr.args[0])) {
    return { kind: 'setText', control, text: { kind: 'format', expression: real(expr.args[0]) } }
  }
  const result = lowerValue(expr)
  if (result.type !== 'text') fail('控件文本赋值需要文本，数值请使用到文本转换')
  return { kind: 'setText', control, text: { kind: 'managed', value: result.value } }
}
