import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { localizeToolLog, toolLabel } from '../../src/shared/aiLanguage'
import { executeTool, listTools, approvalPrompt } from '../../src/main/openCodeTools'
import { appendEvent, changeForm } from '../../src/renderer/src/workbench/agentDesigner'
import type { LibWindowUnit } from '../../src/renderer/src/components/Editor/VisualDesigner'

const temp: string[] = []
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'oc-test-'))
  temp.push(dir)
  return { projectDir: dir, model: 'mock', id: '1', prompt: 'test', mode: 'plan' as const }
}
afterEach(() => { for (const dir of temp.splice(0)) rmSync(dir, { recursive: true, force: true }) })

describe('OpenCode MCP 工具边界', () => {
  it('空工作区只开放查询与建项，不会隐式访问进程工作目录', async () => {
    const req = { ...project(), projectDir: '', mode: 'agent' as const }
    const invoke = vi.fn().mockResolvedValue({ ok: true, data: {} })
    expect(listTools(false).map(t => t.name).sort()).toEqual(['create_project', 'get_project', 'query_library', 'search_library'])
    expect(listTools(true).some(t => t.name === 'create_project')).toBe(false)
    expect(await executeTool(req, 'get_project', {}, invoke)).toEqual({ ok: true, data: [] })
    await expect(executeTool(req, 'read_source', { path: 'a.eyc' }, invoke)).rejects.toThrow('项目')
    for (const name of ['..', '../x', 'C:/x', 'COM1', 'aux', 'abc ']) {
      await expect(executeTool(req, 'create_project', { name, type: 'console' }, invoke)).rejects.toThrow()
    }
    expect(invoke).not.toHaveBeenCalled()
    await executeTool(req, 'create_project', { name: '计算器', type: 'windows-app' }, invoke)
    expect(invoke).toHaveBeenCalledTimes(1)
  })
  it('工具显示中文名，保留原始调用名和输出内容', () => {
    for (const tool of listTools()) expect(toolLabel(tool.name)).toMatch(/[一-龥]/)
    expect(toolLabel('ycide_read_source')).toBe('读取源码')
    expect(toolLabel('third_party')).toBe('third_party')
    expect(localizeToolLog('工具 terminal_send 输出：read_file failed')).toBe('执行终端命令 输出：read_file failed')
  })
  it('只读模式即使收到直接工具调用也拒绝写入、编译和运行', async () => {
    const req = project()
    const invoke = vi.fn()
    const writes = listTools().filter(t => approvalPrompt(t.name))
    expect(writes.map(t => t.name)).toEqual(['create_project', 'save_file', 'edit_source', 'add_control', 'set_property', 'add_event', 'compile', 'run'])
    for (const { name } of writes) await expect(executeTool(req, name, {}, invoke)).rejects.toThrow('不允许')
    expect(invoke).not.toHaveBeenCalled()
  })
  it('项目索引和读取排除工程外链接、私有文件、绝对路径及上级目录', async () => {
    const req = project()
    const outside = project().projectDir
    const invoke = vi.fn()
    writeFileSync(join(outside, '其他.eyc'), 'test')
    symlinkSync(outside, join(req.projectDir, 'link'), 'junction')
    mkdirSync(join(req.projectDir, '源码'))
    writeFileSync(join(req.projectDir, '源码/启动.eyc'), 'hello')
    writeFileSync(join(req.projectDir, '.ycide-ai-chat.json'), 'private')
    expect((await executeTool(req, 'get_project', {}, invoke)).data).toEqual(['源码/启动.eyc'])
    for (const path of ['link/其他.eyc', '../启动.eyc', join(outside, '其他.eyc'), '.ycide-ai-chat.json']) {
      await expect(executeTool(req, 'read_source', { path }, invoke)).rejects.toThrow()
    }
    expect(invoke).not.toHaveBeenCalled()
    await executeTool(req, 'read_source', { path: '源码/启动.eyc' }, invoke)
    expect(invoke).toHaveBeenCalledWith('read_source', { path: join(req.projectDir, '源码/启动.eyc') })
  })
  it('设计器使用已加载的控件身份并验证名称和尺寸', () => {
    const form = { name: '主窗', title: '项目', width: 500, height: 400, controls: [] }
    const unit = { name: '按钮', englishName: 'Button', libraryName: 'krnln' } as LibWindowUnit
    const args = { type: '按钮', name: '加法', left: '10', top: '20', width: '90', height: '24', text: '加' }
    const next = changeForm(form, 'add_control', args, [unit])
    expect(next.controls[0]).toMatchObject({ name: '加法', typeId: 'Button', libraryId: 'krnln', width: 90 })
    expect(() => changeForm(next, 'add_control', args, [unit])).toThrow('已存在')
    expect(() => changeForm(next, 'set_property', { target: '加法', property: '高度', value: '-2' }, [])).toThrow()
    const edited = changeForm(next, 'set_property', { target: '加法', property: '标题', value: '加法' }, [])
    expect(edited.controls[0].text).toBe('加法')
    expect(next.controls[0].text).toBe('加')
    const event = { target: '加法', event: '被单击', body: '返回 ()' }
    const code = appendEvent('.程序集 计算', event)
    expect(code).toContain('.子程序 _加法_被单击')
    expect(() => appendEvent(code, event)).toThrow('存在')
  })
})

describe('MCP P0',()=>{
  it('拒绝越过当前授权目录的建项请求，支持真实父目录',async()=>{
    const {initPathGuard,resetPathGuardForTest}=await import('../../src/main/security/pathGuard')
    const parent=project().projectDir
    const outside=project().projectDir
    const req={...project(),projectDir:'',mode:'agent' as const}
    const invoke=vi.fn().mockResolvedValue({ok:true,data:{}})
    const create=(path:string)=>executeTool(req,'create_project',{path,type:'windows-app',name:'测试'},invoke)
    initPathGuard([parent])
    try{
      symlinkSync(outside,join(parent,'link'),'junction')
      await expect(create(join(parent,'link'))).rejects.toThrow('授权')
      await expect(create(outside)).rejects.toThrow('授权')
      expect(invoke).not.toHaveBeenCalled()
      await create(parent)
      expect(invoke).toHaveBeenCalledTimes(1)
    }finally{resetPathGuardForTest()}
  })
  it('编译支持布尔参数并拒绝未知参数，旧调用仍有效',async()=>{
    const req={...project(),mode:'agent' as const}
    const invoke=vi.fn().mockResolvedValue({ok:true})
    for(const input of [{staticLink:'false'},{staticLink:1},{bad:true}])await expect(executeTool(req,'compile',input,invoke)).rejects.toThrow('参数')
    await executeTool(req,'compile',{},invoke)
    await executeTool(req,'compile',{staticLink:false},invoke)
    expect(invoke.mock.calls).toEqual([['compile',{}],['compile',{staticLink:'false'}]])
  })
  it('按属性声明验证布尔、颜色、字体、枚举与只读值，并保留窗口事件传址参数',()=>{
    const unit={name:'样例',libraryName:'krnln',englishName:'Example',properties:[
      {name:'可视',typeName:'逻辑型'},{name:'背景颜色',typeName:'颜色'},{name:'字体',typeName:'字体'},
      {name:'方向',typeName:'选择整数',pickOptions:['0.横向','1.纵向']},{name:'项目数',typeName:'整数型',isReadOnly:true},
    ]} as LibWindowUnit
    const form=changeForm({name:'_主窗',width:10,height:10,title:'',controls:[]},'add_control',
      {type:'样例',name:'样例1',left:'0',top:'1',width:'1',height:'1',text:''},[unit])
    const apply=(property:string,value:string)=>changeForm(form,'set_property',{target:'样例1',property,value},[unit]).controls[0]
    expect(apply('方向','纵向').properties.方向).toBe(1)
    expect(apply('可视','假').visible).toBe(false)
    expect(apply('背景颜色','#123456').properties.背景颜色).toBe(0x563412)
    expect(apply('字体','{"name":"宋体","size":14}').properties.字体).toContain('宋体')
    expect(()=>apply('项目数','5')).toThrow('只读')
    expect(()=>apply('可视','maybe')).toThrow()
    const code=appendEvent('.程序集 窗口程序集',{target:'_主窗',event:'测试',body:'返回 (真)'},{
      name:'测试',description:'',returnType:'逻辑型',args:[{name:'行号',dataType:'整数型',description:'',isByRef:true}]
    },true)
    expect(code).toContain('.子程序 __主窗_测试, 逻辑型')
    expect(code).toContain('.参数 行号, 整数型, 传址')
  })
})

it('query_symbol 仅开放工程内只读查询，拒绝越界、错误参数和非源码',async()=>{
  const req=project()
  const invoke=vi.fn().mockResolvedValue({ok:true,data:{}})
  writeFileSync(join(req.projectDir,'例.eyc'),'.版本 2')
  writeFileSync(join(req.projectDir,'例.efw'),'{}')
  expect(approvalPrompt('query_symbol')).toBe('')
  expect(listTools(true).map(t=>t.name)).toContain('query_symbol')
  const input={path:'例.eyc',name:'数',line:2}
  for (const patch of [{path:'../例.eyc'},{path:'例.efw'},{line:-1},{line:1.5},{name:' '},{newText:'写入'}])
    await expect(executeTool(req,'query_symbol',{...input,...patch},invoke)).rejects.toThrow()
  expect(invoke).not.toHaveBeenCalled()
  await executeTool(req,'query_symbol',input,invoke)
  expect(invoke).toHaveBeenCalledWith('query_symbol',{...input,path:join(req.projectDir,input.path),line:'2'})
})
