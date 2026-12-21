import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('btdownload', '本地校验')
compileMethods(lib, 'btdownload')
it.skipIf(!canBuild)('本地校验编译运行', async () => {
  expect(await lib.run()).toEqual(["0","“样例.txt”  1","100  4"])
}, 150000)


it.skipIf(!canBuild)('多文件跨块校验、被修改的块和非法路径', () => {
  lib.probe(["-lwinhttp","-lcrypt32","-lbcrypt"])
}, 150000)
