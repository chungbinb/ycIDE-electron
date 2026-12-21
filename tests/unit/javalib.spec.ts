import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('javalib', '调用Java')
compileMethods(lib, 'javalib')
it.skipIf(!canBuild || !(process.env.JAVA_HOME || process.env.JDK_HOME))('调用Java编译运行', async () => {
  expect(await lib.run()).toEqual(["12  “中文”","39"])
}, 150000)
