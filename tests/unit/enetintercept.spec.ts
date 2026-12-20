import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('enetintercept', '网络数据读写')

it.skipIf(!canBuild)('网络数据读写通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(["3  “A B”  66","2","0"])
}, 150000)

it.skipIf(!canBuild)('IPv4 输出、边界检查与含中文的 UTF-8 往返', async () => {
  const program = lib.source.split('包体.从字节集')[0] + `
.局部变量 甲, 字节型
.局部变量 乙, 字节型
.局部变量 丙, 字节型
.局部变量 丁, 字节型
.局部变量 端口, 整数型
地址.置族 (2)
地址.置IP端口 (192, 0, 2, 1, 65535)
地址.取IP端口 (甲, 乙, 丙, 丁, 端口)
调试输出 (甲, 乙, 丙, 丁, 端口)
调试输出 (包体.分配 (-1))
包体.从文本分配 (“测试”)
调试输出 (包体.到文本 (), 包体.取长度 (), 包体.取数据 (6, 值))
`
  expect(await lib.run(program)).toEqual(['192  0  2  1  65535', '0', '“测试”  6  0'])
}, 150000)

it.skipIf(!canBuild)('读取本地调用者和安装状态，不修改 Winsock 目录', async () => {
  const lines = await lib.run(lib.source.split('.局部变量')[0] + `
.局部变量 当前, 调用者信息
.局部变量 服务, 网络服务安装
.局部变量 组件, 网截
调试输出 (当前.取进程标识 () > 0, 当前.取线程标识 () > 0)
调试输出 (当前.取进程名 ())
调试输出 (服务.是否已安装 (), 组件.取版本 ())
`)
  expect(lines[0]).toBe('1  1')
  expect(lines[1]).toMatch(/\.exe”$/i)
  const [present, version] = lines[2].split('  ').map(Number)
  expect(present).toBe(Number(version > 0))
  const blocked = await lib.build(lib.source.split('.局部变量')[0] + '.局部变量 组件, 网截\n组件.打开 ()\n')
  expect(blocked.result.success).toBe(false)
  expect(blocked.errors).toContain('尚无运行时实现')
}, 150000)
