import {isManaged, type NativeProgram} from './ir'

export interface LongLayout {
  locals: Set<number>
  parameters: Set<number>
  result: boolean
}

// Reuse each scalar's existing two DWORD slots. Only direct calls within this
// image can change calling convention. Escaping storage still belongs to the
// runtime (references, address-taking, records marshalled to a DLL, etc).
export function planLongLayouts(program: NativeProgram) {
  const layouts = new Map<string, LongLayout>()
  const external = new Set([program.entry, ...program.runtimeInitializers ?? []])
  for (const fn of program.functions) {
    if (fn.callbackEntry || fn.exported) external.add(fn.name)
    const locals = new Set(fn.managedLocals.filter(s => s.type === 'long' &&
      s.length === undefined && !s.indirect && !s.addressedWide).map(s => s.slot))
    const seen = new WeakSet<object>()
    function visit(node: unknown, scalarAccess = false): void {
      if (!node || typeof node !== 'object' || ArrayBuffer.isView(node)) return
      if ('storage' in node && 'slot' in node && node.storage === 'local' && typeof node.slot === 'number') {
        if (!scalarAccess || ('addressedWide' in node && node.addressedWide)) locals.delete(node.slot)
        return
      }
      if (seen.has(node)) return
      seen.add(node)
      if (node instanceof Map) {
        for (const value of node.values()) visit(value)
        return
      }
      const kind = 'kind' in node ? node.kind : undefined
      if (kind === 'callback' && 'symbol' in node && typeof node.symbol === 'string') external.add(node.symbol)
      if (kind === 'defaultReference' && 'fallback' in node && typeof node.fallback === 'number') locals.delete(node.fallback)
      for (const [key, value] of Object.entries(node)) {
        if (kind === 'trace' && key === 'probe') continue // debug slots have their own representation tag
        visit(value, (kind === 'load' && key === 'source') || (kind === 'store' && key === 'target'))
      }
    }
    visit(fn.body)
    visit(fn.finalizers)
    layouts.set(fn.name, {locals, parameters: new Set(), result: fn.resultType === 'long'})
  }
  for (const fn of program.functions) {
    const layout = layouts.get(fn.name)!
    const internal = !external.has(fn.name)
    layout.result &&= internal
    let slot = 0
    fn.parameters.forEach((p, index) => {
      if (internal && p.type === 'long' && !p.byRef && !p.array && !p.procedure && layout.locals.has(slot)) {
        layout.parameters.add(index)
      } else layout.locals.delete(slot)
      slot += p.procedure || p.byRef || p.array || isManaged(p.type) ? 2 : 1
    })
  }
  return layouts
}
