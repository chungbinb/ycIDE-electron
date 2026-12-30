import type { Library } from './bridge'
import { nativeType } from './declarations'
import type { NativeSlot } from './ir'

// Other getters may touch devices, controls or remote services. Defer them
// until the user explicitly requests a read or writes a value.
const eager = new Set('字体 字段信息 字段信息类型 Sqlite字段信息 打印设置信息 字符格式 段落格式 调色板单元 矩形 矩形数据 三维向量 四维向量 平面 显示模式信息 文件版本信息 像素格式 线程池信息 对方信息'.split(' '))
export const debugCodes = { int: 'i', bool: 'b', long: 'l', real: 'd', text: 't', bytes: 'x' }

export function debugProperties(name: string, owner: string, library: Library, source?: NativeSlot, control = 0) {
  const entries: { tag: string; source?: NativeSlot; bridge?: string }[] = []
  for (const field of library.properties ?? []) {
    if (field.owner !== owner || (!field.read && !field.write)) continue
    const type = field.type === '颜色' ? 'int' : nativeType(field.type)
    const code = field.type === '小数型' ? 'f' : type && type !== 'object' ? debugCodes[type] : 'o'
    const mode = !control && eager.has(owner) && code !== 'o' ? '-2' : '-3'
    const tag = [code + mode, field.read || 0, field.write || 0, control, library.dll].join(':')
    entries.push({ bridge: library.dll, tag: tag + '|' + name + '.' + field.name + '|' + field.type, source })
  }
  return entries
}
