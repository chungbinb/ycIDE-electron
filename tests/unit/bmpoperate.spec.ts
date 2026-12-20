import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('bmpoperate', '位图旋转')

describe('第 13 项 位图操作', () => {
  it('32 个命令均有实现，指针用长整数型变量接收', () => {
    const visible = lib.info().commands.filter(c => !c.isHidden)
    expect(visible.filter(c => !c.interfaceOnly)).toHaveLength(32)
    const pointers = visible.find(c => c.name === '取指针')
    expect(pointers?.params.map(p => [p.type, p.isVariable])).toEqual([['长整数型', true], ['长整数型', true]])
  })

  it.skipIf(!canBuild)('六种位深、两种行方向、颜色表、旋转、复制、异常文件、映射与 GDI', () => {
    lib.probe(['-lgdi32', '-luser32'])
  }, 140000)

  it.skipIf(!canBuild)('运行示例并独立核对生成的 BMP 文件头与两个角的颜色', async () => {
    const output = await lib.run()
    expect(output.slice(0, 2)).toEqual(['60  120  255  16711680', '21600'])
    const data = readFileSync(output[2].slice(1, -1))
    expect(data.subarray(0, 2).toString()).toBe('BM')
    expect(data.readUInt32LE(2)).toBe(data.length)
    expect([data.readInt32LE(18), data.readInt32LE(22)]).toEqual([60, 120])
    const base = data.readUInt32LE(10)
    expect([...data.subarray(base, base + 3)]).toEqual([255, 0, 0])
    expect([...data.subarray(-3)]).toEqual([0, 0, 255])
    const narrow = await lib.build(lib.source.replace('信息头, 长整数型', '信息头, 整数型'))
    expect(narrow.result.success).toBe(false)
    expect(narrow.errors).toContain('需要长整数型变量')
  }, 120000)

  it.skipIf(!canBuild)('编译颜色表数组、可选参数、链式调用和全局转换', async () => {
    const output = await lib.run(`.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 甲, 位图
.局部变量 乙, 位图
.局部变量 色表, 整数型, , "0"
.局部变量 数据, 字节集
甲.创建 (3, 5, 1, 0)
色表 ＝ 甲.取颜色表 ()
色表 [2] ＝ 255
甲.置颜色表 (色表)
甲.置某点颜色索引 (0, 0, 1)
调试输出 (甲.取某点颜色 (0, 0), 甲.取某点颜色索引 (0, 0))
乙.创建 (3, 5, 24, 1)
调试输出 (甲.复制到 (, , , , 乙, , , 0))
调试输出 (乙.取某点颜色 (0, 0), 乙.取某点颜色 (0, 1))
调试输出 (乙.旋转90度 (假).取宽度 ())
数据 ＝ 位图_转换位深度 (0, 乙.取位图数据 (), 32)
甲.载入数据 (数据)
调试输出 (甲.取位深度 (), 甲.是否为空 ())
`)
    expect(output).toEqual(['255  1', '1', '255  1', '5', '32  0'])
  }, 120000)

  it.skipIf(!canBuild)('经 IDE 载入及映射负高度位图，核对分辨率、点阵、图像变换与句柄错误信息', async () => {
    const output = await lib.run(`.版本 2
.程序集 测试
.子程序 _启动子程序
.局部变量 甲, 位图
.局部变量 乙, 位图
.局部变量 丙, 位图
.局部变量 标识, 长整数型
.局部变量 文件名, 文本型
.局部变量 数据, 字节集
文件名 ＝ 取运行目录 () ＋ “\\校验图片.bmp”
甲.创建 (7, -3, 24, 0)
调试输出 (甲.置横向分辨率 (1357), 甲.置纵向分辨率 (2468))
甲.置某点颜色 (0, 0, 255)
数据 ＝ 甲.取像素点阵 ()
调试输出 (甲.置像素点阵 (数据), 取字节集长度 (数据))
写到文件 (文件名, 甲.取位图数据 ())
调试输出 (乙.载入文件 (文件名), 丙.映射文件 (文件名, 0))
调试输出 (乙.取横向分辨率 (), 乙.取纵向分辨率 (), 丙.取某点颜色 (0, 0))
乙 ＝ 甲.转换位深度 (4)
调试输出 (乙.是否使用颜色表 (), 乙.取位深度 ())
乙 ＝ 丙.镜像 (真, 假)
调试输出 (乙.取某点颜色 (6, 0))
乙 ＝ 丙.旋转 (90, 0)
调试输出 (乙.取宽度 (), 乙.取高度 (), 乙.取某点颜色 (2, 0))
调试输出 (乙.从句柄创建 (0))
调试输出 (取文本长度 (乙.取错误信息 ()) ＞ 0)
标识 ＝ 甲.创建兼容位图 (-1)
调试输出 (标识)
`)
    expect(output).toEqual(['1  1', '1  72', '1  1', '1357  2468  255', '1  4', '255', '3  -7  255', '0', '1', '0'])
  }, 120000)
})
