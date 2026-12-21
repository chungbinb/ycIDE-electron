import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('ogrelib', '向量变换')
compileMethods(lib, 'ogrelib')
it.skipIf(!canBuild)('向量变换编译运行', async () => {
  expect(await lib.run()).toEqual(["5  13  24  30"])
}, 150000)


it.skipIf(!canBuild)('三维网格边界与适配器显示模式', () => {
  lib.probe(["-ld3d9","-ld3dx9_43","-ldxguid","-luser32"])
}, 150000)
