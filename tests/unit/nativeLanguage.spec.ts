import { spawnSync } from 'node:child_process'
import { constantsToText } from '../../src/main/eproject/nativeProject'
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
  it.skipIf(!canRun)('嵌套结构允许向后引用、成员数组和整数启动结果', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir, '类型.edt'), `.数据类型 布局
.成员 区域, 矩形
.成员 缓存, 整数型, , "3"
.数据类型 矩形
.成员 左边, 整数型`)
    expect(run(`.子程序 _启动子程序, 整数型
.局部变量 数据, 布局
数据.区域.左边 = 42
数据.缓存 [2] = 数据.区域.左边
修改副本 (数据)
调试输出 (数据.缓存 [2])
返回 (7)
.子程序 修改副本
.参数 副本, 布局
副本.缓存 [2] = 99
调试输出 (副本.缓存 [2])`, '', '', 7)).toBe('* 99\n* 42\n')
  })

  it.skipIf(!canRun)('多项选择只计算一次索引和命中项',()=>{
    expect(run(entry+`调试输出 (多项选择 (索引 (), “甲”, “乙”, 未命中 ()))
.子程序 索引, 整数型
调试输出 (42)
返回 (2)
.子程序 未命中, 文本型
调试输出 (0)
返回 (“丙”)`)).toBe('* 42\n* 乙\n')
  })

  it.skipIf(!canRun)('复制文本数组后独立修改并删除指定区间',()=>{
    expect(run(entry+`.局部变量 原表, 文本型, , "0"
.局部变量 副本, 文本型, , "0"
加入成员 (原表, “甲”, “乙”, “丙”, “丁”)
复制数组 (副本, 原表)
删除成员 (副本, 0)
删除成员 (副本, 2, 2)
调试输出 (副本 [2])
删除成员 (副本, 2, 99)
调试输出 (取数组成员数 (副本))
调试输出 (原表 [2])
删除成员 (副本, 1)
调试输出 (取数组成员数 (副本))`)).toBe('* 丁\n* 1\n* 乙\n* 0\n')
  })

  it.skipIf(!canRun)('结构数组支持传参、添加、扩容、索引访问和清空',()=>{
    appendFileSync(join(projectDir,'基础.epp'),'\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir,'类型.edt'),'.数据类型 项目\n.成员 序号, 整数型\n.成员 名称, 文本型')
    expect(run(entry+`.局部变量 项, 项目
.局部变量 列表, 项目, , "0"
项.序号 = 42
项.名称 = “数据”
追加 (列表, 项)
重定义数组 (列表, 真, 2)
列表 [2].名称 = 列表 [1].名称
调试输出 (列表 [1].序号)
调试输出 (列表 [2].名称)
清除数组 (列表)
调试输出 (取数组成员数 (列表))
.子程序 追加
.参数 表, 项目, 参考 数组
.参数 行, 项目
加入成员 (表, 行)`)).toBe('* 42\n* 数据\n* 0\n')
  })

  it.skipIf(!canRun)('结构按值和参考跨子程序传递，省略时使用独立存储', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=EDT|类型.edt|1\n')
    writeFileSync(join(projectDir, '类型.edt'), '.数据类型 坐标\n.成员 横, 整数型\n.成员 名称, 文本型')
    expect(run(entry + `.局部变量 点, 坐标
点 = 取原点 ()
修改 (点, 点)
调试输出 (点.横)
调试输出 (点.名称)
修改 (点, )
.子程序 修改
.参数 源, 坐标
.参数 目标, 坐标, 参考 可空
目标.横 = 源.横 + 1
目标.名称 = 源.名称 + “甲”
调试输出 (是否为空 (目标))
调试输出 (源.名称)
.子程序 取原点, 坐标
.局部变量 原, 坐标
原.横 = 42
原.名称 = “原点”
返回 (原)`)).toBe('* 假\n* 原点\n* 43\n* 原点甲\n* 真\n* 原点甲\n')
  })

  it.skipIf(!canRun)('DLL 命令按 Win64 ABI 传递字符串、参考参数、浮点数及栈参数', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=ELL|接口.ell|1\nFile=RES|资源_示例.bin|0\nFile=ERC|清单.erc|0\n')
    writeFileSync(join(projectDir, '资源_示例.bin'), Buffer.from([0,1,255]))
    appendFileSync(join(projectDir,'基础.epp'),'File=EDT|时间.edt|1\n')
    writeFileSync(join(projectDir,'时间.edt'),'.版本 2\n.数据类型 精易_时间\n' +
      [...'年月周日时分秒毫'].map(key=>'.成员 '+key+', 短整数型').join('\n') +
      '\n.数据类型 FILETIME\n.成员 低, 整数型\n.成员 高, 整数型')
    writeFileSync(join(projectDir, '接口.ell'), `.版本 2
.DLL命令 取时, 无返回值, kernel32.dll, GetSystemTime
.参数 时间, 精易_时间, 参考
.DLL命令 转时间, 逻辑型, kernel32.dll, SystemTimeToFileTime
.参数 时间, 精易_时间
.参数 结果, FILETIME, 参考
.DLL命令 字符数, 整数型, "kernel32.dll", "lstrlenW"
.参数 内容, 文本型
.DLL命令 字节数, 整数型, kernel32, lstrlenA
.参数 内容, 文本型
.DLL命令 计算, 整数型, kernel32.dll, MulDiv
.参数 甲, 整数型
.参数 乙, 整数型
.参数 丙, 整数型
.DLL命令 取时区, 无返回值, kernel32.dll, GetSystemTimeAdjustment
.参数 调整, 整数型, 参考
.参数 增量, 整数型, 参考
.参数 禁止, 逻辑型, 参考
.DLL命令 比较字符, 整数型, kernel32.dll, CompareStringW
.参数 区域, 整数型
.参数 标志, 整数型
.参数 左, 文本型
.参数 左长, 整数型
.参数 右, 文本型
.参数 右长, 整数型
.DLL命令 求根, 双精度小数型, msvcrt.dll, sqrt
.参数 值, 双精度小数型
.DLL命令 取扩展, 文本型, shlwapi.dll, PathFindExtensionA
.参数 路径, 文本型
.DLL命令 取名称, 文本型, shlwapi.dll, PathFindFileNameW
.参数 路径, 文本型
.DLL命令 计数频率, 逻辑型, kernel32.dll, QueryPerformanceFrequency
.参数 频率, 长整数型, 参考
.DLL命令 拆分, 双精度小数型, msvcrt.dll, modf
.参数 值, 双精度小数型
.参数 整部, 双精度小数型, 参考
.DLL命令 未调用, 整数型, missing-test.dll, NeverImported`)
    expect(run(entry + `.局部变量 甲, 整数型
.局部变量 乙, 整数型
.局部变量 禁止, 逻辑型
.局部变量 频率, 长整数型
.局部变量 整部, 双精度小数型
.局部变量 时间, 精易_时间
.局部变量 结果, FILETIME
取时 (时间)
调试输出 (时间.年 > 2000)
调试输出 (转时间 (时间, 结果))
调试输出 (结果.高 > 0)
调试输出 (取扩展 (“file.txt”))
调试输出 (取名称 (“目录\\名称.txt”))
调试输出 (计数频率 (频率))
调试输出 (拆分 (2.5, 整部))
调试输出 (整部)
取时区 (甲, 乙, 禁止)
调试输出 (乙 > 0)
调试输出 (计算 (字符数 (“中文”), 9, 3))
调试输出 (字节数 (“abc”))
调试输出 (比较字符 (1033, 0, “abc”, 3, “abc”, 3))
调试输出 (求根 (81))
调试输出 (取字节集长度 (#示例))`)).toBe('* 真\n* 真\n* 真\n* .txt\n* 名称.txt\n* 真\n* 0.5\n* 2\n* 真\n* 6\n* 3\n* 2\n* 9\n* 3\n')
  })

  it.skipIf(!canRun)('导入常量表保留数值和多行文本，局部变量优先', () => {
    appendFileSync(join(projectDir, '基础.epp'), '\nFile=ECS|常量.ecs|1\n')
    const names = ['数量', '提示']
    const text = constantsToText(['42', '“abc,\n\\"def”'].map((valueCode, id) =>
      ({ id, name: names[id], flags: 2, comment: '', valueCode })), id => names[id])
    writeFileSync(join(projectDir, '常量.ecs'), text)
    expect(run(entry + '.局部变量 数量, 整数型\n数量 = 1\n调试输出 (#数量 + 数量)\n调试输出 (#提示)')).toBe('* 43\n* abc,\n\\"def\n')
  })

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
    ['调试输出 (真 ÷ 2)', '相除需要数值型操作数'],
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
