import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const filename='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',filename)
const zig=resolve('compiler/zig/zig.exe')
const dll=`.版本 2
.DLL命令 设置独立标识, 整数型, shell32.dll, SetCurrentProcessExplicitAppUserModelID
.参数 应用标识, 字节集
`
// Set the random process identity before doing anything with the shell.
// The program does not open any links, including the two valid tasks.
const source=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 测试项, 精易_任务列表项目, , "2"
.局部变量 无项目, 精易_任务列表项目, , "0"
.局部变量 本程序, 字节集
.如果真 (设置独立标识 (编码_Ansi到Unicode (“__UNIQUE_ID__”, 真)) != 0)
    返回 ()
.如果真结束
标准输出 (, 程序_自定义列表项目W (无项目))
本程序 = 编码_Ansi到Unicode (取运行目录 () + “\主.exe”, 真)
测试项[1].目标 = 本程序
测试项[1].命令行 = 编码_Ansi到Unicode (“--first”, 真)
测试项[1].标题 = 编码_Ansi到Unicode (“测试一”, 真)
测试项[2].目标 = 编码_Ansi到Unicode (“\\invalid.local\example\other.exe”, 真)
标准输出 (, 程序_自定义列表项目W (测试项))
测试项[2].目标 = 编码_Ansi到Unicode (取运行目录 () + “\other.exe”, 真)
标准输出 (, 程序_自定义列表项目W (测试项))
测试项[2].目标 = 本程序
测试项[2].起始位置 = 编码_Ansi到Unicode (取运行目录 (), 真)
测试项[2].图标路径 = 本程序
测试项[2].命令行 = 编码_Ansi到Unicode (“--second”, 真)
测试项[2].标题 = 编码_Ansi到Unicode (“测试二”, 真)
标准输出 (, “|”, 程序_自定义列表项目W (测试项))`

it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(zig))('精易 EC 跳转列表仅提交当前程序的本地任务，并清理临时测试标识',()=>{
  const root=mkdtempSync(join(tmpdir(),'ec-jump-'))
  const helper=join(root,'cleanup.exe')
  try{
    const compiled=spawnSync(zig,['c++','-std=c++17',resolve('tests/fixtures/ecJumpCleanup.cpp'),'-o',helper,'-lshell32','-lole32','-O1'],{
      cwd:root,windowsHide:true,encoding:'utf8',timeout:90000,
    })
    expect(compiled.status,compiled.stderr).toBe(0)
    for(const arch of ['x86','x64'] as const){
      const projectDir=join(root,arch)
      const identity='ycIDE.EC.Jump.'+randomUUID().replaceAll('-','')
      const check=(mode:'prepare'|'cleanup')=>{
        const operation=spawnSync(helper,[mode,identity],{cwd:root,encoding:'utf8',windowsHide:true,timeout:10000})
        expect(operation.status,identity+' '+mode+' '+operation.stderr).toBe(0)
      }
      mkdirSync(join(projectDir,'modules'),{recursive:true})
      copyFileSync(original,join(projectDir,'modules',filename))
      writeFileSync(join(projectDir,'接口.ell'),dll)
      writeFileSync(join(projectDir,'主.eyc'),source.replace('__UNIQUE_ID__',identity))
      writeFileSync(join(projectDir,'主.epp'),[
        'OutputType=Console','File=EYC|主.eyc|1','File=ELL|接口.ell|1','Module=modules/'+filename,
      ].join('\n'))
      const result=buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'compile'})
      expect(result.error).toBeUndefined()
      const image=readFileSync(result.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      check('prepare')
      try{
        const run=spawnSync(result.outputFile!,[],{cwd:projectDir,windowsHide:true,encoding:'utf8',timeout:15000})
        expect(run.status,run.stderr).toBe(0)
        expect(run.stdout).toBe('假假假|真')
      }finally{
        check('cleanup')
      }
    }
  }finally{
    rmSync(root,{recursive:true,force:true})
  }
},160000)
