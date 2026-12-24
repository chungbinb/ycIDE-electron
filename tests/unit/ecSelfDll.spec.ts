import { expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildNativeProject } from '../../src/main/compilers/native/build'

const file='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',file)

// Test one known DLL of the generated application. Never print actual module
// names, counts, paths, IDs or lookup results.
for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original))(arch+' 精易模块仅核对当前应用加载的 DLL 和不透明编号',()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-self-dll-'))
    const body=String.raw`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 本程序, 整数型
.局部变量 查询, 类_模块枚举
.局部变量 模块组, 模块信息, , "0"
.局部变量 记录, 进程_模块信息, , "0"
.局部变量 编号表, 整数型, , "0"
.局部变量 编号, 长整数型
.局部变量 文字编号, 文本型
.局部变量 位置, 整数型
.局部变量 命中, 逻辑型
.局部变量 数量, 整数型
本程序 = 本程序编号 ()
编号 = 进程_取模块句柄1 (本程序, “KERNEL32.DLL”)
文字编号 = 查询.模块名取句柄 (本程序, “kernel32.dll”)
标准输出 (, 编号 > 0 且 编号 < 65536, “|”, 文字编号 != “”, “|”, 文字编号 = 取十六进制文本 (到整数 (编号)))
数量 = 进程_ID取模块句柄列表 (, 编号表)
.计次循环首 (取数组成员数 (编号表), 位置)
.如果真 (编号表[位置] = 编号)
命中 = 真
.如果真结束
.计次循环尾 ()
标准输出 (, “|”, 数量 > 0, “|”, 数量 = 取数组成员数 (编号表), “|”, 命中, “|”, 进程_ID取模块句柄列表 (本程序) > 0)
数量 = 进程_枚举进程模块 (本程序, 记录)
命中 = 假
.计次循环首 (取数组成员数 (记录), 位置)
.如果真 (记录[位置].模块句柄 = 编号)
命中 = 到小写 (记录[位置].模块文件名) = “kernel32.dll” 且 取文本长度 (记录[位置].模块完整路径) > 12
.如果真结束
.计次循环尾 ()
标准输出 (, “|”, 数量 = 取数组成员数 (记录), “|”, 命中)
查询.枚举进程模块 (本程序, 模块组)
命中 = 假
.计次循环首 (取数组成员数 (模块组), 位置)
.如果真 (模块组[位置].模块句柄 = 文字编号)
命中 = 取文本长度 (模块组[位置].模块路径) > 12
.如果真结束
.计次循环尾 ()
标准输出 (, “|”, 命中, “|”, 查询.取最后错误 () = “”)
标准输出 (, “|”, 查询.枚举${arch==='x86'?32:64}位进程模块 (本程序, 模块组), “|”, 取数组成员数 (模块组) > 0)
标准输出 (, “|”, 取反 (查询.枚举${arch==='x86'?64:32}位进程模块 (本程序, 模块组)), “|”, 取数组成员数 (模块组) = 0, “|”, 查询.取最后错误 () != “”)
标准输出 (, “|”, 进程_取模块句柄1 (-1, “kernel32.dll”) = 0, “|”, 查询.模块名取句柄 (-1, “kernel32.dll”) = “”)
标准输出 (, “|”, 进程_ID取模块句柄列表 (-1, 编号表) = 0, “|”, 取数组成员数 (编号表) = 0, “|”, 进程_枚举进程模块 (-1, 记录) = 0, “|”, 取数组成员数 (记录) = 0)
查询.枚举进程模块 (-1, 模块组)
标准输出 (, “|”, 取数组成员数 (模块组) = 0, “|”, 查询.取最后错误 () != “”, “|”, 进程_取模块句柄1 (本程序, “yc-missing-module.dll”) = 0)`
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',file))
      writeFileSync(join(projectDir,'主.epp'),'OutputType=Console\nFile=ELL|测试.ell|1\nFile=EYC|主.eyc|1\nModule=modules/'+file+'\n')
      writeFileSync(join(projectDir,'测试.ell'),'.版本 2\n.DLL命令 本程序编号, 整数型, kernel32.dll, GetCurrentProcessId\n')
      writeFileSync(join(projectDir,'主.eyc'),body)
      const result=buildNativeProject({projectDir,mode:'compile',arch,modulesEnabled:true})
      expect(result.error).toBeUndefined()
      const pe=readFileSync(result.outputFile!)
      expect(pe.readUInt16LE(pe.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const child=spawnSync(result.outputFile!,[],{cwd:projectDir,windowsHide:true,timeout:15000,encoding:'utf8'})
      expect(child.status,child.stderr).toBe(0)
      expect(child.stdout.split('|')).toEqual(Array(25).fill('真'))
    }finally{
      rmSync(projectDir,{recursive:true,force:true,maxRetries:3})
    }
  },45000)
}
