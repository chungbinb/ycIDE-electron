import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('dp1', '数据摘要与压缩')

describe('数据操作支持库一', () => {
  it('7 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(7)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译运行 probe，验证压缩往返/MD5/加解密/RSA', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证压缩往返与数据摘要', async () => {
    // 调试输出：MD5(hello ycIDE)、还原等于原文(1)
    const lines = await lib.run()
    expect(lines.join('\n')).toMatch(/6002cdaed008cfa78fac2efead1bf243/)
  }, 140000)
})
