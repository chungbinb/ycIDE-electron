import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const canRun = process.platform === 'win32' && process.arch === 'x64'
let projectDir: string
beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'ycide-数据-'))
  writeFileSync(join(projectDir, '运行时.epp'), 'OutputType=Console\nPlatform=x64\nFile=EYC|程序.eyc|1\n')
})
afterEach(() => rm(projectDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

function build(source: string) {
  return buildNativeProject({ projectDir }, new Map([['程序.eyc', '.版本 2\n.程序集 运行时\n' + source]]))
}
function run(source: string, exit = 0) {
  const result = build(source)
  expect(result.error).toBeUndefined()
  const child = spawnSync(result.outputFile, [], { cwd: projectDir, encoding: 'utf8', timeout: 5000, windowsHide: true })
  expect(child.error).toBeUndefined()
  expect(child.status, child.stdout).toBe(exit)
  return child.stdout.replace(/\r\n/g, '\n')
}
const entry = '.子程序 _启动子程序\n'

describe('P2 文本、字节集和文件', () => {
  it.skipIf(!canRun).each([false, true])('自定义类型先绑定再使用，逐成员复制，支持成员参考传递，清单倒序 %s', reverse => {
    const files = ['File=EYC|程序.eyc|1', 'File=EDT|类型.edt|0', 'File=EGV|全局.egv|0']
    writeFileSync(join(projectDir, '运行时.epp'), 'OutputType=Console\nPlatform=x64\n' + (reverse ? files.reverse() : files).join('\n'))
    writeFileSync(join(projectDir, '全局.egv'), '.全局变量 全局, 标记')
    writeFileSync(join(projectDir, '类型.edt'), '.版本 2\n.数据类型 标记, 公开\n.成员 文, 文本型\n.成员 数据, 字节集\n.成员 有, 逻辑型\n.成员 位置, 整数型')
    expect(run(`.程序集变量 保存, 标记
.子程序 _启动子程序
.局部变量 当前, 标记
调试输出 (取文本长度 (当前.文), 当前.有, 全局.位置)
当前.位置 ＝ 41
当前.文 ＝ “中文” ＋ 到文本 (当前.位置)
当前.数据 ＝ 到字节集 (当前.文)
保存 ＝ 当前
全局 ＝ 保存
保存 ＝ 保存
改 (全局.位置, 全局.文)
全局.有 ＝ 全局.位置 ＞ 保存.位置
调试输出 (全局.位置, 全局.文, 全局.有, 保存.文, 到文本 (全局.数据))
.子程序 改
.参数 值, 整数型, 参考
.参数 文, 文本型, 参考
值 ＝ 值 ＋ 1
文 ＝ 到文本 (值)`)).toBe('* 0  假  0\n* 42  42  真  中文41  中文41\n')
  })

  it.each([
    ['.版本 3', '', 'version.unsupported'],
    ['.成员 值, 整数型', '', 'record.declaration'],
    ['.数据类型 点', '', 'record.empty'],
    ['.数据类型 点\n.成员 值\n.成员 值', '', 'record.duplicate'],
    ['.数据类型 点\n.成员 值, 点', '', 'record.type'],
    ['.数据类型 点\n.成员 值', '.局部变量 甲, 点\n甲.错误 ＝ 1', 'record.member'],
    ['.数据类型 点\n.成员 值\n.数据类型 乙\n.成员 值', '.局部变量 甲, 点\n.局部变量 丙, 乙\n甲 ＝ 丙', 'record.assignment'],
    ['.数据类型 点\n.成员 值, 整数型, 传址, "2"', '.局部变量 甲, 点, , "3"', 'record.array'],
  ])('拒绝类型表和成员使用错误 %s', (types, main, code) => {
    writeFileSync(join(projectDir, '运行时.epp'), 'OutputType=Console\nPlatform=x64\nFile=EYC|程序.eyc|1\nFile=EDT|类型.edt|0')
    const result = buildNativeProject({ projectDir }, new Map([['类型.edt', types], ['程序.eyc', entry + main]]))
    expect(result.diagnostics?.[0]).toMatchObject({ code, file: main ? '程序.eyc' : '类型.edt' })
    expect(existsSync(join(projectDir, 'build'))).toBe(false)
  })

  it.skipIf(!canRun)('参考参数可转交、别名、写入栈参数和数组元素，参数在返回时仍由原变量持有', () => {
    expect(run(`.程序集变量 总数, 整数型
.子程序 _启动子程序
.局部变量 文, 文本型
.局部变量 列, 文本型, , "2"
.局部变量 量, 整数型
.局部变量 标志, 逻辑型
文 = 到文本 (42)
列 [2] = “甲”
变更 (量, 量, 总数, 标志, 文, 列 [2])
调试输出 (量, 总数, 标志, 文, 列 [2])
.子程序 变更
.参数 数, 整数型, 参考
.参数 同, 整数型, 传址
.参数 全, 整数型, 参考
.参数 有, 逻辑型, 参考
.参数 源, 文本型, 参考
.参数 目标, 文本型, 参考
数 ＝ 1
同 ＝ 同 ＋ 1
全 ＝ 数 ＋ 同
有 ＝ 数 ＝ 2
追加 (目标, 源)
追加 (源, 源)
.子程序 追加
.参数 目标, 文本型, 参考
.参数 来源, 文本型
目标 ＝ 目标 ＋ 来源`)).toBe('* 2  4  真  4242  甲42\n')
  })

  it.skipIf(!canRun)('可空参考与数组组合，省略时每次调用有独立空值，显式传入时修改原对象', () => {
    expect(run(entry + `.局部变量 量, 整数型
.局部变量 词, 文本型
.局部变量 表, 文本型, , "0"
调用 ()
调用 (量, 词, 表)
调用 (, 词, )
调试输出 (量, 词, 表 [1])
.子程序 调用
.参数 数, 整数型, 参考 可空
.参数 文, 文本型, 可空 参考
.参数 数据, 文本型, 参考 可空 数组
调试输出 (是否为空 (数), 是否为空 (文), 是否为空 (数据), 取数组成员数 (数据))
数 ＝ 数 ＋ 1
文 ＝ 文 ＋ 到文本 (数)
加入成员 (数据, 文)`)).toBe('* 真  真  真  0\n* 假  假  假  0\n* 真  假  真  0\n* 1  11  1\n')
  })

  it.skipIf(!canRun)('是否为空区分省略、显式零、假、空文本，签名含栈参数和非尾部省略', () => {
    expect(run(entry + `检测 ()
检测 (0, 假, “”, 0, 假)
检测 (, 真, , 2, )
调试输出 (合计 (, 23), 合计 (19, 23))
.子程序 检测
.参数 一, 整数型, 可空
.参数 二, 逻辑型, 可空
.参数 三, 文本型, 可空
.参数 四, 整数型, 可空
.参数 五, 逻辑型, 可空
三 ＝ “已写入”
调试输出 (是否为空 (一), 是否为空 (二), 是否为空 (三), 是否为空 (四), 是否为空 (五))
.子程序 合计, 整数型
.参数 左, 整数型, 可空
.参数 右, 整数型
返回 (左 ＋ 右)`)).toBe('* 真  真  真  真  真\n* 假  假  假  假  假\n* 真  假  真  假  真\n* 23  42\n')
  })

  it.each([
    ['改 (1)', 'call.reference'],
    ['改 (1 + 1)', 'call.reference'],
    ['改 (真)', 'call.type'],
    ['改 ()', 'call.missing'],
    ['调试输出 (是否为空 (1))', 'call.optional'],
  ])('拒绝参考和可空参数误用 %s', (statement, code) => {
    expect(build(entry + statement + '\n.子程序 改\n.参数 量, 整数型, 参考').diagnostics?.[0]).toMatchObject({ code })
  })

  it.skipIf(!canRun)('动态数组按需扩容、缩小、清空，保留指定前缀并将新成员清零', () => {
    expect(run(`.程序集变量 词, 文本型, , "0"
.程序集变量 编号, 整数型, , "0"
.子程序 _启动子程序
.局部变量 标志, 逻辑型, , “0”
.局部变量 数据, 字节集, , "0"
.局部变量 i, 整数型
调试输出 (取数组成员数 (词), 取数组下标 (数据, 1))
加入成员 (标志, 真, 假, 真)
加入成员 (数据, 到字节集 (“甲”), 到字节集 (“乙”))
.计次循环首 (5000, i)
    加入成员 (词, 到文本 (i) ＋ “号”)
    加入成员 (编号, i, i × 2)
.计次循环尾 ()
调试输出 (取数组成员数 (词), 词 [5000], 编号 [10000], 标志 [3], 到文本 (数据 [2]))
重定义数组 (词, 真, 3)
重定义数组 (词, 真, 6)
重定义数组 (编号, 假, 1)
调试输出 (词 [3], 词 [4] ＝ “”, 编号 [1])
清除数组 (数据)
重定义数组 (标志, , 100)
调试输出 (取数组成员数 (数据), 取数组下标 (标志), 标志 [1])
清除数组 (词)
加入成员 (词, “结束”)
调试输出 (词 [1])`)).toBe('* 0  0\n* 5000  5000号  10000  真  乙\n* 3号  真  0\n* 0  100  假\n* 结束\n')
  })

  it.skipIf(!canRun)('数组形参接收定长和动态数组，跨栈转交，成员回写且参考借用在返回后结束', () => {
    expect(run(entry + `.局部变量 甲, 文本型, , "2"
.局部变量 乙, 文本型, , "0"
甲 [1] ＝ “定长”
加入成员 (乙, “动态”)
处理 (甲, 乙, 0, 1, 乙)
加入成员 (乙, 乙 [1])
调试输出 (甲 [2], 乙 [1], 乙 [2], 乙 [3])
.子程序 处理
.参数 一, 文本型, 数组
.参数 二, 文本型, 数组
.参数 三, 整数型
.参数 四, 整数型
.参数 五, 文本型, 数组
改写 (一, 二 [1])
加入成员 (五, 一 [2])
调试输出 (取数组成员数 (一), 取数组成员数 (二))
.子程序 改写
.参数 表, 文本型, 数组
.参数 文, 文本型, 参考
表 [2] ＝ 表 [1] ＋ 文
文 ＝ 文 ＋ “!”`)).toBe('* 2  2\n* 定长动态  动态!  定长动态  动态!\n')
  })

  it.skipIf(!canRun).each([
    ['调试输出 (表 [1])', '下标越界'],
    ['i ＝ -1\n重定义数组 (表, 真, i)', '成员数超出范围'],
    ['加入成员 (表, 1)\n改写 (表 [1])', '正被参考'],
    ['加入成员 (表, 1)\n表 [1] ＝ 扩容 ()', '正被参考'],
    ['.局部变量 定长, 整数型, , "2"\n扩充 (定长)', '定长数组'],
  ])('拒绝运行期无效数组操作 %s', (stmt, message) => {
    const source = `.程序集变量 表, 整数型, , "0"
.子程序 _启动子程序
.局部变量 i, 整数型
${stmt}
.子程序 改写
.参数 值, 整数型, 参考
扩充 (表)
.子程序 扩充
.参数 数据, 整数型, 数组
加入成员 (数据, 42)
.子程序 扩容, 整数型
重定义数组 (表, 真, 100)
返回 (0)`
    expect(run(source, 1)).toContain(message)
  })

  it.each([
    ['加入成员 (表, 假)', 'call.type'],
    ['加入成员 (表)', 'call.count'],
    ['重定义数组 (表, 1, 2)', 'call.type'],
    ['重定义数组 (表, 假, -1)', 'array.dimension'],
    ['调试输出 (表 [0])', 'array.range'],
    ['.局部变量 定长, 整数型, , "2"\n清除数组 (定长)', 'array.fixed'],
    ['接收 (表)\n.子程序 接收\n.参数 文, 文本型, 数组', 'call.type'],
  ])('构建期拒绝非法数组操作 %s', (statement, code) => {
    expect(build(entry + '.局部变量 表, 整数型, , "0"\n' + statement).diagnostics?.[0]).toMatchObject({ code })
  })

  it.skipIf(!canRun)('一维数组按一基下标读写，文本成员持有引用，下标先于右值且只求值一次', () => {
    expect(run(`.程序集变量 词, 文本型, , "1200"
.程序集变量 位置, 整数型, , "5"
.子程序 _启动子程序
.局部变量 结果, 文本型, , “3”
.局部变量 标志, 逻辑型, , "2"
.局部变量 数据, 字节集, , "2"
调试输出 (取数组成员数 (词), 取数组成员数 (结果), 词 [1] = 结果 [1], 标志 [1])
位置 [取值 (2)] ＝ 取值 (3)
结果 [位置 [2]] ＝ “前” ＋ 到文本 (位置 [2])
词 [1200] ＝ 结果 [3]
结果 [3] ＝ “后”
标志 [2] ＝ 结果 [3] ≠ 词 [1200]
数据 [2] ＝ 到字节集 (词 [1200])
调试输出 (到文本 (数据 [2]), 结果 [3], 标志 [2], 位置 [1] ＋ 位置 [2], 词 [2 + 1] ＝ “”)
.子程序 取值, 整数型
.参数 值, 整数型
调试输出 (值)
返回 (值)`)).toBe('* 1200  3  真  假\n* 2\n* 3\n* 前3  后  真  3  真\n')
  })

  it.skipIf(!canRun)('外层算术、逻辑和比较运算不与数组下标内部的表达式混淆', () => {
    expect(run(entry + `.局部变量 数据, 整数型, , "6"
.局部变量 i, 整数型
i = 2
数据 [i + 1] ＝ 10
数据 [i * 2] ＝ 11
调试输出 (5 ＋ 数据 [i ＋ 1], 数据 [i + 1] ＋ 数据 [i * 2], 3 * 数据 [i + 1] ＝ 30 且 真)`)).toBe('* 15  21  真\n')
  })

  it.skipIf(!canRun).each([0, 4, -1, -2147483648])('运行时阻止越界下标 %i 并指出源位置', index => {
    const output = run(entry + '.局部变量 数组, 整数型, , "3"\n.局部变量 i, 整数型\ni = ' + index + '\n数组 [i] ＝ 42', 1)
    expect(output).toContain('程序.eyc:7')
    expect(output).toContain('下标越界')
  })

  it.skipIf(!canRun)('调试输出接受整个整数数组并按下标输出成员', () => {
    expect(run(entry + '.局部变量 数据, 整数型, , "3"\n数据 [2] = 42\n调试输出 (数据)')).toBe('* {0, 42, 0}\n')
  })

  it.each([
    ['调试输出 (数据 [0])', '下标越界'],
    ['数据 [4] = 42', '下标越界'],
    ['数据 [真] = 1', '整数型'],
    ['数据 [1] = “abc”', '整数型'],
    ['数据 ＝ 3', '下标'],
    ['调试输出 (数据 + 1)', '下标'],
    ['调试输出 (取数组成员数 (数据 [1]))', '数组变量'],
  ])('编译时拒绝数组错误 %s', (statement, error) => {
    const result = build(entry + '.局部变量 数据, 整数型, , "3"\n' + statement)
    expect(result.error).toContain(error)
    expect(existsSync(join(projectDir, 'build'))).toBe(false)
  })

  it.skipIf(!canRun)('文本参数按值传递，赋值、重入、递归返回与提前返回正确保留引用', () => {
    expect(run(`.程序集变量 上次, 文本型
.子程序 _启动子程序
.局部变量 甲, 文本型
.局部变量 乙, 文本型
调试输出 (取文本长度 (甲), 甲 ＝ 上次)
甲 ＝ “你” ＋ “好”
乙 ＝ 甲
甲 ＝ 甲
上次 ＝ 乙
调试输出 (甲, 生成 (乙, 1, 真, 2, 甲, 3), 上次)
调试输出 (甲, 乙, 上次, 甲 ≠ 上次, 到文本 (假))
.子程序 生成, 文本型
.参数 文, 文本型
.参数 甲, 整数型
.参数 要, 逻辑型
.参数 乙, 整数型
.参数 尾, 文本型
.参数 次, 整数型
.如果真 (次 = 0)
    上次 ＝ 文
    返回 (尾 ＋ 文)
.如果真结束
文 ＝ 文 ＋ 到文本 (次)
返回 (生成 (文, 甲, 要, 乙, 尾, 次 - 1))`)).toBe('* 0  真\n* 你好  你好你好321  你好321\n* 你好  你好  你好321  真  假\n')
  })

  it.skipIf(!canRun)('长度、取代码和切片按码点计数，保留引号内词法字符', () => {
    expect(run(entry + `.局部变量 文, 文本型
文 ＝ “甲😀乙A”
调试输出 (取文本长度 (文), 取代码 (文), 取代码 (文, 2), 取代码 (文, 5))
调试输出 (取文本左边 (文, 2), 取文本中间 (文, 2, 2), 取文本右边 (文, 2), 字符 (128512))
调试输出 (取文本长度 (取文本中间 (文, 2147483647, 3)), 取文本右边 (文, 999) ＝ 文, 取文本左边 (文, -1) ＝ “”)
调试输出 (寻找文本 (文, “乙”), 寻找文本 (文, “乙”, 4), 寻找文本 (文, “缺少”))
调试输出 (“(, 且 或 非 (” ＋ "）", 到文本 (-2147483648), 到文本 (真))`)).toBe(
      '* 4  30002  128512  0\n* 甲😀  😀乙  乙A  😀\n* 0  真  真\n* 3  -1  -1\n* (, 且 或 非 (）  -2147483648  真\n',
    )
  })

  it.skipIf(!canRun)('混合宽度的 UTF-8 可从末尾反向定位、跳读，别名和超长位置不影响下次读取', () => {
    const points = Array.from('甲😀abü丁🙂乙9'.repeat(12))
    const positions = [2147483647, points.length, points.length - 3, 0, -2147483648, 1,
      ...Array.from({ length: 120 }, (_, i) => (i * 31) % (points.length + 3))]
    const input = entry + '.局部变量 甲, 文本型\n.局部变量 乙, 文本型\n' +
      '甲 ＝ “' + points.slice(0, -1).join('') + '” ＋ “9”\n乙 ＝ 甲\n' +
      positions.map(i => '调试输出 (取代码 (甲, ' + i + '), 取文本中间 (乙, ' + i + ', 4), 取代码 (甲, 12))').join('\n')
    const expected = positions.map(i => {
      const start = Math.max(i - 1, 0)
      return '* ' + [points[start]?.codePointAt(0) ?? 0, points.slice(start, start + 4).join(''), points[11].codePointAt(0)].join('  ') + '\n'
    })
    expect(run(input)).toBe(expected.join(''))
  })

  it.skipIf(!canRun)('中文路径按二进制模式完整读写 UTF-8、空文件和内含零的字节集', () => {
    const value = '中文😀\r\n下行'
    writeFileSync(join(projectDir, '源文件 甲.txt'), value)
    expect(run(entry + `.局部变量 文, 文本型
.局部变量 数据, 字节集
.局部变量 路径, 文本型
调试输出 (取字节集长度 (数据), 写到文件 (“空.bin”, 数据))
文 ＝ 到文本 (读入文件 (“源文件 甲.txt”))
路径 ＝ “副本 ” ＋ 字符 (128512) ＋ “.txt”
调试输出 (取文本长度 (文), 写到文件 (路径, 到字节集 (文)))
数据 ＝ 到字节集 (“A”) ＋ 取空白字节集 (3) ＋ 到字节集 (“B”)
调试输出 (写到文件 (“含零.bin”, 复制 (数据)), 取字节集长度 (读入文件 (“含零.bin”)))
调试输出 (读入文件 (“含零.bin”) ＝ 数据, 写到文件 (“无目录/失败.txt”, 数据), 取字节集长度 (读入文件 (“不存在”)))
写到文件 (“多段.bin”, 数据, 到字节集 (“!”))
.子程序 复制, 字节集
.参数 原文, 字节集
返回 (原文)`)).toBe('* 0  真\n* 7  真\n* 真  5\n* 真  假  0\n')
    expect(readFileSync(join(projectDir, '副本 😀.txt'))).toEqual(Buffer.from(value))
    expect(readFileSync(join(projectDir, '含零.bin'))).toEqual(Buffer.from([65, 0, 0, 0, 66]))
    expect(readFileSync(join(projectDir, '多段.bin'))).toEqual(Buffer.from([65, 0, 0, 0, 66, 33]))
    expect(readFileSync(join(projectDir, '空.bin'))).toHaveLength(0)
  })

  it.skipIf(!canRun)('字节集按字节切片并按小端读取，索引变量前进到下一项或标为 -1', () => {
    expect(run(entry + `.局部变量 数据, 字节集
.局部变量 游标, 整数型
.局部变量 位置, 整数型, , "0"
数据 ＝ 到字节集 (-42) ＋ 取字节集左边 (到字节集 (-3), 2) ＋ 取字节集右边 (到字节集 (-1), 1)
调试输出 (取字节集长度 (数据), 取字节集数据 (数据, #整数型), 取字节集数据 (数据, #字节型, 1))
游标 ＝ 1
调试输出 (取字节集数据 (数据, #整数型, 游标), 游标, 取字节集数据 (数据, #短整数型, 游标), 游标, 取字节集数据 (数据, #字节型, 游标), 游标)
加入成员 (位置, 5)
调试输出 (取字节集数据 (数据, 2, 位置 [1]), 位置 [1], 取字节集数据 (数据, 3, 位置 [1]), 位置 [1])
加入成员 (位置, 7)
调试输出 (取字节集中间 (数据, 5, 2147483647) ＝ 取字节集右边 (数据, 3), 取字节集左边 (数据, 0) ＝ 取空白字节集 (0))
调试输出 (取字节集右边 (数据, 200) ＝ 数据, 取字节集长度 (取字节集中间 (数据, 100, 10)), 取字节集数据 (到字节集 (0), 3, ))
调试输出 (到文本 (取字节集中间 (到字节集 (“甲乙丙”), 4, 3)))`)).toBe(
      '* 7  -42  214\n* -42  5  -3  7  255  -1\n* -3  7  0  -1\n* 真  真\n* 真  0  0\n* 乙\n',
    )
  })

  it.skipIf(!canRun)('高频重复赋值只保留当前结果', () => {
    expect(run(entry + `.局部变量 文, 文本型
.计次循环首 (20000, )
    文 ＝ 到文本 (123) ＋ “中文” ＋ 取文本右边 (文, 2)
.计次循环尾 ()
调试输出 (文)`)).toBe('* 123中文中文\n')
  })

  it.skipIf(!canRun)('结构数组的标量传址成员和四字节小数读写', () => {
    writeFileSync(join(projectDir,'运行时.epp'),'OutputType=Console\nPlatform=x64\nFile=EYC|程序.eyc|1\nFile=EDT|类型.edt|0')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 点\n.成员 值, 整数型, 传址')
    expect(run(entry+`.局部变量 表, 点, , "3"
表[1].值 = 42
标准输出 (, 表[1].值, “|”, 表[2].值, “|”, 到文本 (取字节集数据 ({0, 0, 192, 63}, #小数型)))`)).toBe('42|0|1.5')
  })

  it.skipIf(!canRun)('无效 UTF-8 在解码时报告错误，字节集原样存储', () => {
    const result = run(entry + '调试输出 (到文本 (到字节集 (255)))', 1)
    expect(result).toContain('不是有效的 UTF-8 文本')
  })

  it.each([
    ['取文本长度 (1)', '文本型'],
    ['取文本中间 (“a”, 真, 2)', '整数型'],
    ['写到文件 (“a”, “b”)', '字节集'],
    ['读入文件 (假)', '文本型'],
    ['“a” ＋ 42', '类型不匹配'],
    ['取字节集长度 (“a”)', '字节集'],
    ['取字节集数据 (到字节集 (0), #小数型, 真)', '整数型位置'],
    ['取字节集中间 (到字节集 (0), 1, 真)', '整数型'],
  ])('错误实参不会生成程序 %s', (expr, expected) => {
    const result = build(entry + '调试输出 (' + expr + ')')
    expect(result.error).toContain(expected)
    expect(result.diagnostics?.[0]).toMatchObject({ file: '程序.eyc', line: 4 })
    expect(existsSync(join(projectDir, 'build'))).toBe(false)
  })
})


describe('原生支持库 cncnv', () => {
  const example = readFileSync(join(process.cwd(), 'examples/cncnv/简繁与内码.eyc'), 'utf8')
  it.skipIf(!canRun)('直接运行七种转换并验证错误输入', () => {
    const source = example + `
调试输出 (取文本长度 (内码转换 (“🌏”, #GBK到SJIS)))
调试输出 (取文本长度 (内码转换 (“无效”, 8)))
调试输出 (取文本长度 (内码转换 (“”, 4)))`
    writeFileSync(join(projectDir, '程序.eyc'), source)
    const result = buildNativeProject({ projectDir })
    expect(result.error).toBeUndefined()
    const child = spawnSync(result.outputFile, [], { cwd: projectDir, encoding: 'utf8', timeout: 5000, windowsHide: true })
    expect(child.status, child.stdout).toBe(0)
    expect(child.stdout.trim().split(/\r?\n/)).toEqual([
      '* 漢語 ABC 123！🌏', '* 汉语 ABC 123！🌏', '* 漢字', '* 漢字', '* 汉语', '* 日本語', '* 日本語', '* 0', '* 0', '* 0',
    ])
  })
  it('未声明的命令不可用，声明后校验参数类型', () => {
    expect(build(entry + '调试输出 (内码转换 (“汉”, 4))').success).toBe(false)
    const result = buildNativeProject({ projectDir }, new Map([['程序.eyc', example.replace('#GBK简体到繁体', '“4”')]]))
    expect(result.error).toContain('整数型')
  })
})

describe('原生库调用与分发', () => {
  function sample(path: string, extra = '') {
    const source = readFileSync(join(process.cwd(), 'examples', path), 'utf8')
    writeFileSync(join(projectDir, '程序.eyc'), source + '\n' + extra)
    const result = buildNativeProject({ projectDir })
    expect(result.error).toBeUndefined()
    const child = spawnSync(result.outputFile, [], { cwd: projectDir, encoding: 'utf8', timeout: 5000, windowsHide: true })
    expect(child.status, child.stdout).toBe(0)
    return child.stdout.trim().split(/\r?\n/)
  }
  it.skipIf(!canRun)('XP 风格与边界，不携带无关 DLL', () => {
    expect(sample('xplib/XP风格切换.eyc', '调试输出 (XP风格 (#无风格), XP风格 (4), XP风格 (-1))')).toEqual(['* 真', '* 真  假  假'])
    expect(existsSync(join(projectDir, 'build/native/windows-x64/yc-iconv-v1.dll'))).toBe(false)
  })
  it.skipIf(!canRun)('iconv 示例、空字节、可选输出、保留前次结果', () => {
    expect(sample('iconv/编码往返.eyc', `
原文 ＝ {0, 255, 65, 0}
调试输出 (原文 [1], 原文 [2], 原文 [3], 原文 [4])
调试输出 (到文本 (编码转换 (结果, “UTF8”, “UTF8”)))
调试输出 (取字节集长度 (编码转换 (结果, “未知”, “UTF8”, 成功)), 成功)
调试输出 (到文本 (结果))`)).toEqual(['* 真  3  228  184  173', '* 0  255  65  0', '* 中', '* 0  假', '* 中'])
  })
  it.skipIf(!canRun)('内联字节集、可省略结果及跨库嵌套调用', () => {
    expect(run(`.支持库 iconv
.支持库 cncnv
.子程序 _启动子程序
调试输出 (内码转换 (到文本 (编码转换 ({186,186}, #编码_GBK, #编码_UTF_8, )), #GBK简体到繁体))
调试输出 (取字节集长度 (编码转换 ({65,0,66}, “UTF8”, “UTF8”)))`)).toBe('* 漢\n* 3\n')
  })
  it('拒绝越界字节常量和只读输出实参', () => {
    expect(build(entry + '.局部变量 数据, 字节集\n数据 ＝ {256}').error).toContain('0 至 255')
    expect(build('.支持库 iconv\n' + entry + '调试输出 (编码转换 (到字节集 (“文”), “GBK”, “UTF8”, 真))').error).toContain('可写')
  })
  it.skipIf(!canRun)('字节集越界不会读取对象头或结束符', () => {
    for (const index of [0, 3]) {
      expect(run(entry + '.局部变量 数据, 字节集\n数据 ＝ {1,2}\n调试输出 (数据 [' + index + '])', 1)).toContain('字节集下标越界')
    }
  })
  it.skipIf(!canRun)('转换句柄关闭后不能复用', () => {
    expect(run(`.支持库 iconv
.子程序 _启动子程序
.局部变量 句柄, 整数型
.局部变量 成功, 逻辑型
句柄 ＝ 编码转换_打开 (“UTF8”, “GBK”)
调试输出 (取字节集长度 (编码转换_转换 (句柄, 到字节集 (“中文”), 成功)), 成功)
调试输出 (编码转换_关闭 (句柄), 编码转换_关闭 (句柄))
调试输出 (取字节集长度 (编码转换_转换 (句柄, 到字节集 (“中文”), 成功)), 成功)`)).toBe('* 4  真\n* 真  假\n* 0  假\n')
  })
})
