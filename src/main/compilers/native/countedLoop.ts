import type { NativeSlot, NativeStatement, NativeValue } from './ir'
import { localInt } from './scalarOptimization'

type Counted = Extract<NativeStatement, {kind: 'for'}>
const load = (source: NativeSlot): NativeValue => ({kind:'load', source})
const lit = (value: number): NativeValue => ({kind:'literal', value})
const store = (target: NativeSlot, value: NativeValue): NativeStatement => ({kind:'store', target, value})

// The step is a known constant, so its private slot can hold a read-only
// element. Even on zero trips this load cannot trap or call user code.
function invariantRead(s: Counted, prefix: NativeStatement[]) {
  const st = s.body[0]
  if (s.body.length !== 1 || st.kind !== 'store' || !localInt(st.target)) return
  const v = st.value
  if (v.kind !== 'runtime' || v.scan || v.operation !== 'bitAnd' ||
      v.args.length !== 2 || v.args[1].value.kind !== 'literal') return
  const sum = v.args[0].value
  if (sum.kind !== 'binary' || sum.operator !== '+' || sum.left.kind !== 'load' ||
      !localInt(sum.left.source) || sum.right.kind !== 'element') return
  const {array,index} = sum.right.target
  if (!array.length || array.storage !== 'local' || array.indirect || array.type !== 'int' ||
      (array.integerBytes ?? 4) !== 4 || index.kind !== 'literal' ||
      !Number.isInteger(index.value) || index.value < 1 || index.value > array.length) return
  const tmp: NativeSlot = {storage:'local', type:'int', slot:s.stepSlot}
  prefix.push(store(tmp, sum.right))
  const value: NativeValue = {...sum, right:load(tmp)}
  return store(st.target, {...v, args:[{...v.args[0],value},v.args[1]]})
}

// A counting loop has a private counter and a separate observable index.
// Snapshot the limit before touching either. Incrementing at entry preserves
// continue/break and never increments INT_MAX, even on the final iteration.
export function lowerCountedLoop(s: Counted): NativeStatement[] | undefined {
  if (!s.record || !localInt(s.record) || s.start.kind !== 'literal' || s.start.value !== 1 ||
      s.step.kind !== 'literal' || s.step.value !== 1 || s.counter.storage !== 'local' ||
      s.record.slot === s.counter.slot) return
  const counter: NativeSlot = {...s.counter, type:'int'}
  const limit: NativeSlot = {storage:'local', type:'int', slot:s.limitSlot}
  const bound = s.limit.kind === 'literal' ? s.limit : load(limit)
  const result: NativeStatement[] = []
  if (bound !== s.limit) result.push(store(limit, s.limit))
  const paired = pairAlternatingUpdates(s, s.record, bound)
  if (paired) return [...result, paired]
  const condition: NativeValue = {kind:'binary', operator:'<', left:load(counter), right:bound}
  const step = store(counter, {kind:'binary', operator:'+', left:load(counter), right:lit(1)})
  result.push(store(counter, lit(0)))

  // With only isolated real arithmetic the index cannot be observed until
  // exit. Put the increment last so the shared SSE2 reduction can use XMMs.
  const realOnly = s.body.length > 0 && s.body.every(u =>
    u.kind === 'store' && u.target.type === 'real' && u.target.storage === 'local' &&
    !u.target.single && !u.target.indirect && !u.target.addressedWide &&
    u.value.kind === 'runtime' && u.value.operation === 'wideMath' &&
    u.value.args.every(({value:v}) => v.kind === 'literal' || v.kind === 'string' ||
      (v.kind === 'load' && v.source.storage === 'local' && v.source.type === 'real' &&
       !v.source.indirect && !v.source.addressedWide)))
  if (realOnly) {
    result.push({kind:'while', condition, body:[...s.body,step]})
    result.push({kind:'if',condition:{kind:'binary',operator:'>',left:bound,right:lit(0)},
      yes:[store(s.record, bound)],no:[]})
  } else {
    const hoisted = invariantRead(s, result)
    const body = hoisted ? [hoisted] : s.body
    result.push({kind:'while', condition, body:[step,store(s.record,load(counter)),...body]})
  }
  return result
}

// Consecutive indices have opposite parity even across signed wraparound.
// Combine complete pairs modulo 2^32, leaving one original branch for the
// odd tail. Reject aliasing, non-local effects and dependent offsets.
function pairAlternatingUpdates(s: Counted, index: NativeSlot, bound: NativeValue): NativeStatement | undefined {
  const branch = s.body[0]
  if (s.body.length !== 1 || branch.kind !== 'if' || branch.yes.length !== 1 || branch.no.length !== 1) return
  const c = branch.condition, yes = branch.yes[0], no = branch.no[0]
  if (yes.kind !== 'store' || no.kind !== 'store' || !localInt(yes.target) || !localInt(no.target) ||
      yes.target.slot !== no.target.slot || yes.target.slot === index.slot ||
      c.kind !== 'binary' || !['==','!='].includes(c.operator) || c.right.kind !== 'literal' || c.right.value !== 0 ||
      c.left.kind !== 'divide' || c.left.operator !== '%' || c.left.right.kind !== 'literal' || c.left.right.value !== 2) return
  const acc = yes.target
  const reads = (v: NativeValue, slot: NativeSlot) =>
    v.kind === 'load' && localInt(v.source) && v.source.slot === slot.slot
  const v = c.left.left
  if (!reads(v,index)) {
    if (v.kind !== 'binary' || !['+','-'].includes(v.operator) || !reads(v.left,index)) return
    const offset = v.right
    if (offset.kind !== 'literal' && !(offset.kind === 'load' && localInt(offset.source) &&
        !reads(offset,acc) && !reads(offset,index))) return
  }
  function delta(v: NativeValue) {
    if (v.kind !== 'binary' || !reads(v.left,acc) || v.right.kind !== 'literal') return
    if (v.operator === '+') return v.right.value
    if (v.operator === '-') return -v.right.value
  }
  const a = delta(yes.value), b = delta(no.value)
  if (a === undefined || b === undefined) return
  const half: NativeValue = {kind:'divide', operator:'/', left:bound, right:lit(2), location:s.location}
  const odd: NativeValue = {...half, operator:'%'}
  const add: NativeValue = {kind:'binary',operator:'*',left:half,right:lit((a+b)|0)}
  return {kind:'if',condition:{kind:'binary',operator:'>',left:bound,right:lit(0)},no:[],yes:[
    store(index,bound),
    store(acc,{kind:'binary',operator:'+',left:load(acc),right:add}),
    {kind:'if',condition:{kind:'binary',operator:'!=',left:odd,right:lit(0)},yes:[branch],no:[]},
  ]}
}
