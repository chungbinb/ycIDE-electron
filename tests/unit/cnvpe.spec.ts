import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('cnvpe', '数据转换')

describe('可执行文件数据转换支持库', () => {
  it('命令已从仅接口标记为已实现，输出参数登记正确', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(1)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
    const variables = commands.flatMap(c => (c.params || []).filter(p => p.isVariable).map(p => `${c.name}.${p.name}`))
    expect(variables).toEqual(['转换可执行文件数据.转换结果'])
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证字节集 ABI 与确定性转换', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证命令可编译链接执行', async () => {
    const lines = await lib.run()
    expect(lines.join('\n')).toMatch(/0|8/)
  }, 140000)
})
