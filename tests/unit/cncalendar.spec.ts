import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('cncalendar', '春节和闰月')
compileMethods(lib, 'cncalendar')
it.skipIf(!canBuild)('春节和闰月通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(["“甲辰年(龙)正月初一 2024-2-10”  2","2023  2  1  1","“甲子”  “龙”"])
}, 150000)

it.skipIf(!canBuild)('整表逐日往返并核对春节、立春和冬至', () => {
  lib.probe(['-loleaut32','-lcomctl32','-luser32'])
}, 150000)
