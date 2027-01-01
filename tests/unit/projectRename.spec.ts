import { expect, test } from 'vitest'
import { prepareRename, publishBatch, stageRename, type RenameFile } from '../../src/renderer/src/languages/eyc/projectRename'
import type { LibWindowUnit } from '../../src/renderer/src/components/Editor/VisualDesigner'

function file(name:string,value:string,writable=true): RenameFile {
  return {name,writable,tab:{id:name,label:name.split('.')[0],language:'eyc',filePath:name,value,savedValue:value}}
}
const main=file('入口.eyc',".程序集 入口\n.子程序 运行\n求和 (1)\n工具.求和 (2)\n对象.求和 ()\n指针 ＝ &求和\n输出 (“求和”) ' 求和 ()")
const lib=file('工具.eyc','.程序集 工具\n.子程序 求和, 整数型, 公开\n返回 (求和 (1))')
const other=file('其他.eyc','.程序集 其他\n.子程序 其他\n.局部变量 求和, 整数型\n求和 = 1')
const req={name:'求和',path:main.name}
const files=[main,lib,other]
const plan=(list=files)=>prepareRename(list,req,[],new Set(['到文本'])).plan
test('按声明修改直接调用、程序集限定调用、递归及地址引用，跳过遮蔽和成员',()=>{
  const changes=plan()('累计')
  expect(changes.map(c=>c.file)).toEqual(['入口.eyc','工具.eyc'])
  expect(changes[0].after.value).toContain("累计 (1)\n工具.累计 (2)\n对象.求和 ()\n指针 ＝ &累计\n输出 (“求和”) ' 求和 ()")
  expect(changes[1].after.value).toContain('返回 (累计 (1))')
})
test('普通程序集只改声明及限定访问，不改变路径，撤销还原标签',()=>{
  const changes=prepareRename(files,{path:lib.name,name:'工具',assembly:true},[],new Set()).plan('计算')
  expect(changes[0].after.value).toContain('计算.求和')
  expect(changes[1].after).toMatchObject({label:'计算',filePath:'工具.eyc'})
  const after=stageRename([lib.tab],changes,'apply')
  expect(stageRename(after,changes,'undo')[0]).toEqual(lib.tab)
})
test('冲突、只读、同名声明、动态调用与错误来源全部拒绝',()=>{
  for(const name of ['运行','到文本','_启动子程序','2x','求和']) expect(()=>plan()(name)).toThrow()
  expect(()=>plan([main,{...lib,writable:false}])('累计')).toThrow('只读')
  expect(()=>plan([...files,file('另.eyc','.子程序 求和')])).toThrow('唯一')
  for(const arg of ['“求和”','变量名']) expect(()=>plan([...files,file('动态.eyc','执行子程序 ('+arg+')')])('累计')).toThrow('动态')
  expect(()=>plan([lib])).toThrow('工程清单')
})
test('后一个文件冲突时不改前一个，发布中途异常时还原整个工作区',()=>{
  const changes=plan()('累计')
  const original=[{...main.tab,savedValue:'上次保存'},lib.tab]
  const incompatible=[original[0],{...lib.tab,value:'另一次编辑'}]
  expect(()=>stageRename(incompatible,changes,'apply')).toThrow('已变化')
  expect(incompatible[0].value).toBe(main.tab.value)
  let current=original, calls=0
  expect(()=>publishBatch(original,changes,'apply',tabs=>{
    current=tabs
    if (++calls===1) throw Error('模拟通知失败')
  })).toThrow('模拟通知失败')
  expect(calls).toBe(2)
  expect(current).toBe(original)
  const after=stageRename(original,changes,'apply')
  expect(()=>stageRename(after.slice(0,1),changes,'undo')).toThrow('已关闭')
  expect(stageRename(after,changes,'undo')).toEqual(original)
})
test('同名控件按所属窗口解析，非事件不改，目标事件冲突时拒绝',()=>{
  const units=[{name:'按钮',events:[{name:'被单击'}]}] as LibWindowUnit[]
  function form(name:string) {
    const f=file(name+'.efw','')
    f.tab.formData={name,controls:[{id:'a',name:'按钮1',type:'按钮'}]} as typeof f.tab.formData
    return f
  }
  const source=file('甲.eyc','.子程序 _按钮1_被单击\n按钮1.标题 = “按钮1”\n.子程序 _按钮1_辅助')
  const list=[form('甲'),form('乙'),source,file('乙.eyc','按钮1.标题 = “你好”'),file('引用.eyc','甲.按钮1.标题 = 乙.按钮1.标题')]
  const rename=(items:RenameFile[])=>prepareRename(items,{name:'按钮1',path:'甲.efw',controlId:'a'},units,new Set()).plan('登录按钮')
  const changes=rename(list)
  expect(changes.map(c=>c.file)).toEqual(['甲.efw','甲.eyc','引用.eyc'])
  expect(changes[1].after.value).toBe('.子程序 _登录按钮_被单击\n登录按钮.标题 = “按钮1”\n.子程序 _按钮1_辅助')
  expect(changes[2].after.value).toBe('甲.登录按钮.标题 = 乙.按钮1.标题')
  expect(()=>rename([...list,file('冲突.eyc','.子程序 _登录按钮_被单击')])).toThrow('冲突')
  expect(()=>rename([...list,file('歧义.eyc','按钮1.标题 = 1')])).toThrow('歧义')
})
