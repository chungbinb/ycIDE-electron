import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const run = it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')

async function check(source: string) {
  const projectDir = mkdtempSync(join(tmpdir(), 'ycide-array-'))
  try {
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\nFile=EDT|记录.edt|1\n')
    writeFileSync(join(projectDir, '记录.edt'), '.版本 2\n.数据类型 坐标项\n.成员 横, 整数型\n.成员 纵, 整数型\n')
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

run('追加先求值，缩容重用时清零旧成员并保留文本引用', () => check(`
.局部变量 数, 整数型, , "0"
.局部变量 词, 文本型, , "0"
.局部变量 别名, 文本型
.局部变量 i, 整数型
i ＝ 0
.判断循环首 (i ＜ 4097)
    加入成员 (数, 取数组成员数 (数))
    i ＝ i ＋ 1
.判断循环尾
.如果真 (数 [1] ≠ 0 或 数 [4097] ≠ 4096)
    返回 (1)
.如果真结束
重定义数组 (数, 真, 2)
重定义数组 (数, 真, 4097)
.如果真 (数 [2] ≠ 1 或 数 [3] ≠ 0 或 数 [4097] ≠ 0)
    返回 (2)
.如果真结束
加入成员 (词, “甲”, 到文本 (i))
加入成员 (词, 词 [2], 词 [1])
别名 ＝ 词 [3]
重定义数组 (词, 真, 1)
重定义数组 (词, 真, 4)
.如果真 (别名 ≠ “4097” 或 词 [1] ≠ “甲” 或 词 [3] ≠ “”)
    返回 (3)
.如果真结束
重定义数组 (词, 假, 0)
加入成员 (词, 别名)
.如果真 (词 [1] ≠ “4097”)
    返回 (4)
.如果真结束
返回 (0)
`))

run('动态结构数组按实际长度访问，双列向量求和包含末尾三个元素', () => check(`
.局部变量 表, 坐标项, , "0"
.局部变量 i, 整数型
.局部变量 合计, 整数型
重定义数组 (表, 假, 11)
i ＝ 0
.判断循环首 (i ＜ 取数组成员数 (表))
    表 [i ＋ 1].横 ＝ i ＋ 1
    表 [i ＋ 1].纵 ＝ i % 4
    i ＝ i ＋ 1
.判断循环尾
i ＝ 0
合计 ＝ 0
.判断循环首 (i ＜ 取数组成员数 (表))
    合计 ＝ 合计 ＋ 表 [i ＋ 1].横 ＋ 表 [i ＋ 1].纵
    i ＝ i ＋ 1
.判断循环尾
.如果真 (合计 ≠ 81 或 i ≠ 11 或 表 [11].横 ≠ 11)
    返回 (1)
.如果真结束
返回 (0)
`))

run('结构成员周期累加和相减保留初值、非零起点与负数求余语义', () => check(`
.局部变量 点, 坐标项
.局部变量 i, 整数型
点.横 ＝ 10
点.纵 ＝ 30
i ＝ 3
.判断循环首 (i ＜ 11)
    点.横 ＝ 点.横 ＋ i % 8
    点.纵 ＝ 点.纵 － i % 4
    i ＝ i ＋ 1
.判断循环尾
.如果真 (点.横 ≠ 38 或 点.纵 ≠ 18 或 i ≠ 11)
    返回 (1)
.如果真结束
i ＝ -3
.判断循环首 (i ＜ 2)
    点.横 ＝ 点.横 ＋ i % 4
    i ＝ i ＋ 1
.判断循环尾
返回 (点.横 － 33)
`))
