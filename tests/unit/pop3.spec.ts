import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { demoMailbox } from '../../examples/pop3/本机邮箱.mjs'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('pop3', '本机收信')
const commands: string[] = []
const server = demoMailbox((name: string) => commands.push(name))
let port: number
beforeAll(async () => {
  if (!canBuild) return
  await new Promise<void>((done, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => { port = server.address().port; done() })
  })
})
afterAll(() => { if (server.listening) server.close() })

const program = `.版本 2
.程序集 程序集1
.程序集变量 取消, 逻辑型
.程序集变量 回调次数, 整数型

.子程序 _启动子程序
.局部变量 邮件, 邮件信息
.局部变量 附件, 附件信息, , "0"
.局部变量 大小, 整数型, , "0"
.局部变量 序号, 文本型, , "0"
.局部变量 编号, 文本型
.局部变量 字节数, 整数型
.局部变量 数量, 整数型
.局部变量 总量, 整数型

调试输出 (设置代理服务器 (0, “”, 0, “”, “”))
调试输出 (注册邮件接收回调函数 (&接收进度))
调试输出 (连接收信服务器 (“127.0.0.1”, 19110, “demo”, “demo”))
获取邮件信息 (数量, 总量)
获取邮件大小 (, 大小, 数量)
获取邮件大小 (1, 字节数)
调试输出 (数量, 取数组成员数 (大小), 字节数 ＝ 大小 [1], 总量 ＝ 大小 [1] ＋ 大小 [2])
接收邮件序号 (, 序号)
接收邮件序号 (2, 编号)
调试输出 (序号 [1], 序号 [2], 编号)
邮件 ＝ 接收邮件 (1)
调试输出 (邮件.取主题 (), 邮件.取发件人名称 (), 邮件.取发件人地址 (), 邮件.取回复地址 ())
调试输出 (邮件.取文本内容 (), 邮件.取超文本内容 (), 邮件.取附件个数 ())
调试输出 (取年份 (邮件.取日期 ()), 取文本长度 (邮件.取原始信息 ()) ＞ 200)
附件 ＝ 邮件.取附件 ()
调试输出 (附件 [1].取类型 (), 附件 [1].取文件名 (), 附件 [1].取大小 (), 附件 [1].取编码方式 ())
调试输出 (附件 [1].取名称 (), 附件 [1].取是否嵌入式附件 (), 取字节集长度 (附件 [1].取数据 ()))
调试输出 (接收邮件前几行 (2, 1).取主题 ())
取消 ＝ 真
邮件 ＝ 接收邮件 (2)
调试输出 (取邮件错误信息 (), 邮件.取主题 ())
取消 ＝ 假
邮件 ＝ 接收邮件 (2)
调试输出 (邮件.取发件人名称 (), 取文本左边 (邮件.取文本内容 (), 3), 取文本长度 (邮件.取文本内容 ()))
调试输出 (删除邮件 (2))
获取邮件信息 (数量, 总量)
调试输出 (数量)
调试输出 (复位邮件 ())
获取邮件信息 (数量, 总量)
调试输出 (数量, 回调次数 ＞ 0)
调试输出 (注册邮件接收回调函数 (0))
断开收信服务器 ()

.子程序 接收进度, 逻辑型
.参数 类型, 整数型
.参数 序号, 整数型
.参数 本次字节数, 整数型
回调次数 ＝ 回调次数 ＋ 1
.如果真 (取消 且 类型 ＝ #命令类型.接收邮件)
    返回 (假)
.如果真结束
返回 (真)
`

describe('邮件接收支持库', () => {
  it.skipIf(!canBuild)('校验多段文件名、内嵌附件原始字节、编码和不完整邮件', () => {
    lib.probe(['-lws2_32', '-lsecur32', '-lcrypt32', '-loleaut32'])
  }, 140000)

  it('按导出说明检查全部 29 个公开方法和命令值', () => {
    const entries = lib.info().commands.filter(c => !c.isHidden)
    expect(entries).toHaveLength(29)
    for (const c of entries) expect(program).toContain(c.name + ' (')
    expect(lib.info().dataTypes.find(t => t.name === '命令类型')?.members).toHaveLength(11)
  })

  it.skipIf(!canBuild)('实际运行本机模拟邮箱示例，解析发件人、中文主题和二进制附件', async () => {
    expect(await lib.run(lib.source.replace('19110', String(port)))).toEqual([
      '“运营组”  “周报附件”', '“周报.bin”  4', '“中文”  “Hello from ycIDE”',
    ])
  }, 120000)

  it.skipIf(!canBuild)('逐项验证变量、数组、折行、回调取消和删除复位，全部在内存模拟服务器执行', async () => {
    commands.length = 0
    expect(await lib.run(program.replace('19110', String(port)))).toEqual([
      '1', '1', '1', '2  2  1  1', '“demo-1”  “demo-2”  “demo-2”',
      '“周报附件”  “运营组”  “demo@example.test”  “reply@example.test”', '“你好，易语言”  “<b>周报</b>”  1', '2026  1',
      '“application/octet-stream”  “周报.bin”  4  “base64”', '“周报.bin”  0  4', '“Hello from ycIDE”',
      '“已取消接收”  “”', '“中文”  “.首行”  10', '1', '1', '1', '2  1', '1',
    ])
    expect(commands.slice(-5)).toEqual(['DELE', 'STAT', 'RSET', 'STAT', 'QUIT'])
  }, 120000)
})
