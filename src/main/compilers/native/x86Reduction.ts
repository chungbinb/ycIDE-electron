import type { NativeArray, NativeElement, NativeSlot, NativeStatement, NativeValue } from './ir'
import { emitRegisterLoop } from './registerLoop'

export interface Emitter {
  x86?: boolean
  emit(...bytes: number[]): void
  variableOperand(slot: NativeSlot, opcode: number, rcx?: boolean): void
  int32(n: number): void
  mark(label: symbol): void
  relative(label: symbol, ...op: number[]): void
  afterSlow: symbol
  constant(bits: string, reg: number): void
  spill(target: NativeSlot, reg: number): () => void
}

function local(s: NativeSlot, type: 'int' | 'real') {
  return !(s.single && s.addressedWide) && s.storage === 'local' && !s.indirect && s.length === undefined &&
    s.type === type && (s.integerBytes ?? 4) === 4
}

function reads(v: NativeValue, s: NativeSlot) {
  return v.kind === 'load' && local(v.source, s.type === 'int' ? 'int' : 'real') && v.source.slot === s.slot
}

// Both ABIs use EAX for the left operand and ECX as scratch.
export function emitImmediate(v: Extract<NativeValue, { kind: 'binary' | 'divide' }>,
  emit: Emitter['emit'], word: Emitter['int32']) {
  if (v.right.kind !== 'literal') return false
  const n = v.right.value
  if (v.operator === '+' || v.operator === '-' || v.operator === '*') {
    if (v.operator === '*') emit(0x69, 0xc0)
    else emit(v.operator === '+' ? 0x05 : 0x2d)
    word(n)
    return true
  }
  if (v.kind !== 'divide' || n <= 0 || n > 0x7fffffff) return false
  if (n & (n - 1)) {
    // For positive non-powers of two ceil(2^(32+k)/n) is in (2^31,2^32).
    // Its error over signed DWORD inputs is < 1/2^(k+1) < 1/n. The high
    // signed product needs the dividend added back and negative quotients
    // rounded toward zero. Keep the original dividend in ECX for remainder.
    const k = 31 - Math.clz32(n)
    const scale = 1n << BigInt(32 + k)
    const multiplier = Number((scale + BigInt(n - 1)) / BigInt(n))
    emit(0x89, 0xc1, 0xba); word(multiplier)
    emit(0xf7, 0xea, 0x01, 0xca, 0xc1, 0xfa, k) // imul edx; add edx,ecx; sar edx,k
    emit(0x89, 0xd0, 0xc1, 0xe8, 31, 0x01, 0xd0)
    if (v.operator === '%') {
      emit(0x69, 0xc0); word(n)
      emit(0x29, 0xc1, 0x89, 0xc8)
    }
    return true
  }
  // Bias negatives before shifting so division truncates toward zero.
  emit(0x89, 0xc1, 0xc1, 0xf9, 31, 0x81, 0xe1)
  word(n - 1)
  emit(0x01, 0xc8)
  if (v.operator === '/') emit(0xc1, 0xf8, Math.log2(n))
  else {
    emit(0x25)
    word(n - 1)
    emit(0x29, 0xc8)
  }
  return true
}

// The frontend lowers record arrays to one array per field. Share an index
// only when all columns have the same stride and independently proven bounds.
function indexed(target: NativeElement, i: NativeSlot) {
  const { array, index } = target
  if (array.storage !== 'local' || array.indirect || array.type !== 'int' ||
      (array.integerBytes ?? 4) !== 4 || index.kind !== 'binary' || index.operator !== '+' ||
      index.right.kind !== 'literal' || index.right.value !== 1) return
  const offset = index.left
  if (reads(offset, i)) return { array, mask: undefined }
  const mask = modulo(offset, i)
  if (mask !== undefined && (!array.length || mask < array.length)) return { array, mask }
}

function modulo(v: NativeValue, i: NativeSlot) {
  if (v.kind !== 'divide' || v.operator !== '%' || !reads(v.left, i) || v.right.kind !== 'literal') return
  const n = v.right.value
  if (n > 0 && (n & (n - 1)) === 0) return n - 1
}

function writePlan(s: NativeStatement, i: NativeSlot) {
  if (s.kind !== 'storeElement') return
  const column = indexed(s.target, i)
  if (!column) return
  const add = s.value.kind === 'binary' && s.value.operator === '+' && s.value.right.kind === 'literal'
  const value = add && s.value.kind === 'binary' ? s.value.left : s.value
  const bias = add && s.value.kind === 'binary' && s.value.right.kind === 'literal' ? s.value.right.value : 0
  const valueMask = modulo(value, i)
  if (!reads(value, i) && valueMask === undefined) return
  return { ...column, valueMask, bias }
}

function periodic(s: NativeStatement, i: NativeSlot) {
  if (s.kind !== 'store' || !local(s.target, 'int') || s.target.slot === i.slot) return
  const v = s.value
  if (v.kind !== 'binary' || (v.operator !== '+' && v.operator !== '-') || !reads(v.left, s.target)) return
  // Decompose affine expressions after inlining. Each period contributes
  // independently, and constants are represented by a unit period.
  const terms: { n: number; factor: number }[] = []
  function collect(x: NativeValue, factor: number): boolean {
    if (terms.length >= 8) return false
    if (x.kind === 'literal') {
      terms.push({ n: 1, factor: Math.imul(factor, x.value) })
      return true
    }
    if (x.kind === 'binary') {
      if (x.operator === '+' || x.operator === '-') {
        return collect(x.left, factor) && collect(x.right, x.operator === '+' ? factor : -factor)
      }
      if (x.operator === '*' && x.right.kind === 'literal') return collect(x.left, Math.imul(factor, x.right.value))
    }
    const mask = modulo(x, i)
    if (mask === undefined || mask > 65535) return false
    terms.push({ n: mask + 1, factor: mask === 0 ? 0 : factor })
    return true
  }
  if (v.right.kind === 'literal' || !collect(v.right, v.operator === '+' ? 1 : -1)) return
  return { target: s.target, terms }
}

// Independent reductions and unit stride. No intervening calls, indirect writes or
// observable intermediate stores. ECX = induction variable, EDX = invariant bound.
export function emitReduction(loop: Extract<NativeStatement, { kind: 'while' | 'do' }>, e: Emitter) {
  const reduced = reduce(loop, e)
  return reduced === false ? emitRegisterLoop(loop, e, emitImmediate) : reduced === true
}

function reduce(loop: Extract<NativeStatement, { kind: 'while' | 'do' }>, e: Emitter) {
  const { condition: c, body } = loop
  const update = body[0], step = body[body.length - 1]
  if (loop.kind !== 'while' || body.length < 2 || body.length > 6 || (update.kind !== 'store' && update.kind !== 'storeElement') || step.kind !== 'store' ||
      c.kind !== 'binary' || c.operator !== '<') return false
  const i = step.target, bound = c.right
  if (!local(i, 'int') || (update.kind === 'store' && i.slot === update.target.slot) || !reads(c.left, i) ||
      step.value.kind !== 'binary' || step.value.operator !== '+' || !reads(step.value.left, i) ||
      step.value.right.kind !== 'literal' || step.value.right.value !== 1) return false
  if (bound.kind !== 'literal' && !(bound.kind === 'arrayCount' && !bound.array.length &&
      bound.array.storage === 'local' && !bound.array.indirect) && !(bound.kind === 'load' && local(bound.source, 'int') &&
      bound.source.slot !== i.slot && (update.kind !== 'store' || bound.source.slot !== update.target.slot))) return false

  const { emit, variableOperand: mem, int32, relative, mark } = e
  const done = Symbol(), head = Symbol(), slow = Symbol()
  function enter() {
    mem(i, 0x8b, true)
    if (bound.kind === 'literal') {
      emit(0xba)
      int32(bound.value)
    } else if (bound.kind === 'load') {
      mem(bound.source, 0x8b)
      emit(0x89, 0xc2)
    } else if (bound.kind === 'arrayCount') {
      mem(bound.array, 0x8d)
      emit(0x8b, 0x50, e.x86 ? 4 : 8)
    }
    emit(0x39, 0xd1)
    relative(done, 0x0f, 0x8d) // jge
  }
  function advance() {
    emit(0xff, 0xc1, 0x39, 0xd1)
    relative(head, 0x0f, 0x8c)
    mem(i, 0x89, true)
  }

  function finishGuarded() {
    mark(done)
    relative(e.afterSlow, 0xe9)
    mark(slow)
    return undefined // caller must emit the slow loop and bind afterSlow
  }
  function nonnegative() {
    enter()
    emit(0x85, 0xc9)
    relative(slow, 0x0f, 0x88)
  }
  function checkColumns(arrays: NativeArray[], mask?: number) {
    nonnegative()
    for (const array of arrays) {
      if (array.length) {
        if (mask !== undefined) continue
        emit(0x81, 0xfa); int32(array.length)
        relative(slow, 0x0f, 0x8f)
      } else {
        mem(array, 0x8d)
        if (mask === undefined) emit(0x39, 0x50, e.x86 ? 4 : 8)
        else {
          emit(0x81, 0x78, e.x86 ? 4 : 8)
          int32(mask + 1)
        }
        relative(slow, 0x0f, 0x8c)
      }
    }
    // Keep bases in ESI/EDI or R8/R10 and a shared index in EBX or R9D.
    if (e.x86) emit(0x53, 0x56, 0x57)
    arrays.forEach((array, k) => {
      mem(array, 0x8d)
      if (!array.length) {
        if (!e.x86) emit(0x48)
        emit(0x8b, 0)
      }
      if (e.x86) emit(0x89, k ? 0xc7 : 0xc6)
      else emit(0x49, 0x89, k ? 0xc2 : 0xc0)
    })
  }
  function indexReg(mask?: number) {
    if (e.x86) emit(0x89, 0xcb)
    else emit(0x41, 0x89, 0xc9)
    if (mask !== undefined) {
      if (e.x86) emit(0x81, 0xe3)
      else emit(0x41, 0x81, 0xe1)
      int32(mask)
    }
  }
  function sib(k: number) {
    return e.x86 ? (k ? 0x9f : 0x9e) : (k ? 0x8a : 0x88)
  }
  const operations = body.slice(0, -1)
  if (update.kind === 'storeElement') {
    const writes = operations.map(s => writePlan(s, i))
    if (writes.length > 2 || !writes.every(w => w !== undefined) || writes[0].mask !== writes[writes.length - 1].mask) return false
    const mask = writes[0].mask
    checkColumns(writes.map(w => w.array), mask)
    mark(head)
    indexReg(mask)
    writes.forEach(({ valueMask, bias }, k) => {
      emit(0x89, 0xc8)
      if (valueMask !== undefined) { emit(0x25); int32(valueMask) }
      if (bias) { emit(0x05); int32(bias) }
      if (!e.x86) emit(0x43)
      emit(0x89, 0x04, sib(k))
    })
    advance()
    if (e.x86) emit(0x5f, 0x5e, 0x5b)
    return finishGuarded()
  }

  const periods = operations.map(s => periodic(s, i))
  if (periods.every(p => p !== undefined) &&
      !periods.some(p => bound.kind === 'load' && bound.source.slot === p.target.slot)) {
    nonnegative()
    // Sum i % n over [start,end) by subtracting prefix sums. Complete
    // periods use n*(n-1)/2, the tail uses r*(r-1)/2, modulo 2^32.
    for (const { target, terms } of periods) for (const { n, factor } of terms) {
      for (const end of [false, true]) {
        if (end) emit(0x89, 0xd1)
        else mem(i, 0x8b, true)
        const combine = () => {
          const scale = end ? factor : -factor
          if (scale === -1) emit(0xf7, 0xd8)
          else if (scale !== 1) { emit(0x69, 0xc0); int32(scale) }
          mem(target, 0x03)
          mem(target, 0x89)
        }
        if (n === 1) {
          emit(0x89, 0xc8)
          combine()
          continue
        }
        emit(0x89, 0xc8, 0xc1, 0xe8, Math.log2(n), 0x69, 0xc0)
        int32(n * (n - 1) / 2)
        combine()
        emit(0x89, 0xc8, 0x25); int32(n - 1)
        emit(0x8d, 0x48, 0xff, 0x0f, 0xaf, 0xc1, 0xd1, 0xe8)
        combine()
      }
    }
    emit(0x89, 0xd1)
    mem(i, 0x89, true)
    return finishGuarded()
  }

  const acc = update.target
  const value = update.value
  const v = value.kind === 'runtime' && value.operation === 'roundSingle' ? value.args[0].value : value
  if (body.length === 2 && local(acc, 'int') && v.kind === 'binary' &&
      (v.operator === '+' || v.operator === '-')) {
    const readsTwo = v.left.kind === 'binary' && v.left.operator === v.operator &&
      reads(v.left.left, acc) && v.left.right.kind === 'element' ? v.left.right : undefined
    if (!readsTwo && !reads(v.left, acc)) return false
    const rhs = v.right
    if (readsTwo && rhs.kind !== 'element') return false
    if (rhs.kind === 'literal' || (rhs.kind === 'load' && local(rhs.source, 'int') &&
        rhs.source.slot !== i.slot && rhs.source.slot !== acc.slot)) {
      enter()
      // Invariant step: (end - start) * delta modulo 2^32, including overflow.
      emit(0x89, 0xd0, 0x29, 0xc8, 0x89, 0xd1)
      mem(i, 0x89, true)
      if (rhs.kind === 'literal') {
        emit(0x69, 0xc0)
        int32(rhs.value)
      } else {
        mem(rhs.source, 0x8b, true)
        emit(0x0f, 0xaf, 0xc1)
      }
      if (v.operator === '-') emit(0xf7, 0xd8)
      mem(acc, 0x03)
      mem(acc, 0x89)
      mark(done)
      return true
    }
    if (reads(rhs, i)) {
      enter()
      mem(acc, 0x8b)
      mark(head)
      emit(v.operator === '+' ? 0x01 : 0x29, 0xc8)
      advance()
      mem(acc, 0x89)
      mark(done)
      return true
    }
    if (rhs.kind !== 'element') return false
    const columns = (readsTwo ? [readsTwo, rhs] : [rhs]).map(x => indexed(x.target, i))
    if (!columns.every(col => col !== undefined) || columns[0].mask !== columns[columns.length - 1].mask) return false
    const mask = columns[0].mask
    checkColumns(columns.map(col => col.array), mask)
    const tail = Symbol(), finish = Symbol()
    if (mask === undefined || mask >= 3) {
      const vector = Symbol(), reduce = Symbol()
      // Four lanes cannot straddle a power-of-two wrap when i is aligned.
      emit(0xf6, 0xc1, 3)
      relative(tail, 0x0f, 0x85)
      emit(0x66, 0x0f, 0xef, 0xc0)
      mark(vector)
      emit(0x89, 0xd0, 0x29, 0xc8, 0x83, 0xf8, 4)
      relative(reduce, 0x0f, 0x82)
      indexReg(mask)
      columns.forEach((_, k) => {
        emit(0xf3)
        if (!e.x86) emit(0x43)
        emit(0x0f, 0x6f, 0x0c, sib(k))
        emit(0x66, 0x0f, 0xfe, 0xc1)
      })
      emit(0x83, 0xc1, 4)
      relative(vector, 0xe9)
      mark(reduce)
      for (const shuffle of [0x4e, 0xb1]) {
        emit(0x66, 0x0f, 0x70, 0xc8, shuffle, 0x66, 0x0f, 0xfe, 0xc1)
      }
      emit(0x66, 0x0f, 0x7e, 0xc0)
      if (v.operator === '-') emit(0xf7, 0xd8)
      mem(acc, 0x03)
      mem(acc, 0x89)
      mem(i, 0x89, true)
      emit(0x39, 0xd1)
      relative(finish, 0x0f, 0x84)
    }
    mark(tail)
    mem(acc, 0x8b)
    mark(head)
    indexReg(mask)
    columns.forEach((_, k) => {
      if (!e.x86) emit(0x43)
      emit(v.operator === '+' ? 0x03 : 0x2b, 0x04, sib(k))
    })
    advance()
    mem(acc, 0x89)
    mark(finish)
    if (e.x86) emit(0x5f, 0x5e, 0x5b)
    return finishGuarded()
  }

  // Allocate one volatile XMM register per accumulator and per distinct
  // invariant. Reject dependent stores before emitting any instructions.
  const updates = body.slice(0, -1)
  const targets = new Set<number>()
  for (const u of updates) {
    if (u.kind !== 'store' || !local(u.target, 'real') || targets.has(u.target.slot)) return false
    targets.add(u.target.slot)
  }
  const inputs = new Map<string, { reg: number; value: NativeValue; single: boolean }>()
  const plan = []
  for (const u of updates) {
    if (u.kind !== 'store') return false
    const expr = u.value.kind === 'runtime' && u.value.operation === 'roundSingle' ? u.value.args[0].value : u.value
    if (expr.kind !== 'runtime' || expr.operation !== 'wideMath') return false
    const [left, right, op, real] = expr.args.map(a => a.value)
    if (!reads(left, u.target) || op.kind !== 'literal' || op.value < 0 || op.value > 3 ||
        real.kind !== 'literal' || real.value !== 1) return false
    if (right.kind === 'load') {
      if (!local(right.source, 'real') || targets.has(right.source.slot)) return false
    } else if (right.kind !== 'string' || !right.binary || right.value.length !== 8) return false
    const single = !!u.target.single && right.kind === 'load' && !!right.source.single
    if (expr !== u.value && !single) return false
    const key = (single ? 'f' : 'd') + (right.kind === 'load' ? ':' + right.source.slot : '#' + right.value)
    const reg = inputs.get(key)?.reg ?? updates.length + inputs.size
    if (reg >= 6) return false
    inputs.set(key, { reg, value: right, single })
    plan.push({ target: u.target, single, op: op.value, reg })
  }
  function unpack(s: NativeSlot, reg: number, single: boolean) {
    const zero = Symbol()
    mem(s, 0x8b)
    emit(0x66, 0x0f, 0xef, 0xc0 + reg * 9)
    if (!e.x86) emit(0x48)
    emit(0x85, 0xc0)
    relative(zero, 0x0f, 0x84)
    emit(0x83, 0x78, 0xfc, 8)
    relative(zero, 0x0f, 0x85)
    emit(0xf2, 0x0f, 0x10, reg * 8)
    mark(zero)
    if (single) emit(0xf2, 0x0f, 0x5a, 0xc0 + reg * 9)
  }
  enter()
  plan.forEach((p, r) => unpack(p.target, r, p.single))
  for (const { reg, value, single } of inputs.values()) {
    if (value.kind === 'load') unpack(value.source, reg, single)
    else if (value.kind === 'string') e.constant(value.value, reg)
  }
  mark(head)
  plan.forEach(({ single, op, reg, target }, r) => {
    emit(single ? 0xf3 : 0xf2, 0x0f, [0x58, 0x5c, 0x59, 0x5e][op], 0xc0 + r * 8 + reg)
    if (target.single && !single) emit(0xf2, 0x0f, 0x5a, 0xc0 + r * 9, 0xf3, 0x0f, 0x5a, 0xc0 + r * 9)
  })
  advance()
  // Save every result before the first allocation clobbers volatile registers.
  const commits = plan.map(({ target, single }, r) => {
    if (single) emit(0xf3, 0x0f, 0x5a, 0xc0 + r * 9)
    return e.spill(target, r)
  })
  for (const commit of commits) commit()
  mark(done)
  return true
}
