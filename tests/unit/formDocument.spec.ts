import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { windowSymbols } from '../../src/renderer/src/languages/eyc/projectSymbols'
import { applyDesign, createFormTab, documentText, editFormSource, parseFormSource } from '../../src/renderer/src/languages/eyc/formDocument'
import { prepareRename, stageRename, type RenameFile } from '../../src/renderer/src/languages/eyc/projectRename'
import { inspectControlRemoval } from '../../src/renderer/src/languages/eyc/controlRemoval'
import type { LibWindowUnit } from '../../src/renderer/src/components/Editor/VisualDesigner'

const legacy = '\uFEFF{\r\n\t"name": "主窗",\r\n\t"sourceFile":"界面.eyc",\r\n\t"controls": [\r\n'+
  '\t\t{"id":"a", "type":"按钮", "name":"查询", "x":12, "y":7, "locked":true, "properties":{"标题":"提交", "自定义":5e0},"vendor":9876543210987654321},\r\n'+
  '\t\t{"id":"b", "type":"标签", "name":"信息", "left":12, "top":50, "text":"\\u6210功"}\r\n\t],\r\n'+
  '\t"menu":[{"name":"文件","caption":"文件","extra":{"显示":true}}],\r\n\t"扩展":{"模板": 73.00}\r\n}\r\n'
const open = (text = legacy) => createFormTab('主窗.efw',text)
const source = (name:string,value:string): RenameFile => ({name,writable:true,
  tab:{id:name,filePath:name,label:name,language:'eyc',value,savedValue:value}})
const units = [{name:'按钮',events:[{name:'被单击'}]}, {name:'标签',events:[]}] as LibWindowUnit[]
const code = source('界面.eyc','.程序集 界面\n.子程序 _查询_被单击\n查询.标题 ＝ “查询”\n.子程序 _查询_辅助')
const calls = source('调用.eyc','.子程序 刷新\n主窗.查询.标题 ＝ “查询”\n别窗.查询.标题 ＝ “查询”')

test('旧文档的 BOM、CRLF、锁定、扩展字段与省略的默认值原样保留',()=>{
  const tab = open()
  expect(tab.formDraft).toBeUndefined()
  expect(tab.formData).toMatchObject({name:'主窗',width:592,height:384})
  expect(tab.formData!.controls[0]).toMatchObject({left:12,top:7,text:'提交',locked:true,width:100})
  expect(documentText(tab)).toBe(legacy)
  expect(tab.savedValue).toBe(legacy)
  expect(editFormSource(tab,legacy.slice(1).replace(/\r\n/g,'\n'),true)).toBe(tab)
  expect(applyDesign(tab,{...tab.formData!,controls:tab.formData!.controls.map(c=>({...c}))})).toBe(tab)
})

test('设计器仅改实际字段，重排、删除与新增按组件标识保留原始节点',()=>{
  const tab = open()
  const form = tab.formData!
  const [a,b] = form.controls
  const moved = applyDesign(tab,{...form,controls:[{...a,left:42,top:33,text:'确认'},b]})
  expect(moved.value).toBe(legacy.replace('"x":12','"x":42').replace('"y":7','"y":33').replace('提交','确认'))
  expect(moved.formData!.controls[0].text).toBe('确认')
  const order = applyDesign(tab,{...form,controls:[b,{...a,locked:false}]})
  expect(order.value.indexOf('"id":"b"')).toBeLessThan(order.value.indexOf('"id":"a"'))
  expect(order.value).toContain('9876543210987654321')
  expect(order.value).toContain('\\u6210功')
  const added = applyDesign(order,{...order.formData!,controls:[a,{...b,id:'c',name:'新增'}]})
  expect(added.formData!.controls.map(c=>c.name)).toEqual(['查询','新增'])
  expect(added.value).toContain('"模板": 73.00')
  expect(added.value).toContain('"extra":{"显示":true}')
  expect(added.value).not.toContain('"id":"b"')
})

test('未提供 id 的旧组件仍能拖动，已有双坐标和文本别名一致更新',()=>{
  const tab = open('{"controls":[{"name":"编辑框1","type":"编辑框","left":3,"x":4,"text":"旧内容","properties":{"内容":"旧内容"}}]}')
  const form = tab.formData!
  const changed = applyDesign(tab,{...form,controls:[{...form.controls[0],left:30,text:'新内容'}]})
  expect(JSON.parse(changed.value).controls[0]).toEqual({name:'编辑框1',type:'编辑框',left:30,x:30,text:'新内容',properties:{内容:'新内容'}})
  expect(changed.formData!.name).toBe('主窗')
})

test('缺省组件、空列表和新增嵌套属性可读回，连续同值不触发更新',()=>{
  const tab = open('{}')
  const form = tab.formData!
  const changed = applyDesign(tab,{...form,properties:{底色:456},controls:[open().formData!.controls[1]]})
  expect(changed.formData?.properties).toEqual({底色:456})
  expect(changed.formData?.controls[0].name).toBe('信息')
  expect(editFormSource(changed,changed.value,true)).toBe(changed)
  expect(JSON.parse(applyDesign(changed,{...changed.formData!,controls:[]}).value).controls).toEqual([])
})

test.each([
  ['', '缺少'], ['[]','对象'], ['{"name":"甲","name":"乙"}','重复'], ['{"width":-2}','正数'],
  ['{"controls":{}}','数组'], ['{"controls":[null]}','对象'], ['{"controls":[{"name":"标签"}]}','类型'],
  ['{"controls":[{"name":"标签","type":"标签","y":"4"}]}','数值'],
  ['{"controls":[{"name":"甲","type":"按钮","id":"1"},{"name":"乙","type":"按钮","id":"1"}]}','标识'],
  ['{"controls":[{"name":"甲","type":"按钮"},{"name":"甲","type":"按钮"}]}','重复'],
  ['{"menu":[{"children":4}]}','数组'], ['{/*注释*/}','注释'], ['{"width":6,}','属性名'],
])('无效源码留在草稿且不更新画面 %s',(bad,reason)=>{
  const tab = open()
  const dirty = editFormSource(tab,bad,true)
  expect(dirty.formDraft?.kind).toBe('invalid')
  expect(dirty.formDraft?.message).toContain(reason)
  expect(dirty.value).toBe(legacy)
  expect(dirty.formData).toBe(tab.formData)
  expect(applyDesign(dirty,{...tab.formData!,title:'不应生效'})).toBe(dirty)
  const repaired = editFormSource(dirty,legacy.replace('"x":12','"x":44'),true)
  expect(repaired.formDraft).toBeUndefined()
  expect(repaired.formData?.controls[0].left).toBe(44)
  expect(repaired.savedValue).toBe(legacy)
})

test('首次打开损坏文件可修复，外部无效版本保留最近有效画面和独立磁盘基线',()=>{
  const broken = open('{\n "width":\n}')
  expect(broken.formData).toBeUndefined()
  expect(broken.formDraft!.offset).toBeGreaterThan(9)
  expect(editFormSource(broken,'{"width":122}',true).formData?.width).toBe(122)
  const tab = open()
  const external = createFormTab(tab.id,'bad',tab)
  expect(external.formData).toBe(tab.formData)
  expect(documentText(external)).toBe(external.savedValue)
  expect(external.value).toBe(legacy)
  expect(parseFormSource('{"controls":[]}',tab.id)).toHaveProperty('form.name','主窗')
})

test('源码重命名保留同次 JSON 修改，使用 A4 的事件检查、完整事务和一次撤销',()=>{
  const tab = open()
  const next = legacy.replace('"查询"','"确认查询"').replace('"x":12','"x":41')
  const draft = editFormSource(tab,next,true)
  expect(draft.formDraft).toMatchObject({kind:'rename',id:'a',name:'查询',next:'确认查询'})
  const project = [{tab:draft,writable:true,name:tab.id},code,calls]
  const request = {path:tab.id,name:'查询',controlId:'a',formSource:draft.formDraft!.text}
  const rename = prepareRename(project,request,units,new Set())
  const changes = rename.plan('确认查询')
  expect(changes.map(c=>c.file)).toEqual(['主窗.efw','界面.eyc','调用.eyc'])
  const edited = stageRename(project.map(f=>f.tab),changes,'apply')
  expect(edited[0].value).toBe(next)
  expect(edited[1].value).toContain('_确认查询_被单击')
  expect(edited[1].value).toContain('_查询_辅助')
  expect(edited[2].value).toContain('主窗.确认查询')
  const undo = stageRename(edited,changes,'undo')
  expect(undo[0]).toEqual(tab)
  expect(undo[1].value).toBe(code.tab.value)
  expect(stageRename(undo,changes,'redo')).toEqual(edited)
  expect(()=>stageRename([tab],changes,'apply')).toThrow('变化')
  expect(()=>prepareRename(project,{...request,formSource:'过期'},units,new Set())).toThrow('变化')
  expect(()=>rename.plan('信息')).toThrow('冲突')
  expect(rename.plan('另一个名字')[0].after.value).toBe(next.replace('确认查询','另一个名字'))
})

test('项目窗口名、成批改名和删除须先确认；仅调序直接更新',()=>{
  const tab = open()
  expect(editFormSource(tab,legacy.replace('主窗','新窗'),true).formDraft?.kind).toBe('blocked')
  expect(editFormSource(tab,legacy.replace('查询','确认').replace('信息','详情'),true).formDraft?.kind).toBe('blocked')
  const raw = JSON.parse(legacy.slice(1))
  raw.controls.reverse()
  expect(editFormSource(tab,JSON.stringify(raw),true).formDraft).toBeUndefined()
  raw.controls.pop()
  const draft = editFormSource(tab,JSON.stringify(raw),true)
  expect(draft.formDraft).toMatchObject({kind:'delete',ids:['a']})
  expect(draft.formData).toBe(tab.formData)
})

test('删除检查排除注释、文本、同前缀非事件、同名局部变量和其他窗口组件',()=>{
  const form = open().formData!
  const locals = source('工具.eyc',".子程序 方法\n.局部变量 查询, 整数型\n查询 ＝ 1\n调试输出 (“查询”) ' 查询.标题")
  const other = open(legacy.replace('主窗','别窗').replace('界面.eyc','其他.eyc'))
  const otherCode = source('其他.eyc','.子程序 _查询_被单击\n查询.标题 ＝ “其他”')
  const report = inspectControlRemoval(form,['a'],[code,calls,locals,otherCode,{tab:other,name:'别窗.efw',writable:true}],units)
  expect(report.events).toEqual([{kind:'绑定事件',file:'界面.eyc',line:2,text:'_查询_被单击'}])
  expect(report.references.map(h=>[h.kind,h.file,h.line])).toEqual([['组件引用','界面.eyc',3],['组件引用','调用.eyc',2]])
  expect(report.warnings).toEqual([])
  expect(inspectControlRemoval(form,['a'],[code],[]).events[0].kind).toBe('可能的事件')
  expect(()=>inspectControlRemoval(form,['不存在'],[],units)).toThrow('变化')
})

test.each([
  'examples/codestyleedit/联合窗口/_启动窗口.efw',
  'examples/echartbar/_启动窗口.efw',
  'examples/ecompress/窗口示例/_启动窗口.efw',
  'examples/espeechengine/窗口示例/_启动窗口.efw',
  'examples/eui-window/_启动窗口.efw',
  'examples/eui-window/第二窗口.efw',
  'examples/figures/_启动窗口.efw',
  'examples/htmlview/文档窗口/_启动窗口.efw',
  'examples/iext/原生窗口/_启动窗口.efw',
  'examples/iext5/_启动窗口.efw',
  'examples/iext6/_启动窗口.efw',
  'examples/native-notepad/_启动窗口.efw',
  'examples/scientific-calculator/_启动窗口.efw',
  'examples/standard-calculator/_启动窗口.efw',
  'examples/vclbase/界面与自动化/_启动窗口.efw',
  'examples/ycui-button/_启动窗口.efw',
  'sdk/native/window/_启动窗口.efw',
  'tests/fixtures/native-window/_启动窗口.efw',
])('真实窗口往返及单字段写回 %s',file=>{
  const bytes = readFileSync(file)
  const original = bytes.toString('utf8')
  const tab = createFormTab(file,original)
  expect(tab.formDraft?.message).toBeUndefined()
  const form = tab.formData!
  const same = applyDesign(tab,structuredClone(form))
  expect(Buffer.from(documentText(same))).toEqual(bytes)
  expect(same).toBe(tab)
  const width = form.width+10
  const resized = applyDesign(tab,{...form,width})
  expect(resized.formData?.width).toBe(width)
  const raw = (value:string) => JSON.parse(value.replace(/^\uFEFF/,''))
  expect(raw(resized.value)).toEqual({...raw(original),width})
  expect(applyDesign(resized,form).value).toEqual(original)
})

test('旧窗口尺寸、标题和控件的可视属性与编译器采用同一份原始字段',()=>{
  const raw = {formName:'订单',formWidth:480,formHeight:260,formTitle:'旧订单',properties:{标题:'新订单',宽度:520},
    controls:[{type:'标签',name:'提示',properties:{可视:false,禁止:true}}]}
  const tab = open(JSON.stringify(raw))
  const initial = tab.formData!
  expect(initial).toMatchObject({name:'订单',width:520,height:260,title:'新订单'})
  expect(initial.controls[0]).toMatchObject({visible:false,enabled:false})
  const updated = applyDesign(tab,{...initial,width:540,height:288,title:'修改后',
    controls:[{...initial.controls[0],visible:true,enabled:true}]})
  expect(JSON.parse(updated.value)).toEqual({formName:'订单',formWidth:540,formHeight:288,formTitle:'修改后',
    properties:{标题:'修改后',宽度:540},
    controls:[{type:'标签',name:'提示',visible:true,enabled:true,properties:{可视:true,禁止:false}}]})
  expect(updated.formData).toMatchObject({name:'订单',width:540,height:288,title:'修改后'})
})

test('旧项目无 id 组件源码改名仍联动事件且不写入临时 id',()=>{
  const raw = '{"name":"主窗","sourceFile":"界面.eyc","controls":[{"type":"按钮","name":"查询"}]}'
  const tab = open(raw)
  const updated = raw.replace('查询','检索')
  const draft = editFormSource(tab,updated,true)
  expect(draft.formDraft?.kind).toBe('rename')
  const items = [{tab:draft,writable:true,name:tab.id},code]
  const rename = prepareRename(items,{name:'查询',path:tab.id,formSource:updated,controlId:tab.formData!.controls[0].id},units,new Set())
  const after = stageRename(items.map(f=>f.tab),rename.plan('订单检索'),'apply')
  expect(after[0].value).toBe(raw.replace('查询','订单检索'))
  expect(after[1].value).toContain('_订单检索_被单击')
})

test('临时清空文本再恢复仍保留原换行，草稿退回只恢复原始快照',()=>{
  const tab = open()
  const cleared = editFormSource(tab,'',true)
  expect(cleared.formDraft?.kind).toBe('invalid')
  expect(documentText(editFormSource(cleared,legacy,true))).toBe(legacy)
  const pasted = editFormSource(cleared,legacy.slice(1).replace(/\r\n/g,'\n').replace('"x":12','"x":17'),true)
  expect(pasted.value).toBe(legacy.replace('"x":12','"x":17'))
})

test('局部修改保持数字键和扩展属性的原始顺序、精度及转义',()=>{
  const text = '{"name":"主窗","99":123456789012345678,"title":"旧","1":{"z":"\\u4e2d","2":2.00},"controls":[]}'
  const tab = open(text)
  const changed = applyDesign(tab,{...tab.formData!,title:'新'})
  expect(changed.value).toBe(text.replace('旧','新'))
})

test.each(['libraryId','typeId'])('无效的组件 %s 在进入设计器前定位到原始值',key=>{
  const text = JSON.stringify({controls:[{name:'测试',type:'按钮',[key]:{bad:true}}]})
  const tab = open(text)
  expect(tab.formDraft).toMatchObject({kind:'invalid',offset:text.indexOf('{"bad"')})
  expect(tab.formData).toBeUndefined()
})

test.each([
  '{"formName":"主窗","formWidth":320,"menu":[  ]}',
  '{"formName":"主窗","formWidth":320,"controls":[\r\n  ],"properties":{  }}',
  '{"formName":"主窗","formWidth":320,"controls":[{"type":"标签","name":"标签1"}]}',
  '{"formName":"主窗","formWidth":320,"controls":[{"type":"按钮","name":"按钮1","properties":{  }}]}',
])('重建画布不补空字段或改动空容器内的空白 %s',text=>{
  const tab = open(text)
  const cloned = structuredClone(tab.formData!)
  expect(applyDesign(tab,cloned).value).toBe(text)
  expect(applyDesign(tab,{...cloned,width:380}).value).toBe(text.replace('320','380'))
})

test('窗口符号按文件覆盖，改名和删除后不再从磁盘补回旧控件',()=>{
  const disk = [{path:'C:\\订单\\主窗.efw',name:'主窗',source:'界面.eyc',subs:['原事件'],
    controls:[{name:'查询',type:'按钮'},{name:'即将删除',type:'标签'}]},
    {path:'C:\\订单\\副窗.efw',name:'副窗',source:'另一份.eyc',subs:[],controls:[{name:'检索',type:'编辑框'}]}]
  const live = createFormTab('c:/订单/主窗.efw',JSON.stringify({name:'主窗',sourceFile:'界面.eyc',
    controls:[{name:'检索',type:'按钮',properties:{标题:'内存'}}]}))
  const symbols = windowSymbols(disk,[live],'窗口')
  expect(symbols.projectWindows).toHaveLength(2)
  expect(symbols.projectWindows[0]).toMatchObject({name:'主窗',subs:['原事件'],controls:[{name:'检索'}]})
  expect(symbols.controlsForSource('界面.eyc').map(c=>c.name)).toEqual(['主窗','检索','副窗'])
  expect(symbols.controlsForSource('界面.eyc')[1]).toMatchObject({type:'按钮',properties:{标题:'内存'}})
  expect(symbols.controlsForSource('另一份.eyc')[1].type).toBe('编辑框')
  const draft = editFormSource(live,'{',true)
  expect(windowSymbols(disk,[draft],'窗口').controlsForSource('界面.eyc')).toEqual(symbols.controlsForSource('界面.eyc'))
  expect(windowSymbols(disk,[],'窗口').controlsForSource('界面.eyc').map(c=>c.name)).toContain('查询')
  const assembly = { ...live, language:'eyc', filePath:'c:/订单/界面.eyc', value:'.版本 2\r\n.子程序 _检索_被单击, 整数型\r\n' }
  const other = { ...assembly, filePath:'C:/其他/界面.eyc', value:'.子程序 同名文件' }
  expect(windowSymbols(disk,[live,assembly,other],'窗口').projectWindows[0].subs).toEqual(['_检索_被单击'])
  expect(windowSymbols(disk,[{...assembly,value:''}],'窗口').projectWindows[0].subs).toEqual([])
  expect(disk[0].subs).toEqual(['原事件'])
})

test('新窗口未读盘即可查询，改绑程序集后不沿用旧程序集的子程序',()=>{
  const live = createFormTab('主窗.efw','{"name":"主窗","sourceFile":"新的.eyc","controls":[{"name":"按钮1","type":"按钮"}]}')
  const disk = [{name:'主窗',source:'旧的.eyc',path:live.id,controls:[],subs:['旧事件']}]
  expect(windowSymbols([], [live], '窗口').controlsForSource('新的.eyc').map(c=>c.name)).toEqual(['主窗','按钮1'])
  expect(windowSymbols(disk, [live], '窗口').projectWindows[0].subs).toEqual([])
})

test('窗口菜单项名称与控件一起作为窗口对象符号',()=>{
  const form = {name:'主窗',sourceFile:'主窗.eyc',controls:[{name:'按钮1',type:'按钮'}],
    menu:[{name:'菜单',caption:'文件',children:[{name:'菜单_打开',caption:'打开'},{separator:true}]}]}
  const live = createFormTab('主窗.efw',JSON.stringify(form))
  const symbols = windowSymbols([], [live], '窗口')
  expect(symbols.controlsForSource('主窗.eyc').map(c=>c.name)).toEqual(['主窗','按钮1','菜单','菜单_打开'])
  expect(symbols.controlsForSource('主窗.eyc')[2]).toMatchObject({type:'菜单'})
})
