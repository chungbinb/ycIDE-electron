import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('iconv', '编码往返')

describe('编码转换支持库', () => {
  it('4 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(4)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it('输出参数变量登记正确：编码转换.执行结果、编码转换_转换.执行结果', () => {
    const variables = lib.info().commands.flatMap(c => (c.params || []).filter(p => p.isVariable).map(p => `${c.name}.${p.name}`))
    expect(variables.sort()).toEqual(['编码转换.执行结果', '编码转换_转换.执行结果'].sort())
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证字节集 ABI 与转换正确性', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证字节集转换与输出参数写回', async () => {
    const lines = await lib.run()
    // 调试输出：成功(1)、字节集长度(3)、三字节(228,184,173) —— GBK {214,208}("中") -> UTF-8
    expect(lines.join('\n')).toMatch(/1\s+3\s+228\s+184\s+173/)
  }, 140000)
})
