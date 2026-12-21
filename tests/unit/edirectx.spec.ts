import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('edirectx', '页面绘制')
compileMethods(lib, 'edirectx')
it.skipIf(!canBuild)('页面绘制编译运行', async () => {
  expect(await lib.run()).toEqual(["64  65280  255"])
}, 150000)


it.skipIf(!canBuild)('透明色、翻转、BMP 重载和像素碰撞', () => {
  lib.probe(["-lwinmm","-lgdi32","-ldsound","-ldxguid","-lxinput9_1_0","-lshell32","-lcomctl32","-luser32"])
}, 150000)
