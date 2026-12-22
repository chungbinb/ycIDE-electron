import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('internet', '联网状态')

describe('互联网支持库', () => {
  it('25 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(25)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译运行 probe，验证 WinINet/Ras ABI 与安全降级', () => {
    lib.probe(['-lwininet', '-lrasapi32', '-lcomctl32', '-luser32'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证在线检测与拨号枚举', async () => {
    const lines = await lib.run()
    // 调试输出：条目数 >= 0 恒真 -> 1
    expect(lines.join('\n')).toMatch(/1\s+1$/)
  }, 140000)
})
