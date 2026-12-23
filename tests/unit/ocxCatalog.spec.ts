import { expect, it } from 'vitest'
import { convertNpk } from '../../scripts/native/convert-com.mjs'

const id='00000000-0000-0000-0000-000000000001'
const lib={guid:'00000000-0000-0000-0000-000000000002',version:'1.0',types:[
  {guid:id,name:'Test',kind:'TKIND_COCLASS',interfaces:[{name:'ITest',flags:1}]},
  {name:'ITest',members:[{id:7,name:'Read',invoke:1},{id:8,name:'Value',invoke:2}]}
]}
const row='1, {'+id+'}, Test, {7}, {8}, {}'

it('resolves OCX headers by CLSID and preserves the legacy property offsets',()=>{
  const {index}=convertNpk('@@ OCX = {'+id+'},Alias\r\n'+row,lib)
  expect(index.commands[0]).toBe('Read')
  expect(index.types[0].members[5]).toBe('可视')
  expect(index.types[0].members[13]).toBe('Value')
})
it('rejects mismatched control IDs and type library versions',()=>{
  expect(()=>convertNpk('@@ OCX = {'+lib.guid+'},Alias\n'+row,lib)).toThrow('CLSID')
  expect(()=>convertNpk('@@ TypeLib = {'+lib.guid+'},2.0\n@@ OCX = {'+id+'},Alias\n'+row,lib)).toThrow('版本')
  expect(()=>convertNpk(row,lib)).toThrow('GUID')
})
it('keeps legacy COM slot numbers and Chinese event names across removed members',()=>{
  const descriptor='@@ 组件 = {'+id+'},播放器\r\n##1 Events.Open = 打开状态被改变\r\n'+
    '0, {'+lib.guid+'}, Retired, {10,11}, {}, {}\r\n'+
    '1, {'+id+'}, Test, {77,7}, {88,8}, {}'
  const result=convertNpk(descriptor,lib)
  expect(result.index.commands[11]).toBeUndefined()
  expect(result.index.commands[12]).toBe('Read')
  expect(result.index.types[1].members.slice(13)).toEqual(['','Value'])
  expect(result.eventAliases?.['Events.Open']).toBe('打开状态被改变')
  expect(()=>convertNpk(descriptor.replace(id,lib.guid),lib)).toThrow('CLSID')
  expect(()=>convertNpk('@@ OCX = {'+id+'},Alias\n'+row.replace('{7}','{77}'),lib)).toThrow('找不到方法')
})
