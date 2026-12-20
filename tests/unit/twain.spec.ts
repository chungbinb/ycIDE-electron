import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('twain', '视频设备检查')

it.skipIf(!canBuild)('视频设备检查通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(['0','0','0'])
}, 150000)

it.skipIf(!canBuild)('离线将红色像素的 BMP 压缩并解码，拒绝无效帧，不开启硬件', async () => {
  const result = await lib.run(lib.source.split('调试输出')[0] + `
.局部变量 压缩, 字节集
.局部变量 还原, 字节集
压缩 ＝ 相机.压缩一帧图像 ({ 66, 77, 58, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0 })
还原 ＝ 相机.解压缩一帧图像 (压缩)
调试输出 (取字节集长度 (压缩) > 0, 取字节集长度 (还原))
调试输出 (相机.填充一帧图像 ({ 1, 2 }))
`)
  expect(result).toEqual(['1  58','0'])
}, 150000)

it.skipIf(!canBuild)('编译扫描完成及视频帧回调，不执行采集', async () => {
  const {result, errors} = await lib.build(lib.source.split('调试输出')[0] + `
.局部变量 扫描, 数码设备
扫描.初始化 ()
扫描.选定来源 (真)
扫描.获取图像 (真)
相机.捕获视频 (假, “”, 66, 真, 真, 真, 1)

.子程序 _扫描_图片传送完毕
.参数 数据, 字节集
.参数 宽, 整数型
.参数 高, 整数型
调试输出 (宽, 高)

.子程序 _相机_收到一帧数据后
.参数 帧, 字节集
调试输出 (取字节集长度 (帧))
`)
  expect(result.success, errors).toBe(true)
}, 150000)
