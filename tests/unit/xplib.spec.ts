import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('xplib', 'XP风格切换')

describe('XP风格界面库', () => {
  it('1 条命令已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(1)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译运行 probe，验证视觉样式 ABI', () => {
    lib.probe(['-lcomctl32', '-luxtheme'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证 XP风格', async () => {
    const lines = await lib.run()
    expect(lines.join('\n')).toMatch(/^1$/)
  }, 140000)
})
