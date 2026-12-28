import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('erawsock', '离线读报头')
const writeSource = readFileSync(resolve('examples/erawsock/构造报头.eyc'), 'utf8')

describe('第 14 项 网络通讯支持库二', () => {
  it('提供报头构造与已有数据解析，逐条区分两个所属类型', () => {
    const commands = lib.info().commands
    const ready = commands.filter(c => !c.interfaceOnly && !c.isHidden)
    expect(ready.map(c => c.commandIndex)).toEqual([2, 3, 4, 7, 8, 9, 13, 14, 17, 18, 19])
    expect(ready.filter(c => c.name.startsWith('取')).every(c => c.params[1].isVariable)).toBe(true)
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

  it.skipIf(!canBuild)('构造 IP/ICMP/以太网/ARP 报头并计算校验和', async () => {
    expect(await lib.run(writeSource)).toEqual([
      '69  “192.0.2.10”  “192.0.2.20”  63170',
      '8  63438',
      '0  65486',
      '“AA:BB:CC:DD:EE:FF”  2048  1  1',
    ])
  }, 120000)
})
