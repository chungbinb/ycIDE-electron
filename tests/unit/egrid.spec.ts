import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('egrid', '销售表')
compileMethods(lib, 'egrid')
it.skipIf(!canBuild)('销售表编译运行', async () => {
  expect(await lib.run()).toEqual(["“42”  “42”"])
}, 150000)

it.skipIf(!canBuild)('原生窗口键入、合并、只读、存档及预览', () => lib.probe(["-lgdi32","-lgdiplus","-luser32","-lcomdlg32","-lole32","-loleaut32"]), 150000)
