import { readFileSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { libraryManager } from '../../src/main/libraryManager'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('htmlview', '浏览器状态')
compileMethods(lib, 'htmlview')
it.skipIf(!canBuild)('浏览器状态编译运行', async () => {
  expect(await lib.run()).toEqual(["0  0"])
}, 150000)


it.skipIf(!canBuild)('浏览器加载本地 HTML 并取得文档对象', () => {
  lib.probe(["-lole32","-loleaut32","-luuid","-luser32"])
}, 150000)


it.skipIf(!canBuild)('联合窗口编译和运行', async () => {
  expect(libraryManager.load('eoalib').success).toBe(true)
  const dir = join(lib.temp, 'form')
  copyTreeSync('examples/htmlview/文档窗口', dir, { recursive: true })
  const path = join(dir, '_启动窗口.eyc')
  const output = join(dir, 'result.txt')
  const form = join(dir, '_启动窗口.efw')
  writeFileSync(form, JSON.stringify({ ...JSON.parse(readFileSync(form, 'utf8')), properties: { 可视: false } }))
  writeFileSync(path, readFileSync(path, 'utf8') + `
写到文件 (“${output}”, 到字节集 (数据表.取表格单元格文本 (“表格1”, 1, 1)))
_启动窗口.投递信息 (16, 0, 0)
`)
  const { result, errors } = await lib.compileDirectory(dir)
  expect(result.success, errors).toBe(true)
  const run = spawnSync(result.outputFile!, [], { cwd: dir, windowsHide: true, timeout: 10000 })
  expect(run.status, run.error?.message).toBe(0)
  expect(readFileSync(output,'utf8')).toBe('项目')
}, 150000)
