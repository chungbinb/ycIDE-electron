import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('exmlparser', '图书数据')
compileMethods(lib, 'exmlparser')
it.skipIf(!canBuild)('图书数据编译运行', async () => {
  expect(await lib.run()).toEqual(["“书名”  “数据与算法”  “42”"])
}, 150000)


it.skipIf(!canBuild)('默认编码、二进制节点和 DTD 拒绝', () => {
  lib.probe(["-lole32","-loleaut32","-lcrypt32","-luuid"])
}, 150000)
