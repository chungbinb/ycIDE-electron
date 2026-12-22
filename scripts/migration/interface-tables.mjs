import { readFileSync } from 'node:fs'
export {read, string, fields, tables}

function read(path) {
  const bytes = readFileSync(path)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030', { fatal: true }).decode(bytes)
  }
}

// Keep quoted commas, escaped quotes, URLs and nested MAKELONG expressions intact.
const quoted = /"(?:[^"\\]|\\.)*"/g
function string(value) {
  if (value === 'NULL' || value === '0') return ''
  const parts = value.match(quoted)
  if (!parts || value.replace(quoted, '').trim()) throw Error('无效字符串 ' + value)
  return parts.map(part => JSON.parse(part.replace(/\\0/g, '\\u0000'))).join('')
}

function fields(line, count) {
  const result = []
  let start = 0
  for (const m of line.matchAll(/"(?:[^"\\]|\\.)*"|\([^()]*\)|,/g)) {
    if (m[0] !== ',') continue
    result.push(line.slice(start, m.index).trim())
    start = m.index + 1
  }
  if (line.slice(start).trim()) result.push(line.slice(start).trim())
  if (count && result.length !== count) throw Error('字段数有误 ' + line)
  return result
}

function tables(text) {
  const clean = text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, token => token.startsWith('"') ? token : '')
  const result = new Map()
  const columns = { ARG_INFO: 7, LIB_CONST_INFO: 7, LIB_DATA_TYPE_INFO: 14, LIB_DATA_TYPE_ELEMENT: 7,
    UNIT_PROPERTY: 6, EVENT_INFO2: 6, EVENT_ARG_INFO2: 4 }
  for (const [, kind, name, body] of clean.matchAll(/\b(\w+)\s+(\w+)\[\]\s*=\s*\{([\s\S]*?)^\s*\};/gm)) {
    if (kind === 'INT') {
      result.set(name, fields(body).map(Number))
    } else if (columns[kind]) {
      const rows = []
      const leftover = body.replace(/\{((?:"(?:[^"\\]|\\.)*"|[^"{}])*)\}/g, (_, row) => {
        if (row.trim() || kind !== 'EVENT_ARG_INFO2') rows.push(fields(row, columns[kind]))
        return ''
      })
      if (leftover.replace(/[,\s]/g, '')) throw Error('无法解析 ' + name + ' ' + leftover.slice(0, 120))
      result.set(name, rows)
    }
  }
  return (ref, count) => {
    if (count === '0' || ref === 'NULL' || ref === '0') return []
    const [name, offset] = ref.split(/\s*\+\s*/)
    const rows = result.get(name)
    if (!rows) throw Error('缺少表 ' + ref)
    if (count === undefined) return rows
    const start = Number(offset || 0)
    const slice = rows.slice(start, start + Number(count))
    if (slice.length !== Number(count)) throw Error('参数越界 ' + ref)
    return slice
  }
}
