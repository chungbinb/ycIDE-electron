import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('extmenu', '菜单图片')

describe('超级菜单支持库', () => {
  it('3 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(3)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证菜单操作与图片缓存', () => {
    lib.probe(['-Ilib/extmenu/include'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证对象命令与字节集参数可编译执行', async () => {
    const lines = await lib.run()
    // 置侧条图片返回缓存字节数 6
    expect(lines.join('\n')).toMatch(/6/)
  }, 140000)
})
