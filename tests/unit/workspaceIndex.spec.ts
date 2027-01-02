import {test,expect} from 'vitest'
import {catalog,workspaceIndex,memberOwner,publicSymbols,commandSymbols} from '../../src/renderer/src/languages/eyc/workspaceIndex'
import {collectProjectCallables} from '../../src/renderer/src/languages/eyc/projectCallables'
import {tableLineMap} from '../../src/renderer/src/components/Editor/editorBlocksModelShared'
import {lowerSources} from '../../src/main/compilers/native/frontend'

const tool={filePath:'E:/项目/工具.eyc',text:'.版本 2\n.程序集 工具\n.子程序 求和, 整数型, 公开\n.参数 值, 整数型\n返回 (值)'}
const main={filePath:'E:/项目/窗口.eyc',text:'.版本 2\n.程序集 界面\n.子程序 测试\n求和 (数量)\n.子程序 另一个\n.局部变量 数量, 整数型\n求和 (数量)\n外部函数 ()\n模块函数 ()\n输出 (按钮1)\n.子程序 _按钮1_被单击'}
test('编译器、补全、表格行映射与定义使用同一个中文样例',()=>{
  const w=workspaceIndex([tool])
  expect(w.callables).toEqual(collectProjectCallables([tool]))
  expect(w.callables.subprograms[0].name).toBe('求和')
  expect(lowerSources([[tool.filePath,tool.text]],false).functions.map(f=>f.name).join()).toContain('求和')
  expect(w.symbols.find(s=>s.name==='求和')).toMatchObject({type:'整数型',exported:true,declaration:{line:2,start:5,end:7}})
  expect(tableLineMap(tool.text,tool.filePath).get(4)).toBeGreaterThan(0)
})
test('跨文件范围、遮蔽、只读接口和窗口绑定',()=>{
  const w=workspaceIndex([tool,main,{filePath:'全局.egv',text:'.全局变量 数量, 整数型'},{filePath:'外部.ell',text:'.DLL命令 外部函数, 整数型'}])
  const c=catalog(w,[{name:'主窗',path:'主窗.efw',source:'窗口.eyc',controls:[{name:'按钮1',type:'按钮'}]}],
    [{name:'按钮',events:[{name:'被单击'}]}] as any,[
      ...publicSymbols({name:'模块',path:'无源码.ec',symbols:[{name:'模块函数',category:'命令',ownerTypeName:'',returnType:'整数型'}]} as any,'模块'),
      ...commandSymbols([{name:'输出',libraryFileName:'krnln'}])])
  for(const [name,rows] of Object.entries({求和:[3,6],数量:[3],外部函数:[7],模块函数:[8],输出:[9],按钮1:[9]})){
    const [symbol]=c.resolve(name,main.filePath,3)
    expect(symbol,name).toBeDefined()
    expect(c.references(symbol).map(x=>x.line),name).toEqual(rows)
    expect(symbol.editable).toBe(!['模块函数','输出'].includes(name))
  }
  expect(c.resolve('数量',main.filePath,6)[0].kind).toBe('局部变量')
  expect(c.records.get('_按钮1_被单击')?.[0].kind).toBe('事件')
})
test('编辑、删除、改名和工程切换只保留本次输入',()=>{
  const original=workspaceIndex([tool,main])
  expect(workspaceIndex([tool,main],original).parsed).toBe(0)
  const next=workspaceIndex([{...tool,text:tool.text.replace('求和','相加')},main],original)
  expect(next.parsed).toBe(1)
  expect(next.symbols.some(s=>s.name==='求和')).toBe(false)
  const moved=workspaceIndex([{...main,filePath:'其他/入口.eyc'}],next)
  expect([...moved.documents.keys()]).toEqual(['其他/入口.eyc'])
  expect(workspaceIndex([],moved).symbols).toEqual([])
})
test('万行工程单次编辑与全量重建一致',()=>{
  const docs=Array.from({length:20},(_,i)=>({filePath:'中文路径/文件'+i+'.eyc',text:'.版本 2\n.程序集 示例'+i+'\n.子程序 入口'+i+'\n'+'求和 (123)\n'.repeat(500)}))
  const changed=[...docs.slice(0,-1),{...docs[19],text:docs[19].text+'求和 (2)'}]
  const times=[[],[],[]] as number[][]
  for(let i=0;i<5;i++){
    const a=performance.now(),first=workspaceIndex(docs),b=performance.now(),edited=workspaceIndex(changed,first),c=performance.now(),full=workspaceIndex(changed),d=performance.now()
    times[0].push(b-a);times[1].push(c-b);times[2].push(d-c)
    expect(edited.parsed).toBe(1)
    expect(edited.symbols).toEqual(full.symbols)
    expect(edited.documents.get(changed[19].filePath)?.tokens.get('求和')?.at(-1)?.line).toBe(503)
  }
  console.log('首次、编辑、重建 ms',times.map(t=>t.sort((a,b)=>a-b)[2].toFixed(2)))
},30000)

test('按接收者类型定位同名成员，支持数组、嵌套成员和跨文件全局变量',()=>{
  const types={filePath:'结构.edt',text:'.数据类型 菜单\n    .成员 菜单名, 文本型\n.数据类型 窗体\n.成员 菜单名, 整数型\n.成员 子菜单, 菜单'}
  const source={filePath:'入口.eyc',text:'.子程序 测试\n.局部变量 项, 菜单\n.局部变量 菜单名, 文本型\n项.菜单名 = 窗.子菜单.菜单名\n窗.菜单名 = 1'}
  const c=catalog(workspaceIndex([types,source,{filePath:'变量.egv',text:'.全局变量 窗, 窗体'}]),[],[],[])
  const lookup=(prefix:string)=>c.resolve('菜单名',source.filePath,3,memberOwner(prefix))
  expect(lookup('项[1]．')[0]).toMatchObject({filePath:types.filePath,declaration:{line:1}})
  expect(lookup('窗。')[0].declaration?.line).toBe(3)
  expect(lookup('输出 (窗.子菜单.')).toEqual(lookup('项.'))
  expect(c.references(lookup('项.')[0]).map(h=>h.line)).toEqual([3,3])
  expect(lookup('')[0].kind).toBe('局部变量')
  expect(lookup('未知.')).toEqual([])
  expect(c.resolve('菜单名',types.filePath,0)).toEqual([])
})

test('类型列跳到类定义，公开方法仅通过对象访问，私有方法限类内',()=>{
  const cls={filePath:'计数.ecc',text:'.程序集 计数类\n.子程序 读取, 整数型, 公开\n.子程序 清空'}
  const source={filePath:'入口.eyc',text:'.子程序 测试\n.局部变量 计数类, 计数类\n计数类.读取 ()'}
  const c=catalog(workspaceIndex([source,cls]),[],[],[])
  expect(c.resolve('计数类',source.filePath,1,undefined,true)[0]).toMatchObject({filePath:cls.filePath,declaration:{line:0}})
  expect(c.resolve('读取',source.filePath,2,'计数类')[0].declaration?.line).toBe(1)
  expect(c.resolve('读取',source.filePath,2)).toEqual([])
  expect(c.resolve('清空',source.filePath,2,'计数类')).toEqual([])
  expect(c.resolve('清空',cls.filePath,2,'计数类')[0].declaration?.line).toBe(2)
})
