import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileProject } from '../../src/main/compiler'
import { libraryManager } from '../../src/main/libraryManager'
import { nativeWindow } from './helpers/nativeWindow'

const { root, temp, errors, canBuild } = nativeWindow('figures')

describe('自定义图形支持库', () => {
  it('2.0#0 的公开命令与事件可从图形窗口和图形操作接口访问', () => {
    const info = libraryManager.getLibInfo('figures')!
    const methods = info.commands.filter(cmd => !cmd.isHidden)
    expect(methods.filter(c => c.ownerTypeName === '图形窗口')).toHaveLength(9)
    expect(methods.filter(c => c.ownerTypeName === '图形操作接口')).toHaveLength(43)
    expect(methods).toHaveLength(52)
    expect(info.windowUnits[0].events.map(e => e.name)).toEqual(['图形鼠标位置被移动', '图形鼠标进入', '图形鼠标离开', '图形鼠标左键被单击'])
    expect(info.windowUnits[0].properties.find(p => p.name === '文档个数')?.isReadOnly).toBe(true)
    expect(info.dataTypes.find(t => t.name === '图形类型')?.members).toHaveLength(111)
  })

  it.skipIf(!canBuild)('绘制 111 个图形类型，检查颜色、变换、命中、滚动、编辑和文档生命周期', () => {
    const output = join(temp, 'native.exe')
    const build = spawnSync(join(root, 'compiler/zig/zig.exe'), [
      'c++', '-std=c++17', '-target', 'x86_64-windows-gnu', 'tests/fixtures/figures-runtime.cpp',
      'lib/figures/impl/windows.cpp', '-lgdiplus', '-lgdi32', '-luser32', '-lole32', '-lcomctl32', '-o', output,
    ], { cwd: root, windowsHide: true, timeout: 110000, encoding: 'utf8' })
    expect(build.status, build.error?.message || build.stderr).toBe(0)
    const run = spawnSync(output, [], { cwd: temp, windowsHide: true, timeout: 12000, encoding: 'utf8' })
    expect(run.status, run.error?.message || run.stderr).toBe(0)
  }, 130000)

  it.skipIf(!canBuild)('实际运行订单流程示例并验证中文文本、索引、鼠标事件和批量操作', async () => {
    const projectDir = mkdtempSync(join(temp, 'flow-'))
    const example = join(root, 'examples/figures')
    copyFileSync(join(example, '自定义图形.epp'), join(projectDir, '自定义图形.epp'))
    const form = JSON.parse(readFileSync(join(example, '_启动窗口.efw'), 'utf8'))
    form.properties = { 可视: false }
    writeFileSync(join(projectDir, '_启动窗口.efw'), JSON.stringify(form))
    const program = readFileSync(join(example, '_启动窗口.eyc'), 'utf8')
    const file = join(projectDir, 'checks.txt')
    const probe = [
      '流程图.发送信息 (513, 1, 7864648)',
      '流程图.发送信息 (514, 0, 7864648)',
      '结果 ＝ 状态.标题',
      '_全选按钮_被单击 ()',
      '序号 ＝ 流程图.取选中图形索引 ()',
      '结果 ＝ 结果 ＋ “/” ＋ 状态.标题 ＋ “/” ＋ 到文本 (取数组成员数 (序号))',
      '图 ＝ 流程图.取操作接口 (序号)',
      '图.取图形区域 (左, 顶, 宽, 高)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (左) ＋ “,” ＋ 到文本 (顶) ＋ “,” ＋ 到文本 (宽) ＋ “,” ＋ 到文本 (高)',
      '图.组合 ()',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (图.取图形类型 ())',
      '图.分解 ()',
      '存档 ＝ 流程图.文档属性',
      '图.删除 ()',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (流程图.图形个数)',
      '流程图.文档属性 ＝ 存档',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (流程图.图形个数)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (取数组成员数 (流程图.取所有图形索引 ()))',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (流程图.取实际宽度 () ＞ 0) ＋ 到文本 (流程图.取实际高度 () ＞ 0)',
      '编号 ＝ 流程图.加入文档 (“另一个文档”, 1)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (编号) ＋ 到文本 (流程图.文档索引) ＋ 到文本 (流程图.文档个数)',
      '编号 ＝ 流程图.加入图形 ()',
      '图 ＝ 流程图.取操作接口 (编号)',
      '图.置位置和大小 (125, 212, 318, 72)',
      '图.置位置和大小 (, 99)',
      '图.取位置和大小 (左, 顶, 宽, 高)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (左) ＋ 到文本 (顶) ＋ 到文本 (宽) ＋ 到文本 (高)',
      '图.置边线 (3, 456, 2)',
      '图.取边线 (左, 顶, 宽)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (左) ＋ 到文本 (顶) ＋ 到文本 (宽)',
      '图.置文本对齐方式 (1, 3)',
      '图.取文本对齐方式 (左, 顶)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (左) ＋ 到文本 (顶)',
      '字样.字体名称 ＝ “宋体”',
      '字样.字体大小 ＝ 15',
      '字样.加粗 ＝ 真',
      '图.置文本字体 (字样, 999)',
      '图.置文本字体属性 (, , , , 真, 真, 假)',
      '图.取文本字体属性 (名称, 左, 顶, 粗, 斜, 下线, 划除)',
      '结果 ＝ 结果 ＋ “/” ＋ 名称 ＋ 到文本 (左) ＋ 到文本 (顶) ＋ 到文本 (粗) ＋ 到文本 (斜) ＋ 到文本 (下线) ＋ 到文本 (划除)',
      '图.置旋转角度 (450)',
      '图.取旋转角度 (高)',
      '图.置阴影 (5, 88, 3)',
      '图.取阴影 (左, 顶, 宽)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (高) ＋ 到文本 (左) ＋ 到文本 (顶) ＋ 到文本 (宽)',
      '图.置填充风格 (2)',
      '图.置填充底纹类型 (53)',
      '图.置填充色 (11, 22)',
      '图.置填充图片 (12)',
      '图.取填充属性 (左, 顶, 宽, 高, 编号)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (左) ＋ 到文本 (顶) ＋ 到文本 (宽) ＋ 到文本 (高) ＋ 到文本 (编号)',
      '图.置自定义图形 ({ 89, 67, 80, 49, 0, 0, 255, 0, 0, 255 })',
      '存档 ＝ 图.取绘图数据 ()',
      '图.置图形类型 (#图形类型.矩形)',
      '图.选中 ()',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (取字节集长度 (存档)) ＋ 到文本 (图.取图形类型 ()) ＋ 到文本 (图.是否已选中 ())',
      '图.锁定 ()',
      '图.删除 ()',
      '图.取消锁定 ()',
      '图.复制 ()',
      '图.粘贴 ()',
      '图.微调 (#右移)',
      '图.调整层次 (1)',
      '图.翻转 (#水平翻转)',
      '图.刷新显示 ()',
      '图.刷新 ()',
      '图.跳转 ()',
      '图 ＝ 流程图.取操作接口 (流程图.取所有图形索引 ())',
      '图.排列 (#顶边对齐)',
      '结果 ＝ 结果 ＋ “/” ＋ 到文本 (流程图.图形个数)',
      '图.剪切 ()',
      '结果 ＝ 结果 ＋ 到文本 (流程图.图形个数)',
      '图.粘贴 ()',
      '结果 ＝ 结果 ＋ 到文本 (流程图.图形个数)',
      '流程图.删除文档 (1)',
      '结果 ＝ 结果 ＋ 到文本 (流程图.图形个数) ＋ 到文本 (图.置文本 (“已删除”))',
      '写到文件 (“' + file + '”, 到字节集 (结果))',
      '_启动窗口.投递信息 (16, 0, 0)',
    ]
    const vars = [
      '.局部变量 字样, 字体', '.局部变量 名称, 文本型',
      ...['粗', '斜', '下线', '划除'].map(v => '.局部变量 ' + v + ', 逻辑型'),
      '.局部变量 结果, 文本型', '.局部变量 序号, 整数型, , "0"', '.局部变量 存档, 字节集',
      ...['左', '顶', '宽', '高'].map(v => '.局部变量 ' + v + ', 整数型'),
    ]
    writeFileSync(join(projectDir, '_启动窗口.eyc'), program
      .replace('.局部变量 编号, 整数型', ['.局部变量 编号, 整数型', ...vars].join('\n'))
      .replace('流程图.刷新显示 ()', ['流程图.刷新显示 ()', ...probe].join('\n')))
    const result = await compileProject({ projectDir, mode: 'compile' })
    expect(result.success, errors.join('\n')).toBe(true)
    const child = spawnSync(result.outputFile!, [], { cwd: projectDir, windowsHide: true, timeout: 12000, encoding: 'utf8' })
    expect(child.status, child.error?.message || child.stderr).toBe(0)
    expect(readFileSync(file, 'utf8').split('/')).toEqual([
      '已选中图形 2    核对库存', '已选中 5 个图形', '5', '30,80,146,80', '-1', '0', '5', '5', '真真',
      '112', '1259931872', '34562', '13', '宋体15999真真真假', '4505883', '211532212', '103真', '2025假',
    ])
  }, 120000)
})
