import type { NativeElement, NativeStatement, NativeValue } from './ir'
import { localInt } from './scalarOptimization'

// Compare and swap two checked fixed-array cells. Capturing their addresses
// is legal only when assigning the temporary cannot affect either index.
export function checkedSwap(s: Extract<NativeStatement,{kind:'if'}>) {
  const [save, first, second] = s.yes
  const c = s.condition
  if (c.kind !== 'binary' || (c.operator !== '>' && c.operator !== '<') ||
      c.left.kind !== 'element' || c.right.kind !== 'element' ||
      save?.kind !== 'store' || !localInt(save.target) || save.value.kind !== 'element' ||
      first?.kind !== 'storeElement' || first.value.kind !== 'element' ||
      second?.kind !== 'storeElement' || second.value.kind !== 'load' ||
      !localInt(second.value.source) || second.value.source.slot !== save.target.slot) return
  const tmp = save.target
  function equal(a: NativeValue, b: NativeValue): boolean {
    if (a.kind === 'literal') return b.kind === 'literal' && a.value === b.value
    if (a.kind === 'load') return b.kind === 'load' && localInt(a.source) && localInt(b.source) &&
      a.source.slot === b.source.slot && a.source.slot !== tmp.slot
    return a.kind === 'binary' && b.kind === 'binary' && a.operator === b.operator &&
      ['+','-','*'].includes(a.operator) && equal(a.left,b.left) && equal(a.right,b.right)
  }
  function same(a: NativeElement, b: NativeElement) {
    return [a.array,b.array].every(x => x.storage === 'local' && !x.indirect &&
      x.type === 'int' && (x.integerBytes ?? 4) === 4 && x.length > 0) &&
      a.array.slot === b.array.slot && a.array.length === b.array.length && equal(a.index,b.index)
  }
  const left = c.left.target, right = c.right.target
  if (!same(left,save.value.target) || !same(left,first.target) ||
      !same(right,first.value.target) || !same(right,second.target)) return
  return {left,right,tmp,skip:c.operator === '>' ? 0x8e : 0x8d}
}
