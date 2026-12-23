import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { adaptListView, listViewUnavailable } from '../../src/main/ecListView'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')

it('列表视图未支持的方法保留明确诊断，不影响其他类同名方法',()=>{
  const part='.子程序 初始化, 逻辑型, 公开\n返回 (假)'
  expect(adaptListView('其他类','初始化',part)).toBe(part)
  expect(listViewUnavailable('其他类','置背景图片')).toBeUndefined()
  expect(listViewUnavailable('外部超级列表框','置背景图片')).toContain('背景图片')
  expect(listViewUnavailable('外部超级列表框','取表项位置')).toBeUndefined()
})

it.skipIf(process.platform!=='win32'||!existsSync(file))('仅通过精易成品 EC 操作同进程同线程列表视图，拒绝错误类型及外部模式',()=>{
  const projectDir=mkdtempSync(join(tmpdir(),'ec-listview-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|接口.ell|1\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
    writeFileSync(join(projectDir,'接口.ell'),`.版本 2
.DLL命令 载入控件, , comctl32.dll, InitCommonControls
.DLL命令 创建测试窗口, 整数型, user32.dll, CreateWindowExA
.参数 扩展, 整数型
.参数 类名, 文本型
.参数 标题, 文本型
.参数 样式, 整数型
.参数 左, 整数型
.参数 顶, 整数型
.参数 宽, 整数型
.参数 高, 整数型
.参数 父, 整数型
.参数 菜单, 整数型
.参数 实例, 整数型
.参数 参数, 整数型
.DLL命令 关闭测试窗口, 逻辑型, user32.dll, DestroyWindow
.参数 目标, 整数型
`)
    writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 列表, 外部超级列表框
.局部变量 父, 整数型
.局部变量 子, 整数型
.局部变量 点, POINT
.局部变量 坐标, 精易_坐标
.局部变量 宽, 整数型
.局部变量 高, 整数型
载入控件 ()
父 = 创建测试窗口 (0, “STATIC”, “”, 0, 0, 0, 320, 240, 0, 0, 0, 0)
子 = 创建测试窗口 (0, “SysListView32”, “”, 1342177281, 0, 0, 320, 240, 父, 0, 0, 0)
列表._置外部操作 ()
标准输出 (, 列表.初始化 (子, , ), “|”)
列表._销毁外部操作 ()
标准输出 (, 列表.初始化 (父, , ), “|”, 列表.初始化 (子, 真, ), “|”, 列表.初始化 (子, , ), “|”)
标准输出 (, 列表.插入列 (, “列甲”, 80, , , ), “|”, 列表.插入列 (, “列乙”, 100, 1, , ), “|”, 列表.取列数 (), “|”)
标准输出 (, 列表.插入表项 (, “甲”, , , , 42), “|”, 列表.插入表项 (, “乙”, , , , 84), “|”, 列表.取表项数 (), “|”)
列表.置标题 (0, 1, “测试”)
列表.置列标题 (1, “标题”)
列表.选择表项 (1)
标准输出 (, 列表.取列标题 (1), “|”, 列表.取标题 (0, 1, ), “|”, 列表.取表项数值 (0), “|”, 列表.取现行选中项 (), “|”)
标准输出 (, 列表.查找表项 (“乙”, , , ), “|”, 列表.查找表项数值 (, 84, ), “|”, 列表.取表项位置 (0, 点), “|”)
坐标 = 外部超级列表框_取鼠标处列坐标 (子, 0)
外部超级列表框_取鼠标处行列号 (父, 宽, 高)
标准输出 (, 点.X = 坐标.横 且 点.Y = 坐标.纵, “|”, 宽, “|”, 高, “|”, 窗口_毛玻璃特效 (0), “|”)
列表.置列宽 (1, 135)
列表.置表项数值 (0, 411)
列表.置缩进数目 (0, 2)
列表.取表项间距 (宽, 高, 假)
标准输出 (, 列表.取列宽 (1), “|”, 列表.取列对齐方式 (1), “|”, 列表.取表项数值 (0), “|”, 列表.取缩进数目 (0), “|”)
列表.置状态图片 (0, 1)
列表.置图片 (0, , 5)
列表.置列图片 (1, 4)
列表.置背景颜色 (255)
列表.置文本颜色 (384)
列表.置文本背景颜色 (789)
标准输出 (, 列表.取当前状态图片 (0), “|”, 列表.取图片 (0, ), “|”, 列表.取列图片 (1), “|”, 列表.取背景颜色 (), “|”, 列表.取文本颜色 (), “|”, 列表.取文本背景颜色 (), “|”)
列表.取消表项选择 (1)
标准输出 (, 列表.是否被选择 (1), “|”, 列表.单一选择 (真), “|”)
列表.置现行选中项 (0)
标准输出 (, 列表.取现行选中项 (), “|”, 列表.取已选择表项数 (), “|”)
列表.删除表项 (1)
列表.删除列 (1)
标准输出 (, 列表.取表项数 (), “|”, 列表.取列数 (), “|”)
列表.全部删除 ()
标准输出 (, 列表.取表项数 ())
关闭测试窗口 (父)`)
    for(const arch of ['x86','x64'] as const){
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:10000,windowsHide:true})
      expect(run.status).toBe(0)
      expect(run.stdout).toBe('假|假|假|真|0|1|2|0|1|2|标题|测试|42|1|1|1|1|真|-1|-1|假|135|1|411|2|1|5|4|255|384|789|假|真|0|1|1|1|0')
    }
    writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n.局部变量 列表, 外部超级列表框\n列表.置背景图片 (“”, 假)')
    const unsupported=buildNativeProject({projectDir,arch:'x64',mode:'compile',modulesEnabled:true})
    expect(unsupported.error).toContain('本地列表视图暂不支持背景图片传递')
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
},60000)
