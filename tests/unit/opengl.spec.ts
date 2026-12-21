import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('opengl', '设备环境')
compileMethods(lib, 'opengl')
it.skipIf(!canBuild)('设备环境编译运行', async () => {
  expect(await lib.run()).toEqual(["1"])
}, 150000)


it.skipIf(!canBuild)('隐藏窗口绘制、像素回读和投影逆变换', () => {
  lib.probe(["-lopengl32","-lglu32","-lgdi32","-luser32"])
}, 150000)
