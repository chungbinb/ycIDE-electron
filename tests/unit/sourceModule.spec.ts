import { expect, it } from 'vitest'
import { indexSourceFiles } from '../../src/main/sourceModule'

it('源码模块解析私有依赖、递归、常量和类型，跳过未使用命令',()=>{
  const index=indexSourceFiles({
    '函数.eyc':'.版本 2\n.程序集 计算\n.子程序 入口, 整数型, 公开\n.局部变量 项, 数值对\n返回 (辅助 (#初值))\n.子程序 辅助, 整数型\n.参数 数, 整数型\n返回 (辅助 (数))\n.子程序 无关\n不存在 ()',
    '类型.edt':'.版本 2\n.数据类型 数值对\n.成员 数值, 整数型\n.数据类型 无关类型\n.成员 项, 未定义',
    '常量.ecs':'.版本 2\n.常量 初值, 3\n.常量 其他, 5',
  },new Set(),'_M_')
  const sources=new Map<string,string>()
  index.select('入口')
  index.emit(sources,new Map())
  const result=[...sources.values()].join('\n')
  expect(result).toContain('返回 (_M_辅助 (#初值))')
  expect(result).toContain('返回 (_M_辅助 (数))')
  expect(result).toContain('.数据类型 数值对')
  expect(result).toContain('.常量 初值')
  expect(result).not.toMatch(/未定义|不存在|其他/)
})

it('类只引入选中方法、生命周期和私有调用，下一次选择独立',()=>{
  const index=indexSourceFiles({
    '类.eyc':`.版本 2
.程序集 示例类
.子程序 _初始化
.子程序 _销毁
.子程序 取值, 整数型, 公开
返回 (内部 ())
.子程序 内部, 整数型
返回 (1)
.子程序 其他, , 公开
未知命令 ()`
  },new Set(['示例类']),'_M_')
  const collect=(method:string)=>{
    index.select('示例类')
    index.useMethod(method)
    const s=new Map<string,string>()
    index.emit(s,new Map())
    return s.get('_M_类.eyc')!
  }
  const result=collect('取值')
  expect(result).toContain('.子程序 内部')
  expect(result).toContain('.子程序 _销毁')
  expect(result).not.toContain('未知命令')
  expect(collect('其他')).not.toContain('.子程序 取值')
})

it('源码模块只打包实际引用的资源，注释与文本不产生依赖',()=>{
  const index=indexSourceFiles({
    '源.eyc':".版本 2\n.程序集 资源测试\n.子程序 甲\n输出调试文本 (“乙 ()”, #图)  ' 乙 ()\n.子程序 乙\n不存在 ()",
    '资源_图.bin':'00ff','资源_空.bin':'ff',
  },new Set(),'_M_')
  index.select('甲')
  const sources=new Map<string,string>(),resources=new Map<string,Buffer>()
  index.emit(sources,resources)
  expect(sources.get('_M_源.eyc')).not.toContain('不存在')
  expect([...resources]).toEqual([['图',Buffer.from([0,255])]])
})

it('其他模块有自己的兼容方法时仍保留同名的原始函数',()=>{
  const index=indexSourceFiles({
    '独立.eyc':'.版本 2\n.程序集 独立\n.子程序 鼠标_取指针移动速度, 整数型, 公开\n返回 (79)',
  },new Set(),'_M_',new Map([['辅助','.子程序 辅助']]))
  index.select('鼠标_取指针移动速度')
  const files=new Map<string,string>()
  index.emit(files,new Map())
  expect(files.get('_M_独立.eyc')).toContain('返回 (79)')
})

it('成品模块只把实际跨程序集调用的私有函数标为工程内',()=>{
  const index=indexSourceFiles({
    '主.eyc':'.版本 2\n.程序集 主\n.子程序 入口, , 公开\n助手 ()',
    '辅助.eyc':'.版本 2\n.程序集 辅助\n.子程序 助手, , , 说明\n内部 ()\n.子程序 内部',
  },new Set(),'_M_')
  index.select('入口')
  const files=new Map<string,string>()
  index.emit(files,new Map())
  expect(files.get('_M_辅助.eyc')).toContain('.子程序 _M_助手, , 工程内, 说明')
  expect(files.get('_M_辅助.eyc')).not.toContain('_M_内部,, 工程内')
})
