import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('evectoraframe', '三角形跳帧')
compileMethods(lib, 'evectoraframe')
it.skipIf(!canBuild)('三角形跳帧通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(["“”  1","2  1  1","1"])
}, 150000)

it.skipIf(!canBuild)('原生窗口离屏逐帧核对三角形像素和截断数据', () => {
  lib.probe(['-lgdi32','-luser32','-lwinmm'])
}, 150000)
