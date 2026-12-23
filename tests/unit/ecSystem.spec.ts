import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const name='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',name)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
const dll=`.版本 2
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
.参数 目标, 整数型`

function run(arch:'x86'|'x64',source:string){
  const projectDir=mkdtempSync(join(tmpdir(),'ec-system-'))
  try{
    mkdirSync(join(projectDir,'modules'))
    copyFileSync(original,join(projectDir,'modules',name))
    writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|接口.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+name+'\n')
    writeFileSync(join(projectDir,'接口.ell'),dll)
    writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n.子程序 _启动子程序\n'+source)
    const result=buildNativeProject({projectDir,modulesEnabled:true,mode:'compile',arch})
    expect(result.error).toBeUndefined()
    const pe=readFileSync(result.outputFile!)
    expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
    const execution=spawnSync(result.outputFile!,['alpha','中文 参数'],{cwd:projectDir,windowsHide:true,timeout:12000,encoding:'utf8'})
    expect(execution.status,execution.stderr+execution.stdout).toBe(0)
    return execution.stdout
  }finally{
    rmSync(projectDir,{recursive:true,force:true})
  }
}

for(const arch of ['x86','x64'] as const){
  test('独立 EC 文件、长整数和可选 GUID 输出 '+arch,()=>{
    const out=run(arch,`.局部变量 目录名, 文本型
.局部变量 路径, 文本型
.局部变量 参数表, 文本型, , "0"
.局部变量 标识, GUID
.局部变量 文件号, 整数型
.局部变量 数据, 字节集
目录名 = 目录_取当前目录 () + “\\子目录\\测试”
路径 = 目录名 + “\\数据.bin”
标准输出 (, 目录_创建 (目录名), “|”, 文件_创建 (路径, 1234), “|”, 文件_取大小 (路径), “|”, 文件_取尺寸 (路径, 假), “|”)
文件号 = 打开文件 (路径, , )
标准输出 (, 内部_取文件长度 (文件号), “|”, 内部_读入字节集 (文件号, 数据, 7), “|”, 取字节集长度 (数据), “|”)
关闭文件 (文件号)
标准输出 (, 程序_取命令行 (参数表), “|”, 取数组成员数 (参数表), “|”, 程序_COM生成GUID (), “|”, 程序_COM生成GUID (标识), “|”, 标识.Data1, “|”, 标识.Data4[1])`)
    const values=out.split('|')
    expect(values.slice(0,9)).toEqual(['真','1','1234','1234','1234','7','7','2','2'])
    expect(values[9]).toMatch(/^\{[\dA-F-]{36}\}$/)
    expect(values[10]).toMatch(/^\{[\dA-F-]{36}\}$/)
    expect(Number(values[11])>>>0).toBe(parseInt(values[10].slice(1,9),16))
    expect(Number(values[12])).toBe(parseInt(values[10].slice(20,22),16))
  },30000)

  test('独立 EC 字体名称保留完整 UTF-16 和结束符 '+arch,()=>{
    const out=run(arch,`.局部变量 名称, 字节集, , "0"
字体_枚举W (名称)
标准输出 (, 取数组成员数 (名称) > 0, “|”, 取字节集右边 (名称[1], 2) = {0,0}, “|”, 取字节集右边 (名称[2], 2) = {0,0}, “|”, 鼠标_取指针移动速度 () > 0)`)
    expect(out).toBe('真|真|真|真')
  },30000)

  test('独立 EC 自有编辑框、列表和选择夹的文本与附加值 '+arch,()=>{
    const out=run(arch,`.局部变量 夹, 类_外部选择夹
.局部变量 状态, 类_外部状态条
.局部变量 父, 整数型
.局部变量 子, 整数型
载入控件 ()
父 = 创建测试窗口 (0, “STATIC”, “”, 0, 0, 0, 320, 240, 0, 0, 0, 0)
子 = 创建测试窗口 (0, “SysTabControl32”, “”, 1073741824, 0, 0, 200, 100, 父, 0, 0, 0)
标准输出 (, 夹.初始化选择夹 (子), “|”, 夹.插入子夹 (, “测试”, 57, ), “|”, 夹.取子夹标题 (0), “|”, 夹.取子夹数值 (0), “|”)
夹.置子夹标题 (0, “新标题”)
夹.置子夹数值 (0, 81)
标准输出 (, 夹.取子夹标题 (-1), “|”, 夹.取子夹数值 (0), “|”)
子 = 创建测试窗口 (0, “LISTBOX”, “”, 1073741824, 0, 0, 200, 100, 父, 0, 0, 0)
外部列表框_插入项目 (子, 0, “列表内容”)
标准输出 (, 外部列表框_取项目文本 (子, 0), “|”)
子 = 创建测试窗口 (0, “EDIT”, “”, 1073741828, 0, 0, 200, 100, 父, 0, 0, 0)
外部编辑框_置内容 (子, “第一”)
外部编辑框_加入文本 (子, “行”)
标准输出 (, 外部编辑框_取指定行文本 (子, 0))
子 = 创建测试窗口 (0, “msctls_statusbar32”, “”, 1073741824, 0, 0, 200, 20, 父, 0, 0, 0)
标准输出 (, “|”, 状态.初始化 (子, 真), “|”, 状态.初始化 (子, 假))
状态.置文本 (0, “中文状态”)
标准输出 (, “|”, 状态.取文本 (0))
状态.销毁 ()
关闭测试窗口 (父)`)
    expect(out).toBe('真|0|测试|57|新标题|81|列表内容|第一行|假|真|中文状态')
  },30000)
}
