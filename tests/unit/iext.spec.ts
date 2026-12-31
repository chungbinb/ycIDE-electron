import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('iext', '树与报表')
compileMethods(lib, 'iext')
it.skipIf(!canBuild)('树与报表通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(["2  “示例”  1","“42”  1","“就绪”  “刷新”"])
}, 150000)

it.skipIf(!canBuild)('在 Windows 原生窗口中读回树、状态条和列表数据', async () => {
  const dir = join(lib.temp, 'form')
  copyTreeSync('examples/iext/原生窗口',dir,{recursive:true})
  const path = join(dir, '_启动窗口.eyc')
  const output = join(dir,'result.txt')
  const form = join(dir,'_启动窗口.efw')
  writeFileSync(form,JSON.stringify({...JSON.parse(readFileSync(form,'utf8')),properties:{可视:false}}))
  writeFileSync(path,readFileSync(path,'utf8') + `
写到文件 (“${output}”, 到字节集 (目录.取项目文本 (1) ＋ 清单.取标题 (0, 1) ＋ 提示.取文本 (0) ＋ 工具.取标题 (0)))
_启动窗口.投递信息 (16, 0, 0)
`)
  const {result,errors} = await lib.compileDirectory(dir)
  expect(result.success,errors).toBe(true)
  const run = spawnSync(result.outputFile!,[],{cwd:dir,windowsHide:true,timeout:10000})
  expect(run.status,run.error?.message).toBe(0)
  expect(readFileSync(output,'utf8')).toBe('计算机26共 2 本图书目录')
},150000)

it.skipIf(!canBuild)('批量加入子树并检查删除后的索引', async () => {
  const result = await lib.run(lib.source.split('.局部变量')[0] + `
.局部变量 目录, 树型框
.局部变量 标题, 文本型, , "2"
.局部变量 数值, 整数型, , "2"
标题 [1] ＝ “甲”
标题 [2] ＝ “乙”
数值 [1] ＝ 41
数值 [2] ＝ 42
目录.加入项目 (-1, “根”)
目录.加入项目 (-1, “另一项”)
目录.加入项目 (0, 标题, 0, -1, 数值)
调试输出 (目录.取项目文本 (2), 目录.取项目数值 (2), 目录.取父项目 (2))
目录.删除项目 (0)
调试输出 (目录.取项目数 (), 目录.取项目文本 (0))
`)
  expect(result).toEqual(['“乙”  42  0','1  “另一项”'])
},150000)
