import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const run = it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')

async function check(source: string, instance?:string) {
  const projectDir = mkdtempSync(join(tmpdir(), 'ycide-call-'))
  try {
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\n'+(instance?'File=EYC|类.eyc|0\n':''))
    if(instance)writeFileSync(join(projectDir,'类.eyc'),instance)
    writeFileSync(join(projectDir, '启动.eyc'), '.版本 2\n.程序集 启动\n.子程序 _启动子程序, 整数型\n' + source)
    for (const arch of ['x64', 'x86']) {
      const result = buildNativeProject({ projectDir, arch, mode: 'compile' })
      expect(result.error, arch).toBeUndefined()
      const proc = spawnSync(result.outputFile, [], { timeout: 5000 })
      expect(proc.error).toBeUndefined()
      expect(proc.status, arch).toBe(0)
    }
  } finally {
    await rm(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}

run('百万层尾递归以并行赋值交换参数，保留奇偶次序', () => check(`
.如果真 (交换递归 (1000001, 12, 34) ≠ 3412)
    返回 (1)
.如果真结束
.如果真 (交换递归 (0, 12, 34) ≠ 1234)
    返回 (2)
.如果真结束
返回 (0)
.子程序 交换递归, 整数型
.参数 次数, 整数型
.参数 甲, 整数型
.参数 乙, 整数型
.如果真 (次数 ≤ 0)
    返回 (甲 × 100 ＋ 乙)
.如果真结束
返回 (交换递归 (次数 － 1, 乙, 甲))
`))

run('累加递归处理负数、终止边界、双递归和非线性状态', () => check(`
.如果真 (求和 (-5, 17) ≠ 17 或 求和 (1, 17) ≠ 18 或 求和 (11, 17) ≠ 51)
    返回 (1)
.如果真结束
.如果真 (递归值 (24) ≠ 46368 或 递归值 (0) ≠ 0 或 递归值 (1) ≠ 1)
    返回 (2)
.如果真结束
.如果真 (翻倍 (8, 2) ≠ 512)
    返回 (3)
.如果真结束
返回 (0)
.子程序 求和, 整数型
.参数 次数, 整数型
.参数 累计, 整数型
.如果真 (次数 ≤ 0)
    返回 (累计)
.如果真结束
返回 (求和 (次数 － 1, 累计 ＋ 次数 % 8))
.子程序 翻倍, 整数型
.参数 次数, 整数型
.参数 累计, 整数型
.如果真 (次数 ＜ 1)
    返回 (累计)
.如果真结束
返回 (翻倍 (次数 － 1, 累计 ＋ 累计))
.子程序 递归值, 整数型
.参数 项, 整数型
.如果真 (项 ＜ 2)
    返回 (项)
.如果真结束
返回 (递归值 (项 － 1) ＋ 递归值 (项 － 2))
`))

run('内联保留副作用求值次数、负起点、嵌套循环及带符号除法', () => check(`
.局部变量 i, 整数型
.局部变量 j, 整数型
.局部变量 总和, 整数型
.局部变量 除数, 整数型
i ＝ 0
总和 ＝ 两次 (递增 (i))
.如果真 (i ≠ 1 或 总和 ≠ 2)
    返回 (1)
.如果真结束
i ＝ -2
.判断循环首 (i ＜ 10)
    j ＝ 0
    .判断循环首 (j ＜ i)
        .如果真 (j ＝ 3)
            跳出循环 ()
        .如果真结束
        总和 ＝ 总和 ＋ 两次 (j)
        j ＝ j ＋ 1
    .判断循环尾
    i ＝ i ＋ 1
.判断循环尾
.如果真 (总和 ≠ 46)
    返回 (2)
.如果真结束
除数 ＝ -1
i ＝ -2147483648
.如果真 (i / 除数 ≠ i 或 i % 除数 ≠ 0)
    返回 (3)
.如果真结束
返回 (0)
.子程序 两次, 整数型
.参数 项, 整数型
返回 (项 ＋ 项)
.子程序 递增, 整数型
.参数 目标, 整数型, 参考
目标 ＝ 目标 ＋ 1
返回 (目标)
`))

run('二阶递推保留运算次序、负参数和非零起始边界', () => check(`
.如果真 (差 (-4) ≠ -4 或 差 (3) ≠ 3 或 差 (4) ≠ -1 或 差 (5) ≠ 4)
    返回 (1)
.如果真结束
.如果真 (积 (4) ≠ 32 或 积 (1) ≠ 2)
    返回 (2)
.如果真结束
返回 (0)
.子程序 差, 整数型
.参数 n, 整数型
.如果真 (n ≤ 3)
    返回 (n)
.如果真结束
返回 (差 (n - 2) - 差 (n - 1))
.子程序 积, 整数型
.参数 n, 整数型
.如果真 (n < 2)
    返回 (2)
.如果真结束
返回 (积 (n - 1) * 积 (n - 2))
`))

run('内联整数属性读写不混淆实例，带副作用的方法仍逐次求值',()=>check(`
.局部变量 甲, 计数器
.局部变量 乙, 计数器
.局部变量 i, 整数型
.局部变量 和, 整数型
乙.写 (500)
.计次循环首 (1000, i)
    甲.写 (i)
    和 = 位与 (和 + 甲.读 (), 65535)
.计次循环尾 ()
.如果真 (和 ≠ 41748 或 甲.读 () ≠ 1000 或 乙.读 () ≠ 500)
    返回 (1)
.如果真结束
甲.写 (乙.递增 ())
.如果真 (甲.读 () ≠ 501 或 乙.读 () ≠ 501)
    返回 (2)
.如果真结束
返回 (0)
`,`.版本 2
.程序集 计数器
.程序集变量 名, 文本型
.程序集变量 数, 整数型
.子程序 写, , 公开
.参数 新值, 整数型
数 = 新值
.子程序 读, 整数型, 公开
返回 (数)
.子程序 递增, 整数型, 公开
数 = 数 + 1
返回 (数)
`))
