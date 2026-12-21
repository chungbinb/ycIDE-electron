import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('eword2000', '新建文档')
compileMethods(lib, 'eword2000')
it.skipIf(!canBuild)('未创建 Word 时安全返回', async () => {
  const code = lib.source.split('.如果真')[0] + '调试输出 (文档.添加文档 (), 图形.置文档 (文档))\n'
  expect(await lib.run(code)).toEqual(['0  0'])
}, 150000)


it.skipIf(!canBuild)('模拟 Word 自动化，校验文档绑定、输入和图形参数顺序', () => {
  lib.probe(["-lole32","-loleaut32","-luuid"])
}, 150000)


it.skipIf(!canBuild)('编译真实 Word 示例', async () => {
  const { result, errors } = await lib.build(lib.source)
  expect(result.success, errors).toBe(true)
}, 150000)
