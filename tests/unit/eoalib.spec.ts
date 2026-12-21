import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('eoalib', '办公文档')
compileMethods(lib, 'eoalib')
it.skipIf(!canBuild)('办公文档编译运行', async () => {
  expect(await lib.run()).toEqual(['“表格1”  “中文”', '“中文”'])
}, 150000)


it.skipIf(!canBuild)('工作表共享、表格插删、受损快照和页面输出', () => {
  lib.probe(["-lole32","-lwininet","-lcrypt32","-lcomdlg32","-lgdiplus","-lgdi32","-luser32"])
}, 150000)
