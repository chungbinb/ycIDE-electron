import type { NativeFunction, NativeStatement as Stmt, NativeValue as Value } from './ir'
import { localInt, simplifyScalarBlocks } from './scalarOptimization'

// One statement per basic block. Non-scalar operations terminate the region:
// neither aliases nor values returned by calls participate in propagation.
type Node = {
  stmt?: Stmt
  def?: number
  reads: Set<number>
  succ: Node[]
  pred: Node[]
  live: Set<number>
  weight: number
  versions: Map<number, Version>
}
type Version = { inputs?: Version[]; value?: number; unknown?: boolean }
type Jump = { next: Node; exit: Node }

function walk(v: Value, read: (slot: number) => void): boolean {
  if (v.kind === 'literal') return Number.isInteger(v.value)
  if (v.kind === 'load' && localInt(v.source)) { read(v.source.slot); return true }
  if (v.kind === 'binary' || v.kind === 'divide') return walk(v.left, read) && walk(v.right, read)
  if (v.kind === 'unary') return walk(v.operand, read)
  if (v.kind==='runtime' && !v.scan && v.operation==='bitAnd' && v.args.length===2 &&
      v.args.every(a=>a.type==='int') && v.args[1].value.kind==='literal')return walk(v.args[0].value,read)
  return false
}

function expression(s: Stmt) {
  if (s.kind === 'if' || s.kind === 'while' || s.kind === 'do') return s.condition
  if (s.kind === 'return' || s.kind === 'store') return s.value
}

function graph(body: Stmt[], liveOut: Iterable<number>) {
  const nodes: Node[] = []
  let valid = true
  function node(weight: number, stmt?: Stmt): Node {
    const n: Node = { stmt, reads: new Set(), live: new Set(), pred: [], succ: [], versions: new Map(), weight }
    nodes.push(n)
    if (stmt) {
      const v = expression(stmt)
      if (v && !walk(v, x => n.reads.add(x))) valid = false
      if (stmt.kind === 'store') {
        if (!localInt(stmt.target)) valid = false
        n.def = stmt.target.slot
      }
    }
    return n
  }
  function sequence(list: Stmt[], after: Node, weight: number, jump?: Jump) {
    let next = after
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i], n = node(weight, s)
      if (s.kind === 'if') n.succ = [sequence(s.yes, next, weight, jump), sequence(s.no, next, weight, jump)]
      else if (s.kind === 'while' || s.kind === 'do') {
        const start = sequence(s.body, n, Math.min(1000, weight * 10), { next: n, exit: next })
        n.succ = [start, next]
        if (s.kind === 'do') { next = start; continue }
      } else if (s.kind === 'store') n.succ = [next]
      else if (s.kind === 'return') n.succ = []
      else if (jump && (s.kind === 'break' || s.kind === 'continue')) n.succ = [s.kind === 'break' ? jump.exit : jump.next]
      else valid = false
      next = n
    }
    return next
  }
  const exit = node(1), entry = node(1)
  exit.reads = new Set(liveOut)
  entry.succ = [sequence(body, exit, 1)]
  if (!valid || nodes.length > 768) return
  const seen = new Set([entry])
  for (const n of seen) for (const to of n.succ) {
    to.pred.push(n)
    seen.add(to)
  }
  return { nodes: [...seen], entry }
}

// Construct pruned SSA lazily. Install a phi before walking predecessors
// so a loop back edge can refer to its own header. Undef stays unknown.
function propagate(cfg: NonNullable<ReturnType<typeof graph>>) {
  const phis: Version[] = []
  const defs = new Map<Node, Version>()
  for (const n of cfg.nodes) if (n.stmt?.kind === 'store') {
    const v = n.stmt.value
    defs.set(n, v.kind === 'literal' ? { value: v.value | 0 } : { unknown: true })
  }
  function incoming(n: Node, slot: number): Version {
    const prev = n.versions.get(slot)
    if (prev) return prev
    const phi: Version = {}
    n.versions.set(slot, phi)
    if (!n.pred.length) phi.unknown = true
    else {
      phi.inputs = n.pred.map(p => p.def === slot ? defs.get(p)! : incoming(p, slot))
      phis.push(phi)
    }
    return phi
  }
  for (const n of cfg.nodes) for (const x of n.reads) incoming(n, x)
  // Copies depend on the reaching version, even across a join.
  for (const [n, def] of defs) if (n.stmt?.kind === 'store' && n.stmt.value.kind === 'load') {
    def.unknown = false
    def.inputs = [incoming(n, n.stmt.value.source.slot)]
    phis.push(def)
  }
  const users = new Map<Version, Version[]>()
  for (const p of phis) for (const arg of p.inputs!) {
    const list = users.get(arg) ?? []
    list.push(p)
    users.set(arg, list)
  }
  const pending = new Set(phis)
  while (pending.size) {
    const p = pending.values().next().value!
    pending.delete(p)
    if (p.unknown) continue
    const before = p.value
    for (const arg of p.inputs!) {
      if (arg.unknown || (arg.value !== undefined && p.value !== undefined && p.value !== arg.value)) {
        p.unknown = true
        break
      }
      p.value ??= arg.value
    }
    if (p.unknown || before !== p.value) for (const use of users.get(p) ?? []) pending.add(use)
  }
  let changed = false
  for (const n of cfg.nodes) {
    function rewrite(v: Value): Value {
      if (v.kind === 'load') {
        const d = n.versions.get(v.source.slot)!
        if (!d.unknown && d.value !== undefined) { changed = true; return { kind: 'literal', value: d.value } }
      } else if (v.kind === 'binary' || v.kind === 'divide') return { ...v, left: rewrite(v.left), right: rewrite(v.right) }
      else if (v.kind === 'unary') return { ...v, operand: rewrite(v.operand) }
      return v
    }
    const s = n.stmt
    if (s?.kind === 'store' || s?.kind === 'return') s.value = rewrite(s.value)
    else if (s?.kind === 'if' || s?.kind === 'while' || s?.kind === 'do') s.condition = rewrite(s.condition)
  }
  return changed
}

export function optimizeSSA(fn: NativeFunction) {
  if (fn.localCount > 128) return
  let changed = false
  function visit(body: Stmt[]) {
    let region: Stmt[] = []
    function flush() {
      if (region.some(s => s.kind === 'if' || s.kind === 'while' || s.kind === 'do')) {
        const cfg = graph(region, [])
        if (cfg) changed = propagate(cfg) || changed
        else for (const s of region) {
          if (s.kind === 'if') { visit(s.yes); visit(s.no) }
          if (s.kind === 'while' || s.kind === 'do') visit(s.body)
        }
      }
      region = []
    }
    for (const s of body) {
      const v = expression(s)
      if (v && walk(v, () => {}) && (s.kind !== 'store' || localInt(s.target))) region.push(s)
      else {
        flush()
        if (s.kind === 'for') visit(s.body)
        if (s.kind === 'if') { visit(s.yes); visit(s.no) }
        if (s.kind === 'while' || s.kind === 'do') visit(s.body)
      }
    }
    flush()
  }
  visit(fn.body)
  if (changed) simplifyScalarBlocks(fn)
}

// Coalesce all phi operands of a source slot into one location. Compute
// interference over the entire CFG including back edges and early exits.
export function allocate(body: Stmt[], slots: number[], pool: number[], whole: boolean) {
  if (slots.length > 128) return
  const cfg = graph(body, whole ? [] : slots)
  if (!cfg) return
  const pending = new Set(cfg.nodes.slice().reverse())
  while (pending.size) {
    const n = pending.values().next().value!
    pending.delete(n)
    const size = n.live.size
    for (const x of n.reads) n.live.add(x)
    for (const to of n.succ) for (const x of to.live) if (x !== n.def) n.live.add(x)
    if (size !== n.live.size) for (const p of n.pred) pending.add(p)
  }
  const edges = new Map(slots.map(x => [x, new Set<number>()]))
  const cost = new Map(slots.map(x => [x, 0]))
  function conflict(x: number, y: number) {
    if (x === y) return
    edges.get(x)!.add(y)
    edges.get(y)!.add(x)
  }
  for (const x of cfg.entry.live) for (const y of cfg.entry.live) conflict(x, y)
  for (const n of cfg.nodes) {
    for (const x of n.reads) cost.set(x, cost.get(x)! + n.weight)
    if (n.def !== undefined) {
      cost.set(n.def, cost.get(n.def)! + n.weight)
      for (const to of n.succ) for (const x of to.live) conflict(x, n.def)
    }
  }
  const registers = new Map<number, number>()
  for (const x of slots.slice().sort((a,b) => cost.get(b)! - cost.get(a)!)) {
    const taken = new Set([...edges.get(x)!].map(y => registers.get(y)))
    const reg = pool.find(r => !taken.has(r))
    if (reg !== undefined) registers.set(x, reg)
  }
  return { registers, incoming: cfg.entry.live }
}
