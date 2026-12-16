import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('portio', '端口查询')

describe('端口访问支持库', () => {
  it('4 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(4)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证降级语义与数组返回 ABI', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证端口读入与整数型数组返回可编译执行', async () => {
    const lines = await lib.run()
    // 调试输出：端口读入恒 0、查询并口返回空数组（成员数 0）
    expect(lines.join('\n')).toMatch(/0\s+0/)
  }, 140000)
})
