import { fail } from './diagnostic'
import { identifier } from './declarations'

export interface DllCommand {
  dll: string
  entry: string
  result: string
  params: { type: string; ref: boolean; optional: boolean; array: boolean }[]
}

// Keep unused declarations out of the PE import table. Only a bound call
// needs a compatible ABI and a resolvable export on the target machine.
export function readDllCommands(file: string, source: string, commands: Map<string, DllCommand>) {
  let current: DllCommand | undefined
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line || line.startsWith("'") || /^\.版本\s+2$/.test(line)) continue
    const location = file + ':' + (index + 1)
    const match = /^\.(DLL命令|参数)\s+(.+)$/i.exec(line)
    if (!match) fail(location, 'DLL 声明格式错误')
    const [name, type = '', third = '', fourth = ''] = match[2].split(/[,，]/, 4).map(v => v.trim().replace(/^"(.*)"$/, '$1'))
    if (/^DLL/i.test(match[1])) {
      if (!identifier.test(name) || commands.has(name)) fail(location, '无效或重复的 DLL 命令名「' + name + '」')
      const dll = third && !third.includes('.') ? third + '.dll' : third
      current = { dll, entry: fourth || name, result: type === '无返回值' ? '' : type, params: [] }
      commands.set(name, current)
    } else {
      if (!current) fail(location, '参数缺少所属 DLL 命令')
      current.params.push({ type: type || '整数型', ref: /传址|参考/.test(third), optional: third.includes('可空'), array: third.includes('数组') || !!fourth })
    }
  }
}
