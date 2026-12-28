import { compileMethods } from './helpers/compileMethods'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'

const lib = nativeLibrary('eapi', '显示与单位')
const start = '.版本 2\n.程序集 程序集1\n.子程序 _启动子程序\n'

compileMethods(lib, 'eapi')
it.skipIf(!canBuild)('读取本机系统、处理器、进程信息', async () => {
  expect(await lib.run(start + `.局部变量 本机, 系统信息
.局部变量 处理器, CPU信息
取系统信息 (本机)
调试输出 (本机.编译版本 ＞ 0, 取CPU信息 (处理器), 处理器.线程数 ＞ 0, 取数组成员数 (取系统进程列表 ()) ＞ 0)
`)).toEqual(['1  1  1  1'])
}, 120000)
describe('应用接口支持库', () => {
  it.skipIf(!canBuild)('检查隐藏测试窗口、字体、图片元数据、版本和格式化', () => {
    lib.probe(['-liphlpapi','-lws2_32','-lmpr','-lnetapi32','-ladvapi32','-lgdi32', '-luser32', '-lcomdlg32', '-lgdiplus', '-lole32', '-lversion', '-lwinmm', '-lwininet', '-lwinspool', '-lshell32', '-luuid'])
  }, 140000)
  it('区分已实现命令和仅接口命令，兼容旧版中文名', () => {
    const visible = lib.info().commands.filter(c => !c.isHidden)
    expect(visible).toHaveLength(98)
    expect(visible.filter(c => !c.interfaceOnly)).toHaveLength(98)
    expect(visible.flatMap(c => c.aliases || []).sort()).toEqual(['打开监视器', '关闭监视器', '是否与互联网连接', '格式化文本'].sort())
  })
  it.skipIf(!canBuild)('运行显示模式和单位转换示例', async () => {
    const lines = await lib.run()
    expect(lines[0]).toMatch(/^“当前分辨率 [1-9]\d* × [1-9]\d*，DPI [1-9]\d*”$/)
    expect(lines[1]).toMatch(/^“显示模式 [1-9]\d* 种，字体 [1-9]\d* 种”$/)
    expect(lines[2]).toBe('“1 英寸 = 25.4 毫米”')
  }, 120000)
  it.skipIf(!canBuild)('验证返回对象数组、输出参数、文本格式和驱动器列表', async () => {
    expect(await lib.run(start + `.局部变量 版本, 文件版本信息
.局部变量 模式, 显示模式信息, , "0"
.局部变量 图名, 文本型
模式 ＝ 取显示模式列表 ()
图名 ＝ “图”
调试输出 (取数组成员数 (取显示模式列表 ()) ＞ 0, 模式 [1].宽度 ＞ 0)
调试输出 (取数组成员数 (取驱动器列表 ()) ＝ 取驱动器数量 (), 取内存容量信息 () ＞ 0)
调试输出 (格式化文本 (“%s-%04d-%.2f-%%”, 图名, 7, 3.25))
调试输出 (屏幕单位转换 (2.54, #接口常量.厘米, #接口常量.英寸))
调试输出 (取文件版本信息 (“kernel32.dll”, 版本))
调试输出 (取文本长度 (版本.文件版本) ＞ 0)
`)).toEqual(['1  1', '1  1', '“图-0007-3.25-%”', '1', '1', '1'])
  }, 120000)
  it.skipIf(!canBuild)('用参数区分核心库图片号、图片路径和内存字节集', async () => {
    expect(await lib.run(start + `.局部变量 图, 字节集
图 ＝ { 66, 77, 62, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0 }
调试输出 (取图片宽度 (图), 取图片高度 (图), 取图片高度 (“不存在.bmp”), 取图片宽度 (1) ＞ 0)
`)).toEqual(['2  1  0  1'])
  }, 120000)
  it('明确列出安全策略排除的命令', () => {
    const catalog = JSON.parse(readFileSync('resources/native/catalog.json', 'utf8'))
    expect(catalog.eapi.unsupported).toEqual(['模拟按键', '终止进程'])
  })
  it.skipIf(!canBuild)('端口检测、历史记录、远程网卡与自动运行闭环', async () => {
    expect(await lib.run(start + `.局部变量 测试名, 文本型
测试名 ＝ “ycapi_spec_autorun”
调试输出 (端口检测 (0, “127.0.0.1”), 清除历史记录 (99))
调试输出 (取文本长度 (取远程网卡物理地址 (“not-an-ip”)), 取数组成员数 (取网络共享资源列表 (“”, 99)))
调试输出 (设置自动运行 (测试名, “C:\\Windows\\System32\\notepad.exe”, 0), 取消自动运行 (测试名))
`)).toEqual(['0  0', '0  0', '1  1'])
  }, 120000)
  it.skipIf(!canBuild)('运行系统网络检测示例', async () => {
    const source = readFileSync('examples/eapi/系统网络检测.eyc', 'utf8')
    expect(await lib.run(source)).toEqual(['0  0', '0  0', '1  1'])
  }, 120000)
  it.skipIf(!canBuild)('非法共享类型返回空数组并尝试提权', async () => {
    expect(await lib.run(start + `.局部变量 共享, 文本型, , "0"
共享 ＝ 取网络共享资源列表 (“”, 99)
调试输出 (取数组成员数 (共享))
程序提权 ()
`)).toEqual(['0'])
  }, 120000)
})
