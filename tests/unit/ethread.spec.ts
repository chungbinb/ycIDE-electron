import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('ethread', '线程与许可证')

describe('多线程支持库Ex', () => {
  it('32 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(32)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译运行 probe，验证临界区/线程/线程池 ABI', () => {
    lib.probe(['-lwinpthread'])
  }, 180000)

  it.skipIf(!canBuild)('经 IDE 编译链验证启动线程写回句柄', async () => {
    const lines = await lib.run()
    expect(lines[0]).toMatch(/^1\s+1$/)
    expect(lines[1]).toMatch(/^1$/)
  }, 180000)
})
