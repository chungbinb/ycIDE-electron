import { describe, expect, it } from 'vitest'
import { acceptBlocks, reviewChanges } from '../../src/shared/changeReview'
import { reviewSources, sameDeclaration, sourceSpans } from '@/components/ChangeReview/reviewSource'

function preview(path: string, after: string, before = '') {
  return reviewSources(path, reviewChanges(path, before, after))
}

describe('Git 和 AI 只读声明表', () => {
  it('按完整文件选取参数表头，保留物理行号，不渲染编辑器补出的虚拟行', () => {
    const text = '.版本 2\r\n.支持库 焦点\r\n.子程序 计价, 整数型\r\n.参数 数量, 整数型, 参考 可空\r\n.局部变量 金额, 整数型, 静态, "3,5"\r\n'
    const view = preview('订单.EYC', text)!.after
    expect([...view.declarations.keys()]).toEqual([2,3,4])
    const param = view.declarations.get(3)!.rows[0]
    expect(param.header.cells.map(c => c.text)).toEqual(['参数名','类 型','参考','可空','数组','备 注'])
    expect(param.data.cells.map(c => c.text.trim())).toEqual(['数量','整数型','√','√','',''])
    expect(view.declarations.get(4)!.rows[0].data.cells[3].text).toBe('3,5')
    const orphan = preview('孤立.eyc', '.参数 值, 整数型')!.after.declarations.get(0)!
    expect(orphan.rows).toHaveLength(1)
    expect(orphan.rows[0].data.cells[0].text).toBe('值')
  })

  it('DLL 一行关联多行声明，后续参数使用传址列', () => {
    const source = '.DLL命令 计时, 整数型, "a.dll", "Read", 公开, 备注\n.参数 时钟, 整数型, 传址'
    const view = preview('调用.ell',source)!.after
    expect(view.declarations.get(0)!.rows.map(r => r.data.cells[0].text)).toEqual(['计时','a.dll','Read'])
    const arg = view.declarations.get(1)!.rows[0]
    expect(arg.header.cells.map(c => c.text.trim())).toEqual(['参数名','类 型','传址','数组','备 注'])
    expect(arg.data.cells[2].text).toBe('√')
  })

  it.each([
    ['类.ecc', '.程序集 订单, 基类, 公开', '类 名'],
    ['数据.edt', '.数据类型 项目, 公开\n    .成员 名称, 文本型', '数据类型名'],
    ['变量.egv', '.全局变量 总数, 整数型', '全局变量名'],
    ['常量.ecs', '.常量 标题, "京, 沪"', '常量名称'],
    ['资源.erc', '.资源 图标, "test.png", 图片', '资源名称'],
    ['命令.ell', '.版本 3\n.指针命令 方法, 整数型', '指针命令名'],
  ])('沿用编辑器的 %s 表头', (path, text, label) => {
    const { declarations } = preview(path, text)!.after
    expect([...declarations.values()][0].rows[0].header.cells[0].text).toBe(label)
  })

  it('单元格相同的格式差异保留原文，勾选不会引入表格占位符', () => {
    const first = '.子程序 甲, 整数型\r\n返回 (2)\r\n'
    const last = '.子程序 甲, 整数型, , \r\n返回 (3)\r\n'
    const review = reviewChanges('甲.eyc', first, last)
    const view = reviewSources('甲.eyc', review)!
    expect(sameDeclaration(view.before.declarations.get(0)!, view.after.declarations.get(0)!)).toBe(true)
    expect(acceptBlocks(review,[0])).toBe(last)
    expect(acceptBlocks(review,[0],true)).toBe(first)
  })

  it('按子程序作用域着色，保留缩进、制表符、流程标记和注释前的空白', () => {
    const code = '.子程序 甲\n.参数 数量, 整数型\n返回 (数量 × 20)\n.子程序 乙\n返回 (数量 × 20)'
    const source = preview('算.eyc',code)!.after
    expect(source.procedures).toEqual([0,0,0,3,3])
    const expr = '返回 (数量 × 20)'
    expect(sourceSpans(expr, source, 2)).toContainEqual({ text:'数量', cls:'Variablescolor' })
    expect(sourceSpans(expr, source, 4)).not.toContainEqual({ text:'数量', cls:'Variablescolor' })
    for (const line of [expr, '   ', '\t.如果真 (真)', '\u200c.判断开始 (x)', "  返回 (数量)     ' 计数", '文本 ＝ “A\tB”', '余'.repeat(5000)]) {
      expect(sourceSpans(line, source, 2).map(s=>s.text).join('')).toBe(line)
    }
  })

  it('窗口、普通文本、未知版本和超出表格预算的文件沿用原始预览', () => {
    for (const file of ['窗.efw','说明.md','a.txt']) expect(preview(file,'.子程序 开始')).toBeUndefined()
    expect(preview('a.eyc','.版本 9\n.子程序 开始')).toBeUndefined()
    const big = '.子程序 开始\n' + '\n'.repeat(30000)
    expect(preview('生成.eyc',big+'返回 (2)',big+'返回 (1)')).toBeUndefined()
  })
})
