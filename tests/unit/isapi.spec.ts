import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('isapi', '表单处理')
compileMethods(lib, 'isapi')
it.skipIf(!canBuild)('表单处理编译运行', async () => {
  expect(await lib.run()).toEqual(["“小明的图书”","“中文 +ABC”","“本机”"])
}, 150000)

it.skipIf(!canBuild)('ISAPI 模拟宿主分段读取、头和筛选器事件', () => lib.probe(["-loleaut32","-lole32"]), 150000)
