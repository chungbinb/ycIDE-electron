import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('phonecortrol', '离线参数检查')
compileMethods(lib, 'phonecortrol')
it.skipIf(!canBuild)('离线参数检查编译运行', async () => {
  expect(await lib.run()).toEqual(['0', '“号码或延时无效”'])
}, 150000)

it.skipIf(!canBuild)('电话事件绑定仅编译，不打开线路', async () => {
  const { result, errors } = await lib.build(lib.source + `
线路.初始化 ()
.子程序 _线路_接通
.子程序 _线路_检测按键
.参数 键值, 字节型
.子程序 _线路_收集按键完毕
.参数 按键串, 文本型
.参数 原因, 整数型
`)
  expect(result.success, errors).toBe(true)
}, 150000)
