import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

// The same UTF-8 source can be an imported .e project (GBK positions) or a
// native project (code points). Exercise both PE targets and both runtime forms.
function execute(arch: 'x86' | 'x64', staticLink: boolean, legacy: boolean, body: string,
  options: { spec?: boolean; assemblyVars?: string; procedures?: string; reject?: RegExp } = {}) {
  const projectDir = mkdtempSync(join(tmpdir(), 'yc-legacy-text-'))
  try {
    writeFileSync(join(projectDir, 'p.epp'), 'Version=1\nOutputType=WindowsConsole\nPlatform=windows\n' +
      'LegacyReferenceTemps=1\n' + (legacy ? 'LegacyTextCodePage=936\n' : '') + 'File=EYC|main.eyc|1\n')
    writeFileSync(join(projectDir, 'main.eyc'), '.版本 2\n' + (options.spec ? '.支持库 spec\n' : '') +
      '.程序集 启动\n' + (options.assemblyVars ?? '') + '.子程序 _启动子程序, 整数型\n' + body + '\n返回 (0)\n' + (options.procedures ?? ''))
    const result = buildNativeProject({ projectDir, arch, mode: 'compile', checkOnly: !!options.reject,
      target: staticLink ? { outputType: 'Project', staticLink: true } : undefined })
    if (options.reject) {
      expect(result.success).toBe(false)
      expect(result.error).toMatch(options.reject)
      return ''
    }
    expect(result.error).toBeUndefined()
    const pe = readFileSync(result.outputFile)
    expect(pe.readUInt16LE(pe.readUInt32LE(60) + 4)).toBe(arch === 'x86' ? 0x14c : 0x8664)
    const proc = spawnSync(result.outputFile, [], {
      cwd: dirname(result.outputFile), windowsHide: true, encoding: 'utf8', timeout: 10000,
    })
    expect(proc.error).toBeUndefined()
    expect(proc.status, proc.stdout + proc.stderr).toBe(0)
    return proc.stdout
  } finally {
    rmSync(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}

const compatibility = `
.局部变量 表, 文本型, , "0"
.局部变量 文, 文本型
.局部变量 数据, 字节集
.局部变量 零, 整数型
文 = “测试文本_模块_测试文本_结尾”
数据 = 到字节集 (“xyxy”)
标准输出 (, “16=”, 倒找字节集 (数据, 到字节集 (“xy”), 零), “|26=”, 倒找文本 (文, “测试”, , 假))
标准输出 (, “|27=”, 倒找文本 (文, “测试”, 0, 假), “|69=”, 倒找字节集 (数据, 到字节集 (“xy”), -5))
标准输出 (, “|71=”, 取文本长度 (字符 (零) + “ABCDEF”))
表 = 分割文本 (“One,Two,Three,Four”, “,”, 2)
标准输出 (, “|51=”, 取数组成员数 (表), “/”, 表 [2])
表 = 分割文本 (“One,Two,Three”, “,”, 零)
标准输出 (, “|52=”, 取数组成员数 (表))
表 = 分割文本 (“Item1,Item2,”, “,”, )
标准输出 (, “|54=”, 取数组成员数 (表))
表 = 分割文本 (“,”, “,”)
标准输出 (, “|73=”, 取数组成员数 (表), “/”, 取文本长度 (表 [1]))
表 = 分割文本 (“MATCH_ALL”, “MATCH_ALL”)
标准输出 (, “|76=”, 取数组成员数 (表))
表 = 分割文本 (“Part1,Part2,Part3”, “,”, 1)
标准输出 (, “|77=”, 表 [1])`

const edges = `
.局部变量 表, 文本型, , "0"
.局部变量 副本, 文本型
.局部变量 字, 字节集
.局部变量 备份, 字节集
.局部变量 i, 整数型
.局部变量 s, 文本型
.计次循环首 (135, i)
    s = 取空白文本 (i - 1)
    .如果真 (取文本长度 (s) ≠ i - 1 或 取文本长度 (s + “中文A”) ≠ i + 4)
        返回 (1)
    .如果真结束
    字 = 取空白字节集 (i - 1) + {255, 0, 16} + 取空白字节集 (128)
    .如果真 (寻找字节集 (字, {255, 0, 16}, 1) ≠ i 或 倒找字节集 (字, {255, 0, 16}, ) ≠ i)
        返回 (2)
    .如果真结束
.计次循环尾 ()
.如果真 (寻找文本 (“丄A”, “A”) ≠ 3 或 倒找文本 (“丄”, “A”, , 假) ≠ -1)
    返回 (3)
.如果真结束
.如果真 (寻找文本 (“甲A甲a”, “a”, 2, 真) ≠ 3 或 倒找文本 (“甲A甲a”, “A”, 5, 真) ≠ 3)
    返回 (4)
.如果真结束
.如果真 (倒找文本 (“测试_测试”, “测试”, 6, 假) ≠ 6 或 倒找文本 (“测试_测试”, “测试”, 5, 假) ≠ 1)
    返回 (5)
.如果真结束
.如果真 (倒找字节集 ({1, 1, 1}, {1, 1}, 99) ≠ 2 或 倒找字节集 ({1, 1, 1}, {1, 1}, 1) ≠ 1)
    返回 (6)
.如果真结束
表 = 分割文本 (“前--中----后--”, “--”, )
副本 = 表 [2]
.如果真 (取数组成员数 (表) ≠ 4 或 表 [3] ≠ “” 或 表 [4] ≠ “后”)
    返回 (7)
.如果真结束
表 = 分割文本 (“前--改--后”, “--”)
.如果真 (副本 ≠ “中” 或 表 [2] ≠ “改”)
    返回 (8)
.如果真结束
表 = 分割文本 (“甲,乙”, , -1)
.如果真 (取数组成员数 (表) ≠ 0)
    返回 (9)
.如果真结束
字 = 取空白字节集 (128)
字 [1] = 42
备份 = 字
字 = 取空白字节集 (128)
.如果真 (字 [1] ≠ 0 或 备份 [1] ≠ 42 或 文本比较 (“ab”, “AB”, 假) ≠ 0 或 文本比较 (“a”, “B”, 真) ≠ 1)
    返回 (10)
.如果真结束
字 [128] = 66
字 = 取空白字节集 (取字节集长度 (字))
.如果真 (字 [128] ≠ 0 或 取字节集长度 (字) ≠ 128)
    返回 (11)
.如果真结束
s = “中文” + 取空白文本 (2)
副本 = s
s = 取空白文本 (8)
.如果真 (文本比较 (副本, “中文  ”, 真) ≠ 0 或 文本比较 (s, “        ”, 真) ≠ 0)
    返回 (12)
.如果真结束
s = 取空白文本 (-1)
字 = 取空白字节集 (0)
.如果真 (取文本长度 (s) ≠ 0 或 取字节集长度 (字) ≠ 0)
    返回 (13)
.如果真结束
表 = 分割文本 (“abc:def,ghi”, “,”)
表 = 分割文本 (表 [1], “:”)
.如果真 (取数组成员数 (表) ≠ 2 或 表 [1] ≠ “abc” 或 表 [2] ≠ “def”)
    返回 (14)
.如果真结束
.计次循环首 (150, i)
    s = 取空白文本 (i - 1)
    .如果真 (文本比较 (s + “a” + 取空白文本 (160), s + “B” + 取空白文本 (160), 假) ≠ -1)
        返回 (15)
    .如果真结束
    .如果真 (文本比较 (s + “A” + 取空白文本 (160), s + “a” + 取空白文本 (160), 真) ≠ -1)
        返回 (16)
    .如果真结束
    .如果真 (取文本长度 (“甲” + s) ≠ i + 1 或 取文本长度 (s + “甲” + s) ≠ i * 2)
        返回 (17)
    .如果真结束
.计次循环尾 ()
.计次循环首 (273, i)
    字 = 取空白字节集 (i)
    字 [1] = 42
    字 [i] = 255
    字 = 取空白字节集 (i)
    s = “!” + 取空白文本 (i - 1)
    s = 取空白文本 (i)
    .如果真 (字 ≠ 取空白字节集 (i) 或 s ≠ 取空白文本 (i))
        返回 (18)
    .如果真结束
.计次循环尾 ()
标准输出 (, “OK”)`

const addressCases = `
.局部变量 文, 文本型
.局部变量 数据, 字节集
.局部变量 数, 整数型
.局部变量 长整, 长整数型
.局部变量 双精, 双精度小数型
.局部变量 地址, 长整数型
.如果真 (取变量数据地址 (文) ≠ 0 或 取变量数据地址 (数据) ≠ 0)
    返回 (1)
.如果真结束
文 = “初始”
地址 = 取变量数据地址 (文)
.如果真 (地址 = 0 或 指针到文本 (地址) ≠ 文)
    返回 (2)
.如果真结束
文 = “”
.如果真 (取变量数据地址 (文) ≠ 0)
    返回 (3)
.如果真结束
数据 = {1,2,3,4,5}
地址 = 取变量数据地址 (数据)
.如果真 (指针到整数 (地址 - 4) ≠ 5 或 指针到字节集 (地址 + 1, 2) ≠ {2,3})
    返回 (4)
.如果真结束
.如果真 (释放内存 (地址) ≠ 0 或 取字节集长度 (指针到字节集 (地址, -1)) ≠ 0)
    返回 (5)
.如果真结束
数 = -1234567
地址 = 取变量地址 (数)
.如果真 (地址 ≠ 取变量数据地址 (数) 或 指针到整数 (地址) ≠ 数 或 指针到字节集 (地址, 4) ≠ 到字节集 (数))
    返回 (6)
.如果真结束
.如果真 (释放内存 (地址) ≠ 0 或 写到内存 (42, 地址, 4) ≠ 1 或 数 ≠ 42)
    返回 (7)
.如果真结束
长整 = 到长整数 (“9876543210”)
双精 = 1.25
.如果真 (指针到字节集 (取变量数据地址 (长整), 8) ≠ 到字节集 (长整) 或 指针到字节集 (取变量数据地址 (双精), 8) ≠ 到字节集 (双精))
    返回 (8)
.如果真结束
.如果真 (递归取值 (5, 地址) ≠ 5 或 指针到整数 (地址) ≠ 数)
    返回 (9)
.如果真结束
标准输出 (, “OK”)`

// A stack address may be reused after return. Only read live frames.
const recursive = `
.子程序 递归取值, 整数型
.参数 层数, 整数型
.参数 上层, 长整数型
.局部变量 数, 整数型
.局部变量 当前, 长整数型
数 = 层数
当前 = 取变量地址 (数)
.如果真 (当前 = 上层 或 指针到整数 (当前) ≠ 层数)
    返回 (-100)
.如果真结束
.如果真 (层数 = 0)
    返回 (0)
.如果真结束
返回 (递归取值 (层数 - 1, 当前) + 1)`

const variableAddresses = `
.局部变量 文, 文本型
.局部变量 地址, 长整数型
.局部变量 内容, 长整数型
.局部变量 条件, 逻辑型
.局部变量 长整, 长整数型
地址 = 取变量地址 (文)
文 = “AA”
内容 = 取变量数据地址 (文)
.如果真 (地址 = 内容 或 地址 ≠ 取变量地址 (文) 或 指针到文本 (内容) ≠ 文)
    返回 (1)
.如果真结束
文 = “BB”
.如果真 (地址 ≠ 取变量地址 (文) 或 指针到文本 (取变量数据地址 (文)) ≠ 文)
    返回 (2)
.如果真结束
全局文 = “全局”
.如果真 (释放内存 (取变量地址 (全局文)) ≠ 0 或 指针到文本 (取变量数据地址 (全局文)) ≠ 全局文)
    返回 (3)
.如果真结束
条件 = 真
.如果真 (指针到整数 (取变量地址 (条件)) ≠ 1)
    返回 (4)
.如果真结束
内容 = 申请内存 (4, 42)
.如果真 (内容 = 0 或 指针到字节集 (内容, 4) ≠ {42,42,42,42})
    返回 (5)
.如果真结束
.如果真 (写到内存 ({99,98}, 内容 + 3, 2) ≠ 0 或 写到内存 (1, 内容 + 5, 1) ≠ 0 或 取字节集长度 (指针到字节集 (内容 + 5, 1)) ≠ 0 或 释放内存 (内容 + 1) ≠ 0)
    返回 (6)
.如果真结束
.如果真 (写到内存 ({99,98}, 内容 + 1, 1) ≠ 1 或 指针到字节集 (内容, 4) ≠ {42,99,42,42})
    返回 (7)
.如果真结束
.如果真 (释放内存 (内容) ≠ 1 或 释放内存 (内容) ≠ 0)
    返回 (8)
.如果真结束
地址 = 取变量地址 (长整)
.如果真 (地址 = 0 或 指针到字节集 (地址, 8) ≠ 取空白字节集 (8))
    返回 (9)
.如果真结束
长整 = 到长整数 (“9876543210”)
.如果真 (取变量地址 (长整) ≠ 地址 或 指针到字节集 (地址, 8) ≠ 到字节集 (长整))
    返回 (10)
.如果真结束
标准输出 (, “OK”)`

const measuring = `
.局部变量 i, 整数型
.局部变量 j, 整数型
.局部变量 文, 文本型
.局部变量 另一段, 文本型
.局部变量 合计, 整数型
.局部变量 次数, 整数型
另一段 = “Z”
.计次循环首 (4, i)
    文 = 文 + “甲A”
    次数 = i - 1
    .计次循环首 (次数, j)
        合计 = 合计 + 取文本长度 (文) + 取文本长度 (另一段)
    .计次循环尾 ()
.计次循环尾 ()
标准输出 (, 合计, “|”)
合计 = 0
.变量循环首 (5, 1, -2, i)
    合计 = 合计 + 取文本长度 (文) + i
.变量循环尾 ()
标准输出 (, 合计, “|”)
合计 = 0
文 = “”
.计次循环首 (3, i)
    文 = 文 + “甲A”
    合计 = 合计 + 取文本长度 (文)
.计次循环尾 ()
标准输出 (, 合计, “|”)
文 = “前” + 到文本 ({65, 0, 66}) + “后”
标准输出 (, 取文本长度 (文), “|”, 取文本长度 (“前😀后”), “|”, 取文本长度 (“欧€Ω”))`

// 导入工程（代码页 936）：文本按 GBK 字节定位，到字节集按声明宽度取原始字节。
const legacyByteSemantics = `
.局部变量 文, 文本型
.局部变量 集, 字节集
.局部变量 字节, 字节型
.局部变量 短, 短整数型
.局部变量 小, 小数型
.局部变量 倍, 双精度小数型
标准输出 (, 取文本长度 (取文本中间 (“Normal”, 0, 4)), “|”, 取文本长度 (取文本中间 (“Normal”, 2, -1)), “|”)
标准输出 (, 文本替换 (“易语言核心支持库实测”, 7, 4, “底层引擎”), “|”)
集 = 到字节集 (“中文”)
标准输出 (, 取字节集长度 (集), “:”, 取字节集数据 (集, #字节型, 1), “,”, 取字节集数据 (集, #字节型, 2), “,”, 取字节集数据 (集, #字节型, 3), “,”, 取字节集数据 (集, #字节型, 4), “|”)
字节 = 250
标准输出 (, 取字节集长度 (到字节集 (字节)), “:”, 取字节集数据 (到字节集 (字节), #字节型, 1), “|”)
短 = 1234
标准输出 (, 取字节集长度 (到字节集 (短)), “:”, 取字节集数据 (到字节集 (短), #短整数型, 1), “|”)
小 = 1
倍 = 1
标准输出 (, 取字节集长度 (到字节集 (小)), “|”, 取字节集长度 (到字节集 (倍)), “|”)
标准输出 (, 取字节集数据 ({210, 4}, #整数型, 1), “|”, 取字节集数据 ({12}, #短整数型, 1))`

const repeatGuard = `
.局部变量 次数, 整数型
次数 = 2147483647
标准输出 (, 取文本长度 (取重复文本 (次数, “OVERFLOW_SAFE”)), “|”, 取文本长度 (取重复文本 (4, “AB”)), “|”, 取文本长度 (取重复文本 (-5, “ABC”)), “|”, 取字节集长度 (取重复字节集 (次数, {1,2})))`

describe.skipIf(process.platform !== 'win32').each(['x86', 'x64'] as const)('%s 文本和字节集', arch => {
  const timer = '.子程序 读取计数, 长整数型\n置入代码 ({15, 49, 201, 195})\n返回 (0)'.replace('{15, 49, 201, 195}',arch==='x86'?'{15, 49, 201, 195}':'{[x64] 15, 49, 72, 193, 226, 32, 72, 9, 208, 195}')
  it('拒绝临时值、回调槽和宽度不一致的参考取址', () => {
    for (const command of ['取变量地址', '取变量数据地址']) {
      for (const body of [
        command + ' (1 + 2)',
        '.局部变量 值, 整数型\n' + command + ' (到整数 (值))',
      ]) execute(arch, false, true, body, { spec: true, reject: /取变量.*地址.*变量/ })
      execute(arch, false, true, command + ' (回调)', {
        spec: true, assemblyVars: '.程序集变量 回调, 子程序指针\n', reject: /不能直接取/,
      })
      execute(arch, false, true, '.局部变量 值, 整数型\n借用 (值)', {
        spec: true, procedures: '.子程序 借用\n.参数 值, 短整数型, 参考\n' + command + ' (值)', reject: /存储宽度不一致/,
      })
    }
  })
  it('拒绝空字节集、非法数值和缺失字节', () => {
    for (const procedures of ['305','-1','1.5','1,,2','','变量'].map(value =>
      timer.replace(/\{.*\}/, '{[' + arch + '] ' + value + '}')
    )) {
      execute(arch, false, true, '调试输出 (读取计数 ())', { procedures, reject: /置入代码/ })
    }
  })
  for (const single of [false, true]) {
    const build = single ? '静态' : '动态'
    it(build + '时间戳函数使用目标架构的长整数返回约定', () => {
      expect(execute(arch, single, true, `
.局部变量 上次, 长整数型
.局部变量 这次, 长整数型
上次 = 读取计数 ()
这次 = 读取计数 ()
标准输出 (, 上次, “|”, 这次 > 上次)`, { procedures: single ? timer.replace('返回 (0)', '.返回 (0)') : timer })).toMatch(/^[1-9]\d+\|真$/)
    })
    it(build + '导入工程区分倒查省略值和零，按 GBK 定位并截断分割结果', () => {
      expect(execute(arch, single, true, compatibility))
        .toBe('16=-1|26=15|27=-1|69=-1|71=6|51=2/Two|52=0|54=2|73=1/0|76=1|77=Part1')
    })
    it(build + '查找边界、双字节尾字节、空片段以及共享内容', () => {
      expect(execute(arch, single, true, edges)).toBe('OK')
    })
    it(build + '重复文本与字节集超出容量时安全返回空', () => {
      expect(execute(arch, single, true, repeatGuard)).toBe('0|8|0|0')
    })
    it(build + '导入工程按 GBK 字节定位文本，到字节集按声明宽度取字节', () => {
      expect(execute(arch, single, true, legacyByteSemantics))
        .toBe('0|0|易语言底层引擎支持库实测|4:214,208,206,196|1:250|2:1234|4|8|1234|12')
    })
    it(build + '局部真实地址、偏移读写与递归帧隔离', () => {
      expect(execute(arch, single, true, addressCases, { spec: true, procedures: recursive })).toBe('OK')
    })
    it(build + '变量存储地址稳定，堆内存按实际所有权和范围检查', () => {
      expect(execute(arch, single, true, variableAddresses, {
        spec: true, assemblyVars: '.程序集变量 全局文, 文本型\n',

      })).toBe('OK')
    })
    it(build + '不变文本跨空循环和反向循环复用长度，外层和循环内改值后重新计长', () => {
      expect(execute(arch, single, true, measuring)).toBe('66|45|18|5|6|5')
      expect(execute(arch, single, false, measuring)).toBe('46|33|12|3|3|3')
    })
    it(build + '截取保留短 ASCII、向量边界、越界和混合编码语义', () => {
      for (const legacy of [false, true]) {
        expect(execute(arch, single, legacy, `
.局部变量 源, 文本型
源 = “0123456789ABCDEF中文”
标准输出 (, 取文本中间 (源, 12, 5), “|”, 取文本中间 (源, 17, ${legacy ? 2 : 1}), “|”, 取文本中间 (源, 99, 3))
源 = “0123456789ABCDEF”
标准输出 (, “|”, 取文本中间 (源, 0, 3), “|”, 取文本中间 (源, 16, 100), “|”, 取文本中间 (源, 2, 0))
源 = “A中B”
标准输出 (, “|”, 取文本中间 (源, 2, ${legacy ? 2 : 1}), “|”, 取代码 (“abc”, 2))`)).toBe(legacy ? 'BCDEF|中|||F||中|98' : 'BCDEF|中||012|F||中|98')
      }
    })
    it(build + '普通工程保留 Unicode 位置、尾部空项和受限分割的剩余文本', () => {
      expect(execute(arch, single, false, `
.局部变量 表, 文本型, , "0"
表 = 分割文本 (“甲,乙,丙”, , 2)
标准输出 (, 取文本长度 (“中文”), “|”, 倒找文本 (“中中”, “中”, , 假), “|”, 表 [2])
表 = 分割文本 (“甲,乙,”, “,”, 0)
标准输出 (, “|”, 取数组成员数 (表))`)).toBe('2|2|乙,丙|3')
    })
  }
})
