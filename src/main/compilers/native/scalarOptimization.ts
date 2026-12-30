import type { NativeFunction, NativeSlot, NativeStatement, NativeValue } from './ir'

export function localInt(s: NativeSlot) {
  return s.storage === 'local' && s.type === 'int' && !s.indirect && s.length === undefined &&
    (s.integerBytes ?? 4) === 4 && !s.windowProc
}

// Only non-trapping arithmetic belongs to a value-numbering region. In
// particular, a divisor may become constant only after propagation.
function scalar(v: NativeValue): boolean {
  switch (v.kind) {
    case 'literal': return Number.isInteger(v.value)
    case 'load': return localInt(v.source)
    case 'unary': return scalar(v.operand)
    case 'binary': case 'divide': return scalar(v.left) && scalar(v.right)
    default: return false
  }
}

type Expr = Extract<NativeValue, { kind: 'binary' | 'divide' }>
function calculate(op: Expr['operator'], a: number, b: number) {
  switch (op) {
    case '+': return a + b
    case '-': return a - b
    case '*': return Math.imul(a, b)
    case '/': return a / b
    case '%': return a % b
    case '<': return +(a < b)
    case '>': return +(a > b)
    case '<=': return +(a <= b)
    case '>=': return +(a >= b)
    case '==': return +(a === b)
    case '!=': return +(a !== b)
    case '&&': return +(!!a && !!b)
    case '||': return +(!!a || !!b)
  }
}

interface Fact { id: number; value: NativeValue }
function region() {
  const ids = new Map<string, number>()
  const locals = new Map<number, Fact>()
  const holders = new Map<number, NativeSlot>()
  function fact(key: string, value: NativeValue): Fact {
    const id = ids.get(key) ?? ids.size
    ids.set(key, id)
    const source = holders.get(id)
    return { id, value: source && value.kind !== 'literal' ? { kind: 'load', source } : value }
  }
  function constant(value: number) {
    return fact('#' + (value | 0), { kind: 'literal', value: value | 0 })
  }
  function fold(v: NativeValue): Fact | undefined {
    if (v.kind === 'literal') return constant(v.value)
    if (v.kind === 'load') {
      const prev = locals.get(v.source.slot)
      if (!prev) return fact('$' + v.source.slot, v)
      const source = holders.get(prev.id) ?? v.source
      return { id: prev.id, value: prev.value.kind === 'literal' ? prev.value : { kind: 'load', source } }
    }
    if (v.kind === 'unary') {
      const operand = fold(v.operand)
      if (!operand) return
      if (operand.value.kind === 'literal') return constant(v.operator === '-' ? -operand.value.value : +!operand.value.value)
      return fact('u' + v.operator + operand.id, { ...v, operand: operand.value })
    }
    if (v.kind !== 'binary' && v.kind !== 'divide') return
    const l = fold(v.left), r = fold(v.right)
    if (!l || !r) return
    const a = l.value, b = r.value, op = v.operator
    // Signed IDIV can also trap on INT_MIN / -1.
    if ((op === '/' || op === '%') && (b.kind !== 'literal' || !b.value || b.value === -1)) return
    if (a.kind === 'literal' && b.kind === 'literal') return constant(calculate(op, a.value, b.value))
    if (b.kind === 'literal') {
      if ((op === '+' || op === '-') && b.value === 0) return l
      if ((op === '*' || op === '/') && b.value === 1) return l
      if ((op === '*' && !b.value) || (op === '%' && Math.abs(b.value) === 1)) return constant(0)
    }
    if (l.id === r.id && op === '-') return constant(0)
    const swap = l.id > r.id && ['+', '*', '==', '!='].includes(op)
    return fact(swap ? r.id + op + l.id : l.id + op + r.id, { ...v, left: a, right: b })
  }
  function assign(s: NativeSlot, result: Fact) {
    const prev = locals.get(s.slot)
    if (prev && holders.get(prev.id)?.slot === s.slot) holders.delete(prev.id)
    locals.set(s.slot, result)
    if (!holders.has(result.id)) holders.set(result.id, s)
  }
  return { fold, assign }
}

function reads(v: NativeValue, use: (s: NativeSlot) => void) {
  if (v.kind === 'load') use(v.source)
  else if (v.kind === 'unary') reads(v.operand, use)
  else if (v.kind === 'binary' || v.kind === 'divide') { reads(v.left, use); reads(v.right, use) }
}

// All slots are live at a region boundary. Within it a later assignment
// kills an earlier store only if the intervening instructions do not read it.
function block(body: NativeStatement[]): NativeStatement[] {
  const out: NativeStatement[] = []
  let facts = region()
  const pending = new Map<number, number>()
  const dead = new Set<number>()
  const use = (s: NativeSlot) => pending.delete(s.slot)
  function barrier() { facts = region(); pending.clear() }
  for (const stmt of body) {
    if (stmt.kind === 'store' && localInt(stmt.target) && scalar(stmt.value)) {
      const result = facts.fold(stmt.value)
      if (result) {
        const index = stmt.target.slot
        if (result.value.kind === 'load' && result.value.source.slot === index) continue
        reads(result.value, use)
        const prev = pending.get(index)
        if (prev !== undefined) dead.add(prev)
        pending.set(index, out.length)
        out.push({ ...stmt, value: result.value })
        facts.assign(stmt.target, result)
        continue
      }
    }
    if (stmt.kind === 'if') {
      const cond = scalar(stmt.condition) ? facts.fold(stmt.condition)?.value : undefined
      if (cond?.kind === 'literal') {
        const chosen = block(cond.value ? stmt.yes : stmt.no)
        out.push(...chosen)
        if (terminates(chosen[chosen.length - 1])) break
        if (chosen.length) barrier()
        continue
      }
      const yes = block(stmt.yes), no = block(stmt.no)
      out.push({ ...stmt, condition: cond ?? stmt.condition, yes, no })
    } else if (stmt.kind === 'while' || stmt.kind === 'do' || stmt.kind === 'for') {
      if (stmt.kind === 'while' && stmt.condition.kind === 'literal' && !stmt.condition.value) continue
      out.push({ ...stmt, body: block(stmt.body) })
    } else if (stmt.kind === 'return' && scalar(stmt.value)) {
      out.push({ ...stmt, value: facts.fold(stmt.value)?.value ?? stmt.value })
    } else out.push(stmt)
    if (terminates(stmt)) break
    barrier()
  }
  return dead.size ? out.filter((_, i) => !dead.has(i)) : out
}

function terminates(s: NativeStatement | undefined) {
  return s?.kind === 'break' || s?.kind === 'continue' || s?.kind === 'return' || s?.kind === 'runtimeError'
}


// A fresh private slot keeps zero-trip loops observable as before. Hoist
// only expressions with no traps, calls or memory aliases. In particular,
// leave reads of a loop-carried variable inside its iteration.
function hoist(fn: NativeFunction, body: NativeStatement[]): NativeStatement[] {
  const out: NativeStatement[] = []
  for (const s of body) {
    if (s.kind === 'if') {
      s.yes = hoist(fn, s.yes)
      s.no = hoist(fn, s.no)
    }
    if (s.kind === 'for' || s.kind === 'while' || s.kind === 'do') s.body = hoist(fn, s.body)
    if ((s.kind === 'while' || s.kind === 'do') && scalar(s.condition) &&
        s.body.every(x => x.kind === 'store' && localInt(x.target) && scalar(x.value))) {
      const written = new Set<number>()
      for (const x of s.body) if (x.kind === 'store') written.add(x.target.slot)
      const available = new Map<number, NativeSlot>()
      const values = region()
      function move(v: NativeValue): NativeValue {
        if (v.kind !== 'binary' && v.kind !== 'divide') return v
        let invariant = true
        reads(v, x => { if (written.has(x.slot)) invariant = false })
        if (invariant) {
          const value = values.fold(v)
          if (value && value.value.kind !== 'literal' && value.value.kind !== 'load') {
            let source = available.get(value.id)
            if (!source && available.size < 8) {
              source = { type: 'int', storage: 'local', slot: fn.localCount++ }
              available.set(value.id, source)
              out.push({ kind: 'store', target: source, value: value.value })
            }
            if (source) return { kind: 'load', source }
          }
        }
        // Do not speculate an operation on a short-circuited path.
        if (v.operator === '&&' || v.operator === '||') return v
        return { ...v, left: move(v.left), right: move(v.right) }
      }
      for (const x of s.body) if (x.kind === 'store') x.value = move(x.value)
    }
    out.push(s)
  }
  return out
}

export function simplifyScalarBlocks(fn: NativeFunction) {
  fn.body = block(fn.body)
}

export function optimizeScalarIR(fn: NativeFunction) {
  fn.body = hoist(fn, block(fn.body))
}
