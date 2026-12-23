import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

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
.DLL命令 测试通知, 整数型, user32.dll, SendMessageW
.参数 目标, 整数型
.参数 消息, 整数型
.参数 附加一, 整数型
.参数 附加二, 整数型
`
// Send WM_MOUSEMOVE / WM_MOUSELEAVE only to these two hidden, locally
// created controls. No cursor movement, polling, capture or system hooks.
const source=`.版本 2
.程序集 主程序集
.程序集变量 甲, 整数型
.子程序 _启动子程序
.局部变量 父, 整数型
.局部变量 乙, 整数型
初始控件 ()
父 = 创建本地控件 (0, “STATIC”, “”, 0, 0, 0, 320, 240, 0, 0, 0, 0)
甲 = 创建本地控件 (0, “STATIC”, “”, 1073741824, 0, 0, 120, 24, 父, 101, 0, 0)
乙 = 创建本地控件 (0, “STATIC”, “”, 1073741824, 0, 26, 120, 24, 父, 102, 0, 0)
鼠标_添加鼠标移入移出事件 (0, &移入甲, &移出甲)
标准输出 (, 鼠标_删除鼠标移入移出事件 (0), “|”)
鼠标_添加鼠标移入移出事件 (甲, &移入甲, &移出甲)
鼠标_添加鼠标移入移出事件 (乙, &移入乙, &移出乙)
测试通知 (甲, 675, 0, 0)
测试通知 (甲, 512, 0, 0)
测试通知 (甲, 512, 0, 0)
测试通知 (乙, 512, 0, 0)
测试通知 (甲, 675, 0, 0)
测试通知 (甲, 675, 0, 0)
测试通知 (乙, 675, 0, 0)
标准输出 (, “|”, 鼠标_删除鼠标移入移出事件 (甲), “|”, 鼠标_删除鼠标移入移出事件 (甲), “|”)
测试通知 (甲, 512, 0, 0)
测试通知 (乙, 512, 0, 0)
鼠标_删除所有鼠标移入移出事件 ()
测试通知 (乙, 675, 0, 0)
标准输出 (, “|”, 鼠标_删除鼠标移入移出事件 (乙), “|”)
鼠标_添加鼠标移入移出事件 (甲, &移入甲, &移出甲)
鼠标_添加鼠标移入移出事件 (甲, &自行解除, &移出甲)
测试通知 (甲, 512, 0, 0)
测试通知 (甲, 675, 0, 0)
测试通知 (甲, 512, 0, 0)
鼠标_添加鼠标移入移出事件 (乙, &移入乙, &移出乙)
释放本地控件 (父)
标准输出 (, “|”, 鼠标_删除鼠标移入移出事件 (乙))
.子程序 移入甲
标准输出 (, “A”)
.子程序 移出甲
标准输出 (, “a”)
.子程序 移入乙
标准输出 (, “B”)
.子程序 移出乙
标准输出 (, “b”)
.子程序 自行解除
标准输出 (, “X”, 鼠标_删除鼠标移入移出事件 (甲))`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original))('精易 EC 组件移入移出配对、重新绑定和解绑 '+arch,()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-mouse-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',filename))
      writeFileSync(join(projectDir,'接口.ell'),dll)
      writeFileSync(join(projectDir,'主.eyc'),source)
      writeFileSync(join(projectDir,'主.epp'),[
        'OutputType=Console','File=EYC|主.eyc|1','File=ELL|接口.ell|1','Module=modules/'+filename,
      ].join('\n'))
      const build=()=>buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'compile'})
      const result=build()
      expect(result.error).toBeUndefined()
      const image=readFileSync(result.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(result.outputFile!,[],{cwd:projectDir,encoding:'utf8',windowsHide:true,timeout:8000})
      expect(run.status,run.stderr).toBe(0)
      expect(run.stdout).toBe('0|ABab|1|0|B|0|X1|0')
      writeFileSync(join(projectDir,'主.eyc'),source.replace('.子程序 移出甲\n','.子程序 移出甲\n.参数 参数, 整数型\n'))
      expect(build().error).toContain('工程内回调签名不匹配')
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  },45000)
}
