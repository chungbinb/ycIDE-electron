export interface Occurrence { line: number; start: number; end: number; name: string }
export interface SourceDocument { filePath: string; text: string }
export interface ProjectHit { filePath: string; line: number; text: string }
interface Declaration extends Occurrence { kind: string; scope: number }
const declarationLine = /^\s*\.(?:版本|程序集|子程序|程序集变量|全局变量|局部变量|参数|常量|数据类型|DLL命令|成员|支持库)(?:\s|$)/
const localKinds = new Set(['参数', '局部变量'])
const identifier = /^[\p{L}_][\p{L}\p{N}_]*$/u

// Editor line indices are zero-based and include declaration rows.
export function codeNames(text: string, line: number, includeQualified = false): Occurrence[] {
  const result: Occurrence[] = []
  const tokens = /"[^"]*(?:"|$)|“[^”]*(?:”|$)|'.*|([\p{L}_][\p{L}\p{N}_]*)/gu
  for (const token of text.matchAll(tokens)) {
    const name = token[1]
    if (!name || !includeQualified && /[.。．#]\s*$/.test(text.slice(0, token.index))) continue
    result.push({ name, line, start: token.index, end: token.index + name.length })
  }
  return result
}

export function indexDocument(lines: string[]) {
  const declarations: Declaration[] = []
  const scopes: number[] = []
  const assemblies: number[] = []
  const byName = new Map<string, Declaration[]>()
  let scope = -1, assembly = -1
  lines.forEach((text, line) => {
    const m = /^\s*\.(程序集|子程序|程序集变量|全局变量|局部变量|参数|常量|数据类型|DLL命令)\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(text)
    if (m?.[1] === '程序集') assembly = scope = line
    if (m?.[1] === '子程序' || m?.[1] === 'DLL命令') scope = line
    scopes.push(scope)
    assemblies.push(assembly)
    if (!m) return
    const [, kind, name] = m
    const end = m[0].length
    const item = { kind, name, scope, line, start: end - name.length, end }
    declarations.push(item)
    const list = byName.get(name) ?? []
    list.push(item)
    byName.set(name, list)
  })
  function resolve(name: string, line: number) {
    const options = byName.get(name) ?? []
    const locals = options.filter(d => localKinds.has(d.kind) && d.scope === scopes[line])
    if (locals.length) return locals
    const fields = options.filter(d => d.kind === '程序集变量' && assemblies[d.line] === assemblies[line])
    return fields.length ? fields : options.filter(d => !localKinds.has(d.kind) && d.kind !== '程序集变量')
  }
  function references(d: Declaration) {
    const result: Occurrence[] = []
    lines.forEach((text, line) => {
      if (!text.includes(d.name) || declarationLine.test(text)) return
      const matches = resolve(d.name, line)
      if (matches.length !== 1 || matches[0] !== d) return
      for (const hit of codeNames(text, line)) if (hit.name === d.name) result.push(hit)
    })
    return result
  }
  function renameVariable(d: Declaration, name: string) {
    const field = d.kind === '程序集变量'
    if ((!field && !localKinds.has(d.kind)) || !declarations.includes(d) || resolve(d.name,d.line).length !== 1)
      throw Error('仅支持唯一的局部变量、参数或程序集变量')
    if (!identifier.test(name) || name === d.name || ['真','假','空'].includes(name))
      throw Error('请输入不同的有效名称')
    const inScope = (i: number) => field ? assemblies[i] === assemblies[d.line] : scopes[i] === d.scope
    if (resolve(name,d.line).length || declarations.some(item => item.name === name && inScope(item.line)))
      throw Error('新名称与已有符号冲突，可能被同名声明遮蔽')
    const hits: Occurrence[] = [d]
    lines.forEach((text,i) => {
      if (!inScope(i) || declarationLine.test(text)) return
      for (const hit of codeNames(text,i)) {
        if (hit.name === name) throw Error('新名称与已有符号冲突')
        if (hit.name !== d.name) continue
        const targets = resolve(d.name,i)
        if (targets.length !== 1) throw Error('第 ' + (i+1) + ' 行存在歧义，无法安全改名')
        if (targets[0] === d) hits.push(hit)
      }
    })
    const next = [...lines]
    for (const h of hits.reverse()) next[h.line] = next[h.line].slice(0,h.start) + name + next[h.line].slice(h.end)
    return next
  }
  return { declarations, resolve, references, renameVariable, renameLocal: renameVariable }
}

// Reuse the project service's buffer snapshots. Cache only queried documents,
// so a stale snapshot and its derived declarations can be collected together.
const cache = new WeakMap<SourceDocument, ReturnType<typeof indexDocument>>()
export function projectCalls(sources: SourceDocument[], name: string): ProjectHit[] {
  const hits: ProjectHit[] = []
  for (const source of sources) {
    if (!source.text.includes(name)) continue
    const lines = source.text.split('\n')
    let index = cache.get(source)
    if (!index) {
      index = indexDocument(lines)
      cache.set(source, index)
    }
    for (const [line, text] of lines.entries()) {
      if (!text.includes(name) || declarationLine.test(text)) continue
      if (index.resolve(name, line).some(d => d.kind !== '子程序')) continue
      const call = codeNames(text,line).some(t => t.name === name && /^\s*[(（]/.test(text.slice(t.end)))
      if (call) hits.push({ filePath:source.filePath, line:line+1, text })
    }
  }
  return hits
}

// 与 F12 使用相同的作用域规则。对外位置从 1 开始，不返回源码或系统绝对路径。
export function querySymbol(text: string, name: string, line?: number, display?: Map<number,number>) {
  if (!identifier.test(name) || name.length > 256) throw Error('需要完整的有效标识符')
  if (text.length > 1024 * 1024) throw Error('源码过大')
  const lines = text.split('\n')
  if (line !== undefined && (!Number.isSafeInteger(line) || line < 1 || line > lines.length))
    throw Error('查询行号超出源码范围')
  const index = indexDocument(lines)
  const candidates = line === undefined
    ? index.declarations.filter(d => d.name === name)
    : index.resolve(name, line - 1)
  const position = (hit: Occurrence) => ({ line: hit.line + 1, column: hit.start + 1, endColumn:hit.end + 1, tableLine:display?.get(hit.line) })
  const unique = candidates.length === 1 ? candidates[0] : undefined
  const refs = unique ? index.references(unique) : []
  const limit = 200
  return {
    name, status: unique ? 'resolved' : candidates.length ? 'ambiguous' : 'not_found',
    declarations: candidates.slice(0,limit).map(d => ({ kind: d.kind, ...position(d) })),
    declarationCount: candidates.length, referenceCount: refs.length,
    references: refs.slice(0,limit).map(position),
    truncated: candidates.length > limit || refs.length > limit,
  }
}
