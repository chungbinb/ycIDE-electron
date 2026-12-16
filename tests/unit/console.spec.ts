import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('console', '光标与填充')
const start = '.版本 2\n.支持库 console\n.程序集 程序集1\n.子程序 _启动子程序\n.局部变量 控制台, 控制台对象\n'

describe('控制台操作支持库', () => {
  it('12 条命令均已从仅接口标记为已实现', () => {
    const commands = lib.info().commands
    expect(commands).toHaveLength(12)
    expect(commands.every(c => !c.interfaceOnly)).toBe(true)
  })

  it('公开命令元数据完整：10 条可见、2 条隐藏，4 个输出参数变量', () => {
    const commands = lib.info().commands
    expect(commands.filter(c => !c.isHidden)).toHaveLength(10)
    expect(commands.filter(c => c.isHidden).map(c => c.name).sort()).toEqual(['析构', '构造'].sort())
    const variables = commands.flatMap(c => (c.params || []).filter(p => p.isVariable).map(p => `${c.name}.${p.name}`))
    expect(variables.sort()).toEqual([
      '取光标位置.横坐标', '取光标位置.纵坐标',
      '取显示区大小.宽度', '取显示区大小.高度',
    ].sort())
  })

  it.skipIf(!canBuild)('直接编译并运行 probe，验证导出实现', () => {
    lib.probe([])
  }, 140000)

  it.skipIf(!canBuild)('经 IDE 编译链验证输出参数按引用写回与符号签名匹配', async () => {
    const { result, errors } = await lib.build(start + `.局部变量 横, 整数型
.局部变量 纵, 整数型
.局部变量 宽, 整数型
.局部变量 高, 整数型
控制台.置光标位置 (2, 3)
控制台.取光标位置 (横, 纵)
控制台.取显示区大小 (宽, 高)
调试输出 (横, 纵)
调试输出 (宽 ＞ 0, 高 ＞ 0)
`)
    expect(result.success, errors).toBe(true)
  }, 140000)

  it.skipIf(!canBuild)('纯输入命令（显隐、填充、输出、清屏）可正确编译链接', async () => {
    const { result, errors } = await lib.build(start + `调试输出 (控制台.显示光标 (), 控制台.隐藏光标 ())
调试输出 (控制台.填充背景颜色 (0, 0, #控制台颜色.红色, 4))
调试输出 (控制台.填充字符 (0, 0, “中”, 4))
控制台.输出 (0, 0, 真, #控制台颜色.白色, #控制台颜色.黑色, “你好”)
控制台.清屏 ()
`)
    expect(result.success, errors).toBe(true)
  }, 140000)
})
