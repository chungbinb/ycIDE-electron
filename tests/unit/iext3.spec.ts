import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('iext3', '菜单和子夹')
compileMethods(lib, 'iext3')
it.skipIf(!canBuild)('菜单和子夹编译运行', async () => {
  expect(await lib.run()).toEqual(["“打开”  “首页”  42"])
}, 150000)
