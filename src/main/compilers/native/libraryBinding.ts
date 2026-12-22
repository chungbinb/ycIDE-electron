import { adapters } from './bridge'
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
  enabled: ReadonlySet<string>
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

export function bindLibraries(enabled: ReadonlySet<string>): NativeLibraries {
  const result: NativeLibraries = { enabled, commands: new Map(), integers: new Map(), reals: new Map(), texts: new Map(), optionalOutputs: new Map() }
  for (const { commands, constants } of catalogs) {
    if (!enabled.has(commands.library)) continue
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
  for (const [id, adapter] of Object.entries(adapters)) {
    if (id !== 'krnln' && !enabled.has(id)) continue
    for (const [name, type, value] of adapter.constants ?? []) {
      if (type === 'text') result.texts.set(name, value)
      else if (Number.isInteger(Number(value))) result.integers.set(name, Number(value) | 0)
      else if (Number.isFinite(Number(value))) result.reals.set(name,Number(value))
    }
  }
  return result
}
