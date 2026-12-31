import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { copyTreeSync } from '../../src/main/fsCopy'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
const lib = nativeLibrary('iext5', '_启动窗口')
it.skipIf(!canBuild)('提示信息窗口', async () => {
  const dir = join(lib.temp, 'form')
  copyTreeSync('examples/iext5',dir,{recursive:true})
  const path = join(dir, '_启动窗口.eyc')
  const output = join(dir,'result.txt')
  const form = join(dir,'_启动窗口.efw')
  writeFileSync(form,JSON.stringify({...JSON.parse(readFileSync(form,'utf8')),properties:{可视:false}}))
  writeFileSync(path,readFileSync(path,'utf8') + `
.如果真 (假)
    提示.关联工具条 (说明)
    提示.弹出提示框 (0, 0, “提示”)
.如果真结束
写到文件 (“${output}”, 到字节集 (到文本 (成功)))
_启动窗口.投递信息 (16, 0, 0)
`)
  const {result,errors} = await lib.compileDirectory(dir)
  expect(result.success,errors).toBe(true)
  const run = spawnSync(result.outputFile!,[],{cwd:dir,windowsHide:true,timeout:10000})
  expect(run.status,run.error?.message).toBe(0)
  expect(readFileSync(output,'utf8')).toBe('真')
},150000)
