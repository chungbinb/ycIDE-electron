import type { NativeFunction, NativeSlot, NativeStatement, NativeValue, RuntimeCall } from './ir'

// A borrowed payload is safe only when all arguments are leaves: a later
// argument must not be able to replace a previously evaluated local.
export function borrowText(call: RuntimeCall) {
  return !call.scan && ['concat', 'equal', 'length', 'find', 'mid', 'right', 'byteLength'].includes(call.operation) &&
    call.args.every(({ type, value }) => (type === 'int' || type === 'text' || type === 'bytes') &&
      (value.kind === 'literal' || value.kind === 'string' ||
       (value.kind === 'load' && direct(value.source))))
}

function direct(s: NativeSlot) {
  return s.storage === 'local' && !s.indirect && s.length === undefined
}

// Only a plain local assignment can transfer ownership of the old buffer.
// Evaluate the requested size before reading that slot (it may call user code).
export function matchRefill({ target, value }: Extract<NativeStatement, { kind: 'store' }>) {
  if (!direct(target) || value.kind !== 'runtime' || value.scan || value.args.length !== 1 ||
      value.args[0].type !== 'int' || value.resultType !== target.type) return
  if ((value.operation === 'blank' && target.type === 'bytes') ||
      (value.operation === 'spaces' && target.type === 'text')) {
    return { size: value.args[0].value, byte: value.operation === 'spaces' ? 32 : 0 }
  }
}

const literal = (value: number): NativeValue => ({ kind: 'literal', value })
const load = (source: NativeSlot): NativeValue => ({ kind: 'load', source })
const store = (target: NativeSlot, value: NativeValue): NativeStatement => ({ kind: 'store', target, value })
const join = (a: NativeSlot, b: NativeSlot): NativeValue => ({
  kind: 'runtime', operation: 'concat', resultType: 'text',
  args: [{ type: 'text', value: load(a) }, { type: 'text', value: load(b) }],
})

// Only direct scalar stores and pure integer expressions can surround the
// reads. In particular, a reference, an opaque call or a write through a
// byte alias can change the text even if its variable is never assigned.
function cacheLoopLengths(fn: NativeFunction, loop: Extract<NativeStatement, { kind: 'for' }>) {
  if (loop.start.kind !== 'literal' || !direct(loop.counter) || (loop.record && !direct(loop.record))) return
  const lengths = new Map<number, NativeSlot>()
  const first: NativeStatement[] = [], next: NativeStatement[] = []
  function rewrite(v: NativeValue): NativeValue | undefined {
    switch (v.kind) {
      case 'literal': return v
      case 'load': return direct(v.source) && v.source.type === 'int' ? v : undefined
      case 'binary': {
        if (v.operator === '&&' || v.operator === '||') return
        const left = rewrite(v.left), right = rewrite(v.right)
        if (left && right) return { ...v, left, right }
        return
      }
      case 'unary': {
        const operand = rewrite(v.operand)
        if (operand) return { ...v, operand }
        return
      }
      case 'runtime': {
        if (v.operation !== 'length' || v.scan || v.args.length !== 1) return
        const arg = v.args[0]
        if (arg.type !== 'text' || arg.value.kind !== 'load' || !direct(arg.value.source)) return
        const slot = arg.value.source.slot
        let result = lengths.get(slot)
        if (!result) {
          result = { type: 'int', storage: 'local', slot: fn.localCount + lengths.size }
          lengths.set(slot, result)
          first.push(store(result, v))
        }
        return load(result)
      }
    }
  }
  for (const s of loop.body) {
    if (s.kind !== 'store' || !direct(s.target) || s.target.type !== 'int') return
    const value = rewrite(s.value)
    if (!value) return
    next.push(store(s.target, value))
  }
  if (!lengths.size) return

  // Compute on the first iteration, after evaluating all loop bounds. This
  // also handles an empty loop and re-entry with new input in an outer loop.
  fn.localCount += lengths.size
  loop.body = [{
    kind: 'if', condition: { kind: 'binary', operator: '==', left: load(loop.counter), right: loop.start },
    yes: first, no: [],
  }, ...next]
}

// Repeated append of a stable piece: build powers of two and append the
// selected blocks. Every concatenation still uses the checked runtime allocator.
// Prefixes shared with other variables are never mutated.
export function optimizeTextLoops(fn: NativeFunction) {
  let block: NativeSlot | undefined
  let count: NativeSlot
  function rewrite(s: NativeStatement): NativeStatement {
    if (s.kind === 'if') {
      s.yes = s.yes.map(rewrite)
      s.no = s.no.map(rewrite)
    }
    if (s.kind === 'while' || s.kind === 'do' || s.kind === 'for') s.body = s.body.map(rewrite)
    if (s.kind === 'for') cacheLoopLengths(fn, s)
    if (s.kind !== 'while' || s.body.length !== 2) return s
    const [update, step] = s.body
    const c = s.condition
    if (update.kind !== 'store' || step.kind !== 'store' || c.kind !== 'binary' || c.operator !== '<') return s
    const dest = update.target, i = step.target, v = update.value, inc = step.value
    if (dest.type !== 'text' || !direct(dest) || !direct(i) || i.type !== 'int' || (i.integerBytes ?? 4) !== 4 ||
        v.kind !== 'runtime' || v.operation !== 'concat' || v.resultType !== 'text' ||
        !borrowText(v) || c.left.kind !== 'load' || !direct(c.left.source) || c.left.source.slot !== i.slot ||
        inc.kind !== 'binary' || inc.operator !== '+' || inc.left.kind !== 'load' || !direct(inc.left.source) ||
        inc.left.source.slot !== i.slot || inc.right.kind !== 'literal' || inc.right.value !== 1) return s
    const limit = c.right
    if (limit.kind !== 'literal' && !(limit.kind === 'load' && direct(limit.source) &&
        limit.source.type === 'int' && limit.source.slot !== i.slot)) return s
    const [prefix, piece] = v.args.map(a => a.value)
    if (prefix.kind !== 'load' || prefix.source.slot !== dest.slot ||
        !(piece.kind === 'string' || (piece.kind === 'load' && piece.source.slot !== dest.slot))) return s
    if (!block) {
      count = { type: 'int', storage: 'local', slot: fn.localCount }
      block = { type: 'text', storage: 'local', slot: fn.localCount + 1 }
      fn.localCount += 3
      fn.managedLocals.push(block)
    }
    const positive: NativeValue = { kind: 'binary', operator: '>', left: load(count), right: literal(0) }
    // A signed difference can wrap for a negative start. Keep the original
    // loop in that rare case. Both paths preserve the final counter.
    return { kind: 'if', condition: c, no: [], yes: [
      store(count, { kind: 'binary', operator: '-', left: limit, right: load(i) }),
      { kind: 'if', condition: positive, no: [s], yes: [
        store(block, piece),
        { kind: 'while', condition: positive, body: [
          { kind: 'if', condition: { kind: 'divide', operator: '%', left: load(count), right: literal(2), location: fn.location },
            yes: [store(dest, join(dest, block))], no: [] },
          store(count, { kind: 'divide', operator: '/', left: load(count), right: literal(2), location: fn.location }),
          { kind: 'if', condition: positive, yes: [store(block, join(block, block))], no: [] },
        ] },
        store(block, { kind: 'string', value: '' }),
        store(i, limit),
      ] },
    ] }
  }
  fn.body = fn.body.map(rewrite)
  if (block) fn.body.unshift(store(block, literal(0)))
}
