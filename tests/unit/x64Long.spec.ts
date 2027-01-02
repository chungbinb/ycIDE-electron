import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect, it} from 'vitest'
import {buildNativeProject} from '../../src/main/compilers/native/build'

const run = it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')

async function compile(source: string, debug = false) {
  const projectDir = mkdtempSync(join(tmpdir(),'yc-long-'))
  try {
    writeFileSync(join(projectDir,'p.epp'),'OutputType=WindowsConsole\nPlatform=windows\nFile=EYC|测试.eyc|1\n')
    writeFileSync(join(projectDir,'测试.eyc'),'.版本 3\n.程序集 测试\n.子程序 _启动子程序, 整数型\n'+source)
    const result = buildNativeProject({projectDir, arch:'x64', mode:debug?'run':'compile', debug})
    if (!result.success) throw Error(result.error)
    const proc = spawnSync(result.outputFile,[],{encoding:'utf8',timeout:5000,windowsHide:true})
    expect(proc.error).toBeUndefined()
    return {status:proc.status, stdout:proc.stdout, pe:readFileSync(result.outputFile)}
  } finally {
    await rm(projectDir,{recursive:true,force:true,maxRetries:5})
  }
}

run('x64 纯长整数计算不依赖堆分配，含第五个参数、嵌套调用及未使用的返回值',async()=>{
  const result = await compile(`.局部变量 甲, 长整数型
.局部变量 乙, 长整数型
甲 ＝ 1073741824
甲 ＝ 甲 × 4
乙 ＝ 合计 (甲, 2, -3, 4, 合计 (1, 2, 3, 4, 甲))
合计 (乙, 乙, 乙, 乙, 乙)
.如果真 (乙 － 甲 × 2 ≠ 13 或 甲 ＜ 0)
返回 (1)
.如果真结束
返回 (0)
.子程序 合计, 长整数型
.参数 一, 长整数型
.参数 二, 长整数型
.参数 三, 长整数型
.参数 四, 长整数型
.参数 五, 长整数型
返回 (一 ＋ 二 ＋ 三 ＋ 四 ＋ 五)`)
  expect(result.status).toBe(0)
  expect(result.pe.includes('HeapAlloc')).toBe(false)
})

run.each([false,true])('x64 有符号边界、引用写回、数组快照与递归，调试=%s',async debug=>{
  const result = await compile(`.局部变量 下限, 长整数型
.局部变量 副本, 长整数型
.局部变量 数组甲, 长整数型, , "2"
.局部变量 目标, 长整数型
下限 ＝ 到长整数 (“-9223372036854775808”)
副本 ＝ 下限
数组甲 [1] ＝ 下限
目标 ＝ 下限
增加 (目标)
.如果真 (目标 － 下限 ≠ 1 或 下限 / -1 ≠ 副本 或 下限 % -1 ≠ 0)
返回 (1)
.如果真结束
下限 ＝ -19
.如果真 (下限 / 8 ≠ -2 或 下限 % 8 ≠ -3 或 数组甲 [1] ≠ 副本 或 副本 ≥ 下限)
返回 (2)
.如果真结束
标准输出 (0, 递增 (副本, 10))
返回 (0)
.子程序 增加
.参数 数, 长整数型, 参考
数 ＝ 数 ＋ 1
.子程序 递增, 长整数型
.参数 数, 长整数型
.参数 次数, 整数型
.如果真 (次数 ＝ 0)
返回 (数)
.如果真结束
返回 (递增 (数 ＋ 1, 次数 － 1))`, debug)
  expect(result.status,result.stdout).toBe(0)
  expect(result.stdout.trim()).toBe('-9223372036854775798')
})

run('x64 长整数除零仍通过运行时错误退出',async()=>{
  const result = await compile(`.局部变量 数, 长整数型
.局部变量 除数, 长整数型
数 ＝ 42
数 ＝ 数 / 除数
返回 (0)`)
  expect(result.status).toBe(1)
  expect(result.stdout).toContain('长整数型除数不能为 0')
})
