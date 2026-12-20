import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('iext2', '动画场景')
compileMethods(lib, 'iext2')
it.skipIf(!canBuild)('动画场景编译运行', async () => {
  expect(await lib.run()).toEqual(["1  “测试”  7"])
}, 150000)

it.skipIf(!canBuild)('RichEdit、图片组、背景像素、碰撞及布局边界', () => {
  lib.probe(['-lgdiplus','-lcomctl32','-luser32','-lgdi32','-lcomdlg32','-lshell32','-lwinmm','-lole32','-luuid'])
}, 150000)
