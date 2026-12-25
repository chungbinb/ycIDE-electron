import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)

// Use a separate process for each transport. The reverse lookup should
// see exactly one local endpoint in each, even when Vitest owns sockets.
const helper=`
const tcp=process.argv[1]==='tcp'
const server=tcp?require('net').createServer():require('dgram').createSocket('udp4')
server[tcp?'listen':'bind'](0,'127.0.0.1',()=>process.stdout.write(String(server.address().port)))
process.stdin.resume()
process.stdin.on('end',()=>server.close())
`

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original))(arch+' .ec 本机 TCP/UDP 端口、系统信息和任务栏失败返回',async()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-desktop-'))
    const children=['tcp','udp'].map(protocol=>spawn(process.execPath,['-e',helper,protocol],{windowsHide:true}))
    try{
      const checks=await Promise.all(children.map(async child=>{
        const [data]=await once(child.stdout,'data')
        const port=Number(data)
        expect(port).toBeGreaterThan(0)
        return `标准输出 (, 进程_端口取PID (${port}) = ${child.pid}, 进程_PID取端口 (${child.pid}) = ${port}, “|”)`
      }))
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 文件, 文本型
.局部变量 信息, 文本型
${checks.join('\n')}
标准输出 (, 进程_端口取PID (-1), 进程_端口取PID (65536), 进程_PID取端口 (0), “|”)
文件 = 取运行目录 () + “\\不存在的文件.exe”
标准输出 (, 程序_锁定到任务栏 (文件), 程序_从任务栏解锁 (文件), 程序_锁定到任务栏W ({}), 程序_从任务栏解锁W ({1}), “|”)
信息 = 系统_取系统信息 ()
标准输出 (, 取文本长度 (信息) > 100, 寻找文本 (信息, “Windows”, , 假) > 0)`)
      const result=buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'compile'})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(result.outputFile!,[],{cwd:projectDir,windowsHide:true,timeout:45000,encoding:'utf8'})
      expect(child.error).toBeUndefined()
      expect(child.status,child.stderr+' '+child.stdout).toBe(0)
      expect(child.stdout).toBe('真真|真真|000|假假假假|真真')
    }finally{
      for(const child of children)child.stdin.end()
      rmSync(projectDir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
    }
  },60000)
}

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original))(arch+' .ec 只读磁盘描述和隔离域名会话 Cookie 清理',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-local-'))
    try{
      const host='ycide-'+arch+'-'+Date.now()+'.invalid'
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=EYC|主.eyc|1\nFile=ELL|会话.ell|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'会话.ell'),`.DLL命令 写入测试项, 逻辑型, wininet.dll, InternetSetCookieA
.参数 网址, 文本型
.参数 名称, 文本型
.参数 数据, 文本型
.DLL命令 取测试长度, 逻辑型, wininet.dll, InternetGetCookieA
.参数 网址, 文本型
.参数 名称, 整数型
.参数 输出, 整数型
.参数 长度, 整数型, 参考`)
      writeFileSync(join(projectDir,'主.eyc'),`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 首次, 整数型
.局部变量 再次, 整数型
首次 = 系统_取硬盘特征字 (, , )
再次 = 系统_取硬盘特征字1 ()
标准输出 (, 首次 != 0, 再次 != 0, 首次 = 系统_取硬盘特征字 (, , ), 再次 = 系统_取硬盘特征字1 (), “|”)
标准输出 (, 写入测试项 (“http://${host}/”, “sample”, “a; path=/”), 写入测试项 (“http://other-${host}/”, “sample”, “b; path=/”))
标准输出 (, 存在测试项 (“${host}”), 存在测试项 (“other-${host}”), “|”)
网页_清除Cookie (“${host}”)
标准输出 (, 存在测试项 (“${host}”), 存在测试项 (“other-${host}”))
.子程序 存在测试项, 逻辑型
.参数 站点, 文本型
.局部变量 长度, 整数型
取测试长度 (“http://” + 站点 + “/”, 0, 0, 长度)
返回 (长度 > 1)`)
      const result=buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'compile'})
      expect(result.error).toBeUndefined()
      const child=spawnSync(result.outputFile!,[],{cwd:projectDir,windowsHide:true,timeout:10000,encoding:'utf8'})
      expect(child.status,child.stderr+' '+child.stdout).toBe(0)
      expect(child.stdout).toBe('真真真真|真真真真|假真')
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
    }
  },20000)
}
