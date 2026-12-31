import type { NativeElement, NativeSlot, NativeStatement, NativeValue, TypedValue } from './ir'

// 识别 x = x op y 以及 a[i] = a[i] op y 形式的宽数值自更新，供 x86/x64 后端
// 就地生成指令，避免每次循环都经过 wideMath 运行时调用和堆分配。
export interface WideUpdate {
  target: NativeSlot
  op: 0 | 1 | 2 | 3
  isReal: boolean
  right: TypedValue
  statement: Extract<NativeStatement, { kind: 'store' }>
}

export interface WideElementUpdate {
  target: NativeElement
  op: 0 | 1 | 2 | 3
  isReal: boolean
  right: TypedValue
  statement: Extract<NativeStatement, { kind: 'storeElement' }>
}

export function isScalarSlot(slot: NativeSlot): boolean {
  return !(slot.single && slot.addressedWide) && slot.length === undefined && !slot.indirect && !slot.integerBytes
}

function sameSlot(left: NativeSlot, right: NativeSlot): boolean {
  return isScalarSlot(left) && left.storage === right.storage && left.slot === right.slot && left.type === right.type
}

function sameArray(left: NativeElement['array'], right: NativeElement['array']): boolean {
  return left.storage === right.storage && left.slot === right.slot && left.type === right.type
}

export function samePureValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, i) => samePureValue(item, right[i]))
  }
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (key === 'location') continue
    if (!samePureValue(a[key], b[key])) return false
  }
  return true
}

export function pureIndex(value: NativeValue): boolean {
  if (value.kind === 'literal') return true
  if (value.kind === 'load') return value.source.type === 'int' && isScalarSlot(value.source)
  if (value.kind === 'binary') {
    if (value.operator !== '+' && value.operator !== '-' && value.operator !== '*') return false
    return pureIndex(value.left) && pureIndex(value.right)
  }
  if (value.kind === 'runtime') {
    if (value.scan || value.operation !== 'tableIndex' || value.args.length < 3) return false
    return value.args.every(arg => arg.type === 'int' && pureIndex(arg.value))
  }
  return false
}

function pureInt(value: NativeValue): boolean {
  if (value.kind === 'literal') return true
  if (value.kind === 'load') return value.source.type === 'int' && isScalarSlot(value.source)
  return false
}

export function pureWide(value: NativeValue, type: 'long' | 'real'): boolean {
  if (value.kind === 'string') return !!value.binary && Buffer.byteLength(value.value, 'latin1') === 8
  if (value.kind === 'load') return value.source.type === type && isScalarSlot(value.source)
  if (value.kind === 'element') return value.target.array.type === type && pureIndex(value.target.index)
  if (value.kind === 'runtime' && !value.scan) {
    if (value.operation === 'wideMath' && value.args.length >= 4) {
      const [left, right, opArg, realArg] = value.args
      if (left.type !== type || right.type !== type) return false
      if (opArg.value.kind !== 'literal' || realArg.value.kind !== 'literal') return false
      const op = opArg.value.value, isReal = realArg.value.value === 1
      if (isReal !== (type === 'real')) return false
      if (op < 0 || op > 3) return false
      if (!isReal && op >= 3) return false
      return pureWide(left.value, type) && pureWide(right.value, type)
    }
    if (value.args.length === 1) {
      const input = value.args[0]
      if (value.operation === 'toLong' && type === 'long') return input.type === 'int' && pureInt(input.value)
      if (value.operation === 'toReal' && type === 'real') return input.type === 'int' && pureInt(input.value)
      if (value.operation === 'longToReal' && type === 'real') return input.type === 'long' && pureWide(input.value, 'long')
    }
  }
  return false
}

function wideOperator(value: Extract<NativeStatement, { kind: 'store' } | { kind: 'storeElement' }>['value'], type: 'long' | 'real') {
  if (value.kind !== 'runtime' || value.operation !== 'wideMath' || value.scan || value.args.length < 4) return
  const [left, right, opArg, realArg] = value.args
  if (left.type !== type || right.type !== type) return
  if (opArg.value.kind !== 'literal' || realArg.value.kind !== 'literal') return
  const op = opArg.value.value, isReal = realArg.value.value === 1
  if (isReal !== (type === 'real')) return
  if (op < 0 || op > 3) return
  // 长整数除法与取余仍走运行时，以保留除零报错和 INT64_MIN / -1 的处理。
  if (!isReal && op >= 3) return
  if (!pureWide(right.value, type)) return
  return { left, right, op: op as 0 | 1 | 2 | 3, isReal }
}

export function matchWideUpdate(statement: NativeStatement): WideUpdate | undefined {
  if (statement.kind !== 'store') return
  const target = statement.target
  if (target.single) return // Preserve rounding after each float32 assignment.
  if ((target.type !== 'long' && target.type !== 'real') || !isScalarSlot(target)) return
  const matched = wideOperator(statement.value, target.type)
  if (!matched) return
  if (matched.left.value.kind !== 'load' || !sameSlot(matched.left.value.source, target)) return
  return { target, op: matched.op, isReal: matched.isReal, right: matched.right, statement }
}

export function matchWideElementUpdate(statement: NativeStatement): WideElementUpdate | undefined {
  if (statement.kind !== 'storeElement') return
  const target = statement.target
  if (target.array.single) return
  const type = target.array.type
  if (type !== 'long' && type !== 'real') return
  if (!pureIndex(target.index)) return
  const matched = wideOperator(statement.value, type)
  if (!matched) return
  if (matched.left.value.kind !== 'element') return
  const left = matched.left.value.target
  if (!sameArray(left.array, target.array) || !samePureValue(left.index, target.index)) return
  return { target, op: matched.op, isReal: matched.isReal, right: matched.right, statement }
}
