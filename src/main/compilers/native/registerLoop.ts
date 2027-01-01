import { allocate } from './ssa'
import { localInt } from './scalarOptimization'
import type { NativeSlot, NativeStatement, NativeValue } from './ir'
import type { Emitter } from './x86Reduction'

type Loop = Extract<NativeStatement, { kind: 'while' | 'do' }>
const branches = new Map([['==', 0x84], ['!=', 0x85], ['<', 0x8c], ['<=', 0x8e], ['>', 0x8f], ['>=', 0x8d]])

// Allocate across a whole call-free loop. The analysis must finish before
// any code is emitted: unsupported operations use the normal checked path.
type ScalarEmitter = Pick<Emitter, 'x86' | 'emit' | 'int32' | 'variableOperand' | 'mark' | 'relative'>
export function emitRegisterLoop(input: Loop | NativeStatement[], e: ScalarEmitter, immediate: (
  v: Extract<NativeValue, { kind: 'binary' | 'divide' }>, emit: Emitter['emit'], word: Emitter['int32']) => boolean) {
  const whole = Array.isArray(input)
  const body = whole ? input : [input]
  // Keep simple counted loops on the specialized reduction path.
  if (whole && (body[body.length - 1]?.kind !== 'return' ||
      !body.some(s => s.kind === 'if' || s.kind === 'while' || s.kind === 'do'))) return false
  const uses = new Map<number, { slot: NativeSlot; dirty: boolean }>()
  function touch(slot: NativeSlot, write = false) {
    if (!localInt(slot)) return false
    const info = uses.get(slot.slot) ?? { slot, dirty: false }
    info.dirty ||= write
    uses.set(slot.slot, info)
    return true
  }
  function simple(v: NativeValue) {
    return v.kind === 'literal' || (v.kind === 'load' && touch(v.source))
  }
  function arithmetic(v: NativeValue): boolean {
    if (v.kind==='runtime' && !v.scan && v.operation==='bitAnd' && v.args.length===2 &&
        v.args.every(a=>a.type==='int') && v.args[1].value.kind==='literal')return arithmetic(v.args[0].value)
    if (v.kind === 'divide') return v.right.kind === 'literal' && v.right.value > 0 &&
      v.right.value <= 0x7fffffff && arithmetic(v.left)
    if (v.kind === 'binary') return ['+', '-', '*'].includes(v.operator) && simple(v.right) && arithmetic(v.left)
    return simple(v)
  }
  function condition(v: NativeValue) {
    return v.kind === 'binary' && branches.has(v.operator) && simple(v.right) && arithmetic(v.left)
  }
  function eligible(s: NativeStatement): boolean {
    switch (s.kind) {
      case 'store': return touch(s.target, true) && arithmetic(s.value)
      case 'if': return condition(s.condition) && s.yes.every(eligible) && s.no.every(eligible)
      case 'while': case 'do':
        if (whole && s.kind === 'while' && !s.body.some(x => x.kind === 'if' || x.kind === 'break' || x.kind === 'continue')) return false
        return condition(s.condition) && s.body.every(eligible)
      case 'return': return whole && arithmetic(s.value)
      case 'break': case 'continue': return true
      default: return false
    }
  }
  if (!body.every(eligible) || !uses.size) return false

  // Reserve EAX for expression results and ECX:EDX for division. The x86
  // frame is EBP-relative, so saving EBX, ESI and EDI does not move locals.
  const pool = e.x86 ? [3, 6, 7] : [8, 9, 10, 11]
  const plan = allocate(body, [...uses.keys()], pool, whole)
  if (!plan) return false
  const { registers, incoming } = plan
  const saved = [...new Set(registers.values())]
  const { emit, int32, variableOperand: mem, relative, mark } = e
  function regOp(reg: number, opcode: number) {
    if (reg >= 8) emit(0x41)
    if (opcode === 0xaf) emit(0x0f)
    emit(opcode, 0xc0 | (reg & 7))
  }
  function access(s: NativeSlot, op: number) {
    const reg = registers.get(s.slot)
    if (reg !== undefined) regOp(reg, op)
    else if (op === 0xaf) {
      mem(s, 0x8b, true)
      emit(0x0f, 0xaf, 0xc1)
    } else mem(s, op)
  }
  // A spilled definition remains in EAX until the next expression. Reuse
  // it on the left spine, but never carry this fact across a control edge.
  let cached: number | undefined
  function evaluate(v: NativeValue) {
    if (v.kind === 'load' && v.source.slot === cached) return
    if (v.kind === 'literal') { emit(0xb8); int32(v.value) }
    else if (v.kind === 'load') access(v.source, 0x8b)
    else if(v.kind==='runtime' && v.operation==='bitAnd' && v.args[1].value.kind==='literal'){
      evaluate(v.args[0].value)
      emit(0x25); int32(v.args[1].value.value)
    }
    else if (v.kind === 'binary' || v.kind === 'divide') {
      evaluate(v.left)
      if (immediate(v, emit, int32)) return
      if (v.kind === 'divide' && v.right.kind === 'literal') {
        emit(0xb9); int32(v.right.value)
        emit(0x99, 0xf7, 0xf9)
        if (v.operator === '%') emit(0x89, 0xd0)
      } else if (v.right.kind === 'load') {
        access(v.right.source, v.operator === '+' ? 0x03 : v.operator === '-' ? 0x2b : 0xaf)
      }
    }
  }
  function test(v: NativeValue, target: symbol, positive: boolean) {
    if (v.kind !== 'binary') throw Error('Expected a comparison')
    evaluate(v.left)
    if (v.right.kind === 'literal') { emit(0x3d); int32(v.right.value) }
    else if (v.right.kind === 'load') access(v.right.source, 0x3b)
    relative(target, 0x0f, branches.get(v.operator)! ^ (positive ? 0 : 1))
  }
  // Both paths assign one local. Only speculate operations that cannot
  // trap and leave ECX (condition) and EDX (true value) intact.
  function select(s: Extract<NativeStatement, { kind: 'if' }>) {
    const yes = s.yes[0], no = s.no[0], c = s.condition
    if (s.yes.length !== 1 || s.no.length !== 1 || yes.kind !== 'store' || no.kind !== 'store' ||
        yes.target.slot !== no.target.slot || c.kind !== 'binary' || c.right.kind !== 'literal') return false
    const leaf = (x: NativeValue) => x.kind === 'literal' || x.kind === 'load'
    const cheap = (x: NativeValue) => leaf(x) || (x.kind === 'binary' && leaf(x.left) && x.right.kind === 'literal')
    if (!cheap(yes.value) || !cheap(no.value)) return false
    // LEA computes both constant offsets without extending the dependency
    // chain through two arithmetic instructions or disturbing CMP flags.
    const delta = (v: NativeValue) => {
      if (v.kind !== 'binary' || (v.operator !== '+' && v.operator !== '-') ||
          v.left.kind !== 'load' || c.left.kind !== 'load' || v.left.source.slot !== c.left.source.slot ||
          v.right.kind !== 'literal') return
      return v.operator === '+' ? v.right.value : -v.right.value
    }
    const a = delta(yes.value), b = delta(no.value)
    if (a !== undefined && b !== undefined) {
      evaluate(c.left)
      emit(0x3d); int32(c.right.value)
      emit(0x8d, 0x90); int32(a)
      emit(0x8d, 0x80); int32(b)
      emit(0x0f, branches.get(c.operator)! - 0x40, 0xc2)
      access(yes.target, 0x89)
      return true
    }
    evaluate(c.left)
    emit(0x89, 0xc1)
    evaluate(yes.value)
    emit(0x89, 0xc2)
    evaluate(no.value)
    emit(0x81, 0xf9); int32(c.right.value)
    emit(0x0f, branches.get(c.operator)! - 0x40, 0xc2) // cmovcc eax, edx
    access(yes.target, 0x89)
    return true
  }
  const finish = Symbol()
  function block(body: NativeStatement[], next = finish, end = finish) {
    cached = undefined
    for (const s of body) {
      if (s.kind !== 'store') cached = undefined
      if (s.kind === 'store') {
        const v = s.value, reg = registers.get(s.target.slot)
        if (reg !== undefined && v.kind === 'binary' && v.left.kind === 'load' &&
            v.left.source.slot === s.target.slot && v.right.kind === 'literal' &&
            (v.operator === '+' || v.operator === '-')) {
          cached = undefined
          if (reg >= 8) emit(0x41)
          const n = v.operator === '+' ? v.right.value : -v.right.value
          if (n >= -128 && n <= 127) emit(0x83, 0xc0 | (reg & 7), n & 255)
          else { emit(0x81, 0xc0 | (reg & 7)); int32(n) }
          continue
        }
        evaluate(v)
        access(s.target, 0x89)
        cached = s.target.slot
      } else if (s.kind === 'if') {
        if (select(s)) continue
        const no = Symbol(), done = Symbol()
        test(s.condition, no, false)
        block(s.yes, next, end)
        if (s.no.length) relative(done, 0xe9)
        mark(no)
        block(s.no, next, end)
        mark(done)
        cached = undefined
      } else if (s.kind === 'return') {
        evaluate(s.value)
        relative(finish, 0xe9)
      } else if (s.kind === 'while' || s.kind === 'do') {
        const head = Symbol(), testAt = Symbol(), exit = Symbol()
        if (s.kind === 'while') relative(testAt, 0xe9)
        mark(head)
        block(s.body, testAt, exit)
        mark(testAt)
        cached = undefined
        test(s.condition, head, true)
        mark(exit)
      } else relative(s.kind === 'break' ? end : next, 0xe9)
    }
  }
  if (e.x86) for (const r of saved) emit(0x50 + r)
  for (const [x, r] of registers) if (incoming.has(x)) {
    mem(uses.get(x)!.slot, 0x8b)
    regOp(r, 0x89)
  }
  block(body)
  mark(finish)
  if (!whole) for (const [x, r] of registers) {
    const info = uses.get(x)!
    if (info.dirty) {
      regOp(r, 0x8b)
      mem(info.slot, 0x89)
    }
  }
  if (e.x86) for (const r of saved.reverse()) emit(0x58 + r)
  return true
}
