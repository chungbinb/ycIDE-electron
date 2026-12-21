import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('jedi', '手势跟踪')
compileMethods(lib, 'jedi')
it.skipIf(!canBuild)('手势跟踪编译运行', async () => {
  expect(await lib.run()).toEqual(["0"])
}, 150000)
