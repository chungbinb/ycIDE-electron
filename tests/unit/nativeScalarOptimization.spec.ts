import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { lowerSources } from '../../src/main/compilers/native/frontend'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { allocate } from '../../src/main/compilers/native/ssa'
import type { NativeSlot } from '../../src/main/compilers/native/ir'

const run = it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')

it('SSA 合并相同分支常量，保留有冲突的定义', () => {
  for (const other of [17, 18]) {
    const p = lowerSources([['启动.eyc', `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
返回 (分流 (1))
.子程序 分流, 整数型
.参数 输入, 整数型
.局部变量 结果, 整数型
.如果 (输入 ＞ 0)
    结果 ＝ 17
.否则
    结果 ＝ ${other}
.如果结束
返回 (结果)
`]])
    const result = p.functions.find(f => f.parameters.length === 1)!.body.at(-1)
    expect(result).toMatchObject({ kind: 'return', value: other === 17 ? { kind: 'literal', value: 17 } : { kind: 'load' } })
  }
})

it('活跃范围不重叠时共享寄存器，同时活跃的值必须分开', () => {
  const slot = (slot: number): NativeSlot => ({ storage: 'local', type: 'int', slot })
  const load = (x: number) => ({ kind: 'load' as const, source: slot(x) })
  const plan = allocate([
    { kind: 'store', target: slot(2), value: { kind: 'binary', operator: '+', left: load(0), right: load(1) } },
    { kind: 'return', value: load(2) }
  ], [0, 1, 2], [3, 6], true)!
  expect(plan.registers.size).toBe(3)
  expect(plan.registers.get(0)).not.toBe(plan.registers.get(1))
  expect(plan.incoming).toEqual(new Set([0, 1]))
})

run('嵌套循环只跳出内层，外层结束后写回最后一次迭代的值', () => check(`
.局部变量 i, 整数型
.局部变量 j, 整数型
.局部变量 a, 整数型
.局部变量 b, 整数型
.局部变量 和值, 整数型
i ＝ 0
和值 ＝ 0
.判断循环首 (i ＜ 10)
    j ＝ 0
    .判断循环首 (j ＜ 10)
        j ＝ j ＋ 1
        .如果真 (j ＞ 3)
            跳出循环 ()
        .如果真结束
        a ＝ i × 3 ＋ j
        b ＝ a ＋ 1
        和值 ＝ 和值 ＋ b
    .判断循环尾
    i ＝ i ＋ 1
.判断循环尾
.如果真 (和值 ≠ 495 或 j ≠ 4 或 a ≠ 30 或 b ≠ 31)
    返回 (1)
.如果真结束
返回 (0)
`))

run('双架构跨分支及回边分配，检查提前返回、继续、退出和寄存器溢出', () => check(`
.如果真 (计算 (0) ≠ 7 或 计算 (1) ≠ 8 或 计算 (20) ≠ 71 或 计算 (－1) ≠ 99)
    返回 (1)
.如果真结束
返回 (0)
.子程序 计算, 整数型
.参数 上限, 整数型
.局部变量 i, 整数型
.局部变量 a, 整数型
.局部变量 b, 整数型
.局部变量 c, 整数型
.局部变量 d, 整数型
.如果真 (上限 ＜ 0)
    返回 (99)
.如果真结束
i ＝ 0
a ＝ 1
b ＝ 2
c ＝ 3
d ＝ 1
.判断循环首 (i ＜ 上限)
    i ＝ i ＋ 1
    a ＝ a ＋ i
    .如果真 (i ＝ 1)
        到循环尾 ()
    .如果真结束
    b ＝ b ＋ 2
    c ＝ c ＋ 3
    d ＝ d ＋ 1
    .如果真 (i ＝ 7)
        跳出循环 ()
    .如果真结束
.判断循环尾
返回 (a ＋ b ＋ c ＋ d)
`))

async function check(source: string) {
  const projectDir = mkdtempSync(join(tmpdir(), 'ycide-ir-'))
  try {
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\n')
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

it('中间表示折叠常量、删除被覆盖的写入和不可达分支', () => {
  const program = lowerSources([['启动.eyc', `.版本 2
.程序集 启动
.子程序 _启动子程序, 整数型
.局部变量 值, 整数型
值 ＝ 12
值 ＝ 2147483647 ＋ 1
.如果真 (值 ＞ 0)
    返回 (1)
.如果真结束
返回 (值 ＋ 2)
`]])
  const body = program.functions[0].body
  expect(body.filter(s => s.kind === 'store')).toHaveLength(1)
  expect(body.some(s => s.kind === 'if')).toBe(false)
  expect(body.at(-1)).toMatchObject({ kind: 'return', value: { kind: 'literal', value: -2147483646 } })
})

run('外提循环不变量时保留循环依赖，并跳过零次循环内的除零操作', () => check(`
.局部变量 i, 整数型
.局部变量 x, 整数型
.局部变量 总, 整数型
i ＝ 0
x ＝ 7
总 ＝ 0
.判断循环首 (i ＜ 10)
    总 ＝ 总 ＋ (x × 3 ＋ i)
    i ＝ i ＋ 1
.判断循环尾
.判断循环首 (i ＜ 0)
    总 ＝ 总 ＋ x % (x － 7)
.判断循环尾
返回 (总 － 255)
`))

run('传播跨越重新赋值时使用旧值，传址调用使原有推断失效', () => check(`
.局部变量 甲, 整数型
.局部变量 乙, 整数型
.局部变量 丙, 整数型
甲 ＝ 7
修改 (甲)
乙 ＝ 甲 × 3
丙 ＝ 甲 × 3
甲 ＝ 11
.如果真 (乙 ≠ 24 或 丙 ≠ 24 或 甲 ≠ 11)
    返回 (1)
.如果真结束
返回 (0)
.子程序 修改
.参数 项, 整数型, 参考
项 ＝ 项 ＋ 1
`))

run('循环寄存器回写覆盖零次循环、条件选择、提前退出和溢出', () => check(`
.局部变量 i, 整数型
.局部变量 x, 整数型
.局部变量 y, 整数型
.局部变量 合计, 整数型
.局部变量 备份, 整数型
i ＝ 0
x ＝ 3
合计 ＝ 2147483647
.判断循环首 (i ＜ 1000)
    y ＝ (x ＋ i) % 32
    备份 ＝ y × 2 ＋ 1
    .如果 (备份 ＞ 30)
        x ＝ 备份 － 13
    .否则
        x ＝ 备份 ＋ 7
    .如果结束
    合计 ＝ 合计 ＋ x
    .如果真 (i ＝ 123)
        跳出循环 ()
    .如果真结束
    i ＝ i ＋ 1
.判断循环尾
.判断循环首 (i ＜ 0)
    备份 ＝ 0
    i ＝ i ＋ 1
.判断循环尾
.如果真 (i ≠ 123 或 x ≠ 50 或 y ≠ 31 或 合计 ≠ -2147479991 或 备份 ≠ 63)
    返回 (1)
.如果真结束
返回 (0)
`))

run('常数整除和余数在有符号边界与动态除数一致', () => {
  const divisors = [3, 5, 7, 31, 97, 127, 1009, 65537, 1073741825, 2147483647]
  const values = [-2147483648, -2147483647, -194, -97, -7, -1, 0, 1, 97, 194, 2147483647]
  const lines = divisors.map((d, i) => `
除数 ＝ 取值 (${d})
.如果真 (值 / ${d} ≠ 值 / 除数 或 值 % ${d} ≠ 值 % 除数)
    返回 (${i + 1})
.如果真结束`).join('\n')
  return check(values.map(n => `.如果真 (验证 (${n}) ≠ 0)
    返回 (1)
.如果真结束`).join('\n') + `
返回 (0)
.子程序 验证, 整数型
.参数 值, 整数型
.局部变量 除数, 整数型
${lines}
返回 (0)
.子程序 取值, 整数型
.参数 数, 整数型
.局部变量 临时, 整数型
临时 ＝ 数
返回 (临时)
`)
})

run('计次循环只计算一次上限，保留空循环、改写索引、继续和跳出的语义', () => check(`
.局部变量 i, 整数型
.局部变量 上限, 整数型
.局部变量 合计, 整数型
.局部变量 实数, 双精度小数型
i = 19
实数 = 0.5
.计次循环首 (0, i)
    实数 = 实数 + 0.25
.计次循环尾 ()
.如果真 (i ≠ 19 或 实数 ≠ 0.5)
    返回 (1)
.如果真结束
上限 = 7
.计次循环首 (上限, i)
    上限 = 1
    .如果真 (i = 2)
        i = 20
        到循环尾 ()
    .如果真结束
    .如果真 (i = 5)
        跳出循环 ()
    .如果真结束
    合计 = 合计 + i
.计次循环尾 ()
.如果真 (i ≠ 5 或 合计 ≠ 8)
    返回 (2)
.如果真结束
.计次循环首 (i, i)
    实数 = 实数 + 0.25
.计次循环尾 ()
.如果真 (实数 ≠ 1.75 或 i ≠ 5)
    返回 (3)
.如果真结束
返回 (0)
`))

run('奇偶累加处理负偏移、奇数尾项和依赖累加器的条件', () => check(`
.局部变量 i, 整数型
.局部变量 值, 整数型
.局部变量 偏移, 整数型
偏移 = -6
值 = 5
.计次循环首 (7, i)
    .如果 ((i + 偏移) % 2 ≠ 0)
        值 = 值 + 4
    .否则
        值 = 值 - 2
    .如果结束
.计次循环尾 ()
.如果真 (值 ≠ 15 或 i ≠ 7)
    返回 (1)
.如果真结束
.计次循环首 (4, i)
    .如果 ((i + 值) % 2 = 0)
        值 = 值 + 3
    .否则
        值 = 值 - 1
    .如果结束
.计次循环尾 ()
返回 (值 - 27)
`))
