interface Binding {
  file: string
  line: number
  type: string
  array: boolean
  whole?: boolean
  linked: Set<Binding>
}
interface Scope {
  params: (Binding | undefined)[]
  locals: Map<string, Binding | undefined>
  assembly: Map<string, Binding | undefined>
  body: string[]
}

// Follow direct variable arguments through array and reference parameters.
// Unrelated variables of the same name in other procedures are never promoted.
export function addressBindings(sources: Map<string, string>, records: ReadonlySet<string>, managed = new Set<string>(), fields?: Map<string, { name: string; type: string; array?:boolean; count?:number; ref?:boolean }[]>) {
  const globals = new Map<string, Binding>()
  const scopes: Scope[] = []
  const procedures = new Map<string, Scope | null>()
  const selected = new Set<Binding>()
  const result = new Map<string, Map<number, { linked: boolean; whole: boolean }>>()
  const root = /^[\p{L}_][\p{L}\d_]*$/u
  for (const [file, source] of sources) {
    if (!/\.(eyc|ecc|egv)$/i.test(file)) continue
    const assembly = new Map<string, Binding | undefined>()
    let scope: Scope | undefined
    source.split('\n').forEach((line, i) => {
      const declaration = /^\s*\.(子程序|全局变量|程序集变量|局部变量|参数)\s+([^,，\s']+)(.*)$/.exec(line)
      if (!declaration) {
        if (scope) scope.body.push(line.replace(/“[^”]*”|"[^"]*"|'.*$/g, '#'))
        return
      }
      const [, kind, name, rest] = declaration
      if (kind === '子程序') {
        scope = { params: [], locals: new Map(), assembly, body: [] }
        scopes.push(scope)
        procedures.set(name, procedures.has(name) ? null : scope)
        return
      }
      const [, type = '整数型', flags = '', dim = ''] = rest
        .split("'")[0]
        .split(/[,，]/)
        .map((s) => s.trim())
      const param = kind === '参数'
      const array = param ? flags.includes('数组') : !!dim
      const supported = array || records.has(type)
      const binding: Binding | undefined =
        supported && (!param || array || managed.has(type) || /传址|参考/.test(flags))
          ? { file, line: i, type, array, linked: new Set() }
          : undefined
      if (kind === '全局变量') {
        if (binding) globals.set(name, binding)
      } else if (kind === '程序集变量') assembly.set(name, binding)
      else if (scope) {
        scope.locals.set(name, binding)
        if (param) scope.params.push(binding)
      }
    })
  }
  for (const scope of scopes) {
    const lookup = (name: string) =>
      scope.locals.has(name)
        ? scope.locals.get(name)
        : scope.assembly.has(name)
          ? scope.assembly.get(name)
          : globals.get(name)
    for (const line of scope.body) {
      const row = /^\s*([\p{L}_][\p{L}\d_]*)(?:\s*\[[^\]]+\])*\s*[=＝]\s*([\p{L}_][\p{L}\d_]*)(?:\s*\[[^\]]+\])*\s*$/u.exec(line)
      const add = /^\s*(?:加入成员|插入成员)\s*[(（]\s*([\p{L}\d_]+)\s*[,，](.*)[)）]/u.exec(line)
      if (row || add) {
        const a = lookup((row ?? add)![1])
        const names = row ? [row[2]] : add![2].split(/[,，]/).map(s => s.trim())
        if (a && records.has(a.type)) for (const name of names) {
          const b = lookup(name)
          if (b && a.type === b.type && (a.array || b.array)) { a.linked.add(b); b.linked.add(a) }
        }
      }
      const copy = /^\s*复制数组\s*[(（]\s*([\p{L}\d_]+)\s*[,，]\s*([\p{L}\d_]+)\s*[)）]/u.exec(line)
      if (copy) {
        const a=lookup(copy[1]), b=lookup(copy[2])
        if (a?.array && b?.array && a.type===b.type) { a.linked.add(b); b.linked.add(a) }
      }
      const assignment = /^\s*([\p{L}_][\p{L}\d_.]*)\s*[=＝]\s*([\p{L}_][\p{L}\d_.]*)\s*$/u.exec(line.replace(/#$/, ''))
      if (assignment) {
        const [left,...lhs] = assignment[1].split('.'), [right,...rhs] = assignment[2].split('.')
        const a = lookup(left), b = lookup(right)
        const leaf = (v: Binding, path: string[]) => path.reduce((type, name) =>
          fields?.get(type)?.find(field => field.name === name)?.type ?? '', v.type)
        if (a?.array && b?.array && a.type===b.type) { a.linked.add(b); b.linked.add(a) }
        if (a && b && !a.array && !b.array && managed.has(a.type) && managed.has(b.type) &&
            records.has(leaf(a,lhs)) && leaf(a,lhs) === leaf(b,rhs)) {
          a.linked.add(b)
          b.linked.add(a)
        }
      }
      for (const hit of line.matchAll(/(?<![\p{L}\d_.])取变量(?:数据)?地址\s*[(（]\s*([\p{L}_][\p{L}\d_]*)/gu)) {
        const v = lookup(hit[1])
        if (v) {
          if (/^\s*[)）]/.test(line.slice(hit.index! + hit[0].length))) v.whole = true
          selected.add(v)
        }
      }
      for (const hit of line.matchAll(/(?<![\p{L}\d_.])([\p{L}_][\p{L}\d_]*)\s*[(（]/gu)) {
        const callee = procedures.get(hit[1])
        if (!callee?.params.some(Boolean)) continue
        let start = hit.index! + hit[0].length,
          depth = 0,
          pos = 0
        for (let i = start; i < line.length; i++) {
          const ch = line[i]
          if (!depth && ',，)）'.includes(ch)) {
            const arg = line.slice(start, i).trim()
            const formal = callee.params[pos++]
            const [base,...members] = arg.split(/\s*\.\s*/)
            const actual = root.test(base) && lookup(base)
            if (formal && actual && members.length && !actual.array) {
              let type = actual.type
              for (const [index,member] of members.entries()) {
                const field = fields?.get(type)?.find(f=>f.name===member)
                if (!field || ((field.array || field.ref) && index < members.length-1)) break
                type = field.type
                if (index===members.length-1 && type===formal.type && (formal.array ? field.array && field.count===0 : field.ref && records.has(type))) {
                  actual.linked.add(formal)
                  formal.linked.add(actual)
                }
              }
              continue
            }
            if (members.length) continue
            if (formal && actual && actual.type === formal.type && actual.array === formal.array) {
              actual.linked.add(formal)
              formal.linked.add(actual)
            }
            if (ch === ')' || ch === '）') break
            start = i + 1
          } else if ('(（[{'.includes(ch)) depth++
          else if (')）]}'.includes(ch)) depth--
        }
      }
    }
  }
  for (const item of selected) {
    for (const related of item.linked) selected.add(related)
    if (!result.has(item.file)) result.set(item.file, new Map())
    result.get(item.file)!.set(item.line, { linked: item.linked.size > 0, whole: !!item.whole })
  }
  return result
}
