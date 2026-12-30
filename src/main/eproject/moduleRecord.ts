import { existsSync, lstatSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { NativeProjectSnapshot } from './sections'
import { createNameResolver, type NativeParsedProject } from './nativeProject'

const gbk = new TextDecoder('gbk')

export type NativeModuleReference = {
  name: string
  path: string
  fileSize?: number
}

/** 读取 .e「易模块记录段」：易语言保存工程时写入的被引用模块名与原始路径。 */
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
  const readString = () => {
    const length = readU32()
    if (length > bytes.length - offset) throw Error('易模块记录段字符串无效')
    const value = gbk.decode(bytes.subarray(offset, offset + length)).replace(/\0+$/, '')
    offset += length
    return value
  }
  const skipBlock = () => {
    const length = readU32()
    if (length > bytes.length - offset) throw Error('易模块记录段数据无效')
    offset += length
  }
  try {
    const count = readU32()
    if (count > 1024) return []
    for (let index = 0; index < count; index += 1) {
      readU32() // 记录版本（实测为 2）
      const fileSize = readU32()
      readU32()
      readU32()
      readU32() // 时间戳/校验/保留
      const name = readString()
      const path = readString()
      skipBlock()
      skipBlock()
      if (name || path) references.push({ name, path, fileSize: fileSize || undefined })
    }
  } catch {
    return []
  }
  return references
}

/** 按工程记录的原路径、同目录同名文件依次查找被引用模块。 */
export function findReferencedModuleFile(eFilePath: string, reference: NativeModuleReference): string | undefined {
  const baseDir = dirname(eFilePath)
  const original = reference.path.replace(/\\/g, '/')
  const extension = extname(original)
  const candidates = [
    reference.path,
    join(baseDir, basename(original)),
    join(baseDir, reference.name + extension),
    join(baseDir, reference.name + '.ec'),
  ]
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      if (existsSync(candidate) && lstatSync(candidate).isFile()) return candidate
    } catch {
      // 忽略无效路径，继续尝试下一个候选
    }
  }
  return undefined
}

export type ModuleInterface = {
  classes: Set<string>
  subroutines: Set<string>
  dllDeclares: Set<string>
  globals: Set<string>
  constants: Set<string>
  types: Set<string>
}

/** 从模块公开接口提取名称集合，用于剥离 .e 内由引用模块投射进来的声明。 */
export function moduleInterface(symbols: readonly { name: string; category: string }[]): ModuleInterface {
  const result: ModuleInterface = {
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

const interfaceKeys: (keyof ModuleInterface)[] = ['classes', 'subroutines', 'dllDeclares', 'globals', 'constants', 'types']

/**
 * 去掉 .e 中由引用模块投射进来的公开声明（模块类、__HIDDEN_TEMP_MOD__ 占位程序集、
 * DLL 命令、全局变量、常量与数据类型），只保留工程自身的程序集与资源。
 */
export function stripReferencedModuleDeclarations(project: NativeParsedProject, interfaces: readonly ModuleInterface[]): number {
  if (!interfaces.length) return 0
  const merged: ModuleInterface = {
    classes: new Set(),
    subroutines: new Set(),
    dllDeclares: new Set(),
    globals: new Set(),
    constants: new Set(),
    types: new Set(),
  }
  for (const item of interfaces) for (const key of interfaceKeys) for (const name of item[key]) merged[key].add(name)
  const resolve = createNameResolver(project)
  const removedClassIds = new Set<number>()
  for (const klass of project.classes) {
    const name = resolve(klass.id)
    if (merged.classes.has(name)) {
      removedClassIds.add(klass.id)
      continue
    }
    if (name === '__HIDDEN_TEMP_MOD__') {
      const methods = project.methods.filter(method => method.classId === klass.id)
      if (methods.length && methods.every(method => merged.subroutines.has(method.name))) removedClassIds.add(klass.id)
    }
  }
  project.classes = project.classes.filter(klass => !removedClassIds.has(klass.id))
  // 保留 methods 用于名称解析：工程源码里对模块命令的调用仍要还原成模块命令名，
  // 才能被模块引用表（linkModules）识别；这些方法不会生成程序集文件（只遍历 classes）。
  if (project.forms) project.forms = project.forms.filter(form => !removedClassIds.has(form.classId))
  project.structs = project.structs.filter(item => !merged.types.has(resolve(item.id)))
  project.dllDeclares = project.dllDeclares.filter(item => !merged.dllDeclares.has(resolve(item.id)))
  project.globalVariables = project.globalVariables.filter(item => !merged.globals.has(resolve(item.id)))
  project.constants = project.constants.filter(item => !merged.constants.has(resolve(item.id)))
  return removedClassIds.size
}
