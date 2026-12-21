import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('sqlitedb', '参数查询')
compileMethods(lib, 'sqlitedb')
it.skipIf(!canBuild)('参数查询编译运行', async () => {
  expect(await lib.run()).toEqual(["1","1","“中文”","1","“中文”"])
}, 150000)
