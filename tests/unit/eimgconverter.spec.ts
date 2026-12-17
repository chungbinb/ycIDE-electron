import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('eimgconverter', '图像转换')

describe('图像格式转换支持库', () => {
  it('10 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(10)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译运行 probe，验证 BMP 复制与 PPM/PGM 真实转换', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证转换失败路径', async () => {
    const lines = await lib.run()
    expect(lines.join('\n')).toMatch(/^1$/)
  }, 140000)
})
