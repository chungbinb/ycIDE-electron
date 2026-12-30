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

const literal = (value: number): NativeValue => ({ kind: 'literal', value })
const load = (source: NativeSlot): NativeValue => ({ kind: 'load', source })
const store = (target: NativeSlot, value: NativeValue): NativeStatement => ({ kind: 'store', target, value })
const join = (a: NativeSlot, b: NativeSlot): NativeValue => ({
  kind: 'runtime', operation: 'concat', resultType: 'text',
  args: [{ type: 'text', value: load(a) }, { type: 'text', value: load(b) }],
})

// Repeated append of a stable piece: build powers of two and append the
// selected blocks. Every concatenation still uses the checked runtime allocator.
// Prefixes shared with other variables are never mutated.
export function optimizeTextLoops(fn: NativeFunction) {
  let block: NativeSlot | undefined
  const count: NativeSlot = { type: 'int', storage: 'local', slot: fn.localCount }
  function rewrite(s: NativeStatement): NativeStatement {
    if (s.kind === 'if') {
      s.yes = s.yes.map(rewrite)
      s.no = s.no.map(rewrite)
    }
    if (s.kind === 'while' || s.kind === 'do' || s.kind === 'for') s.body = s.body.map(rewrite)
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
