import { existsSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { inspectModule, MAX_MODULE_BYTES, moduleBytes, modulePath, moduleReference } from '../modules'
import type { NativeParsedProject } from './nativeProject'
import type { NativeProjectSnapshot } from './sections'

const gbk = new TextDecoder('gbk')
type IdRange = { start: number; count: number }

export type NativeModuleReference = {
  name: string
  path: string
  fileSize?: number
  ranges?: IdRange[]
}

/** ECDependenciesSection：v2 在文件时间之后增加一个转交标志。末尾两组数组按下标配对。 */
export function readNativeModuleReferences(snapshot: NativeProjectSnapshot): NativeModuleReference[] {
  const section = snapshot.sections.find(item => item.name === '易模块记录段')
  if (!section) return []
  const bytes = Buffer.from(section.data)
  const references: NativeModuleReference[] = []
  let offset = 0
  const readU32 = () => {
    if (offset + 4 > bytes.length) throw Error('易模块记录段不完整')
    const value = bytes.readUInt32LE(offset)
    offset += 4
    return value
  }
  const readBlock = () => {
    const length = readU32()
    if (length > bytes.length - offset) throw Error('易模块记录段长度无效')
    offset += length
    return bytes.subarray(offset - length, offset)
  }
  const readString = () => gbk.decode(readBlock()).replace(/\0+$/, '')
  const count = readU32()
  if (count > 1024) throw Error('易模块记录段引用数量异常')
  for (let index = 0; index < count; index++) {
    const version = readU32()
    if (version > 2) throw Error('不支持的易模块记录段版本 ' + version)
    const fileSize = readU32()
    readU32()
    readU32() // FILETIME
    if (version >= 2) readU32()
    const name = readString()
    const path = readString()
    const starts = readBlock()
    const counts = readBlock()
    if (starts.length !== counts.length || starts.length % 4) throw Error('易模块记录段 ID 列表无效')
    const ranges: IdRange[] = []
    for (let pos = 0; pos < starts.length; pos += 4) {
      const start = starts.readUInt32LE(pos)
      const count = counts.readUInt32LE(pos)
      if ((start & 0x00ffffff) + count > 0x01000000) throw Error('易模块记录段 ID 范围无效')
      if (count) ranges.push({ start, count })
    }
    if (!name && !path) throw Error('易模块记录段缺少模块名称和路径')
    references.push({ name, path, fileSize: fileSize || undefined, ranges })
  }
  return references
}

/** 优先按 .e 所在位置解析相对路径。移动工程后只回退到同目录的同名模块。 */
export function findReferencedModuleFile(eFilePath: string, reference: NativeModuleReference): string | undefined {
  const baseDir = dirname(eFilePath)
  const original = reference.path.replace(/\\/g, '/')
  const fileName = basename(original) || (reference.name.replace(/\.ec$/i, '') + '.ec')
  if (extname(fileName).toLowerCase() !== '.ec' || /[\\/:*?"<>|\x00-\x1f]/.test(fileName)) {
    throw Error('引用的模块文件名无效')
  }
  const candidates = new Set<string>()
  // 不按工程内嵌的 UNC、设备或盘符相对路径发起访问。
  if (original && !/^\/\/|^[a-z]:(?!\/)/i.test(original) && !/[:\x00-\x1f]/.test(original.replace(/^[a-z]:/i, ''))) {
    candidates.add(resolve(baseDir, original))
  }
  candidates.add(join(baseDir, fileName))
  let problem: string | undefined
  for (const candidate of candidates) {
    const stat = lstatSync(candidate, { throwIfNoEntry: false })
    if (!stat?.isFile()) continue
    if (stat.size > MAX_MODULE_BYTES) problem = '模块超过 32 MB'
    else if (reference.fileSize && stat.size !== reference.fileSize) problem = '模块大小与工程记录不符，请核对模块版本'
    else return candidate
  }
  if (problem) throw Error(problem)
  return undefined
}

export type ModuleInterface = {
  ranges: IdRange[]
  classes: Set<string>
  subroutines: Set<string>
  dllDeclares: Set<string>
  globals: Set<string>
  constants: Set<string>
  types: Set<string>
}

/** 从模块公开接口提取名称集合，用于剥离 .e 内由引用模块投射进来的声明。 */
export function moduleInterface(symbols: readonly { name: string; category: string }[], ranges: IdRange[] = []): ModuleInterface {
  const result: ModuleInterface = {
    ranges,
    classes: new Set(),
    subroutines: new Set(),
    dllDeclares: new Set(),
    globals: new Set(),
    constants: new Set(),
    types: new Set(),
  }
  for (const symbol of symbols) {
    if (!symbol.name) continue
    if (symbol.category === '类') result.classes.add(symbol.name)
    else if (symbol.category === '子程序') result.subroutines.add(symbol.name)
    else if (symbol.category === 'DLL命令') result.dllDeclares.add(symbol.name)
    else if (symbol.category === '全局变量') result.globals.add(symbol.name)
    else if (symbol.category === '数据类型') result.types.add(symbol.name)
    else if (symbol.category === '常量' || symbol.category === '资源') result.constants.add(symbol.name)
  }
  return result
}

// 同一段 ID 可以包含占位程序集和普通类，或常量、图片和声音。低 24 位是序号。
function idGroup(id: number) {
  const kind = id >>> 24
  if (kind === 0x49 || kind === 0x19) return 0x09
  if (kind === 0x28 || kind === 0x38) return 0x18
  return kind
}

function owns(module: ModuleInterface, id: number) {
  return !module.ranges.length || module.ranges.some(({ start, count }) => {
    const delta = (id & 0x00ffffff) - (start & 0x00ffffff)
    return idGroup(start) === idGroup(id) && delta >= 0 && delta < count
  })
}

/** 只剥离已成功引用的模块投射。即使同名也不能移除工程自身的声明、窗体或方法实现。 */
export function stripReferencedModuleDeclarations(project: NativeParsedProject, interfaces: readonly ModuleInterface[]) {
  if (!interfaces.length) return
  const methods = new Map(project.methods.map(method => [method.id, method]))
  const formClasses = new Set(project.forms?.map(form => form.classId))
  function projectedClass(module: ModuleInterface, klass: NativeParsedProject['classes'][number],
    members: (NativeParsedProject['methods'][number] | undefined)[]) {
    // 旧记录没有 ID 范围时，只接受完全由隐藏方法组成的占位声明。
    if (!module.ranges.length && (!members.length || !members.every(m => m && (m.flags & 0x80)))) return false
    if (klass.name === '__HIDDEN_TEMP_MOD__') {
      return members.every(m => m && module.subroutines.has(m.name))
    }
    return klass.baseClass !== 0 && module.classes.has(klass.name)
  }
  project.classes = project.classes.filter(klass => {
    if (klass.formId || formClasses.has(klass.id)) return true
    const members = klass.methods.map(id => methods.get(id))
    // 有些 .e 会连带保存模块类的完整方法体。ID 范围明确落在模块内时，
    // 以范围归属为准，不再用 hasCode / 类变量把模块类误判为工程自有声明。
    const ranged = interfaces.filter(module => module.ranges.length && owns(module, klass.id))
    if (ranged.length) return !ranged.some(module => projectedClass(module, klass, members))
    if (klass.variables.length) return true
    if (members.some(method => !method || method.hasCode)) return true
    return !interfaces.some(module => !module.ranges.length && projectedClass(module, klass, members))
  })
  // methods 仍用于表达式中的命令 ID 还原。其他声明同时检查各自的 Hidden 位和模块归属。
  function projected(item: { id: number; flags: number; name: string }, hidden: number,
    category: 'types' | 'dllDeclares' | 'globals' | 'constants') {
    return (item.flags & hidden) !== 0 && interfaces.some(m => m[category].has(item.name) && owns(m, item.id))
  }
  project.structs = project.structs.filter(item => !projected(item, 0x02, 'types'))
  project.dllDeclares = project.dllDeclares.filter(item => !projected(item, 0x04, 'dllDeclares'))
  project.globalVariables = project.globalVariables.filter(item => !projected(item, 0x200, 'globals'))
  project.constants = project.constants.filter(item => !projected(item, 0x04, 'constants'))
}

export function importReferencedModules(
  options: { eFilePath: string; projectDir: string; snapshot: NativeProjectSnapshot; compatibilityEnabled?: boolean },
  project: NativeParsedProject,
  warnings: string[],
): string[] {
  let references: NativeModuleReference[]
  try {
    references = readNativeModuleReferences(options.snapshot)
  } catch (error) {
    warnings.push((error instanceof Error ? error.message : String(error)) + '，已保留工程内嵌声明。')
    return []
  }
  if (!references.length) return []
  if (options.compatibilityEnabled === false) {
    warnings.push('模块引用表插件未启用，已保留工程内嵌声明。')
    return []
  }

  const loaded = new Map<string, { ref: string; api: ModuleInterface }>()
  const interfaces: ModuleInterface[] = []
  for (const reference of references) {
    try {
      const file = findReferencedModuleFile(options.eFilePath, reference)
      if (!file) throw Error('未找到引用的模块文件')
      const bytes = moduleBytes(file)
      const ref = moduleReference(file, bytes)
      const key = ref.toLowerCase()
      let cached = loaded.get(key)
      if (!cached) {
        const { info } = inspectModule(file, bytes)
        mkdirSync(join(options.projectDir, 'modules'), { recursive: true })
        const dest = modulePath(options.projectDir, ref)
        if (existsSync(dest)) {
          if (!moduleBytes(dest).equals(bytes)) throw Error('同名模块内容已改变')
        } else writeFileSync(dest, bytes, { flag: 'wx' })
        cached = { ref, api: moduleInterface(info.symbols) }
        loaded.set(key, cached)
      }
      // 同一模块可在不同记录里占用不同 ID 范围，文件和公开接口只需加载一份。
      interfaces.push({ ...cached.api, ranges: reference.ranges ?? [] })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      warnings.push('无法引用模块「' + (reference.path || reference.name) + '」：' + reason + '，已保留工程内嵌声明。')
    }
  }
  // 部分模块失配时，没有 ID 范围的旧记录无法区分同名声明来自哪个模块。
  const complete = interfaces.length === references.length
  stripReferencedModuleDeclarations(project, complete ? interfaces : interfaces.filter(item => item.ranges.length))
  return [...loaded.values()].map(item => item.ref)
}
