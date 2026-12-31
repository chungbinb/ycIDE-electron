import type { Problem } from './languageV3'
import { codeOnly } from './sourceSegments'
import { addressAssignmentError } from './addressDiagnostics'

interface Field {
  name: string
  type: string
  count: number
  array: boolean
  ref: boolean
}
interface Layout {
  size: number
  offsets: Map<string, number>
}
interface ManagedField {
  automation?: boolean
  ref?: boolean
  child?: Storage
  repeat?: number
  stride?: number
  path: string
  offset: number
  type: string
  owner: string
}
export interface Storage {
  managed?: ManagedField[]
  byValue?: boolean
  name: string
  buffer: string
  type: string
  count?: number
  size: number
  dims?: number[]
}
const id = String.raw`[\p{L}_][\p{L}\d_]*`
const path = id + String.raw`(?:\s*\[[^\[\]]+\]){0,3}(?:\s*\.\s*` + id + String.raw`(?:\s*\[[^\[\]]+\])?)*`
const address = new RegExp(String.raw`(?:取变量地址|取变量数据地址)\s*[(（]\s*(${path})\s*[)）]`, 'gu')
const token = new RegExp(String.raw`(?<![\p{L}\d_.])${path}`, 'gu')
const assignment = new RegExp(String.raw`^(\s*)(${path})\s*[=＝](?![=＝])\s*(.*)$`, 'u')
const part = new RegExp(String.raw`^(${id})((?:\s*\[[^\]]+\])*)$`, 'u')

function splitItems(input: string) {
  if (!input.trim()) return []
  const items: string[] = []
  let depth = 0,
    start = 0
  const masked = input.replace(/“[^”]*”|"[^"]*"/g, (s) => ' '.repeat(s.length))
  for (let i = 0; i < masked.length; i++) {
    if ('(（[{'.includes(masked[i])) depth++
    else if (')）]}'.includes(masked[i])) depth--
    else if (!depth && ',，'.includes(masked[i])) {
      items.push(input.slice(start, i).trim())
      start = i + 1
    }
  }
  return [...items, input.slice(start).trim()]
}

// Addressable value aggregates own one byte buffer. Both backends already
// provide lifetime management, copy-on-write and by-reference access for it.
// Compiler-generated accessors do not cache addresses across a resize.
export function lowerAddressStorage(
  file: string,
  source: string,
  prefix: string,
  ptr: number,
  records: Map<string, Field[]>,
  sizes: Record<string, number>,
  layout: (name: string) => Layout,
  report: (problem: Problem) => void,
  selected: Map<number, { linked: boolean; whole: boolean }>,
  globals: Map<string, Storage>,
  cpp = false,
) {
  const lines = source.split('\n')
  const pointer = ptr === 4 ? '整数型' : '长整数型'
  const helpers = new Map<string, string>()
  const key = (name: string) => prefix + name
  const eligibility = new Map<string, boolean>()
  const eligible = (type: string, depth = 0): boolean => {
    if (depth > 32) return false
    if (eligibility.has(type)) return eligibility.get(type)!
    const fields = records.get(type)
    const allowed = fields
      ? fields.length > 0 && fields.every((f) => !f.ref && f.count > 0 && eligible(f.type, depth + 1))
      : Object.prototype.hasOwnProperty.call(sizes, type) && !['文本型', '字节集', '子程序指针'].includes(type)
    eligibility.set(type, allowed)
    return allowed
  }
  // The public record contains real pointer slots. Private typed variables keep
  // their payloads alive using the backend's normal scope and unwind rules.
  // Never release a pointer taken from externally writable record memory.
  function managedFields(type: string, base = 0, path = '', depth = 0): ManagedField[] | undefined {
    if (depth > 32) return
    if (type === '文本型' || type === '字节集') return [{ path, offset: base, type, owner: '' }]
    if (eligible(type)) return []
    const fields = records.get(type)
    if (!fields?.length) return
    const result: ManagedField[] = []
    for (const field of fields) {
      const offset = base + layout(type).offsets.get(field.name)!
      const memberPath = path + '.' + field.name
      if (field.type==='对象' || field.type==='变体型') {
        if (field.array) return
        result.push({path:memberPath,offset,type:field.type,owner:'',automation:true,ref:field.ref})
        continue
      }
      if (field.ref && !records.has(field.type)) {
        if (field.array || !Object.prototype.hasOwnProperty.call(sizes,field.type) || field.type==='子程序指针') return
        result.push({path:memberPath,offset,type:field.type,owner:'',ref:true})
        continue
      }
      if (field.ref && field.array) return
      if (field.ref || (field.array && field.count === 0)) {
        const owners = managedFields(field.type,0,'',depth+1)
        if (!owners || owners.some(f=>f.child || f.ref || f.automation)) return
        const child:Storage = {name:'',buffer:'',type:field.type,size:layout(field.type).size,
          ...(field.ref ? {} : {count:0,dims:[0]}),managed:owners.length ? owners : undefined}
        result.push({path:memberPath,offset,type:field.type,owner:'',child,ref:field.ref})
        continue
      }
      const nested = managedFields(field.type, offset, path + '.' + field.name, depth + 1)
      if (!nested) return
      if (field.array) {
        const stride = layout(field.type).size
        for (const member of nested) {
          if (member.child || member.ref || member.automation) return
          if (member.repeat && member.repeat * member.stride! !== stride) return
          member.repeat = (member.repeat ?? 1) * field.count
          member.stride ??= stride
        }
      }
      result.push(...nested)
    }
    return result
  }
  const columnType = (type:string) => !cpp ? type : type === '文本型' ? '__ycOwnedText' : '__ycOwnedBytes'
  const readPointer = ptr === 4 ? '指针到整数' : '指针到长整数'
  const access = key('定位')
  const splice = key('变更')
  const resize = key('重置')
  const shape = key('维度')
  const arrayLength = key('数量')
  const indexOf = key('下标')
  function typed(type: string, write: boolean) {
    const name = key((write ? '写' : '读') + type)
    if (helpers.has(name)) return name
    const width = sizes[type]
    const scalar = type === '指针型' ? pointer : type
    const header = '.子程序 ' + name + (write ? '' : ', ' + scalar) + '\n.参数 内址, ' + pointer
    if (write) {
      const value = scalar === '逻辑型' ? '内标志' : '内值'
      const flag = scalar === '逻辑型' ? '\n.局部变量 内标志, 整数型\n.如果真 (内值)\n内标志 ＝ 1\n.如果真结束' : ''
      helpers.set(
        name,
        header +
          '\n.参数 内值, ' +
          scalar +
          flag +
          '\n.如果真 (内址 ≠ 0)\n写到内存 (' +
          value +
          ', 内址, ' +
          width +
          ')\n.如果真结束',
      )
    } else {
      const read: Record<string, string> = {
        整数型: '指针到整数',
        长整数型: '指针到长整数',
        小数型: '指针到小数',
        双精度小数型: '指针到双精度小数',
      }
      const cmd = read[scalar]
      const body = cmd
        ? '返回 (' + cmd + ' (内址))'
        : scalar === '逻辑型'
          ? '返回 (指针到整数 (内址) ≠ 0)'
          : scalar === '日期时间型'
            ? '.局部变量 内值, 日期时间型\n写到内存 (指针到字节集 (内址, 8), 取变量地址 (内值), 8)\n返回 (内值)'
            : '返回 (取字节集数据 (指针到字节集 (内址, ' + width + '), #' + scalar + ', 1))'
      helpers.set(name, header + '\n' + body)
    }
    return name
  }

  // Store owned values in typed columns; the contiguous buffer contains only
  // the public ABI. For an inline array each row contributes n owned values.
  // A resize may move column elements, so republish every surviving address.
  function column(type: string, field?: ManagedField) {
    const n = field?.repeat ?? 1
    const stride = field?.stride ?? ptr
    const name = key('列' + type + (n === 1 ? '' : '_' + n + '_' + stride + '_' + field!.offset + '_'))
    const pos = n === 1 ? '内移 ＼ 内宽 + 1' :
      '(内移 ＼ 内宽) * '+n+' + (内移 - (内移 ＼ 内宽) * 内宽 - '+field!.offset+') ＼ '+stride+' + 1'
    const byteOffset = n === 1 ? '(内序 - 1) * 内宽 + 内偏' :
      '((内序 - 1) ＼ '+n+') * 内宽 + 内偏 + (内序 - 1 - ((内序 - 1) ＼ '+n+') * '+n+') * '+stride
    if (helpers.has(name)) return name
    const empty = type === '文本型' ? '“”' : '取空白字节集 (0)'
    const owner = columnType(type)
    helpers.set(name, `
.子程序 ${name}地址, ${pointer}
.参数 内项, ${type}, 参考
返回 (取变量数据地址 (内项))
.子程序 ${name}读, ${type}
.参数 内址, ${pointer}
.局部变量 内值, ${pointer}
.如果真 (内址 ≠ 0)
内值 ＝ ${readPointer} (内址)
.如果真结束
.如果真 (内值 ＝ 0)
返回 (${empty})
.如果真结束
返回 (${type === '文本型' ? '指针到文本 (内值)' : '指针到字节集 (内值, 指针到整数 (内值 - 4))'})
.子程序 ${name}写
.参数 内列, ${owner}, 参考 数组
.参数 内块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.参数 内移, 整数型
.参数 内项, ${type}
.局部变量 内址, ${pointer}
.局部变量 内序, 整数型
.局部变量 内数, 整数型
内址 ＝ ${access} (内块, 内初, 内移, ${ptr})
.如果真 (内址 ＝ 0)
返回 ()
.如果真结束
内数 ＝ ${arrayLength} (内块, 内初, 内宽) * ${n}
.如果真 (取数组成员数 (内列) ≠ 内数)
重定义数组 (内列, 真, 内数)
.如果真结束
内序 ＝ ${pos}
内列 [内序] ＝ 内项
写到内存 (${name}地址 (内列 [内序]), 内址, ${ptr})
.子程序 ${name}复制段
.参数 内列, ${owner}, 参考 数组
.参数 内块, 字节集, 参考
.参数 内宽, 整数型
.参数 内移, 整数型
.参数 内源, ${pointer}
.局部变量 内序, 整数型
.计次循环首 (${n}, 内序)
${name}写 (内列, 内块, 0, 内宽, 内移 + (内序 - 1) * ${stride}, ${name}读 (内源 + (内序 - 1) * ${stride}))
.计次循环尾 ()
.子程序 ${name}更新
.参数 内列, ${owner}, 参考 数组
.参数 内块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.参数 内偏, 整数型
.参数 内留, 逻辑型
.局部变量 内序, 整数型
.局部变量 内数, 整数型
内数 ＝ ${arrayLength} (内块, 内初, 内宽) * ${n}
.如果真 (内留 ＝ 假)
清除数组 (内列)
返回 ()
.如果真结束
重定义数组 (内列, 内留, 内数)
.计次循环首 (内数, 内序)
写到内存 (${name}地址 (内列 [内序]), 取变量数据地址 (内块) + ${byteOffset}, ${ptr})
.计次循环尾 ()
.子程序 ${name}插入
.参数 内列, ${owner}, 参考 数组
.参数 内序, 整数型
.局部变量 空项, ${type}
插入成员 (内列, 内序, 空项)
.子程序 ${name}复制
.参数 内列, ${owner}, 参考 数组
.参数 内块, 字节集, 参考
.参数 内源, 字节集, 参考
.参数 内宽, 整数型
.参数 内偏, 整数型
.局部变量 内序, 整数型
.局部变量 内移, 整数型
重定义数组 (内列, 假, ${arrayLength} (内源, 0, 内宽) * ${n})
.计次循环首 (取数组成员数 (内列), 内序)
内移 ＝ ${byteOffset}
${name}写 (内列, 内块, 0, 内宽, 内移, ${name}读 (取变量数据地址 (内源) + 内移))
.计次循环尾 ()
.子程序 ${name}变更
.参数 内列, ${owner}, 参考 数组
.参数 内数, 整数型
.参数 内序, 整数型
.参数 内删, 整数型
.局部变量 内次, 整数型
内数 ＝ 内数 * ${n}
内序 ＝ (内序 - 1) * ${n} + 1
内删 ＝ 内删 * ${n}
.如果真 (取数组成员数 (内列) ≠ 内数)
重定义数组 (内列, 真, 内数)
.如果真结束
.如果真 (内删 ＝ 0)
.如果真 (内序 ≥ 1 且 内序 ≤ 内数 + 1)
.计次循环首 (${n}, 内次)
${name}插入 (内列, 内序)
.计次循环尾 ()
.如果真结束
返回 ()
.如果真结束
.如果真 (内序 ≥ 1 且 内序 ≤ 内数 且 内删 > 0)
.如果真 (内删 > 内数 - 内序 + 1)
内删 ＝ 内数 - 内序 + 1
.如果真结束
删除成员 (内列, 内序, 内删)
.如果真结束
`)
    return name
  }

  function insert(type: string) {
    const name = key('插入' + type)
    if (!helpers.has(name))
      helpers.set(
        name,
        [
          '.子程序 ' + name,
          '.参数 内块, 字节集, 参考',
          '.参数 内初, 整数型',
          '.参数 内序, 整数型',
          '.参数 内项, ' + (type === '指针型' ? pointer : type),
          typed(type, true) + ' (' + splice + ' (内块, 内初, ' + sizes[type] + ', 内序, 0, 真), 内项)',
        ].join('\n'),
      )
    return name
  }

  let serial = 0
  function register(i: number, vars: Map<string, Storage>) {
    const decl = /^\s*\.(局部变量|程序集变量|全局变量|参数)\s+([^,，\s]+)\s*[,，]\s*([^,，\s']+)(.*)$/.exec(lines[i])
    if (!decl || !selected.has(i)) return
    const [, kind, name, type, tail] = decl
    const attrs = tail.split("'")[0].trim()
    const param = kind === '参数'
    const dim =
      param && attrs.includes('数组')
        ? '0'
        : /^[,，][^,，]*[,，]\s*["“]?(\d+(?:\s*[,，]\s*\d+){0,2})["”]?$/.exec(attrs)?.[1]
    if (!dim && (!records.has(type) || attrs.split(/[,，]/).slice(2).join('').trim())) return
    let size: number
    let managed: ManagedField[] | undefined
    try {
      if (!eligible(type)) {
        managed = managedFields(type)
        if (!managed?.length || (dim && managed.some(f=>f.child || f.ref || f.automation))) {
          if (selected.get(i)?.whole) {
            report({ file, line: i + 1, column: 1, code: 'address.managed',
              message: '数组或结构整体取址不支持此嵌套布局、对象或引用字段，请单独取成员地址' })
          }
          return
        }
      }
      size = layout(type).size
    } catch (error) {
      report({ file, line: i + 1, column: 1, code: 'version.layout', message: (error as Error).message })
      return
    }
    const dims = dim?.split(/[,，]/).map(Number)
    const count = dims?.reduce((a, b) => a * b, 1)
    if (!size || size * (count ?? 1) >= 2147483636) {
      report({ file, line: i + 1, column: 1, code: 'version.layout', message: '数组存储大小超出范围' })
      return
    }
    const buffer = kind === '全局变量' && !managed ? name : key('存储' + ++serial)
    const byValue = param && !dim && !!managed && !/传址|参考/.test(attrs)
    const suffix = param && !byValue ? ', 参考' : kind === '全局变量' && attrs.includes('公开') ? ', 公开' : ''
    managed?.forEach((field, index) => {
      field.owner = key('持有' + serial + '_' + i + '_' + index)
      const child = field.child
      if (!child) return
      child.name = field.owner + '_数组'
      child.buffer = field.owner
      child.managed?.forEach((f,n)=>{ f.owner = field.owner + '_列' + n })
      vars.set(child.name,child)
      if (kind === '全局变量') globals.set(child.name,child)
    })
    vars.set(name, { name, type, size, count, buffer, dims, managed, byValue })
    if (kind === '全局变量') globals.set(name, vars.get(name)!)
    lines[i] =
      '.' +
      kind +
      ' ' +
      buffer +
      ', 字节集' +
      suffix + (managed ?? []).map(f => {
        const head = '\n.' + kind + ' '
        const binding = param && f.ref ? ', 参考' : suffix
        if (f.child && f.ref) return head + f.owner + ', 字节集' + binding +
          (f.child.managed ?? []).map(m=>head + m.owner + ', ' + (m.repeat ?
            columnType(m.type)+(param ? ', 参考 数组' : ', , "0"') : m.type+binding)).join('')
        if (f.child) return head + f.owner + ', 字节集' + suffix +
          (f.child.managed ?? []).map(m=>head + m.owner + ', ' + columnType(m.type) +
            (param ? ', 参考 数组' : ', , "0"')).join('')
        return head + f.owner + ', ' +
        ((dim || f.repeat) ? columnType(f.type) + (param ? ', 参考 数组' : ', , "0"') : f.type + binding)
      }).join('')
  }
  const starts = lines.flatMap((line, i) => (/^\s*\.子程序\s/.test(line) ? [i] : []))
  starts.push(lines.length)
  const assembly = new Map(globals)
  for (let i = 0; i < starts[0]; i++) register(i, assembly)
  if (/\.egv$/i.test(file)) return lines.join('\n')
  let used = false
  for (let k = 0; k < starts.length - 1; k++) {
    const start = starts[k],
      end = starts[k + 1]
    const prime: string[] = []
    const locals: string[] = []
    let lastDeclaration = start
    const vars = new Map(assembly)
    const types = new Map<string, string>()
    for (let i = start + 1; i < end; i++) {
      const decl = /^\s*\.(?:局部变量|参数)\s+([^,，\s]+)\s*[,，]\s*([^,，\s']+)/.exec(lines[i])
      if (!decl) continue
      types.set(decl[1], decl[2])
      vars.delete(decl[1])
      register(i, vars)
      lastDeclaration = i
      const v = vars.get(decl[1])
      if (v?.count && selected.get(i)?.linked) prime.push(length(v))
      if (v?.byValue && v.managed) {
        for (const f of v.managed) {
          if (f.repeat) continue
          if (f.child && !f.ref) {
            // The incoming columns are borrowed. Copy the payload and rebuild
            // owned columns locally before the callee can mutate them.
            const child = f.child
            const input = {...child}
            f.owner += '_副本'
            child.buffer = f.owner
            locals.push('.局部变量 '+child.buffer+', 字节集')
            for (const m of child.managed ?? []) {
              m.owner += '_副本'
              locals.push('.局部变量 '+m.owner+', '+columnType(m.type)+', , "0"')
            }
            prime.push(...copyArray(child,input))
          }
          prime.push(publish(v,f))
        }
      }
    }
    if (!vars.size) continue
    if (
      !serial &&
      !lines
        .slice(start + 1, end)
        .some((line) => [...line.matchAll(token)].some((m) => vars.has(m[0].split(/[.\s\[]/)[0])))
    )
      continue
    used = true
    function dimension(v:Storage, d:number|string) {
      const fallback = -1
      return shape + ' (' + [v.buffer,initial(v),v.size,d,fallback].join(', ')+')'
    }
    function locate(expr: string) {
      const parts = expr.split(/\s*\.\s*/).map((p) => part.exec(p.trim()))
      if (!parts[0]) return
      const v = vars.get(parts[0][1])
      if (!v) return
      let inlineCount: number | undefined
      let type = v.type,
        offset = '0'
      for (let j = 0; j < parts.length; j++) {
        const item = parts[j]
        if (!item) return
        let count = v.count
        if (j) {
          const field = records.get(type)?.find((f) => f.name === item[1])
          if (!field) return
          offset += ' + ' + layout(type).offsets.get(field.name)
          type = field.type
          count = field.array ? field.count : undefined
          if (!item[2]) inlineCount = count
        }
        if (item[2]) {
          if (count === undefined) {
            if (!j || type !== '字节集' || j !== parts.length - 1) return
            const idx = /^\s*\[([^\]]+)\]$/.exec(item[2])
            if (!idx) return
            const at = key('字节定位')
            if (!helpers.has(at)) helpers.set(at, `
.子程序 ${at}, ${pointer}
.参数 内槽, ${pointer}
.参数 内序, 整数型
.局部变量 内址, ${pointer}
.如果真 (内槽 ＝ 0 或 内序 < 1)
返回 (0)
.如果真结束
内址 ＝ ${readPointer} (内槽)
.如果真 (内址 ＝ 0)
返回 (0)
.如果真结束
.如果真 (内序 > 指针到整数 (内址 - 4))
返回 (0)
.如果真结束
返回 (内址 + 内序 - 1)
`)
            const slot = access+' ('+[v.buffer,initial(v),offset,ptr].join(', ')+')'
            return { type:'字节型', v, fieldPath:'', offset, indexed:true, member:undefined, aggregate:false,
              addr: at+' ('+slot+', '+rewrite(idx[1])+')', inlineCount:undefined }
          }
          const indices = [...item[2].matchAll(/\[([^\]]+)\]/g)].map((m) => rewrite(m[1]))
          if (indices.length > 3 || (j && indices.length !== 1)) return
          const dims = indices.map((_, d) => j ? String(count) : indices.length===1 ? length(v) : dimension(v,d+1))
          for (const [d, index] of indices.entries()) {
            const width = [layout(type).size, ...dims.slice(d+1)].join(' * ')
            const limit = dims[d]
            offset = indexOf + ' (' + offset + ', ' + index + ', ' + limit + ', ' + width + ')'
          }
        } else if (count !== undefined && j < parts.length - 1) return
      }
      const fieldPath = parts.slice(1).map(p => '.' + p![1]).join('')
      return {
        type, v, fieldPath, inlineCount,
        offset, indexed: !!parts[0][2],
        member: inlineCount !== undefined || (v.count !== undefined && !parts[0][2]) ? undefined : v.managed?.find(f => f.path === fieldPath),
        addr: access + ' (' + v.buffer + ', ' + initial(v) + ', ' + offset + ', ' + (v.managed?.some(f=>f.path===fieldPath && (f.ref || f.automation)) ? ptr : layout(type).size) + ')',
        aggregate: inlineCount !== undefined || records.has(type) || (v.count !== undefined && !parts[0][2]),
      }
    }
    function initial(v: Storage) {
      const bytes = v.size * (v.count ?? 1)
      if (!v.dims || v.dims.length < 2) return bytes
      const init = key('初始化维度')
      if (!helpers.has(init)) helpers.set(init, `
.子程序 ${init}, 整数型
.参数 内块, 字节集, 参考
.参数 内长, 整数型
.参数 行数, 整数型
.参数 列数, 整数型
.参数 层数, 整数型
.局部变量 尾址, ${pointer}
.如果真 (取字节集长度 (内块) ＝ 0)
内块 ＝ 取空白字节集 (内长 + 12)
尾址 ＝ 取变量数据地址 (内块) + 内长
写到内存 (行数, 尾址, 4)
写到内存 (列数, 尾址 + 4, 4)
写到内存 (层数, 尾址 + 8, 4)
.如果真结束
返回 (内长)
`)
      return init+' ('+[v.buffer, bytes, v.dims[0], v.dims[1], v.dims[2]??0].join(', ')+')'
    }
    function length(v: Storage) {
      return arrayLength + ' (' + v.buffer + ', ' + initial(v) + ', ' + v.size + ')'
    }
    function writeColumn(v: Storage, field: ManagedField, offset: string, value: string) {
      return column(field.type,field) + '写 (' + [field.owner, v.buffer, initial(v), v.size, offset, value].join(', ') + ')'
    }
    function sync(v: Storage, keep: string) {
      return (v.managed ?? []).map(f => column(f.type,f) + '更新 (' +
        [f.owner, v.buffer, initial(v), v.size, f.offset, keep].join(', ') + ')')
    }
    function copyArray(to:Storage, from:Storage) {
      return [length(from), to.buffer+' ＝ 指针到字节集 (取变量数据地址 ('+from.buffer+'), 取字节集长度 ('+from.buffer+'))',
        ...(to.managed??[]).map(f=>column(f.type,f)+'复制 ('+[f.owner,to.buffer,from.buffer,to.size,f.offset].join(', ')+')')]
    }
    function publish(v: Storage, field: ManagedField) {
      const slot = access + ' (' + v.buffer + ', ' + v.size + ', ' + field.offset + ', ' + ptr + ')'
      const value = field.child ? access+' ('+field.owner+', '+initial(field.child)+', 0, '+field.child.size+')'
        : (field.ref ? '取变量地址' : '取变量数据地址')+' ('+field.owner+')'
      return '写到内存 (' + value + ', ' + slot + ', ' + ptr + ')'
    }
    type Target = NonNullable<ReturnType<typeof locate>>
    function copyRecord(dest: Target, src: Target, offset = dest.offset) {
      const width = layout(src.type).size
      const address = access + ' ('+[dest.v.buffer, initial(dest.v),offset,width].join(', ')+')'
      const copy = ['写到内存 (指针到字节集 (' + src.addr + ', ' + width + '), ' + address + ', ' + width + ')']
      for (const f of dest.v.managed ?? []) {
        if (!f.path.startsWith(dest.fieldPath + '.')) continue
        const from = src.v.managed?.find(item => item.path === src.fieldPath + f.path.slice(dest.fieldPath.length))
        if (!from) continue
        if (f.child && from.child) {
          if (f.ref) copy.push(...copyRecord(locate(f.child.name)!,locate(from.child.name)!))
          else copy.push(...copyArray(f.child,from.child))
          copy.push(publish(dest.v,f))
          continue
        }
        if (f.repeat && from.repeat && f.repeat === from.repeat) {
          copy.push(column(f.type,f)+'复制段 ('+[f.owner,dest.v.buffer,dest.v.size,offset+' + '+relative(dest,f),locateField(src,from)].join(', ')+')')
          continue
        }
        const value = src.indexed || from.repeat ? column(f.type,f)+'读 (' + locateField(src,from) + ')' : from.owner
        if (dest.indexed || f.repeat) copy.push(writeColumn(dest.v,f,offset+' + '+relative(dest,f),value))
        else {
          if (value!==f.owner) copy.push(f.owner+' ＝ '+value)
          copy.push(publish(dest.v,f))
        }
      }
      return copy
    }
    function relative(t: Target, f:ManagedField) {
      let type=t.v.type, base=0
      for (const part of t.fieldPath.split('.').slice(1)) {
        base += layout(type).offsets.get(part)!
        type=records.get(type)!.find(m=>m.name===part)!.type
      }
      return f.offset-base
    }
    function locateField(t: Target,f:ManagedField) {
      return access+' ('+[t.v.buffer,initial(t.v),t.offset+' + '+relative(t,f),ptr].join(', ')+')'
    }
    // Direct reference arguments can replace an owner during a call.
    const refresh = new Set<string>()
    function rewrite(s: string): string {
      return s
        .replace(address, (whole, arg) => {
          const target = locate(arg)
          if (target?.member && whole.startsWith('取变量数据地址'))
            return target.indexed || target.member.repeat ? readPointer + ' (' + target.addr + ')' : (target.member.ref ? '取变量地址 (' : '取变量数据地址 (') + target.member.owner + ')'
          return target?.addr ?? whole
        })
        .replace(/到字节集\s*[(（]\s*([^\s)）]+)\s*[)）]/g, (whole, name) => {
          const v = vars.get(name)
          if (!v) return whole
          return '指针到字节集 (' + locate(name)!.addr + ', ' + length(v) + ' * ' + v.size + ')'
        })
        .replace(
          new RegExp(String.raw`(取数组成员数|取数组下标)\s*[(（]\s*(${path})\s*(?:[,，]\s*([^()（）,，]+)\s*)?[)）]`, 'gu'),
          (whole, cmd, name, ordinal) => {
            const v = vars.get(name)
            if (v?.count === undefined) {
              const count = locate(name)?.inlineCount
              if (count === undefined) return whole
              return String(Number(ordinal ?? 1) === 1 ? count : 0)
            }
            if (cmd === '取数组成员数') return length(v)
            return dimension(v,ordinal?.trim() || '1')
          },
        )
        .replace(token, (word) => {
          const target = locate(word)
          if (target?.member && (target.indexed || target.member.repeat)) return column(target.type) + '读 (' + target.addr + ')'
          if (target?.member) {
            refresh.add(publish(target.v, target.member))
            return target.member.owner
          }
          if (target && !target.aggregate) return typed(target.type, false) + ' (' + target.addr + ')'
          const v = vars.get(word)
          return v?.managed ? [v.buffer, ...v.managed.flatMap(f => [f.owner,...(f.child?.managed??[]).map(m=>m.owner)])].join(', ') : v?.buffer ?? word
        })
    }
    // Resolve indirect fields before ordinary array lowering. Never substitute literals.
    const pending = new Map<number, Set<string>>()
    // A reference occupies one slot. Address-of keeps the field path,
    // while data address and member access follow its backing record.
    const automation = new Map<string,string>()
    const references = new Map<string,string>()
    const children = new Map<string, {name:string, sync:string}>()
    for (const v of vars.values()) {
      for (const f of v.managed ?? []) {
        if (f.automation) automation.set(v.name+f.path,f.owner)
        if (f.child && f.ref) references.set(v.name+f.path,f.child.name)
        else if (f.child) children.set(v.name+f.path,{name:f.child.name,sync:publish(v,f)})
        if ((f.ref || f.automation) && !v.byValue) prime.push(publish(v,f))
      }
    }
    for (let i = start + 1; i < end; i++) {
      if (/^\s*\.(局部变量|参数)\s/.test(lines[i])) continue
      const updates = new Set<string>()
      if (automation.size) lines[i] = codeOnly(lines[i],segment=>segment.replace(token,word=>{
        const dot = word.lastIndexOf('.')
        const owner = automation.get(word.slice(0,dot).replace(/\s/g,''))
        return owner ? owner+word.slice(dot) : word
      }))
      if (references.size) lines[i] = codeOnly(lines[i],segment=>segment.replace(token,(word,index)=>{
        const expr = word.replace(/\s*\.\s*/g,'.')
        for (const [member,alias] of references) {
          if (expr===member && /取变量地址\s*[(（]\s*$/.test(segment.slice(0,index))) return expr
          if (expr===member || expr.startsWith(member+'.')) return alias+expr.slice(member.length)
        }
        return word
      }))
      if (children.size) lines[i] = codeOnly(lines[i], segment=>segment.replace(token,word=>{
        const base = word.split('[')[0].trimEnd()
        const child = children.get(base.replace(/\s/g,''))
        if (!child) return word
        if (base === word && (/^\s*[\p{L}_][\p{L}\d_]*\s*[(（]/u.test(lines[i]) || assignment.exec(lines[i])?.[2]===word)) updates.add(child.sync)
        return child.name + word.slice(base.length)
      }))
      if (updates.size) pending.set(i,updates)
      const change = /^\s*(加入成员|插入成员|删除成员)\s*[(（]\s*([^\s,，]+)\s*[,，]\s*(.*)[)）]\s*(?:'.*)?$/.exec(
        lines[i],
      )
      const changed = change && vars.get(change[2])
      if (change && changed && changed.count !== undefined && (changed.managed || records.has(changed.type))) {
        const items = splitItems(change[3])
        const ops:string[] = []
        const remove = change[1] === '删除成员'
        const index = change[1] === '加入成员' ? length(changed)+' + 1' : rewrite(items.shift() ?? '0')
        const count = remove ? rewrite(items[0] || '1') : '0'
        if (remove) ops.push('.如果真 ('+count+' > 0)')
        for (const item of remove ? [''] : items) {
          for (const f of changed.managed ?? []) ops.push(column(f.type,f)+'变更 ('+[f.owner,length(changed),index,count].join(', ')+')')
          ops.push(splice+' ('+[changed.buffer,initial(changed),changed.size,index,count,remove?'假':'真'].join(', ')+')')
          ops.push(...sync(changed,'真'))
          if (!remove) {
            const at = change[1]==='加入成员' ? length(changed) : index
            if (records.has(changed.type)) {
              const src = locate(item)
              if (!src || src.type!==changed.type) {
                report({file,line:i+1,column:1,code:'address.copy',message:'加入结构数组需要同类型结构变量'})
              } else ops.push(...copyRecord(locate(changed.name+' [1]')!,src,'('+at+' - 1) * '+changed.size))
            } else ops.push(writeColumn(changed,changed.managed![0],'('+at+' - 1) * '+changed.size,codeOnly(item,rewrite)))
          }
        }
        if (remove) ops.push('.如果真结束')
        lines[i]=ops.join('\n')
        continue
      }
      if (change && changed && changed.count !== undefined && !records.has(changed.type)) {
        const items = splitItems(change[3]).map((item) => codeOnly(item, rewrite))
        const head = changed.buffer + ', ' + initial(changed) + ', '
        if (change[1] === '删除成员' && items.length <= 2) {
          lines[i] = splice + ' (' + head + changed.size + ', ' + items[0] + ', ' + (items[1] || '1') + ', 假)'
          continue
        }
        if (change[1] === '插入成员' && items.length === 2) {
          lines[i] = insert(changed.type) + ' (' + head + items.join(', ') + ')'
          continue
        }
        if (change[1] === '加入成员' && items.length) {
          lines[i] = items
            .map((item) => insert(changed.type) + ' (' + head + length(changed) + ' + 1, ' + item + ')')
            .join('\n')
          continue
        }
      }
      const clear = /^\s*清除数组\s*[(（]\s*([^\s)）]+)\s*[)）]\s*(?:'.*)?$/.exec(lines[i])
      const empty = clear && vars.get(clear[1])
      if (empty && empty.count !== undefined) {
        lines[i] = [resize + ' (' + empty.buffer + ', ' + initial(empty) + ', ' + empty.size + ', 假, 0)', ...sync(empty,'假')].join('\n')
        continue
      }
      const redim = /^\s*重定义数组\s*[(（]\s*([^,，\s]+)\s*[,，]\s*([^,，]+)[,，]\s*(.+)[)）]\s*$/.exec(lines[i])
      const arr = redim && vars.get(redim[1])
      if (redim && arr && arr.count !== undefined) {
        const dims = splitItems(redim[3]).map(rewrite)
        if (!dims.length || dims.length > 3) {
          report({ file, line:i+1, column:1, code:'address.dimensions', message:'取址数组支持一至三维' })
          continue
        }
        const setShape = key('改维' + arr.type)
        const owners = arr.managed ?? []
        const params = owners.map((f,i) => '.参数 内持有'+i+', '+columnType(f.type)+', 参考 数组').join('\n')
        const republish = owners.map((f,i) => column(f.type,f)+'更新 (内持有'+i+', 内块, 内初, 内宽, '+f.offset+', 内留)').join('\n')
        if (!helpers.has(setShape)) helpers.set(setShape, `
.子程序 ${setShape}
.参数 内块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.参数 内留, 逻辑型
.参数 维数, 整数型
.参数 行数, 整数型
.参数 列数, 整数型
.参数 层数, 整数型
${params}
.局部变量 总数, 整数型
.局部变量 尾址, ${pointer}
.如果真 (行数 < 0 或 列数 < 0 或 层数 < 0 或 行数 > 2147483635 ＼ 内宽)
返回 ()
.如果真结束
总数 ＝ 行数
.如果真 ((维数 ≥ 2 且 列数 ＝ 0) 或 (维数 ＝ 3 且 层数 ＝ 0))
总数 ＝ 0
.如果真结束
.如果真 (列数 > 0)
.如果真 (总数 > 2147483635 ＼ 内宽 ＼ 列数)
返回 ()
.如果真结束
总数 ＝ 总数 * 列数
.如果真结束
.如果真 (层数 > 0)
.如果真 (总数 > 2147483635 ＼ 内宽 ＼ 层数)
返回 ()
.如果真结束
总数 ＝ 总数 * 层数
.如果真结束
${resize} (内块, 内初, 内宽, 内留, 总数)
尾址 ＝ 取变量数据地址 (内块) + 总数 * 内宽
写到内存 (行数, 尾址, 4)
写到内存 (列数, 尾址 + 4, 4)
写到内存 (层数, 尾址 + 8, 4)
${republish}
`)
        const keep = rewrite(redim[2])
        lines[i] = setShape+' ('+[arr.buffer,initial(arr),arr.size,keep,dims.length,dims[0],dims[1]??0,dims[2]??0,...owners.map(f=>f.owner)].join(', ')+')'
        continue
      }
      refresh.clear()
      const store = assignment.exec(lines[i])
      if (store && types.has(store[2])) {
        const rhs = store[3].split("'")[0].trim()
        const match = [...rhs.matchAll(address)][0]
        if (match && match[0] === rhs && locate(match[1])) {
          const message = addressAssignmentError(types.get(store[2])!, ptr === 4, store[2])
          if (message) report({ file, line: i + 1, column: 1, code: 'address.width', message })
        }
      }
      const duplicate = /^\s*复制数组\s*[(（]\s*([^,，\s]+)\s*[,，]\s*([^\s)）]+)\s*[)）]/.exec(lines[i])
      const to = vars.get(duplicate?.[1] ?? store?.[2] ?? '')
      const from = vars.get(duplicate?.[2] ?? store?.[3].trim() ?? '')
      if (to?.count !== undefined && from?.count !== undefined && to.type===from.type) {
        lines[i] = to===from ? '' : ['.如果真 (取变量地址 ('+to.buffer+') ≠ 取变量地址 ('+from.buffer+'))',...copyArray(to,from),'.如果真结束'].join('\n')
        continue
      }
      const literal = store && /^\s*[{｛](.*)[}｝]\s*$/.exec(store[3])
      const list = store && vars.get(store[2])
      if (literal && list && list.count !== undefined && !records.has(list.type)) {
        const items = splitItems(literal[1])
        lines[i] = [
          resize + ' (' + list.buffer + ', ' + initial(list) + ', ' + list.size + ', 假, ' + items.length + ')',
          ...sync(list, '假'),
          ...items.map(
            (item, n) =>
              list.managed ? writeColumn(list,list.managed[0],String(n*list.size),codeOnly(item,rewrite)) :
              typed(list.type, true) +
              ' (' +
              access +
              ' (' +
              list.buffer +
              ', 0, ' +
              n * list.size +
              ', ' +
              list.size +
              '), ' +
              codeOnly(item, rewrite) +
              ')',
          ),
        ].join('\n')
        continue
      }
      const dest = store && locate(store[2])
      if (store && dest?.member && (dest.indexed || dest.member.repeat)) {
        lines[i] = writeColumn(dest.v,dest.member,dest.offset,codeOnly(store[3],rewrite))
      } else if (store && dest?.member) {
        lines[i] = dest.member.owner + ' ＝ ' + codeOnly(store[3], rewrite)
        refresh.add(publish(dest.v, dest.member))
      } else if (store && dest?.aggregate && records.has(dest.type) && (dest.v.managed || dest.indexed || locate(store[3].trim())?.indexed)) {
        const src = locate(store[3].split("'")[0].trim())
        if (!src || src.type !== dest.type || !src.aggregate) {
          report({ file, line: i+1, column: 1, code: 'address.copy', message: '托管结构赋值需要相同类型的结构变量' })
          continue
        }
        lines[i] = ['.如果真 ('+dest.addr+' ≠ '+src.addr+' 且 '+src.addr+' ≠ 0 且 '+dest.addr+' ≠ 0)',...copyRecord(dest,src),'.如果真结束'].join('\n')
      } else if (store && dest && !dest.aggregate) {
        const rhs = store[3].replace(/“[^”]*”|"[^"]*"|'.*$/g, (m) => (m.startsWith("'") ? '' : m))
        lines[i] = store[1] + typed(dest.type, true) + ' (' + dest.addr + ', ' + codeOnly(rhs, rewrite) + ')'
      } else lines[i] = codeOnly(lines[i], rewrite)
      if (refresh.size) lines[i] += '\n' + [...refresh].join('\n')
    }
    for (const [line,updates] of pending) lines[line] += '\n' + [...updates].join('\n')
    if (prime.length) lines[lastDeclaration] += '\n' + [...locals,...prime].join('\n')
  }
  if (!used) return lines.join('\n')
  // Three private dimension words follow the public row-major payload.
  // A zero-length owner is uninitialized, a cleared array still has its trailer.
  const common = `
.子程序 ${shape}, 整数型
.参数 内存块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.参数 内维, 整数型
.参数 内默认, 整数型
.局部变量 内数, 整数型
.局部变量 内址, ${pointer}
内数 ＝ ${arrayLength} (内存块, 内初, 内宽)
.如果真 (内维 < 1 或 内维 > 3)
返回 (0)
.如果真结束
内址 ＝ 取变量数据地址 (内存块) + 内数 * 内宽
.如果真 (指针到整数 (内址) ＝ 0)
.如果真 (内数 ＝ 0)
返回 (0)
.如果真结束
.如果真 (内默认 ≥ 0)
返回 (内默认)
.如果真结束
.如果真 (内维 ＝ 1)
返回 (内数)
.如果真结束
返回 (0)
.如果真结束
返回 (指针到整数 (内址 + (内维 - 1) * 4))
.子程序 ${indexOf}, 整数型
.参数 内基, 整数型
.参数 内序, 整数型
.参数 内数, 整数型
.参数 内宽, 整数型
.如果真 (内基 < 0 或 内序 < 1 或 内序 > 内数)
返回 (-2147483647)
.如果真结束
返回 (内基 + (内序 - 1) * 内宽)
.子程序 ${arrayLength}, 整数型
.参数 内存块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.如果真 (取字节集长度 (内存块) ＝ 0 且 内初 ≥ 0)
内存块 ＝ 取空白字节集 (内初 + 12)
.如果真结束
返回 ((取字节集长度 (内存块) - 12) ＼ 内宽)
.子程序 ${access}, ${pointer}
.参数 内存块, 字节集, 参考
.参数 内初, 整数型
.参数 内移, 整数型
.参数 内宽, 整数型
.如果真 (取字节集长度 (内存块) ＝ 0 且 内初 ≥ 0)
内存块 ＝ 取空白字节集 (内初 + 12)
.如果真结束
.如果真 (内移 < 0 或 内移 > 取字节集长度 (内存块) - 内宽 - 12)
返回 (0)
.如果真结束
返回 (取变量数据地址 (内存块) + 内移)
.子程序 ${splice}, ${pointer}
.参数 内存块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.参数 内序, 整数型
.参数 内删, 整数型
.参数 内插, 逻辑型
.局部变量 内项数, 整数型
.局部变量 内前, 整数型
.局部变量 内后, 整数型
.局部变量 内新, 字节集
.局部变量 内增, 整数型
内项数 ＝ ${arrayLength} (内存块, 内初, 内宽)
.如果真 (内插)
内增 ＝ 1
.如果真结束
.如果真 (内序 < 1 或 内序 > 内项数 + 内增 或 内删 + 内增 < 1 或 内项数 + 内增 > 2147483635 ＼ 内宽)
返回 (0)
.如果真结束
.如果真 (内删 > 内项数 - 内序 + 1)
内删 ＝ 内项数 - 内序 + 1
.如果真结束
内前 ＝ (内序 - 1) * 内宽
内后 ＝ (内项数 - 内删) * 内宽 - 内前
内新 ＝ 取空白字节集 ((内项数 + 内增 - 内删) * 内宽 + 12)
.如果真 (内前 > 0)
写到内存 (内存块, 取变量数据地址 (内新), 内前)
.如果真结束
.如果真 (内后 > 0)
写到内存 (指针到字节集 (取变量数据地址 (内存块) + 内前 + 内删 * 内宽, 内后), 取变量数据地址 (内新) + 内前 + 内增 * 内宽, 内后)
.如果真结束
内存块 ＝ 内新
.如果真 (内增 ＝ 1)
返回 (取变量数据地址 (内存块) + 内前)
.如果真结束
返回 (0)
.子程序 ${resize}
.参数 内存块, 字节集, 参考
.参数 内初, 整数型
.参数 内宽, 整数型
.参数 内留, 逻辑型
.参数 内数, 整数型
.局部变量 内新, 字节集
.局部变量 内长, 整数型
.如果真 (内数 < 0 或 内数 > 2147483635 ＼ 内宽)
返回 ()
.如果真结束
内长 ＝ 内数 * 内宽
内新 ＝ 取空白字节集 (内长 + 12)
.如果真 (内留 且 内长 > 0 且 取字节集长度 (内存块) > 0)
写到内存 (指针到字节集 (取变量数据地址 (内存块), 取字节集长度 (内存块) - 12), 取变量数据地址 (内新), 内长)
.如果真结束
内存块 ＝ 内新
`
  return lines.join('\n') + common + [...helpers.values()].join('\n') + '\n'
}
