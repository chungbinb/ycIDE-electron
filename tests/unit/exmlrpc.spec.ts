import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('exmlrpc', '本机问答')

describe('远程服务支持库', () => {
  it('服务 13 个方法和客户端 9 个方法分属各自类型', () => {
    const methods = lib.info().commands.filter(c => !c.isHidden)
    expect(methods.filter(c => c.ownerTypeName === '远程服务')).toHaveLength(13)
    expect(methods.filter(c => c.ownerTypeName === '请求客户端')).toHaveLength(9)
  })

  it.skipIf(!canBuild)('使用系统分配的本机端口传输中文和带零字节的字节集', async () => {
    expect(await lib.run()).toEqual(['1  “收到：你好，ycIDE”', '1  3'])
  }, 120000)

  it.skipIf(!canBuild)('拒绝参数不匹配的回调子程序', async () => {
    const built = await lib.build(lib.source.replace('.参数 消息, 整数型', '.参数 消息, 文本型'))
    expect(built.result.success).toBe(false)
    expect(built.errors).toContain('处理消息”需要一个整数型参数')
  }, 90000)

  it.skipIf(!canBuild)('本机三客户端并发，验证超时后迟到消息、异步回调、二进制分包和停止重启', () => {
    lib.probe(['-lws2_32'])
  }, 140000)

  it.skipIf(!canBuild)('接入全部 22 个公开方法，区分同名消息回调和变量输出', async () => {
    const program = lib.source
      .replace('.局部变量 回复, 字节集', [
        '.局部变量 回复, 字节集', '.局部变量 名单, 整数型, , "0"', '.局部变量 地址, 文本型',
        '调试输出 (服务.置线程池大小 (1, 2), 服务.取客户数 ())',
      ].join('\n'))
      .replace('用户.断开 ()', [
        '调试输出 (服务.取客户数 (), 服务.取客户数组 (名单))',
        '调试输出 (取数组成员数 (名单), 服务.取客户IP (名单 [1], 地址))', '调试输出 (地址)',
        '调试输出 (用户.异步发送文本 (“无效”), 用户.异步发送字节集 (回复))',
        '服务.断开连接 (名单 [1])', '用户.断开 ()',
      ].join('\n'))
      .replace('.局部变量 数据, 字节集', [
        '.局部变量 数据, 字节集', '.局部变量 编号, 整数型', '服务.取客户句柄 (消息, 编号)',
      ].join('\n'))
      .replace('服务.停止 ()', [
        '用户.连接 (服务.实际端口, “127.0.0.1”, 假, ＆返回消息)', '用户.断开 ()', '服务.停止 ()',
      ].join('\n')) + [
        '', '.子程序 返回消息', '.参数 消息, 整数型', '.局部变量 接收者, 请求客户端',
        '.局部变量 数据, 字节集', '.局部变量 内容, 文本型', '接收者.取消息类型 (消息)',
        '接收者.取返回文本 (消息, 内容)', '接收者.取返回字节集 (消息, 数据)', '',
      ].join('\n')
    for (const c of lib.info().commands.filter(c => !c.isHidden)) expect(program).toContain('.' + c.name + ' (')
    expect(await lib.run(program)).toEqual([
      '1  -1', '1  “收到：你好，ycIDE”', '1  3', '1  1', '1  1', '“127.0.0.1”', '0  0',
    ])
  }, 120000)
})
