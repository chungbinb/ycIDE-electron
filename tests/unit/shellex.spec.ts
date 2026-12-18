import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('shellex', '指针与热键')

describe('扩展功能支持库一', () => {
  it('15 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(15)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译运行 probe，验证指针/热键/拖放安全路径 ABI', () => {
    lib.probe(['-lcomctl32', '-lshell32'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证取指针地址', async () => {
    const lines = await lib.run()
    expect(lines.join('\n')).toMatch(/^1$/)
  }, 140000)
})
