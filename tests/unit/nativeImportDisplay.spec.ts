import { describe, expect, it } from 'vitest'
import iconv from 'iconv-lite'
import { parseMethodBodyText } from '../../src/main/eproject/methodCode'
import { dataTypeName, variableToLine, type NativeVariableInfo } from '../../src/main/eproject/nativeProject'
import { buildBlocks, parseLines } from '../../src/renderer/src/components/Editor/eycBlocks'
import { computeFlowLines } from '../../src/renderer/src/components/Editor/eycFlow'
import { unfoldFlowBlocks } from '../../src/renderer/src/components/Editor/editorDisplayFlow'

const int = (value: number) => { const b = Buffer.alloc(4); b.writeInt32LE(value); return b }
const str = (value: string) => { const b = iconv.encode(value + '\0', 'gbk'); return Buffer.concat([int(b.length), b]) }
const cat = (...parts: Uint8Array[]) => Buffer.concat(parts)
const tag = (...values: number[]) => Buffer.from(values)
function call(condition: number, comment = '', masked = false) {
  return cat(int(0), tag(0, 0, masked ? 0x20 : 0, 0), int(0), comment ? str(comment) : int(0), tag(0x36, 0x3b), int(condition), tag(1))
}
function decode(expressionData: Uint8Array) {
  const empty = new Uint8Array()
  return parseMethodBodyText({ expressionData, lineOffset: empty, blockOffset: empty,
    methodReference: empty, variableReference: empty, constantReference: empty }, String)
}

describe('原生工程导入后的表格显示', () => {
  it('把首个判断条件放在结构头，表格只显示实际的两个条件', () => {
    const lines = decode(cat(tag(0x6d, 0x6e), call(1, '首个条件'), tag(0x53, 0x6e), call(2), tag(0x53, 0x6f, 0x54, 0x55)))
    expect(lines).toEqual([
      ".判断开始 (1)  ' 首个条件", '.判断 (2)', '.默认', '.判断结束',
    ])
    const blocks = buildBlocks('.版本 2\n.程序集 测试\n.子程序 导入测试\n' + lines.join('\n'))
    const visible = unfoldFlowBlocks(blocks, computeFlowLines(blocks))
    expect(visible.filter(block => block.kind === 'codeline' && block.codeLine?.includes('判断'))).toHaveLength(2)
  })

  it('嵌套判断分别保留自己的首个条件', () => {
    const lines = decode(cat(tag(0x6d, 0x6e), call(1), tag(0x6d, 0x6e), call(2),
      tag(0x53, 0x6f, 0x54, 0x55, 0x53, 0x6f, 0x54, 0x55)))
    expect(lines).toEqual(['.判断开始 (1)', '    .判断开始 (2)', '    .默认', '    .判断结束', '.默认', '.判断结束'])
  })

  it('首个条件被屏蔽时保留结构头，后续活动条件保持活动', () => {
    const lines = decode(cat(tag(0x6d, 0x6e), call(1, '', true), tag(0x53, 0x6e), call(2), tag(0x53, 0x6f, 0x54, 0x55)))
    expect(lines).toEqual(['.判断开始', "' .判断 (1)", '.判断 (2)', '.默认', '.判断结束'])
  })

  it('全部条件被屏蔽时保持整个结构的注释状态', () => {
    const lines = decode(cat(tag(0x6d, 0x6e), call(1, '', true), tag(0x53, 0x6f, 0x54, 0x55)))
    expect(lines).toEqual(["' .判断开始", "' .判断 (1)", "' .默认", "' .判断结束"])
  })

  const variable: NativeVariableInfo = { id: 0x25000001, name: '资源目录', dataType: 0, flags: 0, uBound: [], comment: '' }
  it.each(['局部变量', '程序集变量', '全局变量', '参数', '成员'] as const)('%s 的默认类型在导入文本和表格中明确为整数型', kind => {
    const line = variableToLine(variable, kind, () => variable.name)
    expect(line).toBe('.' + kind + ' 资源目录, 整数型')
    expect(parseLines(line)[0].fields[1]).toBe('整数型')
  })

  it('保留显式类型、数组、静态标志、注释，以及无返回值语义', () => {
    expect(variableToLine({ ...variable, dataType: 0x80000004 | 0 }, '局部变量', () => '位数')).toBe('.局部变量 位数, 文本型')
    expect(variableToLine({ ...variable, flags: 1, uBound: [9], comment: '缓冲' }, '局部变量', () => '数据')).toBe('.局部变量 数据, 整数型, 静态, "9", 缓冲')
    expect(dataTypeName(0, String)).toBe('')
    expect(variableToLine({ ...variable, separator: true }, '局部变量', String)).toBe('')
    expect(variableToLine({ ...variable, name: '' }, '局部变量', () => '')).toBe('.局部变量')
  })
})
