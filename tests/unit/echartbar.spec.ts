import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileProject } from '../../src/main/compiler'
import { libraryManager } from '../../src/main/libraryManager'
import { nativeWindow } from './helpers/nativeWindow'

const { root, temp, errors, canBuild } = nativeWindow('echartbar')

describe('数据图表支持库', () => {
  it('保留三种控件、三条打印命令和各自的属性表', () => {
    const info = libraryManager.getLibInfo('echartbar')!
    expect(info.commands.map(c => c.ownerTypeName + '.' + c.name)).toEqual([
      '柱状图控件.打印', '饼形图控件.打印', '曲线图控件.打印',
    ])
    expect(info.windowUnits.map(u => u.properties.filter(p => p.messageIndex !== undefined).length)).toEqual([30, 23, 29])
    for (const unit of info.windowUnits) {
      expect(unit.properties.find(p => p.name === '图例数量')?.defaultValue).toBe(1)
      expect(unit.properties.find(p => p.name === '当前数据值')?.typeName).toBe('双精度小数型')
    }
  })

  it.skipIf(!canBuild)('输出至内存绘图设备，检查颜色、缩放、位置、背景图片和尺寸边界', () => {
    const exe = join(temp, 'charts.exe')
    const build = spawnSync(join(root, 'compiler/zig/zig.exe'), [
      'c++', '-std=c++17', '-target', 'x86_64-windows-gnu', 'tests/fixtures/echartbar-runtime.cpp',
      'lib/echartbar/impl/windows.cpp', '-lgdiplus', '-lgdi32', '-luser32', '-lole32', '-lcomctl32', '-lcomdlg32', '-o', exe,
    ], { cwd: root, windowsHide: true, timeout: 110000, encoding: 'utf8' })
    expect(build.status, build.error?.message || build.stderr).toBe(0)
    const run = spawnSync(exe, [], { cwd: temp, windowsHide: true, timeout: 12000, encoding: 'utf8' })
    expect(run.status, run.error?.message || run.stderr).toBe(0)
  }, 130000)

  it.skipIf(!canBuild)('实际编译并运行销售分析，读回图例、数据、字体、底图和设计期属性', async () => {
    expect(libraryManager.load('figures').success).toBe(true)
    const projectDir = mkdtempSync(join(temp, 'sales-'))
    const example = join(root, 'examples/echartbar')
    copyFileSync(join(example, '销售分析.epp'), join(projectDir, '销售分析.epp'))
    const form = JSON.parse(readFileSync(join(example, '_启动窗口.efw'), 'utf8'))
    form.properties = { 可视: false }
    Object.assign(form.controls[0].properties, {
      当前数据值: 5.125, 标题字体: JSON.stringify({ name: '楷体', size: 18, bold: true }),
      背景图片: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    })
    writeFileSync(join(projectDir, '_启动窗口.efw'), JSON.stringify(form))
    const file = join(projectDir, 'result.txt')
    const program = readFileSync(join(example, '_启动窗口.eyc'), 'utf8')
    const intro = [
      '.局部变量 结果, 文本型', '.局部变量 字样, 字体', '.局部变量 打印设备, 打印机',
      '字样 ＝ 销售额.标题字体',
      '结果 ＝ 销售额.标题文字 ＋ “/” ＋ 到文本 (销售额.当前数据值) ＋ “/” ＋ 字样.字体名称 ＋ 到文本 (字样.字体大小) ＋ 到文本 (字样.加粗)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (取字节集长度 (销售额.背景图片))',
      '趋势.标注字体 ＝ 字样', '字样 ＝ 趋势.标注字体', '结果 ＝ 结果 ＋ “/” ＋ 字样.字体名称',
    ]
    const probe = [
      '结果 ＝ 结果 ＋ “/” ＋ 渠道占比.当前图例文字 ＋ 到文本 (渠道占比.当前数据值) ＋ 渠道占比.单位',
      '销售额.当前图例索引 ＝ 0', '销售额.当前X轴标注索引 ＝ 1',
      '结果 ＝ 结果 ＋ “/” ＋ 销售额.当前图例文字 ＋ 销售额.当前X轴标注文字 ＋ 到文本 (销售额.当前数据值)',
      '结果 ＝ 结果 ＋ “/” ＋ 趋势.当前X轴标注文字 ＋ 到文本 (趋势.当前数据值)',
      '_标注按钮_被单击 ()', '结果 ＝ 结果 ＋ “/” ＋ 标注按钮.标题 ＋ 到文本 (趋势.显示标注)',
      '销售额.打印 (打印设备)', '趋势.打印 (打印设备, , 0)', '渠道占比.打印 (打印设备, 10, 10, 100, 90)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (打印设备.取设备句柄 ()) ＋ 到文本 (打印设备.换页 ())',
      '打印设备.取消打印 ()',
      '写到文件 (“' + file + '”, 到字节集 (结果))',
      '_启动窗口.投递信息 (16, 0, 0)',
    ]
    writeFileSync(join(projectDir, '_启动窗口.eyc'), program
      .replace('.子程序 __启动窗口_创建完毕', ['.子程序 __启动窗口_创建完毕', ...intro].join('\n'))
      .replace('.子程序 设置渠道', [...probe, '', '.子程序 设置渠道'].join('\n')))
    const result = await compileProject({ projectDir, mode: 'compile' })
    expect(result.success, errors.join('\n')).toBe(true)
    const run = spawnSync(result.outputFile!, [], { cwd: projectDir, windowsHide: true, timeout: 12000, encoding: 'utf8' })
    expect(run.status, run.error?.message || run.stderr).toBe(0)
    expect(readFileSync(file, 'utf8').split('/')).toEqual([
      '季度销售额', '5.125', '楷体18真', '68', '楷体', '门店37.5%', '线上二季度78.1', '四季度50.4', '显示标注假', '0假',
    ])
  }, 120000)
})
