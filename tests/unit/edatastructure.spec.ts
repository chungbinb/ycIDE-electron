import { expect, it } from 'vitest'
import { canBuild, nativeLibrary } from './helpers/nativeLibrary'
import { compileMethods } from './helpers/compileMethods'

const lib = nativeLibrary('edatastructure', '节点与容器')
compileMethods(lib, 'edatastructure')
it.skipIf(!canBuild)('节点与容器通过 IDE 编译运行', async () => {
  expect(await lib.run()).toEqual(["2  3  “纸张”","1  0"])
}, 150000)

it.skipIf(!canBuild)('二叉树删除双子节点、字节集键覆盖、属性类型和栈顺序', async () => {
  const result = await lib.run(lib.source.split('.局部变量')[0] + `
.局部变量 二叉, 二叉树
.局部变量 结点, 节点
.局部变量 字典, 表
.局部变量 历史, 栈
.局部变量 数值, 整数型
.局部变量 键, 整数型
.局部变量 属性, 文本型, , "0"
.局部变量 输入块, 字节集
.局部变量 输出块, 字节集
结点.加入属性 (“数”, 21)
字典.加入键值对 ({ 0, 4 }, 结点)
历史.压入 (结点)
结点.修改属性 (“数”, 42)
字典.加入键值对 ({ 0, 4 }, 结点)
历史.弹出 (结点)
结点.取数值 (“数”, 数值)
调试输出 (数值)
字典.取键值 ({ 0, 4 }, 结点)
结点.取数值 (“数”, 数值)
结点.取全部属性名 (属性)
调试输出 (数值, 字典.取键值数 (), 属性 [1])
二叉.插入节点 (结点, 9)
二叉.插入节点 (结点, 4)
二叉.插入节点 (结点, 12)
二叉.插入节点 (结点, 7)
二叉.插入节点 (结点, 6)
二叉.删除节点 (9)
二叉.取当前节点键值 (键)
调试输出 (键, 二叉.取大小 (), 二叉.取二叉树深度 ())
调试输出 (二叉.搜索节点 (6))
输入块 ＝ {65,0,255}
结点.加入属性 (“块”, 输入块)
结点.取字节集值 (“块”, 输出块)
调试输出 (取字节集长度 (输出块), 输出块 [3])
`)
  expect(result).toEqual(['21','42  1  “数”','7  4  3','1','3  255'])
},150000)

it.skipIf(!canBuild)('校验多叉树深度、二叉搜索树深度和清空状态', () => {
  lib.probe([])
}, 150000)
