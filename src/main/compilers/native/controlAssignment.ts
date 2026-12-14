import { parseExpr, type Expr } from '../../transpiler/parser'
import type { ControlText, NativeStatement, NativeWindow, NativeValue, RealExpression } from './ir'

const unary = new Map<string, Extract<RealExpression, { kind: 'math' }>['operation']>([
  ['求平方根', 'sqrt'], ['求正弦', 'sin'], ['求余弦', 'cos'], ['求正切', 'tan'],
  ['求反正切', 'atan'], ['求自然对数', 'log'], ['求反对数', 'exp'],
])
const commands = new Set([...unary.keys(), '求次方', '到数值', '到文本'])

export const textQueries = ['取文本长度', '寻找文本']

export function controlIndex(form: NativeWindow, location: string, name: string, property: string): number {
  const index = form.controls.findIndex(control => control.name === name)
  if (index < 0) throw new Error(location + '：未知控件「' + name + '」')
  const expected = form.controls[index].className === 'EDIT' ? '内容' : '标题'
  if (property !== expected) throw new Error(location + '：控件「' + name + '」当前仅支持「' + expected + '」')
  return index + 1
}

export function lowerControlAssignment(
  line: string, location: string, form: NativeWindow, userFunctions: ReadonlySet<string>, integer: (expr: Expr) => NativeValue,
): NativeStatement | undefined {
  const match = /^([\p{L}_][\p{L}0-9_]*)\s*\.\s*([\p{L}_][\p{L}0-9_]*)\s*[=＝](?!=)\s*(.+)$/u.exec(line)
  if (!match) return

  function fail(reason: string): never {
    throw new Error(location + '：' + reason)
  }

  function controlId(name: string, property: string): number {
    return controlIndex(form, location, name, property)
  }

  function checkCall(call: Extract<Expr, { kind: 'call' }>, count: number): void {
    if (userFunctions.has(call.name)) fail('不能将同名子程序「' + call.name + '」作为内置命令调用')
    if (call.args.length !== count) fail('「' + call.name + '」需要 ' + count + ' 个参数')
  }

  function real(expr: Expr): RealExpression {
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

  const control = controlId(match[1], match[2])
  const expr = parseExpr(match[3], { directCallables: new Set([...commands, ...textQueries, '取文本左边', ...userFunctions]), strictScalarExpressions: true })
  let text: ControlText
  if (typeof expr === 'string') return fail('无法解析控件赋值「' + match[3] + '」')
  if (expr.kind === 'text') text = { kind: 'text', value: expr.value }
  else if (expr.kind === 'ctrlProp') text = { kind: 'copy', control: controlId(expr.objectName, expr.propertyName) }
  else if (expr.kind === 'binop' && expr.operator === '+') {
    const parts: Array<string | number> = []
    function append(arg: Expr): void {
      if (arg.kind === 'binop' && arg.operator === '+') {
        append(arg.left)
        append(arg.right)
      } else if (arg.kind === 'text') parts.push(arg.value)
      else if (arg.kind === 'ctrlProp') parts.push(controlId(arg.objectName, arg.propertyName))
      else fail('文本拼接仅支持文本常量和控件文本')
    }
    append(expr)
    text = { kind: 'concat', parts }
  } else if (expr.kind === 'call' && expr.name === '取文本左边') {
    checkCall(expr, 2)
    const [arg, length] = expr.args
    if (arg.kind !== 'ctrlProp') return fail('取文本左边需要控件文本')
    text = { kind: 'prefix', control: controlId(arg.objectName, arg.propertyName), count: integer(length) }
  } else if (expr.kind === 'call' && expr.name === '到文本') {
    checkCall(expr, 1)
    text = { kind: 'format', expression: real(expr.args[0]) }
  } else return fail('控件文本赋值需要文本，数值请使用到文本转换')
  return { kind: 'setText', control, text }
}
