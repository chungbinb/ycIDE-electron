import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const name='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',name)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))

for(const arch of ['x86','x64'] as const){
  test('独立 EC 通过窗口参数查找控件并读写配置 '+arch,()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-form-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',name))
      const types=['编辑框','选择框','单选框','组合框','日期框']
      const controls=types.map((type,index)=>({
        type,name:type+'1',id:'ctrl'+index,left:8,top:index*30,width:150,height:23,
        visible:true,enabled:true,text:'测试',
        properties:type==='组合框'?{列表项目:['甲','乙'],现行选中项:1}:{标记:'控件'+index}
      }))
      writeFileSync(join(projectDir,'_启动窗口.efw'),JSON.stringify({
        name:'_启动窗口',title:'EC 控件测试',width:230,height:200,sourceFile:'_启动窗口.eyc',controls
      }))
      writeFileSync(join(projectDir,'窗口.epp'),'Version=1\nProjectName=控件\nOutputType=WindowsApp\nPlatform=windows\nUiProvider=ycide.krnln.win32\nCompiler=ycide.native\nFile=EFW|_启动窗口.efw|1\nFile=EYC|_启动窗口.eyc|0\nModule=modules/'+name+'\n')
      const save=types.map(t=>'数量 = 数量 + 批量_'+t+'_保存配置 (_启动窗口, 路径, )').join('\n')
      const restore=types.map(t=>'数量 = 数量 + 批量_'+t+'_读取配置 (_启动窗口, 路径)').join('\n')
      writeFileSync(join(projectDir,'_启动窗口.eyc'),`.版本 2
.程序集 窗口程序集_启动窗口
.子程序 __启动窗口_创建完毕
.局部变量 路径, 文本型
.局部变量 数量, 整数型
.局部变量 设置, 类_配置项ex
路径 = “${join(projectDir,'设置.ini')}”
编辑框1.内容 = “初始内容”
选择框1.选中 = 真
单选框1.选中 = 真
日期框1.今天 = [2020年4月5日]
${save}
编辑框1.内容 = “改变”
选择框1.选中 = 假
单选框1.选中 = 假
日期框1.今天 = [2024年1月1日]
组合框1.清空 ()
${restore}
标准输出 (, 数量, “|”, 编辑框1.内容, “|”, 选择框1.选中, “|”, 单选框1.选中, “|”, 组合框1.取项目数 (), “|”, 取年份 (日期框1.今天))
设置.初始化 (路径, , )
编辑框1.内容 = “类方法”
标准输出 (, “|”, 设置.批量保存 (_启动窗口, “编辑框”))
编辑框1.内容 = “改变”
标准输出 (, “|”, 设置.批量读取 (_启动窗口, “编辑框”, ), “|”, 编辑框1.内容)
销毁 ()`)
      const result=buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'run'})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(result.outputFile!,[],{cwd:projectDir,windowsHide:true,timeout:8000,encoding:'utf8'})
      expect(run.status,run.stderr).toBe(0)
      expect(run.stdout).toBe('10|初始内容|真|真|2|2020|真|真|类方法')
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  },45000)
}
