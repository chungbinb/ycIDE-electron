import { readFileSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { libraryManager } from '../../src/main/libraryManager'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('vclbase', '键值表格')
compileMethods(lib, 'vclbase')
it.skipIf(!canBuild)('键值表格编译运行', async () => {
  expect(await lib.run()).toEqual(["“文档”"])
}, 150000)

it.skipIf(!canBuild)('联合窗口编译和运行', async () => {
  for (const id of ['jedi', 'eppt2000', 'eexcel2000', 'edirectx']) expect(libraryManager.load(id).success).toBe(true)
  const dir = join(lib.temp, 'form')
  copyTreeSync('examples/vclbase/界面与自动化', dir, { recursive: true })
  const path = join(dir, '_启动窗口.eyc')
  const output = join(dir, 'result.txt')
  const form = join(dir, '_启动窗口.efw')
  writeFileSync(form, JSON.stringify({ ...JSON.parse(readFileSync(form, 'utf8')), properties: { 可视: false } }))
  writeFileSync(path, readFileSync(path, 'utf8') + `
报表.置程序 (制表应用)
演示文稿.置程序 (演示应用, 假)
写到文件 (“${output}”, 到字节集 (明细.取单元格文本 (0, 0)))
_启动窗口.投递信息 (16, 0, 0)
`)
  const { result, errors } = await lib.compileDirectory(dir)
  expect(result.success, errors).toBe(true)
  const run = spawnSync(result.outputFile!, [], { cwd: dir, windowsHide: true, timeout: 10000 })
  expect(run.status, run.error?.message).toBe(0)
  expect(readFileSync(output,'utf8')).toBe('设备')
}, 150000)
