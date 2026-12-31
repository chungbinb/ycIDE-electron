import { describe, it, expect } from 'vitest'
import { prepareSources, type Problem } from '../../src/shared/languageV3'

function compile(files: Record<string, string>) {
  const errors: Problem[] = []
  const result = prepareSources(Object.entries(files), { arch: 'x64' }, (issue) => errors.push(issue))
  return { result, errors }
}

describe('取址变量的连续存储', () => {
  it('跨文件动态数组形参回溯到外层结构，保留字符串和注释', () => {
    const { result, errors } = compile({
      't.edt': '.版本 2\n.数据类型 容器\n.成员 数据列, 整数型, , "0"',
      'a.eyc': '.版本 2\n.程序集 甲\n.子程序 调用\n.局部变量 容器值, 容器\n处理 (容器值.数据列)\n调试输出 (“容器值.数据列”) \' 容器值.数据列',
      'b.eyc': '.版本 2\n.程序集 乙\n.子程序 处理\n.参数 参数列, 整数型, 参考 数组\n调试输出 (取变量地址 (参数列))',
    })
    expect(errors).toEqual([])
    expect(result.get('a.eyc')).toMatch(/处理 \(__ycStorage\d+_持有.*\)\n写到内存/)
    expect(result.get('a.eyc')).toContain("调试输出 (“容器值.数据列”) ' 容器值.数据列")
  })
  it('注释和字符串不改变数组声明', () => {
    const text = `.版本 2
.程序集 示例
.子程序 入口
.局部变量 表, 整数型, , "3"
调试输出 (“取变量地址 (表)”) ' 取变量数据地址 (表)`
    expect(compile({ 'a.eyc': text }).result.get('a.eyc')).toBe(text)
  })
  it('同名变量仅转换实际取址的声明', () => {
    const { result, errors } = compile({
      'a.eyc': `.版本 3
.程序集 示例
.子程序 甲
.局部变量 表, 整数型, , "3"
调试输出 (取变量地址 (表))
.子程序 乙
.局部变量 表, 整数型, , "3"
表 [1] ＝ 123`,
    })
    expect(errors).toEqual([])
    expect(result.get('a.eyc')).toContain('.局部变量 表, 整数型, , "3"\n表 [1] ＝ 123')
    expect(result.get('a.eyc')).toContain('定位 (')
  })
  it('跨文件传递引用时定位调用方存储', () => {
    const { result, errors } = compile({
      'a.eyc': `.版本 2
.程序集 示例
.子程序 入口
.局部变量 表, 整数型, , "3"
核对 (表)`,
      'b.eyc': `.版本 2
.程序集 另一组
.子程序 核对
.参数 目标, 整数型, 参考 数组
调试输出 (取变量地址 (目标))`,
    })
    expect(errors).toEqual([])
    expect(result.get('a.eyc')).toMatch(/核对 \(__ycStorage\d+_存储1\)/)
    expect(result.get('b.eyc')).toMatch(/\.参数 __ycStorage\d+_存储1, 字节集, 参考/)
  })
  it('托管成员按目标指针宽度对齐，支持点分嵌套偏移', () => {
    for (const arch of ['x86','x64'] as const) {
      const problems: Problem[] = []
      const result = prepareSources([
        ['a.edt', '.版本 3\n.数据类型 内层\n.成员 甲, 整数型\n.成员 乙, 文本型\n.成员 丙, 字节集\n.数据类型 外层\n.成员 首, 字节型\n.成员 内, 内层\n.成员 尾, 长整数型'],
        ['a.eyc', '.版本 3\n.程序集 示例\n.子程序 入口\n调试输出 (取数据类型大小 (外层), 取成员偏移 (外层, 内.丙))'],
      ], { arch }, p => problems.push(p))
      expect(problems).toEqual([])
      expect(result.get('a.eyc')).toContain(arch === 'x86' ? '调试输出 (24, 12)' : '调试输出 (40, 24)')
    }
  })
  it('跨文件参考调用传递同一组托管成员，保留同名局部变量的作用域', () => {
    const {result,errors} = compile({
      'a.edt': '.版本 2\n.数据类型 项目\n.成员 标题, 文本型\n.成员 数据, 字节集',
      'a.eyc': '.版本 2\n.程序集 甲\n.子程序 入口\n.局部变量 记录, 项目\n处理 (记录)\n.子程序 其他\n.局部变量 记录, 项目',
      'b.eyc': '.版本 2\n.程序集 乙\n.子程序 处理\n.参数 参数项, 项目, 参考\n调试输出 (取变量地址 (参数项))',
    })
    expect(errors).toEqual([])
    expect(result.get('a.eyc')).toMatch(/处理 \(__ycStorage[^,]+, __ycStorage[^,]+, __ycStorage[^)]+\)/)
    expect(result.get('a.eyc')).toContain('.子程序 其他\n.局部变量 记录, 项目')
    expect(result.get('b.eyc')?.match(/^\.参数 __ycStorage\d+_持有.+参考$/gm)).toHaveLength(2)
  })
  it('跨文件数组引用传递连续区与托管列，形状随数组传递', () => {
    const { result, errors } = compile({
      'a.eyc': '.版本 2\n.程序集 甲\n.子程序 入口\n.局部变量 名单, 文本型, , "2,3"\n处理 (名单)',
      'b.eyc': '.版本 2\n.程序集 乙\n.子程序 处理\n.参数 参数表, 文本型, 参考 数组\n调试输出 (取变量地址 (参数表 [2][1]))',
    })
    expect(errors).toEqual([])
    expect(result.get('a.eyc')).toContain('初始化维度')
    expect(result.get('a.eyc')).toMatch(/处理 \(__ycStorage\d+_存储1, __ycStorage\d+_持有[^)]+\)/)
    expect(result.get('b.eyc')).toMatch(/\.参数 __ycStorage\d+_持有[^,]+, 文本型, 参考 数组/)
  })
  it('托管数组的维数和尺寸超限返回原始行号', () => {
    const {errors} = compile({
      'a.eyc': '.版本 3\n.程序集 甲\n.子程序 入口\n.局部变量 文列, 文本型, , "0"\n重定义数组 (文列, 假, 2,3,4,5)\n调试输出 (取变量地址 (文列))',
    })
    expect(errors).toMatchObject([{line:5,code:'address.dimensions'}])
    const huge = compile({'a.eyc': '.版本 2\n.程序集 甲\n.子程序 入口\n.局部变量 文列, 文本型, , "65536,65536"\n调试输出 (取变量地址 (文列))'})
    expect(huge.errors).toMatchObject([{line:4,code:'version.layout'}])
  })
  it('拒绝超大声明并保留原始行号', () => {
    const { errors } = compile({
      'a.eyc': '.版本 2\n.程序集 示例\n.子程序 入口\n.局部变量 表, 长整数型, , "268435456"\n调试输出 (取变量地址 (表))',
    })
    expect(errors).toMatchObject([{ line: 4, code: 'version.layout' }])
  })
})
