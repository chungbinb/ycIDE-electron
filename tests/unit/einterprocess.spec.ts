import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('einterprocess', '共享记录')
compileMethods(lib, 'einterprocess')
it.skipIf(!canBuild)('共享记录编译运行', async () => {
  expect(await lib.run()).toEqual(["“hello”"])
}, 150000)
it.skipIf(!canBuild)('管道、邮槽和映射边界', () => lib.probe([]), 150000)
