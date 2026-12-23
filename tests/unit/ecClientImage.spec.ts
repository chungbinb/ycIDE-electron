import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
const declarations=`.版本 2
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
.DLL命令 测试字体, 整数型, gdi32.dll, CreateFontA
.参数 高, 整数型
.参数 宽, 整数型
.参数 方向, 整数型
.参数 倾角, 整数型
.参数 加粗, 整数型
.参数 倾斜, 整数型
.参数 下划线, 整数型
.参数 删除线, 整数型
.参数 字符集, 整数型
.参数 输出精度, 整数型
.参数 裁剪精度, 整数型
.参数 质量, 整数型
.参数 字体族, 整数型
.参数 字体名, 文本型
.DLL命令 设置测试字体, 整数型, user32.dll, SendMessageA
.参数 窗口, 整数型
.参数 消息, 整数型
.参数 字体, 整数型
.参数 重绘, 整数型
.DLL命令 释放字体, 整数型, gdi32.dll, DeleteObject
.参数 句柄, 整数型
.DLL命令 本地绘图, 整数型, user32.dll, GetDC
.参数 控件, 整数型
.DLL命令 本地精度, 整数型, gdi32.dll, GetDeviceCaps
.参数 绘图, 整数型
.参数 索引, 整数型
.DLL命令 结束绘图, 整数型, user32.dll, ReleaseDC
.参数 控件, 整数型
.参数 绘图, 整数型
`

// SS_WHITERECT and SS_LEFT, both hidden and created by the test thread.
// The default font in this module is nine points at the current logical DPI.
const program=`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 控件, 整数型
.局部变量 图, 类_位图操作
.局部变量 查, 类_识图
.局部变量 范围, 精易_矩形
.局部变量 位置, 精易_坐标
.局部变量 目标, 字节集
.局部变量 字型, 整数型
.局部变量 绘图, 整数型
控件 = 创建测试窗口 (0, “STATIC”, “ABC”, -2147483642, 12, 18, 63, 39, 0, 0, 0, 0)
标准输出 (, 图.从窗口创建 (控件, 2, 4, 7, 5, 24), “/”, 图.取宽度2 (), “/”, 图.取高度2 (), “/”, 图.取某点颜色 (2, 3), “|”)
目标 = 图.取出位图数据 ()
标准输出 (, 查.取色 (控件, 12, 12, 真), “|”)
范围 = 查.制作范围 (2, 4, 7, 5)
位置 = 查.找色 (控件, 查.取色 (控件, 12, 12, 真), 范围, 0, 真)
标准输出 (, 位置.横, “/”, 位置.纵, “|”)
位置 = 查.找图_从句柄 (控件, 目标, 范围, 真)
标准输出 (, 位置.横, “/”, 位置.纵, “|”)
标准输出 (, 图.从窗口创建 (0, , , , , ), “/”, 图.从窗口创建 (控件, 1000, , , , ), “/”, 查.取色 (0, 4, 7, ))
关闭测试窗口 (控件)
控件 = 创建测试窗口 (0, “STATIC”, “ABC”, -2147483648, 12, 18, 63, 39, 0, 0, 0, 0)
绘图 = 本地绘图 (控件)
字型 = 测试字体 (到整数 (9 * 本地精度 (绘图, 90) ÷ 72), 0, 0, 0, 400, 0, 0, 0, 134, 0, 0, 0, 0, “宋体”)
结束绘图 (控件, 绘图)
设置测试字体 (控件, 48, 字型, 1)
查.找字_初始化 (“ABC”, 0, )
位置 = 查.找字 (控件, , 0, 90, 真)
标准输出 (, “|”, 位置.横, “/”, 位置.纵)
关闭测试窗口 (控件)
释放字体 (字型)
`

for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 在自建隐藏窗口绘制位图、取色、找色、找图和找字，拒绝空窗口及越界区域',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-client-image-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|接口.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'接口.ell'),declarations)
      writeFileSync(join(projectDir,'主.eyc'),program)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(result.outputFile!,[],{cwd:projectDir,timeout:12000,windowsHide:true,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      const [dib,color,pixel,match,rejected,word]=child.stdout.split('|')
      expect(dib).toBe('真/7/5/'+color)
      expect(Number(color)).toBeGreaterThanOrEqual(0)
      expect(pixel).toBe('0/4')
      expect(match).toBe('5/6')
      expect(rejected).toBe('假/假/-1')
      expect(word).toMatch(/^\d+\/\d+$/)
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },30000)
}
