import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('edroptarget', '拖放注册')

describe('拖放支持库', () => {
  it('2 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(2)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证 OLE 拖放注册/撤销', () => {
    lib.probe(['-Ilib/edroptarget/include', '-lole32', '-loleaut32', '-lshell32'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证对象命令可编译执行', async () => {
    const lines = await lib.run()
    // 无效句柄注册失败 -> 0（假）
    expect(lines.join('\n')).toMatch(/0|假/)
  }, 140000)
})
