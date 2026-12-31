import type { NativeCall, NativeFunction, NativeSlot, NativeStatement, NativeValue } from './ir'

function scalar(fn: NativeFunction) {
  return fn.resultType === 'int' && fn.localCount === fn.parameters.length &&
    !fn.finalizers?.length && !fn.managedLocals.length &&
    fn.parameters.every(p => p.type === 'int' && !p.integerBytes && !p.byRef && !p.array && !p.optional &&
      !p.procedure && !p.generic && !p.recordName)
}

function direct(call: NativeCall) {
  return !call.form && !call.ownerHandle && !call.prepareRow && !call.writeRow &&
    call.callbackSlot === undefined && call.resultType === 'int' && call.args.every(a => a.type === 'int')
}

// Restrict substitution to bounded, non-trapping expressions. Moving or
// duplicating a load across a call or a possible divide-by-zero is unsafe.
function pure(v: NativeValue, depth = 0): boolean {
  if (depth > 5) return false
  if (v.kind === 'literal') return true
  if (v.kind === 'load') return v.source.storage === 'local' && v.source.type === 'int' &&
    !v.source.indirect && (v.source.integerBytes??4)===4 && v.source.length === undefined
  if (v.kind === 'divide') return v.right.kind === 'literal' && v.right.value !== 0 && pure(v.left, depth + 1)
  return v.kind === 'binary' && pure(v.left, depth + 1) && pure(v.right, depth + 1)
}

function substitute(v: NativeValue, args: NativeCall['args']): NativeValue {
  if (v.kind === 'load') return args[v.source.slot].value
  if (v.kind === 'binary' || v.kind === 'divide') {
    return { ...v, left: substitute(v.left, args), right: substitute(v.right, args) }
  }
  return v
}

const slot = (index: number): NativeSlot => ({ storage: 'local', type: 'int', slot: index })
const load = (index: number): NativeValue => ({ kind: 'load', source: slot(index) })
const put = (index: number, value: NativeValue): NativeStatement => ({ kind: 'store', target: slot(index), value })

// A pure decreasing sum can run in ascending order. Peel the first term
// separately to keep the upper bound exclusive even when n == INT_MAX.
function countedSum(fn: NativeFunction, guard: NativeStatement, next: NativeCall) {
  if (guard.kind !== 'if' || guard.yes[0].kind !== 'return') return false
  const c = guard.condition, result = guard.yes[0].value
  if (result.kind !== 'load' || c.kind !== 'binary' || c.left.kind !== 'load' ||
      c.right.kind !== 'literal' || !((c.operator === '<=' && c.right.value === 0) ||
      (c.operator === '<' && c.right.value === 1))) return false
  const n = c.left.source.slot, acc = result.source.slot
  if (n === acc) return false
  const same = (v: NativeValue, k: number) => v.kind === 'load' && v.source.slot === k
  const step = next.args[n].value, add = next.args[acc].value
  if (step.kind !== 'binary' || step.operator !== '-' || !same(step.left, n) ||
      step.right.kind !== 'literal' || step.right.value !== 1 ||
      add.kind !== 'binary' || add.operator !== '+' || !same(add.left, acc) ||
      next.args.some((a, k) => k !== n && k !== acc && !same(a.value, k))) return false
  function dependsOnAcc(v: NativeValue): boolean {
    if (v.kind === 'binary' || v.kind === 'divide') return dependsOnAcc(v.left) || dependsOnAcc(v.right)
    return same(v, acc)
  }
  if (dependsOnAcc(add.right)) return false
  const iter = fn.localCount++
  const args = next.args.map((a, k) => ({ ...a, value: load(k === n ? iter : k) }))
  const one: NativeValue = { kind: 'literal', value: 1 }
  fn.body = [guard, put(acc, add), put(iter, one), {
    kind: 'while', condition: { kind: 'binary', operator: '<', left: load(iter), right: load(n) },
    body: [put(acc, substitute(add, args)), put(iter, { kind: 'binary', operator: '+', left: load(iter), right: one })],
  }, { kind: 'return', value: result }]
  return true
}

// Convert a terminal self-call into a back edge. For R + self(...) the
// pending additions can be accumulated modulo 2^32. R is still evaluated
// first, even when it contains a separate recursive call.
function tailLoop(fn: NativeFunction) {
  if (!scalar(fn) || fn.body.length < 2) return
  const last = fn.body[fn.body.length - 1]
  if (last.kind !== 'return') return
  const self = (v: NativeValue): v is NativeCall => v.kind === 'call' && direct(v) && v.name === fn.name &&
    v.args.length === fn.parameters.length && v.args.every(a => pure(a.value))
  const sum = last.value.kind === 'binary' && last.value.operator === '+' ? last.value : undefined
  const next = sum ? sum.right : last.value
  if (!self(next) || (sum && !pure(sum.left) && !self(sum.left))) return
  const guards = fn.body.slice(0, -1)
  for (const g of guards) {
    if (g.kind !== 'if' || !pure(g.condition) || g.no.length || g.yes.length !== 1 ||
        g.yes[0].kind !== 'return' || !pure(g.yes[0].value)) return
  }
  fn.initializedScalarFrame = true
  if (!sum && guards.length === 1 && countedSum(fn, guards[0], next)) return
  const init: NativeStatement[] = []
  const body = [...guards]
  if (sum) {
    const acc = fn.localCount++
    init.push(put(acc, { kind: 'literal', value: 0 }))
    for (const g of guards) {
      if (g.kind !== 'if') continue
      const ret = g.yes[0]
      if (ret.kind === 'return') ret.value = { kind: 'binary', operator: '+', left: load(acc), right: ret.value }
    }
    body.push(put(acc, { kind: 'binary', operator: '+', left: sum.left, right: load(acc) }))
  }
  // Parallel assignment: stage all but the final changed argument.
  const changes = next.args.map(({ value }, index) => ({ value, index }))
    .filter(({ value, index }) => value.kind !== 'load' || value.source.slot !== index)
  const copies: NativeStatement[] = []
  changes.forEach(({ value, index }, k) => {
    if (k === changes.length - 1) body.push(put(index, value))
    else {
      const tmp = fn.localCount++
      body.push(put(tmp, value))
      copies.push(put(index, load(tmp)))
    }
  })
  fn.body = [...init, { kind: 'while', condition: { kind: 'literal', value: 1 }, body: [...body, ...copies] }]
}


// A scalar base case can return before reserving the recursive frame.
// The original guard remains inside the loop for subsequent iterations.
export function emitBaseCase(fn: NativeFunction, x86: boolean, emit: (...bytes: number[]) => void, word: (n: number) => void) {
  if (!fn.initializedScalarFrame || fn.parameters.length !== 1) return
  const guard = fn.body[0].kind === 'if' ? fn.body[0] : fn.body.find(s => s.kind === 'while')
  const first = guard?.kind === 'while' ? guard.body[0] : guard
  if (first?.kind !== 'if' || first.yes[0]?.kind !== 'return') return
  const condition = first.condition
  if (condition.kind !== 'binary' || condition.left.kind !== 'load' || condition.left.source.slot !== 0 ||
      condition.right.kind !== 'literal' || (condition.operator !== '<' && condition.operator !== '<=')) return
  let value = first.yes[0].value
  const init = fn.body[0]
  if (value.kind === 'binary' && value.operator === '+' && value.left.kind === 'load' &&
      init.kind === 'store' && init.target.slot === value.left.source.slot && init.value.kind === 'literal' &&
      init.value.value === 0) value = value.right
  if (value.kind !== 'literal' && !(value.kind === 'load' && value.source.slot === 0)) return
  if (x86) emit(0x8b, 0x44, 0x24, 8) // return address, owner, first parameter
  else emit(0x89, 0xc8)
  emit(0x3d)
  word(condition.right.value)
  emit(condition.operator === '<' ? 0x7d : 0x7f, value.kind === 'literal' ? 6 : 1)
  if (value.kind === 'literal') { emit(0xb8); word(value.value) }
  emit(0xc3)
}

// CMP flags may feed Jcc directly. Only a literal or a plain local can be
// read after the left operand without another call clobbering EAX.
export function compareBranch(v: NativeValue, onTrue: boolean, evaluate: (value: NativeValue) => void,
  immediate: (n: number) => void, memory: (s: NativeSlot) => void): number | undefined {
  if (v.kind !== 'binary') return
  const code = { '==': 0x84, '!=': 0x85, '<': 0x8c, '<=': 0x8e, '>': 0x8f, '>=': 0x8d }
  if (!(v.operator in code)) return
  if (v.right.kind === 'literal') {
    evaluate(v.left)
    immediate(v.right.value)
  } else if (v.right.kind === 'load' && pure(v.right)) {
    evaluate(v.left)
    memory(v.right.source)
  } else return
  return code[v.operator as keyof typeof code] ^ (onTrue ? 0 : 1)
}

export function optimizeCalls(functions: NativeFunction[]) {
  const leaves = new Map<string, { value: NativeValue; count: number }>()
  for (const fn of functions) {
    const ret = fn.body[0]
    if (scalar(fn) && fn.body.length === 1 && ret.kind === 'return' && pure(ret.value)) leaves.set(fn.name, { value: ret.value, count: fn.parameters.length })
  }
  function inline(v: NativeValue): NativeValue {
    if (v.kind === 'binary' || v.kind === 'divide') return { ...v, left: inline(v.left), right: inline(v.right) }
    if (v.kind !== 'call' || !direct(v)) return v
    const expr = leaves.get(v.name)
    if (!expr || expr.count !== v.args.length || !v.args.every(a => pure(a.value))) return v
    return substitute(expr.value, v.args)
  }
  function visit(body: NativeStatement[]) {
    for (const s of body) {
      switch (s.kind) {
        case 'return': case 'store': case 'storeElement': s.value = inline(s.value); break
        case 'if': s.condition = inline(s.condition); visit(s.yes); visit(s.no); break
        case 'while': case 'do': s.condition = inline(s.condition); visit(s.body); break
        case 'for': visit(s.body); break
      }
    }
  }
  for (const fn of functions) {
    visit(fn.body)
    tailLoop(fn)
  }
}
