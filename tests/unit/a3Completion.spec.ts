import { expect, test } from 'vitest'
import { buildCompletionMatches, recordCompletion } from '../../src/renderer/src/components/Editor/editorCompletionDisplayUtils'
import type { CompletionItem } from '../../src/renderer/src/components/Editor/editorCoreUtils'
import { writeBundle } from '../../src/main/ycBundle'
import { inspectModule } from '../../src/main/modules'

function item(name:string,category:string,returnType = '整数型'): CompletionItem {
  return {name,category,returnType,englishName:'',description:'',libraryName:'示例',ownerTypeName:'',isMember:false,params:[]}
}
function ranked(sourceList:CompletionItem[],expectedType?:string,word='结果') {
  return buildCompletionMatches({word,sourceList,expectedType,isClassNameCellEdit:false,isTypeCellEdit:false,
    hashMode:false,allowEmptyWord:false}).map(i=>i.cmd.name)
}
test('匹配强度优先，同分时使用赋值类型和作用域',()=>{
  const items=[item('结果值','全局变量'),item('结果变量','局部变量'),item('结果文本','程序集变量','文本型')]
  expect(ranked(items)).toEqual(['结果变量','结果文本','结果值'])
  expect(ranked(items,'文本型')[0]).toBe('结果文本')
  expect(ranked([...items,item('结果','全局变量')],'文本型')[0]).toBe('结果')
})
test('相同匹配度和作用域下优先选用次数较多的候选',()=>{
  const items=[item('结果甲','参数'),item('结果乙乙','参数')]
  expect(ranked(items)[0]).toBe('结果甲')
  recordCompletion(items[1])
  expect(ranked(items)[0]).toBe('结果乙乙')
  expect(ranked([item('取文本中间','命令')],undefined,'qwbzj')).toEqual(['取文本中间'])
})
test.each(['ycm','yec'] as const)('多文件 %s 仅明文公开定义可预览',format=>{
  const files = new Map([['一.eyc','.版本 2\n.程序集 一\n.子程序 甲, 整数型, 公开\n返回 (42)\n.子程序 私有\n返回 ()'],
    ['二.eyc','.版本 2\n.程序集 二\n.子程序 乙, 整数型, 公开\n返回 (23)']])
  const bytes=writeBundle(files,new Map(),new Set(files.keys()),format,{name:'测试',author:'',version:'1',description:''},[])
  const {info}=inspectModule('测试.'+format,bytes,true)
  expect(info.symbols.map(s=>s.name)).toEqual(['甲','乙'])
  if(format==='yec') expect(info.symbols.every(s=>!s.publicSource)).toBe(true)
  else {
    expect(info.symbols[0].publicSource).toContain('返回 (42)')
    expect(info.symbols[0].publicSource).not.toContain('私有')
    expect(info.symbols[1].publicSource).toContain('返回 (23)')
  }
})
