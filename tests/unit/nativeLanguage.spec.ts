import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { encodeX64 } from '../../src/main/compilers/native/x64'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-p1-'))
  writeFileSync(join(projectDir, '基础.epp'), [
    'OutputType=Console', 'Platform=x64', 'File=EYC|启动.eyc|1', 'File=EYC|库.eyc|0', 'File=EGV|全局.egv|0',
  ].join('\n'))
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function build(main: string, library = '', globals = '') {
  return buildNativeProject({ projectDir }, new Map([
    ['启动.eyc', main], ['库.eyc', library], ['全局.egv', globals],
  ]))
}

function run(main: string, library = '', globals = '', exit = 0): string {
  const result = build(main, library, globals)
  expect(result.error).toBeUndefined()
  const child = spawnSync(result.outputFile, [], { encoding: 'utf8', timeout: 3000, windowsHide: true })
  expect(child.error).toBeUndefined()
  expect(child.status).toBe(exit)
  return child.stdout.replace(/\r\n/g, '\n')
}

const entry = '.子程序 _启动子程序\n'
describe('P1 控制流、整数与作用域', () => {
  it.skipIf(!canRun)('同一行用解压数据作赋值目标、支持库命令和实参', () => {
    const main = `.版本 2
.支持库 dp1
.程序集 测试
.子程序 _启动子程序
.局部变量 解压数据, 字节集
解压数据 ＝ 压缩数据 (到字节集 (“abc”))
解压数据 ＝ 解压数据 (解压数据)
调试输出 (解压数据 ＝ 到字节集 (“abc”))`
    expect(run(main)).toBe('* 真\n')
  })

  it.skipIf(!canRun)('值引用按作用域遮蔽，带括号调用同名命令', () => {
    const main = `.程序集 示例
.程序集变量 取文本长度, 整数型
.子程序 _启动子程序
.局部变量 取文本长度, 整数型
取文本长度 = 41
调试输出 (取文本长度 + 1, 取文本长度 (“中文”), 读程序集 ())
.子程序 读程序集, 整数型
取文本长度 = 7
返回 (取文本长度)`
    expect(run(main, '', '.全局变量 取文本长度, 整数型')).toBe('* 42  2  7\n')
  })

  it.skipIf(!canRun)('无变量时查找支持库常量，局部变量优先于同名常量', () => {
    const main = `.支持库 iconv
.程序集 示例
.子程序 _启动子程序
调试输出 (编码_GB2312, 读取 ())
.子程序 读取, 整数型
.局部变量 编码_GB2312, 整数型
编码_GB2312 = 42
返回 (编码_GB2312)`
    expect(run(main)).toBe('* GB2312  42\n')
  })

  it.skipIf(!canRun)('其他程序集的私有子程序不能遮蔽本地内置命令', () => {
    const library = '.程序集 其他\n.子程序 调试输出\n.参数 未用, 整数型'
    expect(run(entry + '调试输出 (42)', library)).toBe('* 42\n')
  })

  it.each(['“）”', '"("', '“(, 且 或 非 (”'])('调用解析跳过引号内的括号和逗号 %s', literal => {
    const result = build(entry + '调试输出 (检查 (' + literal + '))\n.子程序 检查, 整数型\n.参数 数, 整数型\n返回 (数)')
    expect(result.diagnostics?.[0]).toMatchObject({ code: 'call.type', file: '启动.eyc', line: 2 })
    expect(result.error).toContain('实际为文本型')
  })

  it.skipIf(!canRun)('循环边界按顺序只求值一次，计次变量与内部计数独立，支持嵌套、到循环尾和跳出循环', () => {
    const main = entry + `.局部变量 i, 整数型
.局部变量 j, 整数型
.局部变量 累计, 整数型
.计次循环首 (0, )
    调试输出 (-1)
.计次循环尾 ()
.计次循环首 (2)
    累计 ＝ 累计 + 1
.计次循环尾
.计次循环首 (记录 (3), i)
    .变量循环首 (5, 1, -2, j)
        .如果真 (j = 3)
            到循环尾 ()
        .如果真结束
        .如果真 (i = 2)
            跳出循环 ()
        .如果真结束
        累计 ＝ 累计 + i × j
    .变量循环尾 ()
    i ＝ 999
.计次循环尾
调试输出 (累计)
.变量循环首 (记录 (-2), 记录 (2), 记录 (2), )
    累计 ＝ 累计 + 2
.变量循环尾
调试输出 (累计)
.子程序 记录, 整数型
.参数 数, 整数型
调试输出 (数)
返回 (数)`
    expect(run(main)).toBe('* 3\n* 26\n* -2\n* 2\n* 2\n* 32\n')
  })

  it.skipIf(!canRun)('32 位上下界、向零整除、带符号余数，达到循环边界时不回绕', () => {
    expect(run(entry + `.局部变量 i, 整数型
调试输出 (2147483647 + 1, -2147483648 - 1, 65536 * 65536)
调试输出 (-20 ＼ 7, 20 \\ -7, -20 ％ 7, 20 % -7, 99 ＼ 3 ＼ 2)
调试输出 (-2147483648 ＼ -1, -2147483648 ％ -1)
.变量循环首 (2147483647, 2147483647, 1, i)
    调试输出 (i)
.变量循环尾 ()
.变量循环首 (-2147483648, -2147483648, -1, i)
    调试输出 (i)
.变量循环尾 ()`)).toBe('* -2147483648  2147483647  0\n* -2  -2  -6  6  16\n* -2147483648  0\n* 2147483647\n* -2147483648\n')
  })

  it.skipIf(!canRun)('程序集变量持续存储且按程序集隔离，全局先收集，参数和局部变量优先', () => {
    const main = `.程序集 启动
.程序集变量 次数, 整数型
.子程序 _启动子程序
次数 ＝ 10
调试输出 (共享, 完成, 次数)
.计次循环首 (2, 共享)
    增加 ()
.计次循环尾
调试输出 (共享, 完成, 次数, 取值 (44))
.子程序 取值, 整数型
.参数 次数, 整数型
.局部变量 共享, 整数型
返回 (次数 + 共享)`
    const library = `.程序集 库
.程序集变量 次数, 整数型
.子程序 增加, , 公开
次数 ＝ 次数 + 1
完成 ＝ 共享 = 2
调试输出 (次数, 共享)`
    const globals = '.版本 2\n.全局变量 共享, 整数型, 公开\n.全局变量 完成, 逻辑型'
    expect(run(main, library, globals)).toBe('* 0  假  10\n* 1  1\n* 2  2\n* 2  真  10  44\n')
  })

  it('可写静态区与只读区和代码区分离，栈帧展开记录与序言中的长度相同', () => {
    const main = '.程序集变量 值, 整数型\n' + entry + '值 ＝ 2'
    const result = build(main)
    expect(result.error).toBeUndefined()
    const pe = readFileSync(result.outputFile)
    const header = pe.readUInt32LE(0x3c)
    expect(pe.readUInt16LE(header + 6)).toBe(3)
    const section = header + 24 + pe.readUInt16LE(header + 20) + 80
    expect(pe.toString('ascii', section, section + 4)).toBe('.bss')
    expect(pe.readUInt32LE(section + 36)).toBe(0xc0000080)
    const parameters = Array.from({ length: 37 }, (_, i) => '.参数 数' + i + ', 整数型').join('\n')
    const code = encodeX64(lowerSources([['测试.eyc', main + '\n.子程序 大栈帧\n' + parameters]]))
    for (const { start, unwind } of code.frames) {
      const size = code.bytes.readUInt32LE(start + 3)
      expect(size % 16).toBe(8)
      const decoded = unwind[2] === 1 ? ((unwind[5] >> 4) + 1) * 8 : unwind.readUInt16LE(6) * 8
      expect(decoded).toBe(size)
    }
  })

  it.skipIf(!canRun).each([
    ['调试输出 (1 ＼ 数)', '除数不能为 0'],
    ['调试输出 (1 % 数)', '除数不能为 0'],
    ['.变量循环首 (1, 10, 数)\n.变量循环尾', '递增值不能为 0'],
  ])('运行时错误有源码行和非零退出码 %s', (code, error) => {
    const output = run(entry + '.局部变量 数, 整数型\n' + code, '', '', 1)
    expect(output).toContain('启动.eyc:3')
    expect(output).toContain(error)
  })

  it.each([
    ['调试输出 (2147483648)', '超出整数型范围'],
    ['调试输出 (1 ÷ 2)', '暂不支持运算符'],
    ['调试输出 (1 ＼ 0)', '除数不能为 0'],
    ['.计次循环首 (3, 1)', '必须是整数型变量'],
    ['.计次循环首 (假)', '整数型表达式'],
    ['.计次循环首 (,)', '需要 1 个整数型参数'],
    ['.变量循环首 (1, 3, 0)', '递增值不能为 0'],
    ['.变量循环首 (1, 2, 1)\n.计次循环尾', '缺少匹配的「变量循环尾」'],
    ['.计次循环首 (1)\n.计次循环尾 (1)', '计次循环尾不接受参数'],
    ['.局部变量 标志, 逻辑型\n.变量循环首 (1, 2, 1, 标志)', '循环变量必须是整数型变量'],
    ['调试输出 (私有值)', '未知变量'],
  ])('拒绝错误表达式、循环和作用域 %s', (code, error) => {
    expect(build(entry + code, '.程序集 库\n.程序集变量 私有值, 整数型').error).toContain(error)
  })

  it('拒绝重复的全局变量与程序集变量、无效全局变量表', () => {
    const global = '.全局变量 甲, 整数型'
    expect(build(global + '\n' + entry, '', global).error).toContain('重复声明全局变量')
    expect(build('.程序集变量 甲, 逻辑型\n.程序集变量 甲, 整数型\n' + entry).error).toContain('重复声明程序集变量')
    expect(build(entry, '', '.版本 3').error).toContain('全局.egv:1:1')
    expect(build(entry, '', '.子程序 无效').error).toContain('全局变量表')
  })

  it.skipIf(!canRun)('优先绑定本程序集同名子程序，其余调用只使用公开签名', () => {
    const main = `.版本 2
.程序集 启动
.子程序 _启动子程序
调试输出 (取值 (), 调用 (), 外部 ())
.子程序 取值, 整数型
返回 (1)`
    const library = `.程序集 甲
.子程序 取值, 整数型, 公开
.参数 甲, 整数型
返回 (甲)
.子程序 调用, 整数型, 公开
返回 (取值 (2))
.程序集 乙
.子程序 外部, 整数型, 公开
返回 (取值 (3))`
    expect(run(main, library)).toBe('* 1  2  3\n')
  })

  it('拒绝同程序集重复定义和跨程序集的重复公开符号', () => {
    const first = '.子程序 测试, , 公开'
    expect(build(entry + first + '\n.子程序 测试').error).toContain('重复定义子程序')
    expect(build(entry + first, first).error).toContain('首次声明在 启动.eyc:2')
    expect(build(entry, entry).error).toContain('重复定义子程序')
  })
})
