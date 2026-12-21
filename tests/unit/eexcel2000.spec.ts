import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('eexcel2000', '自动化绑定')
compileMethods(lib, 'eexcel2000')
it.skipIf(!canBuild)('自动化绑定编译运行', async () => {
  expect(await lib.run()).toEqual(["0"])
}, 150000)


it.skipIf(!canBuild)('模拟 Office 自动化并检查参数和引用释放', () => {
  lib.probe(["-lole32","-loleaut32","-luuid"])
}, 150000)


it.skipIf(!canBuild)('编译 新建工作表 示例，不启动 Office', async () => {
  const { result, errors } = await lib.build(readFileSync('examples/eexcel2000/新建工作表.eyc', 'utf8'))
  expect(result.success, errors).toBe(true)
}, 150000)
