import { describe, expect, it } from 'vitest'
import { acceptBlocks, conflictRegions, resolveRegions, reviewChanges } from '../../src/shared/changeReview'

describe('Git 与 AI 共用的差异模型', () => {
  it('保留未选行、末尾换行与空文件', () => {
    const before = '原\r\n不动\r\n末尾'
    const after = '新\r\n不动\r\n末尾\r\n追加\r\n'
    const d = reviewChanges('a.txt', before, after)
    expect(d.blocks).toHaveLength(2)
    expect(acceptBlocks(d, [0])).toBe('新\r\n不动\r\n末尾')
    expect(acceptBlocks(d, [1], true)).toBe('新\r\n不动\r\n末尾')
    expect(acceptBlocks(d, [0, 1])).toBe(after)
    expect(acceptBlocks(d, [0, 1], true)).toBe(before)
    expect(() => acceptBlocks(d, [-1])).toThrow()
    for (const value of ['a', '\n', '汉字\r\n', '\r\n\n', '\r']) {
      expect(acceptBlocks(reviewChanges('', '', value), [0])).toBe(value)
      expect(acceptBlocks(reviewChanges('', value, ''), [0])).toBe('')
    }
  })

  it('工作区 CRLF 与索引 LF 可以局部往返', () => {
    const d = reviewChanges('a.eyc', '.子程序 函数\na\nb\nc\n', '.子程序 函数\r\nA\r\nb\r\nC\r\n')
    expect(d.blocks).toHaveLength(2)
    expect(d.blocks[0].title).toBe('子程序 函数')
    expect(acceptBlocks(d, [1], false, true)).toBe('.子程序 函数\na\nb\nC\n')
    expect(acceptBlocks(d, [0], true, true)).toBe('.子程序 函数\r\na\r\nb\r\nC\r\n')
  })

  it('按声明显示多个改动，组件按 ID 配对，保留属性与窗口信息', () => {
    const text = '.子程序 开始\n.参数 数, 整数型\n返回 (数)\n.子程序 结束\n返回 (1)'
    const d = reviewChanges('主.eyc', text, text.replace('整数型', '长整数型').replace('1', '2'))
    expect(d.blocks.map(b => b.title)).toEqual(['子程序 开始 / 参数 数', '子程序 结束'])
    const a = { title: '旧', controls: [{ id: '1', name: '甲', properties: { 标题: '开始' } }, {id: '2',name:'乙',type:'标签'}] }
    const b = { title: '新', controls: [{ id: '1', name: '丙', properties: { 标题: '继续' } }, {id:'3',name:'丁',type:'按钮'}] }
    const result = reviewChanges('主.efw', JSON.stringify(a), JSON.stringify(b))
    expect(result.properties.map(p => p.property)).toEqual(['标题','名称','标题','组件','组件'])
    expect(result.properties[2]).toEqual({ component:'丙',property:'标题',before:'"开始"',after:'"继续"' })
    expect(reviewChanges('坏.efw','{}','{').note).toMatch(/源码比较/)
  })

  it('相邻声明按作用域配对，能跨行数变化只保留其中一个子程序', () => {
    const oldA = '.子程序 甲, 整数型\n返回 (10)\n'
    const newA = '.子程序 甲, 长整数型\n输出 (22)\n返回 (22)\n'
    const oldB = '.子程序 乙, 整数型\n返回 (20)'
    const newB = '.子程序 乙, 长整数型\n返回 (33)'
    const both = reviewChanges('主.eyc', oldA + oldB, newA + newB)
    expect(both.blocks.map(b => b.title)).toEqual(['子程序 甲', '子程序 乙'])
    expect(acceptBlocks(both, [1])).toBe(oldA + newB)
    expect(acceptBlocks(both, [0], true)).toBe(oldA + newB)
    const moved = reviewChanges('主.eyc', oldA + oldB, newB + '\n' + newA)
    expect(moved.blocks).toHaveLength(1)
    const plain = reviewChanges('主.txt', oldA + oldB, newA + newB)
    expect(plain.blocks).toHaveLength(1)
  })

  it('连续新增、删除子程序时参数和子程序体保持一组，选择往返不丢末尾换行', () => {
    const a = '.子程序 甲\r\n.参数 值, 整数型\r\n返回 (值)\r\n'
    const b = '.子程序 乙\r\n.局部变量 值, 整数型\r\n输出 (值)'
    const add = reviewChanges('主.eyc', '', a + b)
    const del = reviewChanges('主.eyc', a + b, '')
    for (const change of [add, del]) expect(change.blocks).toHaveLength(2)
    expect(acceptBlocks(add, [1])).toBe(b)
    expect(acceptBlocks(add, [0, 1])).toBe(a + b)
    expect(acceptBlocks(del, [0])).toBe(b)
    expect(acceptBlocks(del, [0, 1], true)).toBe(a + b)
  })

  it('窗口同时修改属性与组件顺序，扩展字段名按原文显示', () => {
    const controls = [{ id:'1',name:'甲' },{ id:'2',name:'乙' }]
    const a = JSON.stringify({controls,title:'原先'})
    const b = JSON.stringify({controls:controls.reverse(),title:'更新',constructor:1,['__proto__']:'值'})
    const d = reviewChanges('页面.efw',a,b)
    expect(d.properties.map(p => p.property)).toEqual(['标题','constructor','__proto__','组件顺序'])
    expect(d.properties.at(-1)).toMatchObject({before:'甲、乙',after:'乙、甲'})
  })

  it('普通、diff3 多区域冲突逐块选择，拒绝不完整或嵌套标记', () => {
    const plain = '<<<<<<< HEAD\r\n本地\r\n=======\r\n对方\r\n>>>>>>> other\r\n'
    const diff3 = plain.replace('=======','||||||| base\r\n基线\r\n=======')
    const text = plain + '共同\r\n' + diff3
    expect(conflictRegions(text)[1].base).toBe('基线\r\n')
    expect(resolveRegions(text, ['ours','theirs'])).toBe('本地\r\n共同\r\n对方\r\n')
    expect(resolveRegions(plain, ['both'])).toBe('本地\r\n对方\r\n')
    expect(() => resolveRegions(text, ['ours'])).toThrow()
    expect(() => resolveRegions(plain.slice(0, -24), ['ours'])).toThrow()
    expect(conflictRegions(plain.replace('本地', plain))).toEqual([])
  })
})
