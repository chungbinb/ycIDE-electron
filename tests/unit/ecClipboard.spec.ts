import { expect, it } from 'vitest'
import { preparePrivateStation } from './privateStation'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const source=String.raw`.版本 2
.程序集 主程序集
.程序集变量 已通知, 逻辑型
.子程序 _启动子程序
.局部变量 窗, 整数型
.局部变量 文件, 文本型, , "0"
.局部变量 返回文件, 文本型, , "0"
.局部变量 剪切, 逻辑型
.局部变量 全部, 剪辑版数据, , "0"
.局部变量 数据, 剪辑版数据
.如果真 (独立站 () = 0)
    标准输出 (, “隔离失败”)
    返回 ()
.如果真结束
窗 = 创建测试窗口 (0, “STATIC”, “”, 0, 0, 0, 100, 100, 0, 0, 0, 0)
剪贴板_监听 (窗, &变化)
加入成员 (文件, “D:\临时输出\例子.txt”)
加入成员 (文件, “D:\临时输出\ABC.txt”)
标准输出 (, 剪辑板_置文件 (文件, 真), “|”, 剪辑板_取文件 (返回文件, 剪切), “|”, 剪切, “|”, 返回文件[1] = 文件[1], “|”)
标准输出 (, 剪辑板_取所有内容 (全部), “|”, 取数组成员数 (全部) >= 2, “|”, 剪辑板_置内容 (全部), “|”, 剪辑板_取文件 (返回文件, 剪切), “|”)
清除数组 (全部)
数据.剪辑版数据格式 = 8
数据.字节集数据 = {40,0,0,0,1,0,0,0,1,0,0,0,1,0,24,0,0,0,0,0,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,255,0,0,0}
数据.字节集长度 = 44
加入成员 (全部, 数据)
标准输出 (, 剪辑板_置内容 (全部), “|”, 取字节集长度 (剪辑板_取图片 (0)), “|”, 取字节集长度 (剪辑板_取位图数据B (0)))
处理事件 ()
剪贴板_停止监听 (窗)
关闭测试窗口 (窗)
标准输出 (, “|”, 已通知)
.子程序 变化, 整数型
.参数 窗, 整数型
.参数 消息, 整数型
.参数 甲, 整数型
.参数 乙, 整数型
.如果真 (消息 = 776)
    已通知 = 真
.如果真结束
返回 (1)`
const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const zig=resolve('compiler','zig','zig.exe')
const test=it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))
for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 隔离窗口站的剪贴板文件、格式与位图',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-clip-'))
    try{
      const cwd={cwd:projectDir,windowsHide:true}
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|test.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'test.ell'),'.版本 2\n.DLL命令 独立站, 整数型, guard.dll, '+(arch==='x86'?'TestStation@0':'TestStation')+`\n.DLL命令 创建测试窗口, 整数型, user32.dll, CreateWindowExA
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
.参数 目标, 整数型\n`)
      writeFileSync(join(projectDir,'主.eyc'),source)
      preparePrivateStation(projectDir,arch)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(join(projectDir,'run.exe'),[result.outputFile!],{...cwd,timeout:18000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout).toBe('真|2|真|真|真|真|真|2|真|58|58|真')
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },60000)
}
