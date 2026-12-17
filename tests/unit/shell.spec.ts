import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('shell', '系统目录查询')

describe('操作系统界面功能支持库', () => {
  it('9 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(9)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证系统目录与快捷方式 ABI', () => {
    lib.probe(['-lshell32', '-lole32', '-luuid'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证查询系统特殊目录', async () => {
    // 调试输出：临时目录、系统目录均非空 -> 两个 1
    const lines = await lib.run()
    expect(lines.join('\n')).toMatch(/^1\s+1$/)
  }, 140000)
})
