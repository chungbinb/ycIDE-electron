import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { join } from 'node:path'
import { libraryManager } from '../../src/main/libraryManager'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('codestyleedit', '代码定位')
compileMethods(lib, 'codestyleedit')
it.skipIf(!canBuild)('代码定位编译运行', async () => {
  expect(await lib.run()).toEqual(["“中文ABC”  6  9","6  2"])
}, 150000)

it.skipIf(!canBuild)('五库联合窗口回读中文、非可视组件和设计器属性', async () => {
  for (const id of ['egrid', 'isapi', 'phonecortrol', 'emmedia']) {
    expect(libraryManager.load(id).success).toBe(true)
  }
  const dir = join(lib.temp, 'form')
  copyTreeSync('examples/codestyleedit/联合窗口', dir, { recursive: true })
  const path = join(dir, '_启动窗口.eyc')
  const output = join(dir, 'result.txt')
  const form = join(dir, '_启动窗口.efw')
  writeFileSync(form, JSON.stringify({ ...JSON.parse(readFileSync(form, 'utf8')), properties: { 可视: false } }))
  writeFileSync(path, readFileSync(path, 'utf8') + `
写到文件 (“${output}”, 到字节集 (清单.取数据 (1, 1) ＋ 清单.取数据 (2, 1) ＋ 清单.取数据 (3, 1) ＋ 到文本 (清单.行数)))
_启动窗口.投递信息 (16, 0, 0)
`)
  const { result, errors } = await lib.compileDirectory(dir)
  expect(result.success, errors).toBe(true)
  const run = spawnSync(result.outputFile!, [], { cwd: dir, windowsHide: true, timeout: 10000 })
  expect(run.status, run.error?.message).toBe(0)
  expect(readFileSync(output,'utf8')).toBe('中文 ABCPCM WAV38')
}, 150000)
