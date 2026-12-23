import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const filename='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',filename)

// WM_CTLCOLOREDIT is tested with a private memory DC. The test never
// captures the screen or calls a window outside the generated application.
const dll=`.版本 2
.DLL命令 测试画布, 整数型, gdi32.dll, CreateCompatibleDC
.参数 来源, 整数型
.DLL命令 测试编辑色, 整数型, user32.dll, SendMessageW
.参数 窗口, 整数型
.参数 消息, 整数型
.参数 画布, 整数型
.参数 编辑, 整数型
.DLL命令 测试前景色, 整数型, gdi32.dll, GetTextColor
.参数 画布, 整数型
.DLL命令 测试透明模式, 整数型, gdi32.dll, GetBkMode
.参数 画布, 整数型
.DLL命令 销毁画布, 逻辑型, gdi32.dll, DeleteDC
.参数 画布, 整数型
`
const source=`.版本 2
.程序集 窗口程序集_启动窗口
.子程序 __启动窗口_创建完毕
.局部变量 透明, 类_编辑框透明
.局部变量 父, 整数型
.局部变量 子, 整数型
父 = _启动窗口.取窗口句柄 ()
子 = 编辑框1.取窗口句柄 ()
检查画布 (父, 子)
透明.初始化 (父, 编辑框1, 65535)
编辑框1.内容 = “编辑正常”
标准输出 (, “|”, 父 != 0, “|”, 子 != 0, “|”, 编辑框1.内容)
检查画布 (父, 子)
透明.初始化 (父, 编辑框1, 255)
检查画布 (父, 子)
透明.销毁 ()
检查画布 (父, 子)
编辑框1.内容 = “还原”
标准输出 (, “|”, 编辑框1.内容)
销毁 ()
.子程序 检查画布
.参数 父, 整数型
.参数 子, 整数型
.局部变量 画布, 整数型
画布 = 测试画布 (0)
测试编辑色 (父, 307, 画布, 子)
标准输出 (, “|”, 测试前景色 (画布), “|”, 测试透明模式 (画布))
销毁画布 (画布)`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original))('精易 EC 编辑框透明仅使用本窗口画布并支持重绑、还原 '+arch,()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-edit-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',filename))
      writeFileSync(join(projectDir,'接口.ell'),dll)
      writeFileSync(join(projectDir,'_启动窗口.eyc'),source)
      writeFileSync(join(projectDir,'_启动窗口.efw'),JSON.stringify({
        name:'_启动窗口',title:'外观控件测试',width:220,height:90,sourceFile:'_启动窗口.eyc',
        controls:[{type:'编辑框',name:'编辑框1',id:'ctrl0',left:8,top:8,width:160,height:23,visible:true,enabled:true,text:'测试',properties:{标记:'编辑'}}],
      }))
      writeFileSync(join(projectDir,'窗口.epp'),[
        'Version=1','ProjectName=控件','OutputType=WindowsApp','Platform=windows',
        'UiProvider=ycide.krnln.win32','Compiler=ycide.native','File=EFW|_启动窗口.efw|1',
        'File=EYC|_启动窗口.eyc|0','File=ELL|接口.ell|1','Module=modules/'+filename,
      ].join('\n'))
      const result=buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'run'})
      expect(result.error).toBeUndefined()
      const image=readFileSync(result.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(result.outputFile!,[],{cwd:projectDir,encoding:'utf8',windowsHide:true,timeout:8000})
      expect(run.status,run.stderr).toBe(0)
      const [,originalColor,originalMode]=run.stdout.split('|')
      expect(run.stdout).toBe('|'+originalColor+'|'+originalMode+'|真|真|编辑正常|65535|1|255|1|'+originalColor+'|'+originalMode+'|还原')
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  },45000)
}
