import { expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)
const test=it.skipIf(process.platform!=='win32'||!existsSync(original))
const exec=promisify(execFile)
const dll=`.版本 2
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
const receiver=`.程序集变量 完成, 逻辑型
.子程序 _启动子程序
.局部变量 窗, 整数型
.局部变量 次, 整数型
窗 = 创建测试窗口 (0, “STATIC”, “”, 0, 0, 0, 100, 100, 0, 0, 0, 0)
进程通信_接收端_初始化 (窗)
标准输出 (, 进程通信_接收端_开始监听 (“通信甲”, &收到), “|”, 进程通信_接收端_开始监听 (“通信甲”, ), “|”)
写到文件 (“ready.txt”, 到字节集 (到文本 (窗)))
.计次循环首 (800, 次)
    处理事件 ()
    .如果真 (完成)
        跳出循环 ()
    .如果真结束
    延时 (10)
.计次循环尾 ()
标准输出 (, 完成, “|”, 进程通信_接收端_取出数据 (“通信甲”) = {0,65,255}, “|”)
进程通信_接收端_清除数据 (“通信甲”)
标准输出 (, 取字节集长度 (进程通信_接收端_取出数据 (“通信甲”)))
进程通信_接收端_关闭监听 (“通信甲”)
进程通信_接收端_停止监听 ()
关闭测试窗口 (窗)
.子程序 收到
完成 = 真`
const sender=`.子程序 _启动子程序
.局部变量 窗, 整数型
.局部变量 参数表, 文本型, , "0"
程序_取命令行 (参数表)
窗 = 到整数 (参数表[1])
标准输出 (, 进程通信_发送端_发送数据 (窗, “通信乙”, {7}), “|”, 进程通信_发送端_发送数据 (窗, “通信甲”, {0,65,255}))`

function build(root:string,arch:'x86'|'x64',body:string){
  const projectDir=join(root,arch)
  mkdirSync(join(projectDir,'modules'),{recursive:true})
  copyFileSync(original,join(projectDir,'modules',file))
  writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|接口.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
  writeFileSync(join(projectDir,'接口.ell'),dll)
  writeFileSync(join(projectDir,'主.eyc'),'.版本 2\n.程序集 主程序集\n'+body)
  const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
  expect(result.error).toBeUndefined()
  const pe=readFileSync(result.outputFile!)
  expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
  return result.outputFile!
}

for(const arch of ['x86','x64'] as const){
  test(arch+' .ec 接收另一个架构的字节集，拒绝错误通道并触发回调',async()=>{
    const root=mkdtempSync(join(tmpdir(),'ec-ipc-'))
    try{
      const rx=build(root,arch,receiver)
      const tx=build(root,arch==='x86'?'x64':'x86',sender)
      const opts={cwd:join(root,arch),encoding:'utf8' as const,windowsHide:true,timeout:16000}
      const ready=join(opts.cwd,'ready.txt')
      const result=exec(rx,[],opts)
      try{
        let handle=''
        for(let i=0;i<200&&!handle;i++){
          await delay(20)
          if(existsSync(ready)) handle=readFileSync(ready,'utf8').trim()
        }
        expect(handle).toMatch(/^-?[1-9]\d*$/)
        expect((await exec(tx,[handle],opts)).stdout).toBe('假|真')
        expect((await result).stdout).toBe('真|假|真|真|0')
      }finally{
        await result
      }
    }finally{
      rmSync(root,{recursive:true,force:true,maxRetries:3})
    }
  },60000)
}
