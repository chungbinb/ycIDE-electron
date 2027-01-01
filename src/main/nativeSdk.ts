import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { readLibraryFile } from '../../sdk/native/yclib.mjs'
import { collectDeclarations, nativeType } from './compilers/native/declarations'
import type { Library, Method } from './compilers/native/bridge'

// Reserved only inside the application's distribution directory. Installed and
// custom directories cannot claim an exemption through a manifest field.
const reserved = new Set((
  'bmpoperate btdownload cncalendar cncnv cnvpe codestyleedit commobj console deelxregex downlib dp1 eapi ecalc echartbar ' +
  'ecompress edatastructure edb edirectx edroptarget eexcel2000 egrid eimgconverter einterprocess emmedia enetintercept ' +
  'eoalib eppt2000 erawsock espeechengine esslayer ethread eui eui-poc evectoraframe eword2000 exmlparser exmlrpc extmenu ' +
  'figures htmlview iconv iext iext2 iext3 iext5 iext6 internet isapi javalib jedi krnln mysql ogrelib opengl phonecortrol ' +
  'pop3 portio regex script shell shellex sock spec sqlite3 sqlitedb twain vclbase webview2 wnet xplib ycplugin ycui'
).split(' '))
export const isBundledId = (id: string) => reserved.has(id.toLowerCase())

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

// Inspect PE headers and exported code without executing DllMain in the IDE.
function exportsOf(b: Buffer, x86 = false): Set<string> {
  const table = x86 ? 96 : 112
  const bad = x86 ? '需要有效的 Windows x86 DLL' : '需要有效的 Windows x64 DLL'
  check(b.length >= 64 && b.readUInt16LE(0) === 0x5a4d, bad)
  const pe = b.readUInt32LE(60)
  const opt = pe + 24
  check(opt + 120 <= b.length && b.readUInt32LE(pe) === 0x4550 &&
    b.readUInt16LE(pe + 4) === (x86 ? 0x14c : 0x8664) && (b.readUInt16LE(pe + 22) & 0x2000) &&
    b.readUInt16LE(opt) === (x86 ? 0x10b : 0x20b) && b.readUInt32LE(opt + table - 4) > 0, bad)
  const count = b.readUInt16LE(pe + 6)
  const start = opt + b.readUInt16LE(pe + 20)
  check(count <= 96 && start >= opt + 120 && start + count * 40 <= b.length, bad)
  function offset(rva: number, size: number, executable = false) {
    for (let i = start; i < start + count * 40; i += 40) {
      const delta = rva - b.readUInt32LE(i + 12)
      if (delta < 0 || delta + size > b.readUInt32LE(i + 16)) continue
      const addr = b.readUInt32LE(i + 20) + delta
      check(addr + size <= b.length && (!executable || (b.readUInt32LE(i + 36) & 0x20000000)), bad)
      return addr
    }
    throw new Error('DLL 导出地址越界')
  }
  const rva = b.readUInt32LE(opt + table), size = b.readUInt32LE(opt + table + 4)
  check(rva && size >= 40, 'DLL 缺少导出表')
  const d = offset(rva, 40)
  const n = b.readUInt32LE(d + 24), m = b.readUInt32LE(d + 20)
  check(n > 0 && n <= 65536 && m <= 65536, bad)
  const symbols = offset(b.readUInt32LE(d + 32), n * 4)
  const ordinals = offset(b.readUInt32LE(d + 36), n * 2)
  const funcs = offset(b.readUInt32LE(d + 28), m * 4)
  const names = new Set<string>()
  for (let i = 0; i < n; i++) {
    const pos = offset(b.readUInt32LE(symbols + i * 4), 1)
    const end = b.subarray(pos, pos + 256).indexOf(0)
    if (end < 0) continue
    const name = b.toString('latin1', pos, pos + end)
    if (!['yc_invoke', 'yc_abi_v1', 'yc_register'].includes(name)) continue
    const idx = b.readUInt16LE(ordinals + i * 2)
    check(idx < m, bad)
    const target = b.readUInt32LE(funcs + idx * 4)
    check(target && (target < rva || target >= rva + size), '禁止转发导出 ' + name)
    offset(target, 1, true)
    names.add(name)
  }
  return names
}

type Json = Record<string, unknown>
function record(v: unknown, key: string): Json {
  check(v && typeof v === 'object' && !Array.isArray(v), key + ' 必须为对象')
  return v as Json
}
function list(v: unknown, key: string) {
  check(Array.isArray(v), key + ' 必须为数组')
  return v.map((part, i) => record(part, key + '[' + i + ']'))
}
function identifier(v: unknown, key: string) {
  check(typeof v === 'string' && /^[\p{L}_][\p{L}0-9_]*$/u.test(v) && !(v in Object.prototype), key + ' 名称无效')
  return v
}
function flag(v: unknown, key: string) {
  check(v === undefined || typeof v === 'boolean', key + ' 必须为布尔值')
  return Number(!!v)
}
const scalars = new Set(['整数型','逻辑型','文本型','字节集','长整数型','双精度小数型','日期时间型'])
export interface SdkPackage { id: string; adapter: Library; sourceText?: string; bytes: Buffer; targets: Partial<Record<'x86'|'x64',Buffer>>; fingerprint: string }
export interface SdkReference { directory: string; fingerprint?: string }

export function readSdkPackage(directory: string, id = basename(directory)): SdkPackage {
  if (/\.yclib$/i.test(directory) && !lstatSync(directory).isDirectory()) {
    const archive = readLibraryFile(directory)
    return validateSdkPackage(archive.id, archive.files)
  }
  return validateSdkPackage(id, undefined, directory)
}

export function validateSdkPackage(id: string, entries?: Map<string, Buffer>, directory = ''): SdkPackage {
  try {
    check(/^[a-z][a-z0-9_]{0,47}$/.test(id) && !isBundledId(id) && !(id in Object.prototype), '库 ID 无效或与内置库冲突')
    check(entries || lstatSync(directory).isDirectory(), '库目录不能使用链接')
    const dll = 'yc-' + id + '-v1.dll'
    const manifest = id + '.commands.ycmd.json'
    const files = entries ? [...entries.keys()] : readdirSync(directory)
    check(files.includes(manifest), '缺少 ' + manifest)
    function read(name: string, limit: number) {
      check(files.includes(name), '缺少 ' + name)
      if (entries) {
        const bytes = entries.get(name)!
        check(bytes.length > 0 && bytes.length <= limit, name + ' 大小不合法')
        return bytes
      }
      const path = join(directory, name)
      const stat = lstatSync(path)
      check(stat.isFile() && stat.size > 0 && stat.size <= limit, name + ' 大小或文件类型不合法')
      return readFileSync(path)
    }
    const source = read(manifest, 4 * 1024 * 1024)
    const doc = record(JSON.parse(source.toString('utf8')), manifest)
    check(doc.contractVersion === '1.0' && doc.nativeAbi === 1 && (doc.target === 'windows-x64' || doc.target === 'windows-x86' || doc.target === 'windows'), '需要 YCMD 1.0、nativeAbi 1 和 Windows 目标')
    check(doc.library === id && typeof doc.libraryVersion === 'string' && doc.libraryVersion.trim() &&
      typeof doc.libraryDisplayName === 'string' && doc.libraryDisplayName.trim(), '库标识、名称或版本无效')
    check(!doc.interfaceOnly && !doc.commandId && !doc.windowUnitsOnly, '不接受旧版清单或仅接口库')
    flag(doc.loadByDefault, 'loadByDefault')
    function windowsOnly(doc: Json) {
      check(doc.supportedPlatforms === undefined || (Array.isArray(doc.supportedPlatforms) &&
        doc.supportedPlatforms.length === 1 && doc.supportedPlatforms[0] === 'windows'), 'ABI v1 只支持 Windows')
    }
    windowsOnly(doc)
    const implementations = record(doc.implementations, 'implementations')
    const win = record(implementations.windows, 'implementations.windows')
    const isSource = win.language === 'yc-source-v1'
    const entry = isSource ? id + '.eyc' : dll
    check(Object.keys(implementations).length === 1 && win.entry === entry &&
      (isSource ? doc.target === 'windows' && !win.x86 && !win.sources : win.language === 'yc-abi-v1' && doc.target !== 'windows'),
      '实现必须为 yc-abi-v1 的 ' + dll + ' 或 yc-source-v1 的 ' + id + '.eyc')
    const x86 = doc.target === 'windows-x86'
    const companion = win.x86 === undefined ? undefined : record(win.x86,'implementations.windows.x86')
    const file32 = 'yc-' + id + '-v1-x86.dll'
    if (companion) check(!x86 && companion.entry === file32, 'x86 附加实现必须为 '+file32)
    const allowed = new Set([manifest, entry])
    if (companion) allowed.add(file32)
    for (const src of list(win.sources ?? [], 'sources')) {
      const name = src.entry
      check(typeof name === 'string' && /^[\w-][\w.-]*\.(cpp|hpp|h|c)$/.test(name) && !allowed.has(name), '附带源码名称无效或重复')
      allowed.add(name)
      check(createHash('sha256').update(read(name, 8 * 1024 * 1024)).digest('hex') === src.sha256, name + ' SHA-256 不匹配')
    }
    check(files.every(f => allowed.has(f)), '只允许标准清单和声明的 DLL、源码')
    const bytes = read(entry, (isSource ? 4 : 128) * 1024 * 1024)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    check(win.sha256 === sha256, entry + ' SHA-256 不匹配')
    const targets:SdkPackage['targets'] = isSource ? {} : x86 ? { x86:bytes } : { x64:bytes }
    function dllExports(file: string, data: Buffer, is32: boolean) {
      try { return exportsOf(data, is32) }
      catch (error) { throw new Error(file + ' ' + (error instanceof Error ? error.message : String(error))) }
    }
    const exports = isSource ? undefined : dllExports(entry,bytes,x86)
    let exports32:Set<string>|undefined
    if(companion){
      const data=read(file32,128*1024*1024)
      check(companion.sha256===createHash('sha256').update(data).digest('hex'),file32+' SHA-256 不匹配')
      exports32=dllExports(file32,data,true)
      targets.x86=data
    }
    const adapter: Library = { dll, sha256, external: true, constructors: Object.create(null), methods: [], units: [], properties: [], constants: [] }
    const operations = new Set<number>()
    const symbols = new Set<string>()
    function unique(key: string) {
      check(!symbols.has(key), '重复声明 ' + key)
      symbols.add(key)
    }
    function op(v: unknown, name: string) {
      check(typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 0x7fffffff && !operations.has(v), name + ' 操作号无效或重复')
      operations.add(v)
      return v
    }
    const owners = new Set<string>()
    for (const [group, controls] of [['dataTypes', false], ['windowUnits', true]] as const) {
      for (const entry of list(doc[group] ?? [], group)) {
        const name = identifier(entry.name, group)
        check(!owners.has(name) && !scalars.has(name) && name !== '无返回值', '类型重复或保留 ' + name)
        owners.add(name)
        if (controls) {
          check(!entry.nonVisual && !entry.topLevel && !entry.runtimeType, 'ABI v1 只支持 Win32 子控件')
          unique('unit:' + identifier(entry.englishName, '控件 englishName'))
          const cls = identifier(entry.className, 'className')
          unique('class:' + cls.toLowerCase())
          check(cls.startsWith('yc_' + id + '_'), '窗口类名需以 yc_' + id + '_ 开头')
          const style = entry.style ?? 0
          check(typeof style === 'number' && Number.isInteger(style) && style >= 0 && style <= 0x7fffffff, '控件 style 无效')
          for (const e of list(entry.events ?? [], 'events')) {
            check(e.name === '被单击' && !list(e.args ?? [], 'args').length && !e.returnType, 'ABI v1 仅支持无参数被单击事件')
            unique(name + '.被单击')
          }
          adapter.units!.push({ name, className: cls, style, click: symbols.has(name + '.被单击') })
        } else {
          check(!entry.isEnum && !entry.isWindowUnit, '不支持枚举对象或混用窗口类型 ' + name)
          adapter.constructors[name] = op(entry.constructorOp, name)
        }
        for (const prop of list(entry[controls ? 'properties' : 'members'] ?? [], '属性')) {
          const field = identifier(prop.name, '属性')
          unique(name + '.' + field)
          const type = identifier(controls ? prop.typeName : prop.type, field)
          if (controls) check(['文本型', '整数型', '逻辑型'].includes(type) && field !== '标题', '控件自定义属性只支持文本、整数、逻辑类型，标题由窗口管理')
          check(scalars.has(type) && !prop.isArray, '属性类型无效 ' + field)
          adapter.properties!.push({ owner: name, name: field, type, read: op(prop.readOp, field),
            write: prop.writeOp === undefined ? 0 : op(prop.writeOp, field) })
        }
      }
    }
    for (const c of list(doc.constants ?? [], 'constants')) {
      const name = identifier(c.name, '常量')
      unique('#' + name)
      check((c.type === 'text' && typeof c.value === 'string') ||
        (c.type === 'number' && typeof c.value === 'number' && (c.value | 0) === c.value), '常量值无效 ' + name)
      adapter.constants!.push([name, c.type, String(c.value)])
    }
    const commands = list(doc.commands, 'commands')
    check(commands.length || adapter.units!.length, '没有命令或窗口组件')
    for (const c of commands) {
      const name = identifier(c.displayName, '命令')
      windowsOnly(c)
      check((c.category === undefined || typeof c.category === 'string') && (c.summary === undefined || typeof c.summary === 'string'), name + ' 分类或说明无效')
      const owner = c.ownerTypeName === undefined ? '' : identifier(c.ownerTypeName, name)
      check(!owner || owners.has(owner), '未知所属类型 ' + owner)
      unique(owner + '.' + name)
      check(typeof c.commandId === 'string' && c.commandId.startsWith(id + '.'), name + ' commandId 不匹配')
      unique('id:' + identifier(c.commandId.slice(id.length + 1), 'commandId'))
      check(!c.implementations && !c.interfaceOnly && !c.isHidden && !c.aliases && !c.isSection && c.__section === undefined, name + ' 不允许覆盖实现或隐藏签名')
      const ret = identifier(c.returnType, name)
      const array = ret.endsWith('数组')
      const base = array ? ret.slice(0, -2) : ret
      check(ret === '无返回值' || scalars.has(base) || Object.prototype.hasOwnProperty.call(adapter.constructors, base), name + ' 返回类型不支持')
      const params: Method['params'] = []
      const seen = new Set<string>()
      for (const p of list(c.params, name + '.params')) {
        const key = identifier(p.name, name)
        check(p.description === undefined || typeof p.description === 'string', key + ' 说明无效')
        const type = identifier(p.type, key)
        check(!seen.has(key) && !p.repeatable && (scalars.has(type) || Object.prototype.hasOwnProperty.call(adapter.constructors, type)), name + ' 参数不支持或重复 ' + key)
        seen.add(key)
        const ref = flag(p.isVariable, 'isVariable'), arr = flag(p.isArray, 'isArray')
        check(!ref || arr || scalars.has(type), key + ' 对象不支持引用替换')
        params.push([type, flag(p.optional, 'optional'), ref, arr])
      }
      check(params.length <= 64, name + ' 参数过多')
      adapter.methods.push({ owner, name, op: op(c.nativeOp, name), params, ret: base, array, table: false })
    }
    let sourceText: string | undefined
    if (isSource) {
      check(!owners.size && !adapter.constants!.length, '源码 v1 仅支持公开子程序')
      sourceText = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const { ordered } = collectDeclarations([[entry, sourceText]])
      check(ordered.length === commands.length, '源码子程序和命令数量不符')
      const byName = new Map(ordered.map(fn => [fn.name, fn]))
      for (const method of adapter.methods) {
        const fn = byName.get(method.name)
        check(fn && fn.exported && fn.name !== '_启动子程序' && !method.array && !fn.resultObject &&
          fn.resultType === nativeType(method.ret) && fn.parameters.length === method.params.length &&
          fn.parameters.every((p, i) => {
            const [type, opt, ref, arr] = method.params[i]
            return !p.generic && !p.procedure && p.type === nativeType(type) && p.optional === !!opt && p.byRef === !!ref && p.array === !!arr
          }), method.name + ' 源码签名与清单不一致')
      }
    }
    if (exports) for (const symbol of ['yc_abi_v1', 'yc_invoke', ...(adapter.units!.length ? ['yc_register'] : [])]) {
      if(exports32)check(exports32.has(symbol),file32+' 缺少导出 '+symbol)
      check(exports.has(symbol), entry + ' 缺少导出 ' + symbol)
    }
    return { id, adapter, bytes, targets, sourceText, fingerprint: createHash('sha256').update(source).digest('hex') }
  } catch (err) {
    throw new Error('第三方支持库「' + id + '」加载失败，' + (err instanceof Error ? err.message : String(err)))
  }
}
