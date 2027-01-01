import { expect, it } from 'vitest'
import { indexDocument, projectCalls, querySymbol } from '../../src/renderer/src/languages/eyc/symbolIndex'

const lines = [
  '.程序集 主', '.程序集变量 数, 整数型', '.子程序 计算', '.参数 输入, 整数型',
  '.局部变量 数, 整数型', '.如果真 (数 > 0)', '数 = 数 + 输入', "调试输出 (对象.数, “数”, 数) ' 数",
  '.如果真结束', '.子程序 别处', '数 = 10', '.子程序 另一处', '.局部变量 数, 整数型', '数 = 20'
]
it('按工程快照查找调用，忽略成员、注释、字符串及被遮蔽的名称', () => {
  const filePath = '中文目录/程序集.eyc'
  const text = ['.子程序 甲','计算 (1)',"对象.计算 () ' 计算 ()",'输出 (“计算 ()”)',
    '.子程序 乙','.局部变量 计算, 整数型','计算 (2)'].join('\n')
  const before = { filePath, text }
  expect(projectCalls([before],'计算')).toEqual([{filePath,line:2,text:'计算 (1)'}])
  expect(projectCalls([{filePath,text:text.replace('计算 (1)','求和 (1)')}],'计算')).toEqual([])
})
it('局部声明遮蔽程序集变量，离开当前子程序后恢复', () => {
  const index = indexDocument(lines)
  expect([6,10,13].map(i => index.resolve('数',i)[0].line)).toEqual([4,1,12])
  expect(index.references(index.resolve('数',10)[0]).map(h => h.line)).toEqual([10])
})
it('保留成员、字符串和行尾注释，替换流程条件和同一行的多处引用', () => {
  const index = indexDocument(lines)
  const result = index.renameLocal(index.resolve('数',6)[0], '次数')
  expect(result.slice(4,8)).toEqual(['.局部变量 次数, 整数型','.如果真 (次数 > 0)','次数 = 次数 + 输入',
    "调试输出 (对象.数, “数”, 次数) ' 数"])
  expect(result.slice(8)).toEqual(lines.slice(8))
  expect(lines[6]).toBe('数 = 数 + 输入')
})
it('拒绝非法名称、作用域冲突、同名命令和不属于本次快照的声明', () => {
  const index = indexDocument(lines)
  const d = index.resolve('数',6)[0]
  for (const name of ['输入','数','调试输出','有 空格','1数字']) expect(() => index.renameLocal(d,name)).toThrow()
  expect(() => indexDocument(lines).renameLocal(d,'次数')).toThrow()
})

it('查询按行消歧，返回一基位置，不返回原文，限制大型结果',()=>{
  const text=lines.join('\n')
  expect(querySymbol(text,'数')).toMatchObject({status:'ambiguous',declarationCount:3,references:[]})
  expect(querySymbol(text,'数',11)).toMatchObject({status:'resolved',declarations:[{line:2,kind:'程序集变量'}],references:[{line:11,column:1}]})
  expect(querySymbol(text,'不存在')).toMatchObject({status:'not_found',references:[]})
  const many=querySymbol('.局部变量 文本, 文本型\n'+'文本 = “数据”\n'.repeat(220),'文本')
  expect(many.references).toHaveLength(200)
  expect(many.truncated).toBe(true)
  expect(JSON.stringify(many)).not.toContain('数据')
  expect(()=>querySymbol(text,'数',0)).toThrow()
  expect(()=>querySymbol(text,'数',120)).toThrow()
  expect(()=>querySymbol(text,'数)')).toThrow()
})
it('程序集变量跨子程序修改，保留局部遮蔽与其他程序集，阻止捕获新名称',()=>{
  const source = [...lines,'.子程序 末尾','数 = 数 + 1','.程序集 乙','.程序集变量 数, 整数型','数 = 3']
  const idx=indexDocument(source)
  const target=idx.resolve('数',10)[0]
  const next=idx.renameVariable(target,'总数')
  expect(next.filter((s,i)=>s!==source[i])).toEqual(['.程序集变量 总数, 整数型','总数 = 10','总数 = 总数 + 1'])
  expect(()=>idx.renameVariable(target,'输入')).toThrow('遮蔽')
  expect(()=>idx.renameVariable(target,'真')).toThrow()
  const dup=indexDocument(['.程序集 主','.程序集变量 数, 整数型','.程序集变量 数, 整数型'])
  expect(()=>dup.renameVariable(dup.declarations[1],'总数')).toThrow()
})
