import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('erawsock', '离线读报头')

describe('第 14 项 网络通讯支持库二', () => {
  it('只提供已有数据的解析，逐条区分两个所属类型', () => {
    const commands = lib.info().commands
    const ready = commands.filter(c => !c.interfaceOnly && !c.isHidden)
    expect(ready.map(c => c.commandIndex)).toEqual([7, 8, 9, 17, 18, 19])
    expect(ready.every(c => c.params[1].isVariable)).toBe(true)
    expect(ready.filter(c => c.name === '取IP报头').map(c => c.ownerTypeName)).toEqual(['原始套接字', 'ARP协议'])
  })

  it.skipIf(!canBuild)('离线检查字段、字节序、可变首部长度、截断与错误帧', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译运行，坏数据清空上次的结果', async () => {
    expect(await lib.run()).toEqual(['“192.0.2.10”  “192.0.2.20”  28', '42  7', '0'])
    const rejected = await lib.build(lib.source + '\n解析.关闭 ()\n')
    expect(rejected.result.success).toBe(false)
    expect(rejected.errors).toContain('尚无运行时实现')
  }, 120000)
})
