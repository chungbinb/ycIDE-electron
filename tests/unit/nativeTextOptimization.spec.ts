import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const run = it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')

async function check(source: string) {
  const projectDir = mkdtempSync(join(tmpdir(), 'ycide-text-'))
  try {
    writeFileSync(join(projectDir, 'p.epp'), 'ProjectName=demo\nOutputType=WindowsConsole\nPlatform=windows\nFile=EYC|启动.eyc|1\n')
    writeFileSync(join(projectDir, '启动.eyc'), '.版本 2\n.程序集 启动\n.子程序 _启动子程序, 整数型\n' + source)
    for (const arch of ['x64', 'x86']) {
      for (const staticLink of [false, true]) {
        const result = buildNativeProject({ projectDir, arch, mode: 'compile',
          target: staticLink ? { outputType: 'Project', staticLink } : undefined })
        expect(result.error, arch).toBeUndefined()
        const proc = spawnSync(result.outputFile, [], { timeout: 5000 })
        expect(proc.error).toBeUndefined()
        expect(proc.status, arch).toBe(0)
      }
    }
  } finally {
    await rm(projectDir, { recursive: true, force: true, maxRetries: 5 })
  }
}

run('UTF-8 长度跨越 SIMD 边界，查找跳过不完整匹配并按码点返回', () => check(`
.局部变量 文, 文本型
.局部变量 空串, 文本型
.如果真 (取文本长度 (空串) ≠ 0 或 寻找文本 (空串, “a”) ≠ -1)
    返回 (1)
.如果真结束
文 ＝ “123456789012345😀甲乙甲丙abc”
.如果真 (取文本长度 (文) ≠ 23 或 寻找文本 (文, “甲丙”) ≠ 19)
    返回 (2)
.如果真结束
.如果真 (寻找文本 (文, “甲”, 18) ≠ 19 或 寻找文本 (文, “甲”, 22) ≠ -1)
    返回 (3)
.如果真结束
文 ＝ “1234567890123456”
.如果真 (取文本长度 (文) ≠ 16 或 寻找文本 (文, “56”, 8) ≠ 15)
    返回 (4)
.如果真结束
返回 (0)
`))

run('重复追加保留共享前缀、空循环及末次计数，变量自拼接不提升', () => check(`
.局部变量 文, 文本型
.局部变量 原, 文本型
.局部变量 片, 文本型
.局部变量 i, 整数型
.局部变量 上限, 整数型
文 ＝ “前”
原 ＝ 文
片 ＝ “🙃甲”
上限 ＝ 1001
i ＝ -2
.判断循环首 (i ＜ 上限)
    文 ＝ 文 ＋ 片
    i ＝ i ＋ 1
.判断循环尾
.判断循环首 (i ＜ 9)
    文 ＝ 文 ＋ “多余”
    i ＝ i ＋ 1
.判断循环尾
.如果真 (原 ≠ “前” 或 i ≠ 1001 或 取文本长度 (文) ≠ 2007 或 取文本右边 (文, 2) ≠ 片)
    返回 (1)
.如果真结束
i ＝ 0
.判断循环首 (i ＜ 3)
    原 ＝ 原 ＋ 原
    i ＝ i ＋ 1
.判断循环尾
.如果真 (原 ≠ “前前前前前前前前”)
    返回 (2)
.如果真结束
返回 (0)
`))

run('替换按原文搜索，支持长度变化、限次、忽略大小写和删除', () => check(`
.局部变量 文, 文本型
文 ＝ “甲AbcABCabc乙”
.如果真 (子文本替换 (文, “abc”, “ABCabc”, 2, 2, 假) ≠ “甲ABCabcABCabcabc乙”)
    返回 (1)
.如果真结束
.如果真 (子文本替换 (文, “abc”, “”, , , 假) ≠ “甲乙”)
    返回 (2)
.如果真结束
.如果真 (子文本替换 (文, “abc”, “中”, 3, , 真) ≠ “甲AbcABC中乙”)
    返回 (3)
.如果真结束
返回 (0)
`))
