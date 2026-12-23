import { expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { inspectModule } from '../../src/main/modules'
import { sourceModule } from '../../src/main/sourceModule'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file=join('易语言模块和源码','精易模块v10.3.5【模块】','精易模块[v10.3.5].ec')

it.skipIf(!existsSync(file))('EC 匿名类的同名私有方法不能遮蔽核心库的关闭命令',()=>{
  const module=inspectModule('精易.ec',readFileSync(file))
  const index=sourceModule(module.source!,'_ycModule1_',module.bodies)
  const sources=new Map<string,string>()
  index.select('E数据库_修复易数据库')
  index.emit(sources,new Map())
  const code=[...sources.values()].join('\n')
  expect(code).toContain('关闭 (“要用模块修复的数据库”)')
  expect(code).not.toContain('_ycModule1_关闭 (')
  expect(code).not.toContain('WSAStartup (')
})

const hasHost=process.platform==='win32'&&[process.env.YCIDE_KRNLN_FNE,
  ...'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(drive=>drive+':/Program Files (x86)/e/lib/krnln.fne')
].some(path=>path&&existsSync(path))

it.skipIf(!hasHost||!existsSync(file))('原版 EC 使用核心库检查并修复临时数据库副本，保留有效记录和原始文件',()=>{
  for(const arch of ['x86','x64'] as const){
    const projectDir=mkdtempSync(join(tmpdir(),'ec-edb-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(file,join(projectDir,'modules','精易模块.ec'))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/精易模块.ec\n')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 表结构, 字段信息, , "0"
.局部变量 列, 字段信息
.局部变量 内容, 字节集
列.名称 = “编号”
列.类型 = 3
加入成员 (表结构, 列)
标准输出 (, 创建 (“新库.edb”, 表结构), “|”, 打开 (“新库.edb”, “测库”, 假), “|”)
标准输出 (, 加记录 (1), “|”, 加记录 (2), “|”, 加记录 (3), “|”, 取记录数 (), “|”)
关闭 (“测库”)

内容 = 读入文件 (“新库.edb”)
写到文件 (“副本.edb”, 取字节集左边 (内容, 取字节集长度 (内容) - 3))
标准输出 (, 打开 (“副本.edb”, “测试只读”, 真), “|”, 取错误码 (), “|”)
标准输出 (, E数据库_修复易数据库 (“副本.edb”, ), “|”)
标准输出 (, 打开 (“副本.edb”, “测试只读”, 真), “|”, 取记录数 (), “|”)
到尾记录 ()
标准输出 (, 读 (1), “|”)
关闭 (“测试只读”)
写到文件 (“失败.edb”, { 1, 2, 3, 4, 5 })
标准输出 (, E数据库_修复易数据库 (“失败.edb”, ), “|”, 读入文件 (“失败.edb”) = { 1, 2, 3, 4, 5 }, “|”, 读入文件 (“新库.edb”) = 内容)
`)
      const r=buildNativeProject({projectDir,arch,mode:'compile',modulesEnabled:true})
      expect(r.error).toBeUndefined()
      const image=readFileSync(r.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(r.outputFile!,[],{cwd:projectDir,encoding:'utf8',timeout:10000,windowsHide:true})
      expect(run.status,arch+' '+run.stderr).toBe(0)
      expect(run.stdout).toBe('真|真|真|真|真|3|假|-48|真|真|2|2|假|真|真')
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  }
},60000)
