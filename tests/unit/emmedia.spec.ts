import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('emmedia', '波形格式')
compileMethods(lib, 'emmedia')
it.skipIf(!canBuild)('波形格式编译运行', async () => {
  expect(await lib.run()).toEqual(["“PCM WAV”  32","2  48000  16"])
}, 150000)

it.skipIf(!canBuild)('PCM 单声道 8 位转双声道 16 位及重采样', () => lib.probe(["-lwinmm"]), 150000)
