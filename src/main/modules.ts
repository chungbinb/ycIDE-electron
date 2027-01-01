import { openIndex } from './ycIndex'
import { readBundle } from './ycBundle'
import { readYec } from './yec'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { ModuleInfo, ModuleSymbol } from '../shared/modules'
import { parseNativeProjectSnapshot } from './eproject/sections'
import { createNameResolver, dataTypeName, methodToText, parseNativeProject, type NativeVariableInfo } from './eproject/nativeProject'

export function moduleReference(path: string, bytes: Buffer): string {
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const ext = extname(path)
  return 'modules/' + basename(path, ext).replace(/-[a-f0-9]{12}$/, '') + '-' + id + ext
}

export function modulePath(root: string, ref: string): string {
  if (!/^modules\/[^\\/:*?"<>|\r\n]+[.](ec|e|ycm|yec)$/i.test(ref)) throw Error('模块路径无效，请重新添加模块')
  const folder = join(root, 'modules')
  if (!lstatSync(folder).isDirectory()) throw Error('模块目录不能是链接')
  return join(root, ref)
}

export const MAX_MODULE_BYTES = 32 * 1024 * 1024

export function moduleBytes(path: string): Buffer {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > MAX_MODULE_BYTES) throw Error('模块必须是 32 MB 以内的普通文件')
  return readFileSync(path)
}

// 精易 10.3.5 的旧实现统计 LF，最后一个字符不是 LF 时还要计入末行。
const jingyi = new Set([
  'b25c2d8561b6be3a677bc512b8d16e094b082b34aae1880ad490c0220cb179b2',
  '90530f39465a53d932c5408f85bb7dfef36dd4eada44c7f60ccf392738bf415a',
])
const countLines = [
  '.子程序 文本_取行数, 整数型, 公开', '.参数 文本, 文本型',
  '.局部变量 行数, 整数型', '.局部变量 位置, 整数型',
  '行数 = 0', '位置 = 1',
  '.判断循环首 (位置 <= 取文本长度 (文本))',
  '.如果真 (取代码 (文本, 位置) = 10)', '行数 = 行数 + 1', '.如果真结束',
  '位置 = 位置 + 1', '.判断循环尾 ()',
  '.如果真 (位置 > 1)', '.如果真 (取代码 (文本, 位置 - 1) != 10)',
  '行数 = 行数 + 1', '.如果真结束', '.如果真结束', '返回 (行数)',
].join('\n')

function symbol(name: string, category: string, description = ''): ModuleSymbol {
  return { name, category, description, params: [], ownerTypeName: '', returnType: '', callable: false }
}

function readModuleMetadata(data?: Uint8Array): ModuleInfo['metadata'] {
  if (!data) return
  const bytes = Buffer.from(data)
  const decoder = new TextDecoder('gbk')
  let offset = 0
  const fields: string[] = []
  for (let index = 0; index < 10; index++) {
    if (offset + 4 > bytes.length) return
    const size = bytes.readUInt32LE(offset)
    offset += 4
    if (size > bytes.length - offset) return
    fields.push(decoder.decode(bytes.subarray(offset, offset + size)).replace(/\0+$/, ''))
    offset += size
  }
  if (offset + 8 > bytes.length) return
  return { name: fields[0], description: fields[1], author: fields[2],
    version: bytes.readUInt32LE(offset) + '.' + bytes.readUInt32LE(offset + 4) }
}

export function inspectModule(path: string, bytes: Buffer, indexOnly=false) {
  const ext = extname(path).toLowerCase()
  const info: ModuleInfo = { path, name: basename(path, extname(path)), symbols: [], dependencies: [] }
  const bodies = new Map<string, string>()
  if (ext === '.ycm' || ext === '.yec') {
    const indexed=ext==='.yec'?openIndex(bytes,info):undefined
    if(indexed && indexOnly)return {info,bodies}
    const decoded:ModuleInfo=indexed?{path,name:info.name,symbols:[],dependencies:[]}:info
    const bundle=readBundle(decoded,indexed?.image??bytes,ext==='.yec',indexOnly)
    if(indexed)indexed.verify(decoded)
    if(bundle)return {info,bodies,bundle}
    let source = ext === '.yec' ? readYec(bytes) : new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n').trim()
    const header = /^\.模块版本 2\n\.版本 ([23])\n\.模块信息 ([^\n]+)\n/.exec(source)
    if(header) {
      info.language=header[1]==='3'?3:2
      const meta=JSON.parse(header[2])
      if(meta?.name) {
        if(![meta.name,meta.version,meta.author,meta.description].every(v=>typeof v==='string')) throw Error('模块信息无效')
        info.metadata=meta
      }
      source='.模块版本 1\n'+source.slice(header[0].length)
    }
    if (!source.startsWith('.模块版本 1\n')) throw Error('需要 .模块版本 1 声明')
    const chunks = source.split(/^(?=\.子程序\s)/m)
    if (chunks.shift()?.trim() !== '.模块版本 1' || !chunks.length) throw Error('缺少模块子程序')
    for (const part of chunks) {
      const [head, ...lines] = part.trim().split('\n')
      const [name, result, visibility, ...doc] = head.slice(4).split(/[,，]/).map(s => s.trim())
      if (!/^[\p{L}_][\p{L}\d_]*$/u.test(name) || name === '_启动子程序' || bodies.has(name) || visibility !== '公开' ||
          lines.some(line => /^\s*\.(?:程序集|版本|支持库|全局变量|DLL命令|子程序|常量|数据类型)/.test(line))) {
        throw Error('模块仅允许名称唯一的公开子程序，声明无效 ' + head)
      }
      const item = symbol(name, '子程序', doc.join(','))
      if (indexOnly && ext === '.ycm') item.publicSource = part.trim()
      item.returnType = result
      item.callable = true
      for (const line of lines.filter(line => /^\s*\.参数\s/.test(line))) {
        const [arg, type, flags = '', , comment = ''] = line.trim().slice(3).split(/[,，]/).map(s => s.trim())
        item.params.push({ name: arg, type: type || '整数型', optional: flags.includes('可空'), isArray: flags.includes('数组'), isVariable: flags.includes('参考'), description: comment })
      }
      info.symbols.push(item)
      bodies.set(name, part.trim())
    }
    return { info, bodies }
  }
  const snapshot = parseNativeProjectSnapshot(bytes)
  if (!snapshot.hasProgramSection || !['.ec', '.e'].includes(ext)) throw Error('缺少易语言程序段')
  info.metadata = readModuleMetadata(snapshot.sections.find(section => section.name === '用户信息段')?.data)
  const model = parseNativeProject(snapshot, ext === '.ec')
  if (model.warnings.length) throw Error(model.warnings.join('；'))
  const resolve = createNameResolver(model)
  const type = (id: number) => dataTypeName(id, resolve)
  const params = (args: NativeVariableInfo[]) => args.map(p => ({
    name: p.name, description: p.comment, type: type(p.dataType) || '整数型',
    isVariable: !!(p.flags & 2), optional: !!(p.flags & 4), isArray: !!(p.flags & 8),
  }))
  const owners = new Map(model.classes.map(c => [c.id, c]))
  info.dependencies = model.supportLibraries.map(s => s.split('\r').pop() || s)
  const isJingyi1035 = jingyi.has(createHash('sha256').update(bytes).digest('hex'))
  if (isJingyi1035) {
    info.name = '精易模块 v10.3.5'
    bodies.set('文本_取行数', countLines)
    for (const body of `.子程序 文本_取空白文本, 文本型, 公开
.参数 文本长度, 整数型
.局部变量 空白, 文本型
空白 = “”
.计次循环首 (文本长度)
空白 = 空白 + “ ”
.计次循环尾 ()
返回 (空白)
.子程序 文本_颠倒, 文本型, 公开
.参数 欲转换文本, 文本型
.参数 带有中文, 逻辑型, 可空
.局部变量 结果, 文本型
.局部变量 索引, 整数型
结果 = “”
.计次循环首 (取文本长度 (欲转换文本), 索引)
结果 = 取文本中间 (欲转换文本, 索引, 1) + 结果
.计次循环尾 ()
返回 (结果)`.split(/^(?=\.子程序 )/m)) {
      bodies.set(body.slice(5, body.indexOf(',')), body)
    }
    for (const method of model.methods) {
      if (['运算_象素到厘米', '运算_厘米到象素', '运算_求阶乘'].includes(method.name)) {
        const body = methodToText(method, resolve, model.supportLibraries).replace(/^\.参数 象素值$/m, '.参数 象素值, 整数型')
        bodies.set(method.name, body)
      }
    }
  }
  // 辅助信息段2以 8 字节记录类 ID 和标志。成员公开不代表所属类也公开。
  const section = snapshot.sections.find(s => s.name === '辅助信息段2')
  const exportsByClass = new Map<number, number>()
  if (section) {
    const bytes = Buffer.from(section.data)
    if (bytes.length % 8) throw Error('类公开信息段长度无效')
    for (let offset = 0; offset < bytes.length; offset += 8) {
      exportsByClass.set(bytes.readInt32LE(offset), bytes.readUInt32LE(offset + 4))
    }
  }
  const classes = new Set<string>()
  for (const m of model.methods) {
    if (!(m.flags & 8) || !m.name) continue
    const owner = owners.get(m.classId)
    const member = owner && owner.baseClass !== 0
    if (member && (!owner.name || (section && !((exportsByClass.get(owner.id) ?? 0) & 1)))) continue
    const ownerTypeName = member ? owner.name : ''
    if (ownerTypeName) classes.add(ownerTypeName)
    info.symbols.push({ ...symbol(m.name, member ? '类方法' : '子程序', m.comment), ownerTypeName,
      params: params(m.parameters), returnType: type(m.returnDataType), sourceAvailable:m.name!=='_启动子程序', callable: !member && bodies.has(m.name) })
  }
  for (const name of classes) info.symbols.push(symbol(name, '类'))
  for (const t of model.structs) if (t.flags & 1) info.symbols.push({
    ...symbol(t.name, '数据类型', t.comment),
    members: t.members.map(m => ({ name: m.name, type: type(m.dataType) || '整数型', description: m.comment })),
  })
  for (const t of model.constants) {
    if (!(t.flags & 2)) continue
    if (t.resourceKind) {
      const resourceType = t.resourceKind === 'image' ? '图片' : '声音'
      info.symbols.push({ ...symbol(t.name, '资源', t.comment), resourceType, resourceSize: t.resourceBytes?.length ?? 0 })
    } else info.symbols.push(symbol(t.name, '常量', t.comment))
  }
  for (const t of model.globalVariables) if (t.flags & 256) info.symbols.push({ ...symbol(t.name, '全局变量', t.comment), returnType: type(t.dataType) })
  for (const t of model.dllDeclares) if (t.flags & 2) info.symbols.push({ ...symbol(t.name, 'DLL命令', t.comment), params: params(t.parameters), returnType: type(t.returnDataType) })
  info.symbols = info.symbols.filter(s => s.name)
  if (!info.symbols.length) throw Error('模块中没有可识别的公开接口')
  // The EC writer supplies stable internal names to unnamed private classes.
  // Match those names when indexing so their methods never mask core commands.
  const classNames=new Set(model.classes.filter(c=>c.baseClass!==0).map(c=>resolve(c.id)))
  return { info, bodies, source:{snapshot,classNames,isJingyi1035,extension:ext as '.e' | '.ec'} }
}
