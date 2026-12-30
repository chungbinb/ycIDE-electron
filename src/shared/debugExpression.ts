export interface DebugSlot { slot: number; offset: number; kind: string; index?: number; resizable?: boolean; columns?: number; depth?: number; lazy?: boolean }
export interface SnapshotValue { name: string; type: string; value: string; binding?: DebugSlot }
type Value = string | number | boolean
const precedence: Record<string, number> = {
  '||': 1, '&&': 2, '=': 3, '==': 3, '!=': 3, '>': 3, '<': 3, '>=': 3, '<=': 3,
  '+': 4, '-': 4, '*': 5, '/': 5, '%': 5,
}

function calculate(a: Value, op: string, b: Value): Value {
  switch (op) {
    case '=': case '==': return a === b
    case '!=': return a !== b
    case '>': return a > b
    case '<': return a < b
    case '>=': return a >= b
    case '<=': return a <= b
    case '&&': return Boolean(a && b)
    case '||': return Boolean(a || b)
    case '+': return typeof a === 'string' || typeof b === 'string' ? String(a) + b : Number(a) + Number(b)
    case '-': return Number(a) - Number(b)
    case '*': return Number(a) * Number(b)
    case '/': return Number(a) / Number(b)
    case '%': return Number(a) % Number(b)
    default: throw Error('不支持的运算符')
  }
}

// A read-only grammar over the snapshot. No function calls or JS property access.
class MissingMember extends Error {
  constructor(readonly key: string, readonly slot: number, readonly index: number, readonly type: string) {
    super('当前页未加载 ' + key)
  }
}

export async function evaluateLiveWatch(source: string, values: SnapshotValue[], read: (slot: number, index: number) => Promise<string | null>): Promise<Value> {
  const snapshot = values.slice()
  for (;;) {
    try { return evaluateWatch(source, snapshot) }
    catch (err) {
      if (!(err instanceof MissingMember)) throw err
      const value = await read(err.slot, err.index)
      if (value === null) throw Error('无法读取 ' + err.key)
      snapshot.push({ name: err.key, type: err.type, value })
    }
  }
}

export function evaluateWatch(source: string, values: SnapshotValue[]): Value {
  if (source.length > 512) throw Error('表达式过长')
  const tokens: string[] = []
  const pattern = /"[^"]*"|“[^”]*”|\d+(?:\.\d+)?|[\p{L}_][\p{L}\d_]*|>=|<=|==|!=|&&|\|\||\S/gu
  const aliases = new Map(Object.entries({ '＝':'=', '≠':'!=', '≥':'>=', '≤':'<=', '＋':'+', '－':'-', '×':'*', '÷':'/', '（':'(', '）':')', '且':'&&', '并且':'&&', '或':'||', '非':'!' }))
  for (const token of source.match(pattern) ?? []) tokens.push(aliases.get(token) ?? token)
  let cursor = 0
  function requireToken(token: string) {
    if (tokens[cursor++] !== token) throw Error('缺少 ' + token)
  }
  function expression(min = 1): Value {
    const token = tokens[cursor++]
    let value: Value
    if (!token) throw Error('缺少操作数')
    if (token === '(') { value = expression(); requireToken(')') }
    else if (token === '-') value = -Number(expression(6))
    else if (token === '!') value = !expression(6)
    else if (/^\d/.test(token)) value = Number(token)
    else if (/^["“]/.test(token)) value = token.slice(1, -1)
    else if (token === '真' || token === '假') value = token === '真'
    else {
      let name = token
      while (tokens[cursor] === '.' || tokens[cursor] === '[') {
        if (tokens[cursor++] === '.') name += '.' + tokens[cursor++]
        else { name += '[' + expression() + ']'; requireToken(']') }
      }
      const found = values.find(item => item.name === name)
      if (!found) {
        const match = /^([^\[]+)((?:\[\d+\])+)$/.exec(name)
        const array = match ? values.find(item => item.name === match[1] && item.type.endsWith('数组')) : undefined
        if (array?.binding && match) {
          const indices = match[2].match(/\d+/g)!.map(Number)
          const dimensions = debugDimensions(array.binding, Number(array.value))
          if (dimensions.length !== indices.length || indices.some((n, i) => n < 1 || n > dimensions[i])) throw Error('数组下标越界 ' + name)
          const index = indices.reduce((n, current, i) => n * dimensions[i] + current - 1, 0) + 1
          throw new MissingMember(name, array.binding.slot, index, array.type.slice(0,-2))
        }
        throw Error('当前不可见 ' + name)
      }
      value = found.type === '文本型' || found.type === '字节集' ? found.value : found.type === '逻辑型'
        ? ['真', 'true', '1'].includes(found.value) : Number(found.value)
    }
    while (Object.prototype.hasOwnProperty.call(precedence, tokens[cursor]) && precedence[tokens[cursor]] >= min) {
      const op = tokens[cursor++]
      value = calculate(value, op, expression(precedence[op] + 1))
    }
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('无效数值')
    return value
  }
  const result = expression()
  if (cursor !== tokens.length) throw Error('无法解析 ' + tokens[cursor])
  return result
}

export function debugDimensions(binding: DebugSlot | undefined, count: number): number[] {
  const columns = binding?.columns || 0
  const depth = binding?.depth || 0
  if (!columns) return [count]
  const rows = count / (columns * (depth || 1))
  return depth ? [rows, columns, depth] : [rows, columns]
}

export function addSnapshotValue(values: SnapshotValue[], line: string, binding?: DebugSlot) {
  const [, key, type, ...parts] = line.split('|')
  if (!key || !type) return
  let name = key
  if (key.endsWith('[]')) {
    const base = key.slice(0, -2)
    const previous = values[values.length - 1]
    const index = previous?.name.startsWith(base + '[') ? previous.binding?.index || Number(previous.name.slice(base.length + 1, -1)) : 0
    const actual = (index || binding?.offset || 0) + 1
    let linear = actual - 1
    const suffix: number[] = []
    for (const width of [binding?.depth, binding?.columns]) {
      if (!width) continue
      suffix.unshift(linear % width + 1)
      linear = Math.floor(linear / width)
    }
    name = base + [linear + 1, ...suffix].map(n => '[' + n + ']').join('')
    if (binding) binding = { ...binding, index: actual }
  }
  values.push({ name, type, value: parts.join('|'), binding })
}
