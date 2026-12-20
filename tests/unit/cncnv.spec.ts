import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('cncnv', '简繁与内码')

describe('第 11 项 文字编码转换', () => {
  it('每个导出常量在示例中使用一次', () => {
    const { commands, constants } = lib.info()
    expect(commands.map(c => c.name)).toEqual(['内码转换'])
    expect(constants.map(c => Number(c.value))).toEqual([1, 2, 3, 4, 5, 6, 7])
    for (const c of constants) expect(lib.source.split('#' + c.name + ')')).toHaveLength(2)
  })

  it.skipIf(!canBuild)('简繁映射保留非汉字，跨代码页拒绝无法表示的输入，非法方式返回空文本', async () => {
    const output = await lib.run(lib.source + [
      '', '调试输出 (取文本长度 (内码转换 (“🌏”, #GBK到SJIS)))',
      '调试输出 (取文本长度 (内码转换 (“无效”, 8)))',
      '调试输出 (取文本长度 (内码转换 (“”, 4)))',
    ].join('\n'))
    expect(output).toEqual(['“漢語 ABC 123！🌏”', '“汉语 ABC 123！🌏”', '“漢字”', '“漢字”', '“汉语”', '“日本語”', '“日本語”', '0', '0', '0'])
  }, 120000)
})
