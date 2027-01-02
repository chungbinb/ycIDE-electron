import { describe, it, expect } from 'vitest'
import { sweepFileDiagnostics } from '@/components/Editor/projectDiagnosticsSweep'
import { collectProjectCallables } from '@/languages/eyc/projectCallables'

// 编译前全项目诊断扫描：对未打开文件跑问题面板同款诊断

const CATALOG = [
  { name: '调试输出', params: [{ name: '欲输出的内容', type: '通用型', repeatable: true }], returnType: '' },
  { name: '到文本', params: [{ name: '欲转换的数值', type: '通用型' }], returnType: '文本型' },
]

const EDIT_UNIT = {
  name: '编辑框',
  properties: [
    { name: '内容', typeName: '文本型', pickOptions: [] as string[] },
    {
      name: '输入方式', typeName: '选择整数', defaultValue: 0,
      pickOptions: ['通常方式', '只读文本', '密码输入', '整数文本输入', '小数文本输入', '输入字节', '输入短整数', '输入整数', '输入长整数', '输入小数', '输入双精度小数', '输入日期时间'],
    },
  ],
}

function run(text: string, extra?: Partial<Parameters<typeof sweepFileDiagnostics>[0]>) {
  return sweepFileDiagnostics({
    text,
    catalogCommands: CATALOG,
    dllCommands: [],
    projectGlobalVarNames: ['全局计数'],
    windowControls: [],
    windowUnits: [],
    ...extra,
  })
}

describe('sweepFileDiagnostics：未打开文件的编译前扫描', () => {
  it('使用跨文件自定义类型和全局声明检查成员赋值', () => {
    const problems = run('.子程序 示例\n全局窗口.类名 ＝ “测试”', {
      projectGlobalVarNames: ['全局窗口'],
      projectGlobalVars: [{ name: '全局窗口', type: '窗口类' }],
      projectDataTypes: [{ name: '窗口类', fields: [{ name: '类名', type: '整数型' }] }],
    })
    expect(problems).toMatchObject([{ line: 2, message: expect.stringMatching(/全局窗口.类名.*整数型.*文本型/) }])
  })

  it('忽略注释中的大整数，枚举常量不按组件检查，返回可作变量', () => {
    expect(run(".子程序 示例\n.局部变量 返回, 整数型\n返回 = 1 ' 01111111111111111111111111111111\n调试输出 (#变体类型.数值型数组)")).toEqual([])
    expect(run(".子程序 示例\n调试输出 (9223372036854775808)").some(p => p.message.includes('超出范围'))).toBe(true)
  })

  it('当前程序集的同名子程序覆盖核心库参数签名', () => {
    const source = '.子程序 排序\n.参数 升序, 逻辑型\n.子程序 示例\n排序 (真)'
    const catalogCommands = [...CATALOG, { name: '排序', params: [{ name: '文件名', type: '文本型' }], returnType: '' }]
    expect(run(source, { catalogCommands })).toEqual([])
    expect(run(source.replace('(真)', '(“错”)'), { catalogCommands }).some(p => p.message.includes('升序'))).toBe(true)
  })

  it('只检查行尾注释之前的成员访问', () => {
    expect(run(".子程序 测试\n调试输出 (1)  ' 不区分就都算大写好了.因为大小写相邻")).toHaveLength(0)
    const problems = run(".子程序 测试\n未知对象.内容 = 1  ' 备注.内容")
    expect(problems.some(p => p.message.includes('未知对象'))).toBe(true)
    expect(problems.some(p => p.message.includes('备注'))).toBe(false)
  })

  it('比较两个调用结果时不沿用左侧调用的返回类型', () => {
    const catalogCommands = [...CATALOG, { name: '检查', params: [{ name: '条件', type: '逻辑型' }], returnType: '' }]
    expect(run('.子程序 测试\n检查 (到文本 (1) != 到文本 (2))', { catalogCommands })).toHaveLength(0)
    expect(run('.子程序 测试\n检查 (到文本 (1))', { catalogCommands })).toHaveLength(1)
  })

  it('数组下标赋值不会把数组名当作命令', () => {
    expect(run('.子程序 测试\n.参数 整数数组, 整数型, 数组\n.局部变量 i, 整数型\n整数数组[i] = 整数数组[i]')).toHaveLength(0)
  })

  it('工程内调用可索引，私有子程序和类方法不进入全局命令', () => {
    const { subprograms } = collectProjectCallables([
      { filePath: '工具.eyc', text: '.程序集 工具\n.子程序 __make_list, 整数型, 工程内\n.子程序 私有' },
      { filePath: '对象.ecc', text: '.程序集 对象\n.子程序 方法, 整数型, 工程内' },
    ])
    expect(subprograms.map(s => s.name)).toEqual(['__make_list'])
  })

  it('索引跨程序集公开子程序，类方法保持在所属类下', () => {
    const { subprograms, classes } = collectProjectCallables([
      { filePath: '计算.eyc', text: '.程序集 计算\n.子程序 取结果, 整数型, 公开\n.参数 输入, 整数型\n.子程序 私有计算' },
      { filePath: '模型.ecc', text: '.程序集 模型\n.子程序 取结果,文本型,公开\n.子程序 刷新，，公开\n.子程序 私有方法' },
    ])
    expect(subprograms).toMatchObject([{ name: '取结果', assembly: '计算', returnType: '整数型', params: [{ name: '输入', type: '整数型' }] }])
    expect(classes).toMatchObject([{ name: '模型', methods: [{ name: '取结果', returnType: '文本型' }, { name: '刷新' }] }])
    const problems = run('.子程序 启动\n.局部变量 对象, 模型\n取结果 (1)\n对象.刷新 ()\n刷新 ()\n私有计算 ()', {
      projectSubprogramNames: subprograms.map(sub => sub.name),
    })
    expect(problems.map(problem => problem.message)).toEqual(['未知命令"刷新"', '未知命令"私有计算"'])
  })

  it('解压数据可以同时是局部变量和支持库命令，调用仍检查参数', () => {
    const opts = { catalogCommands: [...CATALOG, { name: '解压数据', params: [{ name: '数据', type: '字节集' }], returnType: '字节集' }] }
    const source = '.子程序 运行示例\n.局部变量 解压数据, 字节集\n解压数据 ＝ 解压数据 (解压数据)'
    expect(run(source, opts)).toEqual([])
    expect(run(source + '\n解压数据 (“错误类型”)', opts).length).toBeGreaterThan(0)
  })

  it('赋值和表达式使用变量，括号调用仍匹配命令，成员独立解析', () => {
    const source = '.程序集 测试\n.程序集变量 到文本, 整数型\n.子程序 示例\n.局部变量 到文本, 整数型\n.局部变量 结果, 整数型\n到文本 = 1\n结果 = 到文本 + 1\n调试输出 (到文本 (结果))\n调试输出 (对象.到文本)'
    expect(run(source, { projectGlobalVarNames: ['到文本', '对象'] })).toEqual([])
    expect(run('.子程序 示例\n.参数 到文本, 整数型\n调试输出 (到文本)')).toEqual([])
    expect(run('.子程序 示例\n.局部变量 普通变量, 整数型\n普通变量 ()').some(p => p.message.includes('未知命令'))).toBe(true)
    expect(run('.子程序 示例\n调试输出 (到文本 + 1)').some(p => p.message.includes('未定义变量'))).toBe(true)
    expect(run('.子程序 甲\n.局部变量 到文本, 整数型\n.子程序 乙\n调试输出 (到文本 + 1)').some(p => p.message.includes('未定义变量'))).toBe(true)
    expect(run('.子程序 示例\n.局部变量 如果真, 整数型').some(p => p.message.includes('保留字'))).toBe(true)
    expect(run('.子程序 示例\n.参数 到文本, 整数型\n.局部变量 到文本, 整数型').some(p => p.message.includes('重复定义'))).toBe(true)
  })

  it('未知命令被扫出（用户场景：项目里有错但文件没打开）', () => {
    const problems = run('.子程序 测试子程序\n神秘命令 (1)')
    expect(problems.some(p => p.message.includes('未知命令"神秘命令"'))).toBe(true)
  })

  it('干净文件无错误；全局变量/流程关键字/且或别名不误报', () => {
    const problems = run('.子程序 测试子程序\n.局部变量 n, 整数型\n.如果真 (n ＜ 1 且 n ＞ 0)\n调试输出 (全局计数)\n.如果真结束')
    expect(problems.filter(p => p.severity === 'error')).toHaveLength(0)
  })

  it('控件属性类型检查随窗口上下文生效（输入整数 时赋 到文本(...) 报错）', () => {
    const problems = run('.子程序 测试子程序\n.局部变量 n, 整数型\n编辑框1.内容 ＝ 到文本 (n)', {
      windowControls: [{ name: '编辑框1', type: '编辑框', properties: { 输入方式: 7 } }],
      windowUnits: [EDIT_UNIT],
    })
    expect(problems.some(p => p.message.includes('编辑框1.内容') && p.message.includes('类型不匹配'))).toBe(true)
  })

  it('本文档声明的 DLL 命令与括号不配平：前者不报未知、后者照报', () => {
    const problems = run('.DLL命令 取盘符, 整数型, "kernel32", "GetLogicalDrives"\n.子程序 测试子程序\n取盘符 ()\n调试输出 (1))')
    expect(problems.some(p => p.message.includes('未知命令"取盘符"'))).toBe(false)
    expect(problems.some(p => p.message.includes('括号不匹配'))).toBe(true)
  })

  it('菜单名与省略对象前缀的窗口方法不误报（弹出菜单 (菜单, , )）', () => {
    const problems = run('.子程序 _超级列表框_数据_右键单击表项\n弹出菜单 (菜单, , )', {
      windowControls: [{ name: '超级列表框1', type: '超级列表框' }, { name: '菜单', type: '菜单' }],
    })
    expect(problems).toEqual([])
  })
})
