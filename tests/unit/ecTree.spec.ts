import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { treeUnavailable } from '../../src/main/ecTree'

const filename='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',filename)
const dll=`.版本 2
.DLL命令 初始控件, , comctl32.dll, InitCommonControls
.DLL命令 创建本地控件, 整数型, user32.dll, CreateWindowExA
.参数 附加样式, 整数型
.参数 类别, 文本型
.参数 标题, 文本型
.参数 样式, 整数型
.参数 x, 整数型
.参数 y, 整数型
.参数 宽度, 整数型
.参数 高度, 整数型
.参数 父窗口, 整数型
.参数 菜单, 整数型
.参数 实例, 整数型
.参数 附件, 整数型
.DLL命令 释放本地控件, 整数型, user32.dll, DestroyWindow
.参数 句柄, 整数型
`
// Both controls are invisible and owned by the test executable's UI thread.
const program=`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 树, 外部树型框
.局部变量 句柄, 整数型
.局部变量 根, 长整数型
.局部变量 子, 长整数型
.局部变量 键, 整数型
.局部变量 记录, 项目数据
.局部变量 一组, 项目数据, , "2"
.局部变量 结果组, 项目数据, , "0"
.局部变量 柄组, 长整数型, , "0"
.局部变量 选项, 变体型
初始控件 ()
句柄 = 创建本地控件 (0, “STATIC”, “”, 0, 0, 0, 40, 40, 0, 0, 0, 0)
标准输出 (, 选择 (树.初始化 (句柄, , 假), 1, 0), “|”)
释放本地控件 (句柄)
句柄 = 创建本地控件 (0, “SysTreeView32”, “”, 0, 0, 0, 140, 140, 0, 0, 0, 0)
标准输出 (, 选择 (树.初始化 (句柄, , 真), 1, 0), “|”, 选择 (树.初始化 (句柄, , 假), 1, 0), “|”)
根 = 树.加入项目W (, 编码_Ansi到Unicode (“主节点”, 假), , , 16, )
子 = 树.加入项目W (根, 编码_Ansi到Unicode (“内层”, 假), , , 20, )
标准输出 (, 树.取项目数 (), “|”, 树.取项目文本 (0), “|”, 树.取项目文本_句柄 (子), “|”, 树.取缩进层次 (1), “|”, 树.取父项目 (1), “|”, 树.取子项目数 (0), “|”, 树.取项目数值 (1), “|”)
树.置背景色 (65535)
树.置项目间隔 (24)
树.使用复选框 ()
选项 = 树.取全部选中项 ()
标准输出 (, 选项.取类型 (), “|”, 选项.取数组成员数 (), “|”)
树.选中项目 (1, 真)
选项 = 树.取全部选中项 ()
标准输出 (, 选项.取数组成员数 (), “|”, 到整数 (选项.取数值 (1)), “|”)
标准输出 (, 树.取背景色 (), “|”, 树.取项目间隔 (), “|”, 选择 (树.是否选中 (1, ), 1, 0), “|”)
树.置项目文本 (1, “改名”)
树.置项目数值 (1, 45)
键 = 树.索引取句柄 (1)
标准输出 (, 树.取项目文本 (1), “|”, 树.查找项目数值 (45), “|”, 树.句柄取索引 (键), “|”)
树.扩展 (0)
树.置现行选中项 (1)
标准输出 (, 树.取现行选中项 (), “|”, 选择 (树.删除项目 (1), 1, 0), “|”, 树.取项目数 (), “|”)
树.清空 ()
标准输出 (, 树.取项目数 (), “|”)
记录.项目文本 = “根节点”
记录.项目数值 = 97
标准输出 (, 树.加入项目 (, 记录, , , ), “|”, 树.取项目数值 (0), “|”)
一组[1].项目文本 = “甲”
一组[2].项目文本 = “乙”
标准输出 (, 树.加入项目 (0, , 一组, , ), “|”, 树.取项目数 (), “|”, 树.取项目文本 (1), “|”, 树.取项目文本 (2), “|”)
标准输出 (, 树.遍历句柄_子项目 (树.索引取句柄 (0), 结果组, 真), “|”, 结果组[1].项目文本, “|”, 树.取项目句柄数组 (柄组), “|”, 树.取项目文本_句柄 (柄组[3]))
释放本地控件 (句柄)
`

it('不链接外部树型框的旧远程方法',()=>{
  expect(treeUnavailable('外部树型框','内部_递归子项目')).toContain('当前进程')
  expect(treeUnavailable('外部树型框','查找项目_外部')).toBeUndefined()
  expect(treeUnavailable('外部树型框','双击项目')).toBeUndefined()
  expect(treeUnavailable('外部树型框','初始化')).toBeUndefined()
  expect(treeUnavailable('外部树型框','取项目数')).toBeUndefined()
})

for (const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original))('只操作当前线程创建的标准树型控件 '+arch,()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'yc-ec-tree-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',filename))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nPlatform='+arch+'\nFile=EYC|主.eyc|1\nFile=ELL|接口.ell|1\nModule=modules/'+filename+'\n')
      writeFileSync(join(projectDir,'主.eyc'),program)
      writeFileSync(join(projectDir,'接口.ell'),dll)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const run=spawnSync(result.outputFile!,[],{cwd:projectDir,windowsHide:true,encoding:'utf8',timeout:10000})
      expect(run.status,run.stderr).toBe(0)
      expect(run.stdout).toBe('0|0|1|2|主节点|内层|2|0|1|20|7|0|1|1|65535|24|1|改名|1|1|1|1|1|0|0|97|0|3|甲|乙|2|甲|3|乙')
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  },30000)
}
