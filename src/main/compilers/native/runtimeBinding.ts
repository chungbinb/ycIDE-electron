import type { NativeLibraries } from './libraryBinding'
import { fail } from './diagnostic'
import { typeName, type NativeType, type RuntimeOperation, type TypedValue } from './ir'

export function runtimeValue(operation: RuntimeOperation, type: NativeType, ...args: TypedValue[]): TypedValue {
  return { type, value: { kind: 'runtime', operation, args, resultType: type } }
}

const one: TypedValue = { type: 'int', value: { kind: 'literal', value: 1 } }
const signatures = {
  取运行目录: ['directory', 'text'],
  取启动时间: ['tick', 'int'],
  删除文件: ['removeFile', 'bool', 'text'],
  取文本长度: ['length', 'int', 'text'],
  取代码: ['codePoint', 'int', 'text', 'int'],
  字符: ['character', 'text', 'int'],
  取文本左边: ['mid', 'text', 'text', 'int'],
  取文本中间: ['mid', 'text', 'text', 'int', 'int'],
  取文本右边: ['right', 'text', 'text', 'int'],
  寻找文本: ['find', 'int', 'text', 'text', 'int'],
  取字节集长度: ['byteLength', 'int', 'bytes'],
  取字节集左边: ['byteMid', 'bytes', 'bytes', 'int'],
  取字节集中间: ['byteMid', 'bytes', 'bytes', 'int', 'int'],
  取字节集右边: ['byteRight', 'bytes', 'bytes', 'int'],
  取字节集数据: ['readInt', 'int', 'bytes', 'int', 'int'],
  取空白字节集: ['blank', 'bytes', 'int'],
  读入文件: ['readFile', 'bytes', 'text'],
  文件是否存在: ['exists', 'bool', 'text'],
  写到文件: ['writeFile', 'bool', 'text', 'bytes'],
} as const satisfies Record<string, readonly [RuntimeOperation, NativeType, ...NativeType[]]>

export function hasRuntimeCommand(name: string, libraries: NativeLibraries): boolean {
  return libraries.commands.has(name) || name === '到文本' || name === '到字节集' || Object.prototype.hasOwnProperty.call(signatures, name)
}

export function bindRuntime(name: string, inputs: TypedValue[], location: string, libraries: NativeLibraries): TypedValue {
  const args = [...inputs]
  if (name === '到文本' || name === '到字节集') {
    if (args.length !== 1) fail(location, name + '需要 1 个参数', 'call.count')
    const [arg] = args
    if (arg.type === 'object') return fail(location, '支持库对象不能直接转换', 'call.type')
    if (arg.type === 'long' || arg.type === 'real') {
      if (name === '到字节集') return { type: 'bytes', value: arg.value }
      return runtimeValue('wideText', 'text', arg, { type: 'int', value: { kind: 'literal', value: Number(arg.type === 'real') } })
    }
    if (name === '到文本') {
      if (arg.type === 'text') return arg
      const conversion = { int: 'integerText', bool: 'booleanText', bytes: 'decode' } as const
      return runtimeValue(conversion[arg.type], 'text', arg)
    }
    if (arg.type === 'int' || arg.type === 'bool') return runtimeValue('integerBytes', 'bytes', arg)
    // 文本按 UTF-8 保存；导入工程（代码页 936）需要在后续阶段改走 GBK 编码，故先留标记。
    if (arg.type === 'text') return runtimeValue('textBytes', 'bytes', arg)
    return { type: 'bytes', value: arg.value }
  }
  const [operation, result, ...types] = libraries.commands.get(name) ?? signatures[name as keyof typeof signatures]
  if ((name === '取代码' || name === '寻找文本' || name === '取字节集数据') && args.length === types.length - 1) args.push(one)
  if (args.length !== types.length && !(name === '写到文件' && args.length > types.length)) {
    fail(location, '「' + name + '」需要 ' + types.length + ' 个参数，实际传入 ' + args.length + ' 个', 'call.count')
  }
  for (const [index, input] of args.entries()) {
    const expected = types[Math.min(index, types.length - 1)]
    if (expected==='int' && (input.type==='real'||input.type==='long') && ['字符','取文本中间','取文本左边','取文本右边','XP风格'].includes(name)) {
      args[index]=runtimeValue('narrowInt','int',input,{type:'int',value:{kind:'literal',value:Number(input.type==='real')}})
      continue
    }
    if (input.type !== expected) {
      fail(location, '「' + name + '」第 ' + (index + 1) + ' 个参数需要' + typeName[expected] + '，实际为' + typeName[input.type], 'call.type')
    }
  }
  if (name === '取文本左边' || name === '取字节集左边') args.splice(1, 0, one)
  if (name === '取字节集数据') {
    const dataType = args[1].value
    if (dataType.kind !== 'literal' || ![1,2,3,7].includes(dataType.value)) {
      fail(location, '取字节集数据需要有效的类型常量', 'call.type')
    }
    // 易语言逻辑型使用 4 字节，按整数读取并保留参考位置的递增。
    const reader = dataType.value===7?'readInt':(['readByte', 'readShort', 'readInt'] as const)[dataType.value - 1]
    const zero: TypedValue = { type: 'int', value: { kind: 'literal', value: 0 } }
    const index = args[2]
    const value = index.value.kind === 'address'
      ? runtimeValue(reader, 'int', args[0], zero, index)
      : runtimeValue(reader, 'int', args[0], index, zero)
    if(dataType.value===7)return {type:'bool',value:{kind:'binary',operator:'!=',left:value.value,right:zero.value}}
    return value
  }
  if (name === '写到文件' && args.length > 2) {
    const data = args.slice(1).reduce((left, right) => runtimeValue('concat', 'bytes', left, right))
    return runtimeValue(operation, result, args[0], data)
  }
  return runtimeValue(operation, result, ...args)
}
