import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

for (const arch of ['x86', 'x64']) {
  it.skipIf(process.platform !== 'win32')(arch + ' 多库普通和静态链接均可调用新旧命令', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yc-mixed-libs-'))
    try {
      writeFileSync(join(dir, 'mixed.epp'), 'OutputType=Console\nPlatform=' + arch + '\nFile=EYC|main.eyc|1\n')
      writeFileSync(join(dir, 'main.eyc'), `.版本 2
.支持库 ecalc
.支持库 erawsock
.支持库 eapi
.支持库 edatastructure
.程序集 主程序集
.子程序 _启动子程序
.局部变量 底数, 大数
.局部变量 指数, 大数
.局部变量 幂, 大数
.局部变量 解析, 原始套接字
.局部变量 回应, ICMP报头
.局部变量 二叉, 二叉树
底数.导入文本 (“2”)
指数.导入文本 (“10”)
幂 ＝ 底数.求次方 (指数)
回应.ICMP类型 ＝ 8
回应.标识符 ＝ 42
回应.序号 ＝ 7
解析.构造ICMP报头 (回应)
标准输出 (, 幂.导出文本 (), “|”, 回应.ICMP校验和, “|”, 二叉.取二叉树深度 (), “|”, 清除历史记录 (99), “|”, 到大写 (“ok”))`)
      for (const staticLink of [false, true]) {
        const result = buildNativeProject({ projectDir: dir, mode: 'compile', arch, target: staticLink ? { outputType: 'Project', staticLink: true } : undefined })
        expect(result.error).toBeUndefined()
        const run = spawnSync(result.outputFile!, [], { cwd: dir, windowsHide: true, encoding: 'utf8', timeout: 10000 })
        expect(run.status, run.stdout + run.stderr).toBe(0)
        expect(run.stdout).toBe('1024|63438|0|假|OK')
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    }
  }, 30000)
}
