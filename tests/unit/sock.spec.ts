import { once } from 'node:events'
import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('sock', '本机数据报')

describe('第 15 项 网络通讯', () => {
  it('保留 19 项公开命令及可选逻辑型输出参数', () => {
    const visible = lib.info().commands.filter(c => !c.isHidden)
    expect(visible.filter(c => !c.interfaceOnly)).toHaveLength(19)
    const inputs = visible.filter(c => c.name === '接收')
    expect(inputs).toHaveLength(3)
    for (const cmd of inputs) expect(cmd.params.at(-1)).toMatchObject({ optional: true, isVariable: true, type: '逻辑型' })
  })

  it.skipIf(!canBuild)('在本机的动态端口上检查 TCP 双客户端、分批接收、超时、关闭、UDP 及空数据报', () => {
    lib.probe(['-lws2_32', '-liphlpapi'])
  }, 140000)

  it.skipIf(!canBuild)('IDE 编译并运行本机数据报示例，验证 UTF-8、零字节和来源端口', async () => {
    expect(await lib.run()).toEqual(['“127.0.0.1”  1  “本机消息”', '3  0  255'])
  }, 120000)

  it.skipIf(!canBuild)('IDE 编译的 TCP 客户端可与本机 Node 服务器交换 UTF-8 和二进制消息', async () => {
    const expected = Buffer.from('本机测试')
    let received = Buffer.alloc(0)
    const local = createServer(socket => {
      socket.on('data', data => {
        received = Buffer.concat([received, data])
        if (received.length >= expected.length) socket.end(Buffer.from([255, 0, 42]))
      })
    })
    local.listen(0, '127.0.0.1')
    await once(local, 'listening')
    try {
      const address = local.address()
      if (!address || typeof address === 'string') throw Error('缺少本机端口')
      const output = await lib.run(`.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 客户, 网络客户端
.局部变量 原文, 文本型
.局部变量 数据, 字节集
.局部变量 成功, 逻辑型
原文 ＝ “本机测试”
调试输出 (客户.连接 (“127.0.0.1”, ${address.port}))
调试输出 (客户.发送 (原文, 2000))
数据 ＝ 客户.接收 (2000, 成功)
调试输出 (成功, 取字节集长度 (数据), 数据 [1], 数据 [2], 数据 [3])
调试输出 (客户.断开 ())
`)
      expect(output).toEqual(['1', '1', '1  3  255  0  42', '1'])
      expect(received).toEqual(expected)
    } finally {
      local.close()
    }
  }, 120000)

  it.skipIf(!canBuild)('全局函数、TCP 和省略接收状态均可从 IDE 调用', async () => {
    const output = await lib.run(`.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 服务, 网络服务器
.局部变量 客户, 网络客户端
.局部变量 地址, 文本型, , "0"
.局部变量 数据, 字节集
.局部变量 成功, 逻辑型
地址 ＝ 取本机IP ()
调试输出 (取文本长度 (取本机名 ()) ＞ 0, 取数组成员数 (地址) ＞ 0)
调试输出 (服务.启动 (-1), 服务.监听 (-1), 服务.取客户端口 (123), 服务.取客户IP (123))
数据 ＝ 服务.接收 (123, -1, 成功)
调试输出 (成功, 服务.发送 (123, 456, 1000), 服务.断开连接 (123), 服务.停止 ())
调试输出 (客户.连接 (“127.0.0.1”, 0), 客户.发送 (数据, -1), 客户.断开 ())
数据 ＝ 客户.接收 (-1)
调试输出 (取字节集长度 (数据))
`)
    expect(output).toEqual(['1  1', '0  -1  -1  “”', '0  0  0  0', '0  0  0', '0'])
  }, 120000)
})
