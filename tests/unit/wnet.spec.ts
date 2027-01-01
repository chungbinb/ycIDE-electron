import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('wnet', '网络查询')

describe('局域网操作支持库', () => {
  it('12 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(12)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it('文本型输出变量登记正确', () => {
    const variables = lib.info().commands.flatMap(c => (c.params || []).filter(p => p.isVariable && p.type === '文本型').map(p => `${c.name}.${p.name}`))
    expect(variables.sort()).toEqual([
      '取共享资源.取得的资源', '取所有主机名.取得的主机名',
      '取资源路径.取得的资源路径', '取资源路径.取得的连接名称', '取资源路径.取得的相对路径',
    ].sort())
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证 WNet API 封装不崩溃', () => {
    lib.probe(['-Ilib/wnet/include', '-include', 'tests/fixtures/wnet-offline.hpp', '-lmpr'])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证对象命令与文本输出参数可编译执行', async () => {
    const lines = await lib.run()
    // 数量>=0 -> 1；错误信息在此环境为空文本。重点是对象命令+文本输出参数编译链跑通。
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.join('\n')).toMatch(/1/)
  }, 140000)
})
