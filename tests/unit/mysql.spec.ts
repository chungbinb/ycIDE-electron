import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('mysql', '连接检查')
compileMethods(lib, 'mysql')
it.skipIf(!canBuild)('连接检查编译运行', async () => {
  expect(await lib.run()).toEqual(["“1”  0  0"])
}, 150000)
