import { diffArrays } from 'diff'
import type { ConflictChoice } from './git'

// Keep the terminator on each line. Empty files, a missing final newline and
// CRLF in untouched regions must survive a partial accept or its inverse.
function lines(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []
}
export function lineText(line: string) {
  return line.replace(/[\r\n]+$/, '')
}

export interface ChangeBlock {
  oldAt: number
  newAt: number
  removed: string[]
  added: string[]
  title: string
}

export interface ChangeReview {
  before: string[]
  after: string[]
  blocks: ChangeBlock[]
  properties: PropertyChange[]
  note?: string
  collapsed?: boolean
}

const declaration = /^\s*\.(程序集变量|局部变量|全局变量|常量|参数|成员|数据类型|DLL命令|程序集|子程序|指针命令)\s+([^,\s，]+)/i

function scopes(source: string[]) {
  let enclosing = ''
  return source.map(line => {
    const m = declaration.exec(line)
    if (m && /^(程序集|子程序|数据类型|DLL命令|指针命令)$/i.test(m[1])) enclosing = m[1] + ' ' + m[2]
    return m && !/^(程序集|子程序|数据类型|DLL命令|指针命令)$/i.test(m[1])
      ? [enclosing, m[1] + ' ' + m[2]].filter(Boolean).join(' / ') : enclosing
  })
}

// A line diff joins adjacent edits. Split them at declarations that still
// match by name and enclosing scope, so two parameter changes can be staged
// independently. For insertions/deletions, keep complete new routines together.
function declarationCuts(removed: string[], added: string[], oldScopes: string[], newScopes: string[]) {
  const cuts: [number, number][] = [[0, 0]]
  if (!removed.length || !added.length) {
    const rows = removed.length ? removed : added
    for (let i = 1; i < rows.length; i++) {
      const kind = declaration.exec(rows[i])?.[1]
      if (kind && /^(子程序|数据类型|DLL命令|指针命令|全局变量|常量)$/i.test(kind)) {
        cuts.push(removed.length ? [i, 0] : [0, i])
      }
    }
  } else {
    const starts = (rows: string[]) => rows.flatMap((line, i) => i > 0 && declaration.test(line) ? [i] : [])
    const oldStarts = starts(removed), newStarts = starts(added)
    // Do not guess how to pair renamed, reordered or missing declarations.
    if (oldStarts.length === newStarts.length &&
        oldStarts.every((at, i) => oldScopes[at] === newScopes[newStarts[i]])) {
      oldStarts.forEach((at, i) => cuts.push([at, newStarts[i]]))
    }
  }
  cuts.push([removed.length, added.length])
  return cuts
}

export function reviewChanges(path: string, original: string, proposed: string): ChangeReview {
  const before = lines(original), after = lines(proposed)
  const review: ChangeReview = { before, after, blocks: [], properties: [] }
  if (/\.efw$/i.test(path)) {
    try {
      review.properties = formChanges(original, proposed)
    } catch {
      review.note = '窗口定义无法完整解析，已切换为源码比较。'
    }
  }
  if (original === proposed) return review
  // Bounded Myers diff prevents a huge generated file from blocking the UI.
  const parts = diffArrays(before, after, {
    comparator: (a, b) => a === b || a.replace(/\r\n?$/, '\n') === b.replace(/\r\n?$/, '\n'),
    maxEditLength: 3500, timeout: 350,
  })
  if (!parts) {
    review.collapsed = true
    review.note = '差异过大，已合并显示为整块。'
    review.blocks.push({ oldAt: 0, newAt: 0, removed: before, added: after, title: '整个文件' })
    return review
  }
  const source = /\.(eyc|ecc|egv|ecs|edt|ell)$/i.test(path)
  const left = source ? scopes(before) : [], right = source ? scopes(after) : []
  let a = 0, b = 0
  for (let i = 0; i < parts.length;) {
    const part = parts[i]
    if (!part.removed && !part.added) {
      a += part.count
      b += part.count
      i++
      continue
    }
    const removed = part.removed ? parts[i++].value : []
    const added = parts[i]?.added ? parts[i++].value : []
    if (!source) {
      review.blocks.push({ oldAt: a, newAt: b, removed, added, title: '' })
    } else {
      const oldScopes = left.slice(a, a + removed.length), newScopes = right.slice(b, b + added.length)
      const cuts = declarationCuts(removed, added, oldScopes, newScopes)
      for (let n = 1; n < cuts.length; n++) {
        const [x, y] = cuts[n - 1], [endX, endY] = cuts[n]
        const names = [...new Set([...oldScopes.slice(x, endX), ...newScopes.slice(y, endY)].filter(Boolean))]
        const title = names.slice(0, 3).join(' · ') + (names.length > 3 ? ' 等 ' + names.length + ' 处' : '')
        review.blocks.push({ oldAt: a + x, newAt: b + y, removed: removed.slice(x, endX), added: added.slice(y, endY), title })
      }
    }
    a += removed.length
    b += added.length
  }
  if (!review.blocks.length) review.note = '仅换行格式发生变化。'
  return review
}

export function acceptBlocks(review: ChangeReview, selected: number[], reverse = false, matchTargetEol = false): string {
  const chosen = new Set(selected)
  if (selected.some(i => !Number.isInteger(i) || i < 0 || i >= review.blocks.length)) throw Error('差异块已过期，请重新比较。')
  const base = reverse ? review.after : review.before
  const eol = matchTargetEol ? base.find(s => /[\r\n]$/.test(s))?.match(/[\r\n]+$/)?.[0] : undefined
  const output: string[] = []
  let offset = 0
  review.blocks.forEach((block, i) => {
    if (!chosen.has(i)) return
    const at = reverse ? block.newAt : block.oldAt
    const replacement = reverse ? block.removed : block.added
    output.push(base.slice(offset, at).join(''))
    output.push(replacement.map(s => eol ? s.replace(/[\r\n]+$/, eol) : s).join(''))
    offset = at + (reverse ? block.added : block.removed).length
  })
  output.push(base.slice(offset).join(''))
  return output.join('')
}

interface PropertyChange {
  component: string
  property: string
  before?: string
  after?: string
}

type Fields = Record<string, unknown>
function ownField<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined
}

function isObject(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
const fieldLabels: Record<string, string> = {
  name: '名称', title: '标题', text: '文本', width: '宽度', height: '高度',
  left: '左边', top: '顶边', x: '左边', y: '顶边', visible: '可视', enabled: '可用',
  sourceFile: '关联源码', type: '类型', menu: '菜单',
}
function formChanges(original: string, proposed: string) {
  const changes: PropertyChange[] = []
  function parse(text: string) {
    const form = text ? JSON.parse(text.replace(/^\uFEFF/, '')) : {}
    if (!isObject(form) || (form.controls !== undefined && !Array.isArray(form.controls))) throw Error()
    const controls = new Map<string, Fields>()
    for (const item of (form.controls ?? []) as unknown[]) {
      if (!isObject(item)) throw Error()
      const key = String(item.id ?? item.name ?? '')
      if (!key || controls.has(key)) throw Error()
      controls.set(key, item)
    }
    return { form, controls }
  }
  function compare(name: string, a: Fields, b: Fields, nested = false) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!nested && key === 'controls') continue
      const first = ownField(a, key), last = ownField(b, key)
      if (!nested && key === 'properties' && isObject(first ?? {}) && isObject(last ?? {})) {
        compare(name, (first ?? {}) as Fields, (last ?? {}) as Fields, true)
        continue
      }
      const before = JSON.stringify(first), after = JSON.stringify(last)
      if (before !== after) {
        const property = nested ? key : ownField(fieldLabels, key) ?? key
        changes.push({ component: name, property, before, after })
      }
    }
  }
  const a = parse(original), b = parse(proposed)
  compare('窗口 ' + String(b.form.name ?? a.form.name ?? ''), a.form, b.form)
  for (const id of new Set([...a.controls.keys(), ...b.controls.keys()])) {
    const first = a.controls.get(id), last = b.controls.get(id)
    const component = String(last?.name ?? first?.name ?? id)
    if (!first || !last) {
      changes.push({ component, property: '组件', before: first && String(first.type ?? id), after: last && String(last.type ?? id) })
    } else compare(component, first, last)
  }
  const oldOrder = [...a.controls.keys()].filter(id => b.controls.has(id))
  const newOrder = [...b.controls.keys()].filter(id => a.controls.has(id))
  if (oldOrder.some((id, i) => id !== newOrder[i])) {
    const names = (order: string[]) => order.map(id => String(b.controls.get(id)?.name ?? id)).join('、')
    changes.push({ component:'窗口', property:'组件顺序', before:names(oldOrder), after:names(newOrder) })
  }
  return changes
}

interface ConflictRegion {
  start: number
  end: number
  ours: string
  theirs: string
  base?: string
}

// Only complete Git merge / diff3 / zdiff3 regions are selectable. Never
// guess a result for a malformed or nested conflict.
export function conflictRegions(text: string): ConflictRegion[] {
  const rows = lines(text)
  const regions: ConflictRegion[] = []
  let start = -1, base = -1, middle = -1, width = 0
  for (let i = 0; i < rows.length; i++) {
    const marker = /^(<{7,}|\|{7,}|={7,}|>{7,})(?:\s|$)/.exec(rows[i])?.[1]
    if (!marker) continue
    if (marker[0] === '<' && start < 0) {
      start = i
      width = marker.length
    } else if (marker.length !== width || start < 0) return []
    else if (marker[0] === '|' && base < 0 && middle < 0) base = i
    else if (marker[0] === '=' && middle < 0) middle = i
    else if (marker[0] === '>' && middle > start) {
      regions.push({ start, end: i, ours: rows.slice(start + 1, base < 0 ? middle : base).join(''),
        theirs: rows.slice(middle + 1, i).join(''), base: base < 0 ? undefined : rows.slice(base + 1, middle).join('') })
      start = base = middle = -1
    } else return []
  }
  return start < 0 ? regions : []
}

export function resolveRegions(text: string, choices: ConflictChoice[]) {
  const rows = lines(text), regions = conflictRegions(text)
  if (!regions.length || choices.length !== regions.length) throw Error('请逐个选择冲突区域，或先在编辑器中手动解决。')
  const output: string[] = []
  let at = 0
  regions.forEach((region, i) => {
    const choice = choices[i]
    if (choice !== 'both' && choice !== 'ours' && choice !== 'theirs') throw Error('冲突选项无效。')
    output.push(rows.slice(at, region.start).join(''), choice === 'both' ? region.ours + region.theirs : region[choice])
    at = region.end + 1
  })
  return output.join('') + rows.slice(at).join('')
}
