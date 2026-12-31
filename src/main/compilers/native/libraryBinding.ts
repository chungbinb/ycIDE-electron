import { adapters, type Library } from './bridge'
import commands from '../../../../lib/cncnv/cncnv.commands.ycmd.json'
import constants from '../../../../lib/cncnv/cncnv.constants.json'
import xp from '../../../../lib/xplib/xplib.commands.ycmd.json'
import xpConstants from '../../../../lib/xplib/xplib.constants.json'
import iconv from '../../../../lib/iconv/iconv.commands.ycmd.json'
import encodings from '../../../../lib/iconv/iconv.constants.json'
import { nativeType } from './declarations'
import type { NativeType, RuntimeOperation } from './ir'

type Signature = readonly [RuntimeOperation, NativeType, ...NativeType[]]
export interface NativeLibraries {
  // 保留工程声明集合，避免已加载的同名类型或命令改变原有绑定。
  enabled: ReadonlySet<string>
  available: ReadonlySet<string>
  useSpec: (name: string) => boolean
  fallbackCommands: ReadonlyMap<string, Library>
  commands: Map<string, Signature>
  reals: Map<string, number>
  integers: Map<string, number>
  texts: Map<string, string>
  optionalOutputs: Map<string, number>
}

// 以稳定的 commandId 选择机器码实现。公开名称、参数和常量来自同一份支持库清单。
// 每个操作的参数和返回值必须与原生实现的 ABI 一致。
const operations = new Map<string, Signature>([
  ['xplib.SetXP', ['xpStyle', 'bool', 'int']],
  ['iconv.iconv', ['iconvConvert', 'bytes', 'bytes', 'text', 'text', 'bool']],
  ['iconv.iconv_open', ['iconvOpen', 'int', 'text', 'text']],
  ['iconv.iconv_iconv', ['iconvRun', 'bytes', 'int', 'bytes', 'bool']],
  ['iconv.iconv_close', ['iconvClose', 'bool', 'int']],
  ['cncnv.CNCnv', ['cnConvert', 'text', 'text', 'int']],
])
const catalogs = [{ commands, constants }, { commands: xp, constants: xpConstants }, { commands: iconv, constants: encodings }]

export function bindLibraries(enabled: ReadonlySet<string>, loaded: readonly string[] = [], references?: () => Set<string>): NativeLibraries {
  const available = new Set([...enabled, ...loaded.map(id => id.toLowerCase())])
  const fallbackCommands = new Map<string, Library>()
  let specBuffers: boolean | undefined
  function useSpec(name: string): boolean {
    if (enabled.has('spec')) return true
    if (!available.has('spec')) return false
    if (name === '写到内存' && enabled.has('commobj')) return false
    // 指针到字节集也是核心库命令。只有用到 spec 内存句柄的工程才需要它的兼容实现。
    if (name !== '指针到字节集') return true
    if (specBuffers === undefined) {
      const used = references?.()
      specBuffers = ['取变量地址', '取变量数据地址', '申请内存'].some(command => used?.has(command))
    }
    return specBuffers
  }
  const result: NativeLibraries = { enabled, available, useSpec, fallbackCommands, commands: new Map(), integers: new Map(), reals: new Map(), texts: new Map(), optionalOutputs: new Map() }
  const hasConstant = (name: string) => result.integers.has(name) || result.reals.has(name) || result.texts.has(name)
  for (const { commands, constants } of catalogs) {
    if (!available.has(commands.library)) continue
    for (const command of commands.commands) {
      const operation = operations.get(command.commandId)
      if (!operation) continue
      const type = nativeType(command.returnType)
      const args = command.params.map(p => nativeType(p.type))
      const output = operation[0] === 'iconvConvert' || operation[0] === 'iconvRun' ? args.length - 1 : -1
      if (type !== operation[1] || args.length !== operation.length - 2 ||
          command.params.some((p, i) => {
            const byRef = 'isVariable' in p && p.isVariable === true
            return p.optional !== (i === output) || byRef !== (i === output) || args[i] !== operation[i + 2]
          })) {
        throw new Error('原生支持库签名不兼容：' + command.commandId)
      }
      if (output >= 0) result.optionalOutputs.set(command.displayName, output)
      result.commands.set(command.displayName, operation)
    }
    for (const item of constants.constants) {
      if (item.type === 'text') result.texts.set(item.name, item.value)
      const value = Number(item.value)
      if (item.type === 'number' && Number.isInteger(value) && (value | 0) === value) {
        result.integers.set(item.name, value)
      }
    }
  }
  function bindConstants(adapter: Library, fallback: boolean) {
    for (const [name, type, value] of adapter.constants ?? []) {
      if (fallback && hasConstant(name)) continue
      if (type === 'text') result.texts.set(name, value)
      else if (Number.isInteger(Number(value))) result.integers.set(name, Number(value) | 0)
      else if (Number.isFinite(Number(value))) result.reals.set(name,Number(value))
    }
  }
  for (const [id, adapter] of Object.entries(adapters)) {
    if (id === 'krnln' || enabled.has(id)) bindConstants(adapter, false)
  }
  // 与 IDE 的命令表一样按加载顺序查找。只有实际调用的命令才会生成运行库依赖。
  for (const id of available) {
    if (id === 'krnln' || enabled.has(id) || !Object.prototype.hasOwnProperty.call(adapters, id)) continue
    const adapter = adapters[id]
    bindConstants(adapter, true)
    for (const method of adapter.methods) {
      if (method.owner) continue
      for (const name of [method.name, ...method.aliases ?? []]) {
        if (!fallbackCommands.has(name)) fallbackCommands.set(name, adapter)
      }
    }
  }
  return result
}
